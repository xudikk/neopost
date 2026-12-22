// Chap panel: Collections, Environments, History (Postman tartibida)
import { h, $, methodShort, clone, bus, safeName } from './util.js';
import { S, ws, persist, findNode, reId, collectionNode, folderNode, reqNode, newRequest, environment, changed } from './store.js';
import { showMenu, menuAt, toast, confirmBox, emptyState } from './widgets.js';
import { openRequestNode, openPage, activeTab, detachTabs, openNewRequest, tabs } from './tabs.js';

const ICONS = {
  collections: '<path d="M4 7h16M4 7v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7M4 7l2-3h12l2 3"/><path d="M9 11h6"/>',
  environments: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h4M7 13h7M7 17h3"/>',
  history: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
};
const RAIL = [
  ['collections', 'Collections', 'Kolleksiyalar: saqlangan so\'rovlar papkalarga jamlangan joy'],
  ['environments', 'Environments', 'Muhitlar: {{baseUrl}} kabi o\'zgaruvchilar to\'plami (Dev, Prod...)'],
  ['history', 'History', 'Tarix: yuborilgan barcha so\'rovlar'],
];
const colSvg = '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M4 7h16v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM6 4h12l2 3H4z"/></svg>';
const folderSvg = '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/></svg>';
export const ico = (k) => h('span', { class: 't-ico', html: k === 'collection' ? colSvg : k === 'folder' ? folderSvg : k === 'env' ? '<svg viewBox="0 0 24 24" width="15" height="15"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h4M7 13h7"/></svg>' : k === 'runner' ? '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M7 5l11 7-11 7z"/></svg>' : k === 'home' ? '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M4 11l8-7 8 7v9H4z"/></svg>' : '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M4 6h16M4 12h16M4 18h10"/></svg>' });

let filter = { collections: '', environments: '', history: '' };
let renaming = null;

export function renderRail() {
  const rail = $('#rail');
  rail.innerHTML = '';
  for (const [id, label, hint] of RAIL) {
    rail.append(h('button', { class: S.ui.panel === id ? 'active' : '', hint, onclick: () => { S.ui.panel = id; persist(); renderSidebar(); renderRail(); } },
      h('span', { html: `<svg viewBox="0 0 24 24">${ICONS[id]}</svg>` }), label));
  }
}
export function renderSidebar() {
  const sb = $('#sb');
  sb.style.width = S.ui.sidebarW + 'px';
  sb.classList.toggle('hidden', !!S.ui.sidebarHidden);
  $('#sb-resizer').style.display = S.ui.sidebarHidden ? 'none' : '';
  $('#ws-name').textContent = ws().name;
  const p = $('#sb-panel');
  const scroll = p.querySelector('.sp-body') ? p.querySelector('.sp-body').scrollTop : 0;
  p.innerHTML = '';
  if (S.ui.panel === 'collections') renderCollections(p);
  else if (S.ui.panel === 'environments') renderEnvironments(p);
  else renderHistory(p);
  const b = p.querySelector('.sp-body'); if (b) b.scrollTop = scroll;
}

function searchHead(key, extra, ph) {
  const inp = h('input', { type: 'search', placeholder: ph || 'Search', value: filter[key], oninput: (e) => { filter[key] = e.target.value; const pos = e.target.selectionStart; renderSidebar(); const i = $('#sb-panel .sp-head input'); i.focus(); i.setSelectionRange(pos, pos); } });
  return h('div', { class: 'sp-head' }, extra, inp);
}

