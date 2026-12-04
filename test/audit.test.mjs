import test from 'node:test';
import assert from 'node:assert/strict';
import { audit, Canvas, fileReferences } from '../src/canvas.mjs';

const origin = 'https://school.instructure.com';
const base = '/api/v1/courses/7';

test('detects Canvas links, embeds, and API endpoints without counting unrelated courses or hosts', () => {
  const content = `
    <a href="/courses/7/files/1/download?wrap=1&amp;verifier=x">Course file</a>
    <img src="/courses/7/files/2/preview" srcset="/files/5/preview 2x, /files/6/preview 3x">
    <a href="#" data-api-endpoint="${origin}/api/v1/courses/7/files/3">API file</a>
    <a href="../files/4">Relative</a>
    <a href="/courses/99/files/5">Other course</a>
    <a href="https://other.example/files/10">Other host</a>
    <a href="/users/7/files/11">User file</a>
    <!-- <a href="/files/12">Commented out</a> -->
  `;
  assert.deepEqual([...fileReferences(content, '7', origin, '/courses/7/pages/biology')].sort(), ['1', '2', '3', '4', '5', '6']);
});

function fixture(failedSource, course = { name: 'Biology', syllabus_body: '<a href="/files/8">Syllabus</a>' }) {
  const inventory = Array.from({ length: 11 }, (_, i) => ({
    id: i + 1, display_name: 'File ' + (i + 1), folder_id: 20, size: 100,
  }));
  const lists = new Map([
    [base + '/files', inventory],
    [base + '/assignments', [
      { id: 2, name: 'Lab', description: '<a href="/files/1">Lab guide</a>' },
      { id: 5, is_quiz_assignment: false, is_quiz_lti_assignment: true, description: null },
      { id: 12, is_quiz_assignment: true, description: null },
    ]],
    [base + '/pages', [{ url: 'habitats' }]],
    [base + '/discussion_topics?exclude_announcements=true', [{ id: 2, title: 'Discuss', message: '', attachment: { id: 3 } }]],
    [base + '/discussion_topics?only_announcements=true', [{ id: 3, title: 'Announcement', message: '<a href="/files/4"></a>' }]],
    [base + '/modules', [{ id: 8, name: 'Week 1' }]],
    [base + '/modules/8/items', [{ id: 9, type: 'File', content_id: 5, title: 'Diagram' }]],
    [base + '/quizzes', [{ id: 6, title: 'Classic', description: '<img src="/files/6/preview">', question_count: 1 }]],
    [base + '/quizzes/6/questions', [{ question_text: '<a href="/files/7"></a>' }]],
    ['/api/quiz/v1/courses/7/quizzes/5/items', [
      {
        entry_type: 'Item',
        entry: {
          item_body: '<p>Identify the organelle.</p><img src="/courses/7/files/9/preview">',
          interaction_data: { image_url: '/api/v1/courses/7/files/11' },
        },
      },
      { entry_type: 'Item', entry: { interaction_data: { image_url: 'https://quiz-storage.example/files/10' } } },
    ]],
    [base + '/folders', [{ id: 20, full_name: 'course files/Biology' }]],
  ]);
  const objects = new Map([
    [base + '?include[]=syllabus_body', course],
    [base + '/pages/habitats', { title: 'Habitats', body: '<img src="/files/2/preview">' }],
    ['/api/quiz/v1/courses/7/quizzes/5', { title: 'New', instructions: '<a href="/files/1">Lab</a>' }],
  ]);
  return {
    origin,
    async list(path) {
      if (!lists.has(path)) throw new Error('Unhandled test request ' + path);
      return lists.get(path);
    },
    async get(path) {
      if (path === failedSource) throw new Error('Canvas returned HTTP 403.');
      if (!objects.has(path)) throw new Error('Unhandled test request ' + path);
      return { data: objects.get(path) };
    },
  };
}

test('audits all sources and detects the only unreferenced file', async () => {
  const result = await audit(fixture(), '7');
  assert.equal(result.incomplete, false);
  assert.deepEqual(result.files.filter(file => file.status === 'unused').map(file => file.id), ['10']);
  assert.deepEqual(result.files[0].references.map(ref => ref.kind), ['Assignment', 'New quiz']);
  assert.equal(result.files[4].references[0].url, origin + '/courses/7/modules/items/9');
  assert.equal(result.files[9].folder, 'Biology');
  assert.equal(result.coverage.find(section => section.name === 'New Quizzes').count, 1);
  for (const id of ['9', '11']) {
    const file = result.files.find(file => file.id === id);
    assert.equal(file.status, 'linked');
    assert.deepEqual(file.references, [{ kind: 'New quiz', title: 'New', url: origin + '/courses/7/assignments/5' }]);
  }
});

test('a failed content request preserves known links and marks the rest for review', async () => {
  const result = await audit(fixture(base + '/pages/habitats'), '7');
  assert.equal(result.incomplete, true);
  assert.equal(result.files[0].status, 'linked');
  assert.equal(result.files[1].status, 'unverified');
  assert.equal(result.files[9].status, 'unverified');
  assert.equal(result.coverage.find(s => s.name === 'Pages').failures, 1);
});

test('an empty syllabus counts as checked, but an omitted syllabus keeps coverage incomplete', async () => {
  for (const value of [null, '']) {
    const result = await audit(fixture(undefined, { name: 'Biology', syllabus_body: value }), '7');
    assert.equal(result.incomplete, false);
    assert.equal(result.coverage.find(section => section.name === 'Syllabus').count, 1);
    assert.equal(result.files.find(file => file.id === '8').status, 'unused');
  }
  const result = await audit(fixture(undefined, { name: 'Biology' }), '7');
  assert.equal(result.incomplete, true);
  assert.equal(result.files.find(file => file.id === '8').status, 'unverified');
  assert.equal(result.files.find(file => file.id === '1').status, 'linked');
  assert.match(result.coverage.find(section => section.name === 'Syllabus').message, /Allow Include Parameters/);
});

test('follows Canvas next links and rejects pagination redirects to another origin', async () => {
  const client = new Canvas(origin, 'token');
  const got = [];
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async url => {
      got.push(url.href);
      const next = got.length === 1 ? '<' + origin + base + '/files?page=2>; rel="next"' : '';
      return Response.json([{ id: got.length }], { headers: { Link: next } });
    };
    assert.deepEqual(await client.list(base + '/files'), [{ id: 1 }, { id: 2 }]);
    await assert.rejects(() => client.get('https://other.example/api/v1/courses/7/files'), /invalid pagination/);
  } finally {
    globalThis.fetch = original;
  }
});
