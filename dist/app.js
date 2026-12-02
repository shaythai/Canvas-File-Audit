import { sampleReport, coverageNames } from './sample.js';

const icons = {
  brand: '<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="m8.5 13 2.2 2.2 4.8-4.8"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  settings: '<path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/><path d="m20 13.8 1-1.8-1-1.8-2-.5-1-1.7.6-2-1.5-1.5-2 .6-1.7-1-1.9-.1-1 1.8-2 .5-1.8-.7-1.5 1.5.6 2-1 1.7-2 .5-.1 2.1 1.8 1 .5 2-.6 1.8L6 20l2-.6 1.7 1 .5 1.6 2 .1 1-1.8 2-.5 1.8.6 1.5-1.5-.6-2 1-1.7z"/>',
  shield: '<path d="M12 22s7-3.6 7-9V6l-7-3-7 3v7c0 5.4 7 9 7 9Z"/><path d="m9 12 2 2 4-4"/>',
  book: '<path d="M4 19a2 2 0 0 1 2-2h14M6 3h14v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 8h8"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-1.5 5M20 5v6h-6"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  'file-search': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h8M14 2v5h5m-5-5 5 5v3m.5 7.5 2 2"/><circle cx="16.5" cy="14.5" r="3.5"/>',
  link: '<path d="m10 13 4-4m-6.5 5.5-1.2 1.2a3 3 0 1 0 4.2 4.2l4-4a3 3 0 0 0 0-4.2m2-2 1.2-1.2a3 3 0 1 0-4.2-4.2l-4 4a3 3 0 0 0 0 4.2"/>',
  storage: '<rect x="3" y="11" width="18" height="9" rx="2"/><path d="m3 13 3-8h12l3 8m-14 3h.01M11 16h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 4 4"/>',
  sort: '<path d="m9 8 3-3 3 3m-6 8 3 3 3-3"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  file: '<path d="M14 3H6v18h12V7Zm0 0v5h4M9 13h6m-6 4h5"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9" r="1.5"/><path d="m3 17 4-4 3 3 4-5 7 7"/>',
  video: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>',
  sheet: '<rect x="4" y="4" width="16" height="16" rx="1"/><path d="M4 9h16M4 14h16M10 9v11"/>',
  slides: '<path d="M3 4h18v13H3zm5 17 4-4 4 4M8 13l2-3 3 2 3-4"/>',
  dots: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
};
const $ = id => document.getElementById(id);
const all = selector => [...document.querySelectorAll(selector)];
const live = document.body.dataset.mode === 'live';
const state = { report: live ? null : sampleReport(), filter: 'unused', query: '', type: '', page: 1, sort: 'updated', direction: -1, busy: false, error: '' };
const pageSize = 6;
const formatter = new Intl.NumberFormat();
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const statusName = { unused: 'No references', linked: 'Linked', unverified: 'Needs review' };

function el(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
}
function iconInto(element, name) {
  element.dataset.icon = name;
  element.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[name] + '</svg>';
  return element;
}
function icon(name, className) { return iconInto(el('span', className), name); }