/* ------------------------------------------------------------ collections */
function renderCollections(p) {
  p.append(searchHead('collections', h('button', { class: 'icon-btn', tip: 'Create new collection', hint: 'Yangi kolleksiya', onclick: () => newCollection() }, '+'), 'Search collections'));
  const body = h('div', { class: 'sp-body' });
  p.append(body);
  const w = ws();
  const f = filter.collections.trim().toLowerCase();
  if (!w.collections.length) {
    body.append(h('div', { class: 'sp-empty' }, h('b', null, 'Create a collection for your requests'),
      'A collection lets you group related requests and easily set common authorization, tests, scripts, and variables for all requests in it.',
      h('div', { class: 'uz-note' }, 'Kolleksiya — bir loyihaga tegishli so\'rovlar to\'plami.'),
      h('button', { class: 'btn secondary', onclick: () => newCollection() }, 'Create Collection')));
    return;
  }
  const at = activeTab();
  const activeId = at && at.refId;
  const matches = (n) => (n.type === 'request' ? (n.req.name + ' ' + n.req.url).toLowerCase().includes(f) : n.name.toLowerCase().includes(f) || (n.items || []).some(matches));
  const draw = (node, depth) => {
    if (f && !matches(node)) return;
    const pad = { paddingLeft: 6 + depth * 14 + 'px' };
    const isReq = node.type === 'request';
    const open = node.open || !!f;
    const nameEl = renaming === node.id ? renameInput(node) : h('span', { class: 'name' + (node.type === 'collection' ? ' b' : '') }, isReq ? node.req.name : node.name);
    const menu = () => (isReq ? requestMenu(node) : containerMenu(node));
    const row = h('div', {
      class: 'tree-row' + (activeId === node.id ? ' active' : ''), style: pad, draggable: 'true', title: isReq ? node.req.url : '',
      onclick: (e) => {
        if (e.target.closest('.acts') || e.target.tagName === 'INPUT') return;
        if (isReq) openRequestNode(node, { preview: true });
        else {
          if (e.target.closest('.caret')) { node.open = !node.open; persist(); renderSidebar(); return; }
          node.open = true; persist(); openPage(node.type, node.id, { preview: true });
        }
      },
      ondblclick: (e) => { if (e.target.closest('.acts')) return; if (isReq) openRequestNode(node, { preview: false }); else openPage(node.type, node.id, { preview: false }); },
      oncontextmenu: (e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, menu()); },
    },
    isReq ? h('span', { class: 'caret' }) : h('span', { class: 'caret' + (open ? ' open' : '') }, '▶'),
    isReq ? h('span', { class: 'm-badge m-' + node.req.method }, methodShort(node.req.method)) : (node.type === 'folder' ? ico('folder') : null),
    nameEl,
    h('span', { class: 'acts' },
      node.type === 'collection' ? h('button', { class: 'icon-btn', tip: 'Run collection', hint: 'Kolleksiyadagi barcha so\'rovlarni ketma-ket yuborish (Runner)', onclick: () => openPage('runner', node.id, { preview: false }) }, '▷') : null,
      h('button', { class: 'icon-btn', tip: 'View more actions', onclick: (e) => menuAt(e.currentTarget, menu()) }, '•••')));
    setupDnD(row, node);
    body.append(row);
    if (!isReq && open) {
      if (!node.items.length && !f) {
        body.append(h('div', { class: 'dim', style: { padding: `4px 10px 6px ${26 + depth * 14}px`, fontSize: '11.5px' } },
          node.type === 'collection' ? 'This collection is empty. ' : 'This folder is empty. ',
          h('a', { class: 'link', onclick: () => addRequest(node) }, 'Add a request'), node.type === 'collection' ? ' to start working.' : ''));
      }
      node.items.forEach((c) => draw(c, depth + 1));
    }
  };
  w.collections.forEach((c) => draw(c, 0));
}
function renameInput(node) {
  const cur = node.type === 'request' ? node.req.name : node.name;
  const inp = h('input', { type: 'text', value: cur, style: { flex: 1, padding: '1px 4px', marginLeft: '4px' } });
  const done = (ok) => {
    if (renaming !== node.id) return;
    renaming = null;
    const v = inp.value.trim();
    if (ok && v && v !== cur) {
      if (node.type === 'request') { node.req.name = v; tabs().forEach((t) => { if (t.refId === node.id) t.req.name = v; }); } else node.name = v;
      changed();
    }
    bus.emit('render');
  };
  inp.onkeydown = (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); e.stopPropagation(); };
  inp.onblur = () => done(true);
  setTimeout(() => { inp.focus(); inp.select(); });
  return inp;
}
export function startRename(id) { renaming = id; S.ui.panel = 'collections'; renderSidebar(); }

