import { Parser } from 'htmlparser2';

export const scopes = [
  '/api/v1/courses/:id',
  '/api/v1/courses/:course_id/files',
  '/api/v1/courses/:course_id/folders',
  '/api/v1/courses/:course_id/assignments',
  '/api/v1/courses/:course_id/pages',
  '/api/v1/courses/:course_id/pages/:url_or_id',
  '/api/v1/courses/:course_id/discussion_topics',
  '/api/v1/courses/:course_id/modules',
  '/api/v1/courses/:course_id/modules/:module_id/items',
  '/api/v1/courses/:course_id/quizzes',
  '/api/v1/courses/:course_id/quizzes/:quiz_id/questions',
  '/api/quiz/v1/courses/:course_id/quizzes/:assignment_id',
  '/api/quiz/v1/courses/:course_id/quizzes/:assignment_id/items',
].map(path => 'url:GET|' + path);

const numeric = value => /^\d+$/.test(String(value ?? ''));
const timeout = 15_000;

export class Canvas {
  constructor(origin, token, signal) {
    this.origin = origin;
    this.token = token;
    this.signal = signal;
  }

  async get(path) {
    const url = new URL(path, this.origin);
    if (url.origin !== this.origin || !/^\/api\/(?:quiz\/)?v1\//.test(url.pathname)) {
      throw new Error('Canvas returned an invalid pagination link.');
    }
    for (let attempt = 0; ; attempt++) {
      const signal = this.signal ? AbortSignal.any([this.signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout);
      const response = await fetch(url, {
        headers: { Authorization: 'Bearer ' + this.token, Accept: 'application/json+canvas-string-ids, application/json' },
        redirect: 'error',
        signal,
      });
      if ([429, 503].includes(response.status) && attempt < 2) {
        const delay = Math.min(10, Math.max(1, Number(response.headers.get('Retry-After')) || 2 ** attempt));
        await response.body?.cancel();
        await new Promise(resolve => setTimeout(resolve, delay * 1000));
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error('Canvas returned HTTP ' + response.status + '.');
      }
      return { data: await response.json(), links: response.headers.get('Link') || '' };
    }
  }

  async list(path) {
    const rows = [];
    const initial = new URL(path, this.origin);
    initial.searchParams.set('per_page', '100');
    let next = initial.href;
    const visited = new Set();
    while (next) {
      const url = new URL(next, initial);
      if (url.pathname !== initial.pathname || visited.has(url.href) || visited.size >= 100) {
        throw new Error('Canvas pagination could not complete.');
      }
      visited.add(url.href);
      const { data, links } = await this.get(url);
      if (!Array.isArray(data)) throw new Error('Canvas returned an unexpected list.');
      for (const row of data) rows.push(row);
      next = links.match(/<([^>]+)>\s*;\s*rel="?next"?(?=\s*[,;]|\s*$)/i)?.[1];
    }
    return rows;
  }
}

function canvasFileId(value, courseId, base) {
  value = String(value || '').trim();
  if (!value || value.startsWith('#')) return;
  let url;
  try { url = new URL(value, base); } catch { return; }
  if (url.origin !== base.origin || url.username || url.password) return;
  let path;
  try { path = decodeURIComponent(url.pathname); } catch { return; }
  const match = path.match(/^\/(?:api\/v1\/)?(?:(courses|groups|users)\/(\d+)\/)?files\/(\d+)(?:\/|$)/i);
  if (!match) return;
  const [, contextType, id, fileId] = match;
  if (contextType && (contextType.toLowerCase() !== 'courses' || id !== courseId)) return;
  return fileId;
}

export function fileReferences(html, courseId, origin, sourcePath) {
  const references = new Set();
  const base = new URL(sourcePath, origin);
  function link(value) {
    const id = canvasFileId(value, courseId, base);
    if (id) references.add(id);
  }
  const parser = new Parser({
    onopentag(_name, attrs) {
      for (const key of ['href', 'src', 'poster', 'data', 'data-api-endpoint', 'data-src', 'data-url', 'data-preview-url']) {
        if (attrs[key]) link(attrs[key]);
      }
      if (attrs.srcset) {
        for (const candidate of attrs.srcset.split(/,\s*(?=(?:https?:|\/|\.{1,2}\/))/i)) link(candidate.trim().split(/\s+/)[0]);
      }
    },
  });
  parser.end(String(html ?? ''));
  return references;
}

export async function audit(canvas, courseId) {
  const root = '/api/v1/courses/' + courseId;
  const coursePath = '/courses/' + courseId;
  const inventory = await canvas.list(root + '/files');
  const files = new Map(inventory.filter(f => numeric(f.id)).map(f => [String(f.id), f]));
  if (inventory.some(f => !numeric(f.id))) throw new Error('Canvas returned file metadata without an ID.');
  const refs = new Map();
  const coverage = [];
  let course = { name: 'Canvas course' };
  let folders = new Map();
  const discussionIds = new Set();
  const newQuizzes = [];

  function add(id, source) {
    id = String(id ?? '');
    if (!files.has(id)) return;
    if (!refs.has(id)) refs.set(id, new Map());
    refs.get(id).set(source.kind + '|' + source.path, { kind: source.kind, title: source.title, url: canvas.origin + source.path });
  }

  function scan(kind, title, path, html, attachments = []) {
    const source = { kind, title: title || kind, path };
    for (const id of fileReferences(html, courseId, canvas.origin, path)) add(id, source);
    for (const attachment of attachments) {
      if (!attachment) continue;
      add(attachment.id ?? attachment.file_id, source);
      for (const id of fileReferences('<a href="' + String(attachment.url ?? '').replaceAll('"', '&quot;') + '">', courseId, canvas.origin, path)) add(id, source);
    }
  }

  async function section(name, task, affectsReferences = true) {
    const section = { name, count: 0, failures: 0, affectsReferences };
    coverage.push(section);
    try { await task(section); }
    catch (error) { section.failures++; section.message = error.message; }
  }

  async function each(rows, section, inspect) {
    for (const row of rows) {
      try {
        await inspect(row);
        section.count++;
      } catch (error) {
        if (canvas.signal?.aborted) throw new Error('The scan reached its time limit.');
        section.failures++;
        section.message ||= error.message;
      }
    }
  }

  await section('Syllabus', async status => {
    ({ data: course } = await canvas.get(root + '?include[]=syllabus_body'));
    if (!Object.hasOwn(course, 'syllabus_body')) {
      throw new Error('Canvas omitted the syllabus. Ask your Canvas admin to enable Allow Include Parameters on the Canvas API Developer Key, then reopen File Audit from the course.');
    }
    scan('Syllabus', 'Course syllabus', coursePath + '/assignments/syllabus', course.syllabus_body);
    status.count = 1;
  });
  await section('Assignments', async status => {
    await each(await canvas.list(root + '/assignments'), status, a => {
      if (a.is_quiz_lti_assignment === true) newQuizzes.push(a);
      if (!Object.hasOwn(a, 'description')) throw new Error('Canvas did not return an assignment description.');
      scan('Assignment', a.name, coursePath + '/assignments/' + a.id, a.description);
    });
  });
  await section('Pages', async status => {
    await each(await canvas.list(root + '/pages'), status, async page => {
      const slug = encodeURIComponent(page.url || page.page_id);
      const { data } = await canvas.get(root + '/pages/' + slug);
      if (!Object.hasOwn(data, 'body')) throw new Error('Canvas did not return a page body.');
      scan('Page', data.title, coursePath + '/pages/' + slug, data.body);
    });
  });
  for (const announcement of [false, true]) {
    await section(announcement ? 'Announcements' : 'Discussion prompts', async status => {
      const query = announcement ? '?only_announcements=true' : '?exclude_announcements=true';
      await each(await canvas.list(root + '/discussion_topics' + query), status, topic => {
        if (discussionIds.has(String(topic.id))) return;
        if (topic.is_announcement != null && topic.is_announcement !== announcement) return;
        if (!Object.hasOwn(topic, 'message')) throw new Error('Canvas did not return a discussion or announcement prompt.');
        discussionIds.add(String(topic.id));
        scan(announcement ? 'Announcement' : 'Discussion', topic.title, coursePath + '/discussion_topics/' + topic.id, topic.message, [topic.attachment, ...(topic.attachments ?? [])]);
      });
    });
  }
  await section('Module items', async status => {
    await each(await canvas.list(root + '/modules'), status, async module => {
      const items = await canvas.list(root + '/modules/' + module.id + '/items');
      for (const item of items) {
        const source = { kind: 'Module', title: module.name + ' / ' + item.title, path: coursePath + '/modules/items/' + item.id };
        if (item.type === 'File') add(item.content_id, source);
        for (const field of ['url', 'html_url', 'external_url']) {
          const escaped = String(item[field] ?? '').replaceAll('"', '&quot;');
          for (const id of fileReferences('<a href="' + escaped + '">', courseId, canvas.origin, source.path)) add(id, source);
        }
      }
    });
  });
  await section('Classic Quizzes', async status => {
    await each(await canvas.list(root + '/quizzes'), status, async quiz => {
      const path = coursePath + '/quizzes/' + quiz.id;
      scan('Classic quiz', quiz.title, path, quiz.description);
      const questions = await canvas.list(root + '/quizzes/' + quiz.id + '/questions');
      for (const question of questions) {
        for (const [key, value] of Object.entries(question)) {
          if (typeof value === 'string' && /text|html|comment|feedback/.test(key)) scan('Classic quiz', quiz.title, path, value);
        }
        for (const answer of question.answers ?? []) {
          for (const [key, value] of Object.entries(answer)) {
            if (typeof value === 'string' && /text|html|comment|feedback/.test(key)) scan('Classic quiz', quiz.title, path, value);
          }
        }
      }
      if (quiz.question_count > questions.length || questions.some(q => q.quiz_group_id || q.question_type === 'question_group')) {
        throw new Error('A quiz may draw questions from a bank or group that the API did not fully expose.');
      }
    });
  });
  await section('New Quizzes', async status => {
    function richContent(value, source, base, field) {
      if (typeof value === 'string') {
        if (value.includes('<')) scan(source.kind, source.title, source.path, value);
        else if (field === 'image_url') add(canvasFileId(value, courseId, base), source);
        return;
      }
      if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) richContent(child, source, base, key);
      }
    }
    await each(newQuizzes, status, async assignment => {
      if (!numeric(assignment.id)) throw new Error('Canvas did not return the New Quiz assignment ID.');
      const path = coursePath + '/assignments/' + assignment.id;
      const quizPath = '/api/quiz/v1/courses/' + courseId + '/quizzes/' + assignment.id;
      const { data } = await canvas.get(quizPath);
      if (!Object.hasOwn(data, 'instructions')) throw new Error('Canvas did not return the New Quiz instructions.');
      const source = { kind: 'New quiz', title: data.title || assignment.name || 'New quiz', path };
      scan(source.kind, source.title, source.path, data.instructions);
      const items = await canvas.list(quizPath + '/items');
      const base = new URL(path, canvas.origin);
      for (const item of items) {
        richContent(item.entry, source, base);
      }
      if (items.some(item => /bank/i.test(item.entry_type))) {
        throw new Error('A New Quiz uses an item bank that the API may not fully expose.');
      }
      if (items.some(item => !item.entry || typeof item.entry !== 'object')) {
        throw new Error('Canvas did not return the content for one or more New Quiz items.');
      }
    });
  });
  await section('Folder paths', async status => {
    const list = await canvas.list(root + '/folders');
    folders = new Map(list.map(f => [String(f.id), (f.full_name || f.name || '').replace(/^course files\/?/i, '') || 'Course files']));
    status.count = list.length;
  }, false);

  const incomplete = coverage.some(s => s.affectsReferences && s.failures);
  const results = [...files].map(([id, file]) => {
    const references = [...(refs.get(id)?.values() ?? [])];
    return {
      id,
      name: file.display_name || file.filename || 'File ' + id,
      type: file['content-type'] || file.content_type || '',
      size: Number(file.size) || 0,
      updated: file.modified_at || file.updated_at || file.created_at || null,
      folder: folders.get(String(file.folder_id)) || 'Folder unavailable',
      url: canvas.origin + coursePath + '/files/' + id,
      status: references.length ? 'linked' : incomplete ? 'unverified' : 'unused',
      references,
    };
  });

  return {
    course: { name: course.name || 'Canvas course', code: course.course_code || '', url: canvas.origin + coursePath },
    scannedAt: new Date().toISOString(),
    files: results,
    coverage,
    incomplete,
  };
}