function bytes(size) {
  if (size < 1000) return formatter.format(size) + ' B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  const power = Math.min(4, Math.floor(Math.log(size) / Math.log(1000)));
  return (size / 1000 ** power).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' ' + units[power - 1];
}
function date(value) {
  if (!value || Number.isNaN(Date.parse(value))) return '—';
  return dateFormat.format(new Date(value));
}
function fileKind(file) {
  const type = file.type.toLowerCase();
  if (type.startsWith('image/')) return 'Image';
  if (type.startsWith('video/')) return 'Video';
  if (type.startsWith('audio/')) return 'Audio';
  if (/csv|spreadsheet|excel/.test(type)) return 'Spreadsheet';
  if (/presentation|powerpoint/.test(type)) return 'Presentation';
  if (type.includes('pdf')) return 'PDF';
  if (/document|msword|text\//.test(type)) return 'Document';
  return 'Other';
}
function fileIcon(file) {
  return {
    Image: ['image', 'mint'], Video: ['video', 'lavender'], Spreadsheet: ['sheet', 'mint'],
    Presentation: ['slides', 'peach'], PDF: ['file', 'peach'], Audio: ['video', 'lavender'],
  }[fileKind(file)] || ['file', 'blue'];
}
function files() { return state.report?.files || []; }
function filtered() {
  return files().filter(file => {
    if (state.filter !== 'all' && (state.filter === 'linked') !== (file.status === 'linked')) return false;
    if (state.type && state.type !== fileKind(file)) return false;
    return !state.query || [file.name, file.folder, file.id].some(value => String(value).toLowerCase().includes(state.query));
  }).sort((a, b) => {
    const first = a[state.sort] ?? '', second = b[state.sort] ?? '';
    return state.direction * (typeof first === 'number' ? first - second : first.localeCompare(second, undefined, { numeric: true, sensitivity: 'base' }));
  });
}

function renderSummary() {
  const report = state.report;
  const count = report?.files.length;
  const linked = report?.files.filter(file => file.status === 'linked').length;
  const unlinked = report?.files.filter(file => file.status !== 'linked') || [];
  $('course-code').textContent = report?.course.code || (live ? 'CANVAS' : 'BIO 101');
  $('course-name').textContent = report?.course.name || 'Current course';
  $('total').textContent = count == null ? '—' : formatter.format(count);
  $('linked').textContent = linked == null ? '—' : formatter.format(linked);
  $('unused').textContent = report ? formatter.format(unlinked.length) : '—';
  $('size').textContent = report ? bytes(unlinked.reduce((sum, file) => sum + file.size, 0)) : '—';
  $('all-count').textContent = count ?? 0;
  $('linked-count').textContent = linked ?? 0;
  $('unused-count').textContent = unlinked.length;
  $('unused-tab').textContent = report?.incomplete ? 'Needs review' : 'No references';
  $('unused-label').textContent = report?.incomplete ? 'Needs review' : 'No references found';
  $('size-label').textContent = report?.incomplete ? 'Size to review' : 'Unlinked file size';
  $('scan-time').textContent = state.busy ? 'Reading course content…' : report ? 'Last scan ' + date(report.scannedAt) : 'Read-only scan';
  $('run').disabled = state.busy;
  $('run').classList.toggle('spinning', state.busy);
  $('run-label').textContent = state.busy ? 'Scanning…' : 'Run scan';
  const notice = $('notice-text');
  notice.parentElement.classList.toggle('warning', Boolean(state.error || report?.incomplete));
  let title = 'Review before removing files.';
  let message = 'The scan covers supported Canvas content. References can also exist in external tools and other courses.';
  if (report?.incomplete) { title = 'Scan coverage is incomplete.'; message = 'Files without detected links are marked for review. See which sources Canvas did not return.'; }
  if (state.error) { title = 'Scan could not finish.'; message = state.error; }
  notice.replaceChildren(el('strong', '', title), document.createTextNode(' ' + message));
}

function renderTypes() {
  const types = [...new Set(files().map(fileKind))].sort();
  if (!types.includes(state.type)) state.type = '';
  $('type').replaceChildren(new Option('All types', ''), ...types.map(type => new Option(type, type)));
  $('type').value = state.type;
}

function renderTable() {
  const rows = filtered();
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  state.page = Math.min(state.page, pages);
  const start = (state.page - 1) * pageSize;
  const visible = rows.slice(start, start + pageSize);
  $('rows').replaceChildren(...visible.map(file => {
    const row = el('tr');
    const [name, color] = fileIcon(file);
    const label = el('span', 'filename', file.name);
    label.title = file.name;
    const details = el('button', 'file-name');
    details.append(icon(name, 'stat-icon file-icon ' + color), label);
    details.addEventListener('click', () => showFile(file));
    const first = el('td');
    first.append(details);
    const folder = el('td', '', file.folder);
    folder.title = file.folder;
    const status = el('td');
    status.append(el('span', 'status ' + file.status, statusName[file.status]));
    const action = el('td');
    const more = iconInto(el('button', 'icon-button open-file'), 'dots');
    more.setAttribute('aria-label', 'Details for ' + file.name);
    more.addEventListener('click', () => showFile(file));
    action.append(more);
    row.append(first, folder, el('td', '', bytes(file.size)), el('td', '', date(file.updated)), status, action);
    return row;
  }));
  for (const button of all('[data-tab]')) button.setAttribute('aria-pressed', button.dataset.tab === state.filter);
  for (const button of all('[data-sort]')) {
    const chosen = state.sort === button.dataset.sort;
    button.parentElement.setAttribute('aria-sort', chosen ? (state.direction > 0 ? 'ascending' : 'descending') : 'none');
    iconInto(button.querySelector('span'), chosen ? (state.direction > 0 ? 'up' : 'down') : 'sort');
  }
  $('empty').hidden = rows.length !== 0;
  if (!state.report) {
    $('empty-title').textContent = state.busy ? 'Scanning course files' : 'Ready to audit this course';
    $('empty-text').textContent = state.busy ? 'Canvas may take a few minutes to return the course content.' : 'Run a scan to see your course files and what references them.';
  } else {
    $('empty-title').textContent = 'No matching files';
    $('empty-text').textContent = state.query || state.type ? 'Try a different search or file type.' : 'There are no files with this reference status.';
  }
  $('result-count').textContent = rows.length ? 'Showing ' + (start + 1) + '–' + (start + visible.length) + ' of ' + rows.length + ' files' : '0 files';
  $('page').textContent = state.page + ' / ' + pages;
  $('prev').disabled = state.page <= 1;
  $('next').disabled = state.page >= pages;
  $('export').disabled = rows.length === 0;
}

function renderCoverage() {
  const coverage = state.report?.coverage || coverageNames.map(name => ({ name }));
  $('coverage-list').replaceChildren(...coverage.map(item => {
    const row = el('li');
    const status = item.count == null ? 'Ready to scan' : item.failures ? 'Incomplete' : 'Checked';
    row.append(el('strong', '', item.name), el('em', '', status));
    if (item.message) row.append(el('small', '', item.message));
    return row;
  }));
}

function showFile(file) {
  const [name, color] = fileIcon(file);
  iconInto($('detail-icon'), name).className = 'stat-icon ' + color;
  $('file-title').textContent = file.name;
  $('file-meta').textContent = [file.folder, bytes(file.size), statusName[file.status]].join(' · ');
  const refs = $('file-references');
  if (!file.references.length) {
    refs.replaceChildren(el('p', '', file.status === 'unverified' ? 'No links were detected in the content Canvas returned. Check the scan coverage before reviewing this file.' : 'No links to this file were detected in the scanned content.'));
  } else {
    refs.replaceChildren(...file.references.map(reference => {
      const line = el('div', 'reference-item');
      const title = el(reference.url ? 'a' : 'span', '', reference.title);
      if (reference.url) {
        title.href = reference.url;
        title.target = '_blank';
        title.rel = 'noopener';
      }
      line.append(title, el('small', '', reference.kind));
      return line;
    }));
  }
  const open = $('open-in-canvas');
  open.hidden = !file.url;
  if (file.url) open.href = file.url;
  $('file-dialog').showModal();
}

function setFilter(filter) {
  state.filter = filter;
  state.page = 1;
  renderTable();
}

async function runScan() {
  if (state.busy) return;
  state.busy = true;
  state.error = '';
  renderSummary();
  renderTable();
  try {
    if (live) {
      const response = await fetch('scan', { method: 'POST', credentials: 'same-origin' });
      const report = await response.json();
      if (!response.ok) throw new Error(report.error || 'Canvas could not be reached.');
      state.report = report;
    } else {
      await new Promise(resolve => setTimeout(resolve, 430));
      state.report = sampleReport(new Date().toISOString());
    }
    state.page = 1;
    renderTypes();
    renderCoverage();
  } catch (error) {
    state.error = error.message;
  } finally {
    state.busy = false;
    renderSummary();
    renderTable();
  }
}

function download() {
  const csvCell = value => {
    let text = String(value ?? '');
    if (/^[\t\r\n]|^\s*[=+@-]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  const rows = [['File ID', 'File name', 'Folder', 'MIME type', 'Size (bytes)', 'Last modified', 'Status', 'References', 'Canvas URL']];
  for (const file of filtered()) rows.push([file.id, file.name, file.folder, file.type, file.size, file.updated, statusName[file.status], file.references.length, file.url]);
  const csv = rows.map(row => row.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = el('a');
  link.href = url;
  link.download = 'canvas-file-audit.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

for (const element of all('[data-icon]')) iconInto(element, element.dataset.icon);
for (const button of all('[data-dialog]')) button.addEventListener('click', () => $(button.dataset.dialog).showModal());
for (const button of all('.close')) button.addEventListener('click', () => button.closest('dialog').close());
for (const button of all('[data-tab]')) button.addEventListener('click', () => setFilter(button.dataset.tab));
for (const button of all('[data-filter]')) button.addEventListener('click', () => setFilter(button.dataset.filter));
for (const button of all('[data-sort]')) button.addEventListener('click', () => {
  state.direction = state.sort === button.dataset.sort ? -state.direction : 1;
  state.sort = button.dataset.sort;
  state.page = 1;
  renderTable();
});
$('audit-nav').addEventListener('click', () => $('main').focus());
$('search').addEventListener('input', event => { state.query = event.target.value.trim().toLowerCase(); state.page = 1; renderTable(); });
$('type').addEventListener('change', event => { state.type = event.target.value; state.page = 1; renderTable(); });
$('prev').addEventListener('click', () => { state.page--; renderTable(); });
$('next').addEventListener('click', () => { state.page++; renderTable(); });
$('run').addEventListener('click', runScan);
$('export').addEventListener('click', download);
if (live) {
  $('mode').classList.add('live');
  $('mode').lastChild.textContent = 'Canvas connected';
  $('setup-intro').textContent = 'This session is connected to the course that launched File Audit.';
  $('download-kit').hidden = true;
  $('get-config').hidden = false;
}
if (document.body.dataset.mode === 'installation') {
  $('download-kit').hidden = true;
  $('get-config').hidden = false;
  $('setup-intro').textContent = 'This standalone installation shows sample data until opened from Canvas.';
}
renderTypes();
renderSummary();
renderTable();
renderCoverage();