/** Tez tugmalar (Ctrl+D, Del) uchun */
export const duplicateNode = (node) => dup(node);
export const deleteNode = (node) => del(node);
function dup(node) {
  const f = findNode(node.id);
  const c = reId(clone(node));
  if (c.type === 'request') c.req.name += ' Copy'; else c.name += ' Copy';
  f.list.splice(f.list.indexOf(node) + 1, 0, c);
  changed(); bus.emit('render');
}
async function del(node) {
  const name = node.type === 'request' ? node.req.name : node.name;
  const what = node.type === 'request' ? 'request' : node.type;
  if (!(await confirmBox(`Delete "${name}"?`, `Are you sure you want to delete "${name}"? ${node.type !== 'request' ? `This will also delete all requests inside this ${what}. ` : ''}This action cannot be undone.`))) return;
  const f = findNode(node.id); f.list.splice(f.list.indexOf(node), 1);
  detachTabs(); changed(); bus.emit('render');
  toast(`Deleted "${name}"`);
}
function requestMenu(node) {
  return [
    { label: 'Open in Tab', action: () => openRequestNode(node, { preview: false }) },
    '-',
    { label: 'Rename', kbd: 'Ctrl+E', action: () => startRename(node.id) },
    { label: 'Duplicate', kbd: 'Ctrl+D', action: () => dup(node) },
    { label: 'Copy as cURL', action: async () => { const { copyCurl } = await import('./reqview.js'); copyCurl(node); } },
    '-',
    { label: 'Delete', kbd: 'Del', danger: true, action: () => del(node) },
  ];
}
function containerMenu(node) {
  const isCol = node.type === 'collection';
  return [
    { label: isCol ? 'Run collection' : 'Run folder', action: () => openPage('runner', node.id, { preview: false }) },
    { label: 'Add request', action: () => addRequest(node) },
    { label: 'Add folder', action: () => addFolder(node) },
    '-',
    { label: 'Rename', kbd: 'Ctrl+E', action: () => startRename(node.id) },
    { label: 'Duplicate', kbd: 'Ctrl+D', action: () => dup(node) },
    isCol ? { label: 'Export', action: () => exportCol(node) } : null,
    '-',
    { label: 'Delete', kbd: 'Del', danger: true, action: () => del(node) },
  ];
}
async function exportCol(col) {
  const { exportCollection } = await import('./postman.js');
  const { saveToFile } = await import('./dialogs.js');
  saveToFile(safeName(col.name) + '.postman_collection.json', JSON.stringify(exportCollection(col), null, '\t'));
}
export function newCollection(name = 'New Collection') {
  const c = collectionNode(name);
  ws().collections.push(c);
  S.ui.panel = 'collections';
  changed();
  renaming = c.id;
  openPage('collection', c.id, { preview: false });
  return c;
}
export function addRequest(parent) {
  const node = reqNode(newRequest('New Request'));
  parent.items.push(node);
  parent.open = true;
  changed();
  openRequestNode(node, { preview: false });
  renaming = node.id; renderSidebar();
}
function addFolder(parent) {
  const f = folderNode('New Folder');
  parent.items.push(f); parent.open = true;
  changed(); renaming = f.id; bus.emit('render');
}

/* drag & drop */
let dragId = null;
function setupDnD(row, node) {
  row.addEventListener('dragstart', (e) => { dragId = node.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', node.id); });
  row.addEventListener('dragend', () => { dragId = null; document.querySelectorAll('.drop-in,.drop-before,.drop-after').forEach((x) => x.classList.remove('drop-in', 'drop-before', 'drop-after')); });
  row.addEventListener('dragover', (e) => {
    if (!dragId || dragId === node.id) return;
    const src = findNode(dragId);
    if (!src) return;
    if (src.node.type === 'collection' && node.type !== 'collection') return;
    e.preventDefault();
    const r = row.getBoundingClientRect(); const y = (e.clientY - r.top) / r.height;
    row.classList.remove('drop-in', 'drop-before', 'drop-after');
    if (node.type !== 'request' && src.node.type !== 'collection' && y > 0.25 && y < 0.75) row.classList.add('drop-in');
    else if (node.type === 'collection' && src.node.type !== 'collection') row.classList.add('drop-in');
    else row.classList.add(y < 0.5 ? 'drop-before' : 'drop-after');
  });
  row.addEventListener('dragleave', () => row.classList.remove('drop-in', 'drop-before', 'drop-after'));
  row.addEventListener('drop', (e) => {
    e.preventDefault();
    const mode = row.classList.contains('drop-in') ? 'in' : row.classList.contains('drop-before') ? 'before' : 'after';
    row.classList.remove('drop-in', 'drop-before', 'drop-after');
    const src = findNode(dragId); const dst = findNode(node.id);
    if (!src || !dst) return;
    // o'z ichiga tashlab bo'lmaydi
    let p = dst; while (p) { if (p.node.id === src.node.id) return; p = p.parent ? findNode(p.parent.id) : null; }
    src.list.splice(src.list.indexOf(src.node), 1);
    if (mode === 'in') { node.items.push(src.node); node.open = true; }
    else { const d2 = findNode(node.id); const i = d2.list.indexOf(node); d2.list.splice(mode === 'before' ? i : i + 1, 0, src.node); }
    changed(); bus.emit('render');
  });
}

/* ------------------------------------------------------------ environments */
function renderEnvironments(p) {
  p.append(searchHead('environments', h('button', { class: 'icon-btn', tip: 'Create new environment', hint: 'Yangi muhit', onclick: () => newEnvironment() }, '+'), 'Search environments'));
  const body = h('div', { class: 'sp-body' });
  p.append(body);
  const w = ws(); const at = activeTab();
  body.append(h('div', { class: 'tree-row' + (at && at.kind === 'globals' ? ' active' : ''), style: { paddingLeft: '12px' }, onclick: () => openPage('globals', null),
    hint: 'Globals — har qanday muhitda ishlaydigan umumiy o\'zgaruvchilar' }, ico('env'), h('span', { class: 'name' }, 'Globals')));
  const f = filter.environments.toLowerCase();
  const list = w.environments.filter((e) => e.name.toLowerCase().includes(f));
  if (!w.environments.length) {
    body.append(h('div', { class: 'sp-empty' }, h('b', null, 'You don\'t have any environments.'),
      'An environment is a set of variables that allows you to switch the context of your requests.',
      h('div', { class: 'uz-note' }, 'Masalan "Local" muhitida baseUrl = http://127.0.0.1:8000, "Production" da esa haqiqiy server manzili.'),
      h('button', { class: 'btn secondary', onclick: () => newEnvironment() }, 'Create Environment')));
    return;
  }
  for (const env of list) {
    const active = env.id === w.activeEnv;
    const menu = () => [
      { label: active ? 'Set inactive' : 'Set active', action: () => { w.activeEnv = active ? null : env.id; changed(); bus.emit('render'); } },
      { label: 'Rename', action: () => openPage('env', env.id, { preview: false }) },
      { label: 'Duplicate', action: () => { const c = clone(env); c.id = env.id + '_c' + Date.now().toString(36); c.name += ' Copy'; w.environments.push(c); changed(); bus.emit('render'); } },
      { label: 'Export', action: async () => { const { exportEnvironment } = await import('./postman.js'); const { saveToFile } = await import('./dialogs.js'); saveToFile(safeName(env.name) + '.postman_environment.json', JSON.stringify(exportEnvironment(env), null, '\t')); } },
      '-',
      { label: 'Delete', danger: true, action: async () => {
        if (!(await confirmBox(`Delete "${env.name}"?`, `Deleting this environment will remove it permanently.`))) return;
        w.environments.splice(w.environments.indexOf(env), 1); if (w.activeEnv === env.id) w.activeEnv = null;
        detachTabs(); changed(); bus.emit('render');
      } },
    ];
    body.append(h('div', { class: 'tree-row' + (at && at.kind === 'env' && at.refId === env.id ? ' active' : ''), style: { paddingLeft: '12px' },
      onclick: (e) => { if (!e.target.closest('.acts')) openPage('env', env.id); },
      ondblclick: () => openPage('env', env.id, { preview: false }),
      oncontextmenu: (e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, menu()); } },
    ico('env'), h('span', { class: 'name' }, env.name),
    active ? h('span', { class: 'check-ico', tip: 'Active environment' }, '✓') : null,
    h('span', { class: 'acts' },
      active ? null : h('button', { class: 'icon-btn', tip: 'Set active', hint: 'Shu muhitni faol qilish', onclick: () => { w.activeEnv = env.id; changed(); bus.emit('render'); } }, '✓'),
      h('button', { class: 'icon-btn', tip: 'View more actions', onclick: (e) => menuAt(e.currentTarget, menu()) }, '•••'))));
  }
}
export function newEnvironment(name = 'New Environment') {
  const env = environment(name);
  ws().environments.push(env);
  S.ui.panel = 'environments';
  changed();
  openPage('env', env.id, { preview: false });
  return env;
}

/* ------------------------------------------------------------ history */
function renderHistory(p) {
  const w = ws();
  p.append(searchHead('history', h('button', { class: 'icon-btn', tip: 'View more actions', onclick: (e) => menuAt(e.currentTarget, [
    { label: 'Clear all', danger: true, action: async () => { if (!(await confirmBox('Clear all history?', 'All history items will be deleted permanently.', 'Clear all'))) return; w.history = []; changed(); renderSidebar(); } },
  ]) }, '•••'), 'Search history'));
  const body = h('div', { class: 'sp-body' });
  p.append(body);
  const f = filter.history.toLowerCase();
  const items = w.history.filter((it) => (it.req.method + ' ' + it.req.url).toLowerCase().includes(f));
  if (!items.length) {
    body.append(h('div', { class: 'sp-empty' }, h('b', null, 'You haven\'t sent any requests.'), 'Any request you send in this workspace will appear here.'));
    return;
  }
  const today = new Date().toDateString(); const yest = new Date(Date.now() - 864e5).toDateString();
  let last = '';
  for (const it of items) {
    const d = new Date(it.ts).toDateString();
    if (d !== last) { body.append(h('div', { class: 'hist-day' }, d === today ? 'Today' : d === yest ? 'Yesterday' : new Date(it.ts).toLocaleDateString(undefined, { month: 'long', day: 'numeric' }))); last = d; }
    body.append(h('div', { class: 'tree-row', style: { paddingLeft: '4px' }, title: `${it.req.url}\n${new Date(it.ts).toLocaleString()}  •  ${it.status || 'Error'}`,
      onclick: (e) => { if (!e.target.closest('.acts')) openNewRequest({ ...clone(it.req), name: it.req.url }, { dirty: false }); } },
    h('span', { class: 'm-badge m-' + it.req.method }, methodShort(it.req.method)),
    h('span', { class: 'name hist-url' }, it.req.url),
    h('span', { class: 'acts' },
      h('button', { class: 'icon-btn', tip: 'Save request to collection', onclick: async () => { const t = openNewRequest({ ...clone(it.req), name: it.req.url }); const { saveTab } = await import('./tabs.js'); saveTab(t); } }, '+'),
      h('button', { class: 'icon-btn', tip: 'Delete', onclick: () => { w.history.splice(w.history.indexOf(it), 1); changed(); renderSidebar(); } }, '🗑'))));
  }
}
export { ICONS };
