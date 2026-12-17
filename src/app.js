'use strict';
/* Kuryer — yengil API klient. Hech qanday kutubxonasiz, oddiy JavaScript. */

const TAURI = window.__TAURI__;
const invoke = TAURI && TAURI.core ? TAURI.core.invoke : null;

/* =========================================================== utils */
const $ = (s, r = document) => r.querySelector(s);
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-5);
const clone = (o) => JSON.parse(JSON.stringify(o));
const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function fmtSize(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(2) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}
function fmtMs(ms) { return ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(2) + ' s'; }
function b64ToBytes(b64) { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
function utf8ToB64(s) { return btoa(unescape(encodeURIComponent(s))); }
function headerGet(list, name) {
  name = name.toLowerCase();
  const f = list.find((x) => (Array.isArray(x) ? x[0] : x.key).toLowerCase() === name);
  return f ? (Array.isArray(f) ? f[1] : f.value) : undefined;
}

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const RAW_TYPES = { json: 'JSON', text: 'Text', xml: 'XML', html: 'HTML', javascript: 'JavaScript' };
const RAW_CT = { json: 'application/json', text: 'text/plain', xml: 'application/xml', html: 'text/html', javascript: 'application/javascript' };

/* =========================================================== model */
const kv = (key = '', value = '', enabled = true) => ({ key, value, enabled, desc: '' });
function newRequest(name = 'Yangi so\'rov') {
  return {
    name, method: 'GET', url: '', params: [], headers: [],
    auth: { type: 'none', token: '', username: '', password: '', apiKey: '', apiValue: '', apiIn: 'header' },
    body: { mode: 'none', rawType: 'json', raw: '', urlencoded: [], formdata: [], binary: '' },
    settings: { timeout: 60000, followRedirects: true, verifySsl: true },
  };
}
function normReq(r) {
  const d = newRequest();
  r = r || {};
  return {
    ...d, ...r,
    params: r.params || [], headers: r.headers || [],
    auth: { ...d.auth, ...(r.auth || {}) },
    body: { ...d.body, ...(r.body || {}) },
    settings: { ...d.settings, ...(r.settings || {}) },
  };
}
const reqNode = (req) => ({ type: 'request', id: uid(), req: normReq(req) });
const folderNode = (name, items = []) => ({ type: 'folder', id: uid(), name, items, open: true });

function sampleState() {
  const mk = (name, method, url, extra = {}) => reqNode({ ...newRequest(name), method, url, ...extra });
  const jsonBody = (obj) => ({ ...newRequest().body, mode: 'raw', rawType: 'json', raw: JSON.stringify(obj, null, 2) });
  const col = {
    id: uid(), name: 'Namuna: JSONPlaceholder', open: true, items: [
      mk('Barcha postlar', 'GET', '{{baseUrl}}/posts'),
      mk('Bitta post', 'GET', '{{baseUrl}}/posts/1'),
      mk('Filtrlash (params)', 'GET', '{{baseUrl}}/comments?postId=1', { params: [kv('postId', '1')] }),
      mk('Post yaratish', 'POST', '{{baseUrl}}/posts', { body: jsonBody({ title: 'Salom', body: 'Kuryer orqali yuborildi', userId: 1 }) }),
      mk('Postni yangilash', 'PUT', '{{baseUrl}}/posts/1', { body: jsonBody({ id: 1, title: 'Yangilangan', body: 'Matn', userId: 1 }) }),
      mk('Postni o\'chirish', 'DELETE', '{{baseUrl}}/posts/1'),
    ],
  };
  const envJp = { id: uid(), name: 'JSONPlaceholder', vars: [kv('baseUrl', 'https://jsonplaceholder.typicode.com')] };
  const envLocal = { id: uid(), name: 'Lokal server', vars: [kv('baseUrl', 'http://127.0.0.1:8000'), kv('token', '')] };
  return {
    v: 1, collections: [col], environments: [envJp, envLocal], globals: [],
    activeEnv: envJp.id, history: [], tabs: [], activeTab: null,
    theme: 'dark', panel: 'collections', split: 0.45, sidebarW: 280,
  };
}

const STORE_KEY = 'kuryer.state.v1';
let S;
try { S = JSON.parse(localStorage.getItem(STORE_KEY)); } catch { S = null; }
if (!S || S.v !== 1) S = sampleState();
S.tabs.forEach((t) => { t.req = normReq(t.req); t.loading = false; t.response = null; });

const persist = debounce(() => {
  const data = { ...S, tabs: S.tabs.map((t) => ({ ...t, response: null, loading: false })) };
  try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch (e) { console.warn(e); }
}, 400);

/* =========================================================== tree helpers */
function walk(items, fn, parent) {
  for (const it of items) {
    if (fn(it, items, parent) === true) return true;
    if (it.items && walk(it.items, fn, it)) return true;
  }
  return false;
}
function findNode(id) {
  for (const c of S.collections) {
    if (c.id === id) return { node: c, list: S.collections, col: c };
    let res = null;
    walk(c.items, (it, list) => { if (it.id === id) { res = { node: it, list, col: c }; return true; } });
    if (res) return res;
  }
  return null;
}
function reId(node) {
  node.id = uid();
  if (node.items) node.items.forEach(reId);
  return node;
}
function pathOf(id) {
  for (const c of S.collections) {
    const trail = [];
    const go = (items) => {
      for (const it of items) {
        if (it.id === id) return true;
        if (it.items) { trail.push(it.name); if (go(it.items)) return true; trail.pop(); }
      }
      return false;
    };
    if (go(c.items)) return [c.name, ...trail];
  }
  return null;
}

/* =========================================================== variables */
function currentVars() {
  const vars = {};
  for (const v of S.globals || []) if (v.enabled !== false && v.key) vars[v.key] = v.value;
  const env = S.environments.find((e) => e.id === S.activeEnv);
  if (env) for (const v of env.vars) if (v.enabled !== false && v.key) vars[v.key] = v.value;
  return vars;
}
function substitute(str, vars) {
  if (str == null) return '';
  return String(str).replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (m, name) => {
    if (name === '$timestamp') return String(Math.floor(Date.now() / 1000));
    if (name === '$isoTimestamp') return new Date().toISOString();
    if (name === '$randomInt') return String(Math.floor(Math.random() * 1001));
    if (name === '$guid' || name === '$randomUUID') return crypto.randomUUID ? crypto.randomUUID() : uid();
    return Object.prototype.hasOwnProperty.call(vars, name) ? vars[name] : m;
  });
}

/* =========================================================== url <-> params */
function parseQuery(url) {
  const i = url.indexOf('?');
  if (i < 0) return [];
  let q = url.slice(i + 1);
  const hash = q.indexOf('#');
  if (hash >= 0) q = q.slice(0, hash);
  if (!q) return [];
  return q.split('&').map((p) => {
    const j = p.indexOf('=');
    return j < 0 ? { key: p, value: '' } : { key: p.slice(0, j), value: p.slice(j + 1) };
  });
}
function syncParamsFromUrl(req) {
  const parsed = parseQuery(req.url);
  const old = req.params.filter((p) => p.enabled !== false);
  const disabled = req.params.filter((p) => p.enabled === false);
  req.params = parsed.map((p, i) => ({ key: p.key, value: p.value, enabled: true, desc: (old[i] && old[i].desc) || '' })).concat(disabled);
}
function syncUrlFromParams(req) {
  const qi = req.url.indexOf('?');
  const base = qi < 0 ? req.url : req.url.slice(0, qi);
  const q = req.params.filter((p) => p.enabled !== false && (p.key || p.value))
    .map((p) => (p.value !== '' ? `${p.key}=${p.value}` : p.key)).join('&');
  req.url = q ? `${base}?${q}` : base;
}

/* =========================================================== toasts, menus, modals */
function toast(msg, isErr) {
  const t = h('div', { class: 'toast' + (isErr ? ' err' : '') }, msg);
  $('#toast-root').append(t);
  setTimeout(() => t.remove(), 2600);
}
let menuEl = null;
function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }
function showMenu(x, y, items) {
  closeMenu();
  menuEl = h('div', { class: 'menu' }, items.filter(Boolean).map((it) => it === '-' ? h('hr') :
    h('div', { class: it.danger ? 'danger' : '', onclick: (e) => { e.stopPropagation(); closeMenu(); it.action(); } }, it.label)));
  document.body.append(menuEl);
  const r = menuEl.getBoundingClientRect();
  menuEl.style.left = Math.min(x, innerWidth - r.width - 6) + 'px';
  menuEl.style.top = Math.min(y, innerHeight - r.height - 6) + 'px';
}
document.addEventListener('mousedown', (e) => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); });
function menuFromButton(btn, items) {
  const r = btn.getBoundingClientRect();
  showMenu(r.left, r.bottom + 2, items);
}

function openModal({ title, body, buttons = [], wide, focus }) {
  return new Promise((resolve) => {
    const bd = h('div', { class: 'backdrop' });
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(null); }
      else if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') {
        const p = buttons.find((b) => b.primary);
        if (p) { e.preventDefault(); e.stopPropagation(); close(p.value); }
      }
    };
    const close = (v) => { bd.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const m = h('div', { class: 'modal' + (wide ? ' wide' : '') },
      h('div', { class: 'modal-head' }, title, h('button', { class: 'icon-btn', onclick: () => close(null) }, '✕')),
      h('div', { class: 'modal-body' }, body),
      buttons.length ? h('div', { class: 'modal-foot' }, buttons.map((b) =>
        h('button', { class: 'btn ' + (b.cls || (b.primary ? 'primary' : '')) + (b.left ? ' left' : ''), onclick: () => (b.onClick ? b.onClick(close) : close(b.value)) }, b.label))) : null);
    bd.append(m);
    bd.addEventListener('mousedown', (e) => { if (e.target === bd) close(null); });
    document.addEventListener('keydown', onKey, true);
    $('#overlay-root').append(bd);
    const f = focus || m.querySelector('input, textarea');
    if (f) setTimeout(() => { f.focus(); if (f.select) f.select(); }, 20);
  });
}
async function askText(title, label, value = '') {
  const inp = h('input', { type: 'text', value });
  const r = await openModal({
    title, body: [h('label', null, label), inp],
    buttons: [{ label: 'Bekor qilish', value: null }, { label: 'Saqlash', value: 'ok', primary: true }],
  });
  return r === 'ok' ? inp.value.trim() : null;
}
async function confirmBox(title, text, okLabel = 'O\'chirish', cls = 'danger') {
  const r = await openModal({
    title, body: h('div', null, text),
    buttons: [{ label: 'Bekor qilish', value: null }, { label: okLabel, value: 'ok', cls, primary: true }],
  });
  return r === 'ok';
}

/* =========================================================== native helpers */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = h('textarea', { style: { position: 'fixed', opacity: 0 } }); ta.value = text;
    document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
  }
  toast('Nusxa olindi');
}
async function saveToFile(defaultName, contents, isBase64 = false) {
  if (!invoke) {
    const blob = isBase64 ? new Blob([b64ToBytes(contents)]) : new Blob([contents], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: defaultName });
    a.click(); return true;
  }
  const path = await invoke('save_file_dialog', { defaultName });
  if (!path) return false;
  await invoke('write_file', { path, contents, isBase64 });
  toast('Saqlandi: ' + path);
  return true;
}
async function pickFilePath() {
  if (!invoke) { toast('Fayl tanlash faqat desktop ilovada ishlaydi', true); return null; }
  return invoke('pick_file', { jsonOnly: false });
}

/* =========================================================== tabs */
const activeTab = () => S.tabs.find((t) => t.id === S.activeTab) || null;
function openTab(req, ref = null, opts = {}) {
  if (ref) {
    const ex = S.tabs.find((t) => t.ref && t.ref.reqId === ref.reqId);
    if (ex) { S.activeTab = ex.id; renderAll(); return ex; }
  }
  const t = { id: uid(), req: normReq(clone(req)), ref, dirty: !!opts.dirty, sub: 'params', resSub: 'body', resView: 'pretty', response: null, loading: false };
  S.tabs.push(t);
  S.activeTab = t.id;
  renderAll();
  persist();
  setTimeout(() => { const u = $('.url-group input'); if (u && !t.req.url) u.focus(); }, 0);
  return t;
}
function newTab() { openTab(newRequest(), null, { dirty: false }); }
async function closeTab(id) {
  const t = S.tabs.find((x) => x.id === id);
  if (!t) return;
  if (t.dirty && (t.ref || t.req.url)) {
    const r = await openModal({
      title: 'Saqlanmagan o\'zgarishlar',
      body: h('div', null, `"${t.req.name}" so'rovidagi o'zgarishlar saqlanmagan. Yopishdan oldin saqlaysizmi?`),
      buttons: [
        { label: 'Saqlamasdan yopish', value: 'discard', cls: 'ghost', left: true },
        { label: 'Bekor qilish', value: null },
        { label: 'Saqlash', value: 'save', primary: true },
      ],
    });
    if (!r) return;
    if (r === 'save') { const ok = await saveTab(t); if (!ok) return; }
  }
  const idx = S.tabs.indexOf(t);
  S.tabs.splice(idx, 1);
  if (S.activeTab === id) {
    const nt = S.tabs[idx] || S.tabs[idx - 1];
    S.activeTab = nt ? nt.id : null;
  }
  renderAll();
  persist();
}
function touch(t) {
  if (!t.dirty) { t.dirty = true; renderTabs(); }
  persist();
}
async function saveTab(t) {
  if (t.ref) {
    const f = findNode(t.ref.reqId);
    if (f) {
      f.node.req = clone(t.req);
      t.dirty = false;
      renderTabs(); renderSidebar(); persist();
      toast('Saqlandi');
      return true;
    }
    t.ref = null;
  }
  // yangi so'rovni kolleksiyaga saqlash
  const nameInp = h('input', { type: 'text', value: t.req.name });
  const sel = h('select');
  const addOpts = (items, depth) => items.forEach((it) => {
    if (it.type === 'folder') { sel.append(h('option', { value: it.id }, '\u00a0\u00a0'.repeat(depth) + '📁 ' + it.name)); addOpts(it.items, depth + 1); }
  });
  S.collections.forEach((c) => { sel.append(h('option', { value: c.id }, c.name)); addOpts(c.items, 1); });
  sel.append(h('option', { value: '__new' }, '+ Yangi kolleksiya...'));
  const r = await openModal({
    title: 'So\'rovni saqlash',
    body: [h('label', null, 'So\'rov nomi'), nameInp, h('label', null, 'Qayerga saqlansin'), sel],
    buttons: [{ label: 'Bekor qilish', value: null }, { label: 'Saqlash', value: 'ok', primary: true }],
  });
  if (r !== 'ok') return false;
  let targetId = sel.value;
  if (targetId === '__new') {
    const name = await askText('Yangi kolleksiya', 'Kolleksiya nomi', 'Mening API\'larim');
    if (!name) return false;
    const c = { id: uid(), name, items: [], open: true };
    S.collections.push(c);
    targetId = c.id;
  }
  const target = findNode(targetId);
  if (!target) return false;
  t.req.name = nameInp.value.trim() || t.req.name;
  const node = reqNode(clone(t.req));
  target.node.items.push(node);
  target.node.open = true;
  t.ref = { reqId: node.id };
  t.dirty = false;
  renderAll(); persist();
  toast('Saqlandi');
  return true;
}

/* =========================================================== sidebar */
let sideFilter = '';
function renderSidebar() {
  document.querySelectorAll('.rail button').forEach((b) => b.classList.toggle('active', b.dataset.panel === S.panel));
  const sb = $('#sidebar');
  sb.style.width = S.sidebarW + 'px';
  sb.innerHTML = '';
  if (S.panel === 'collections') renderCollections(sb);
  else if (S.panel === 'environments') renderEnvironments(sb);
  else renderHistory(sb);
}

const folderSvg = () => h('span', { html: '<svg class="folder-ico" viewBox="0 0 24 24"><path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>', style: { display: 'flex' } });

function renderCollections(sb) {
  sb.append(h('div', { class: 'side-head' },
    h('span', { class: 'title' }, 'Kolleksiyalar'),
    h('button', { class: 'icon-btn', title: 'Yangi kolleksiya', onclick: newCollection }, '+'),
    h('button', { class: 'icon-btn', title: 'Import', onclick: showImport }, '⤓')));
  const search = h('input', { type: 'text', placeholder: 'Qidirish...', value: sideFilter, oninput: (e) => { sideFilter = e.target.value; drawTree(); } });
  sb.append(h('div', { class: 'side-search' }, search));
  const body = h('div', { class: 'side-body' });
  sb.append(body);
  const activeRef = activeTab() && activeTab().ref && activeTab().ref.reqId;

  function matches(node, f) {
    if (node.type === 'request') return (node.req.name + ' ' + node.req.url).toLowerCase().includes(f);
    return (node.items || []).some((c) => matches(c, f));
  }
  function drawTree() {
    body.innerHTML = '';
    const f = sideFilter.trim().toLowerCase();
    if (!S.collections.length) {
      body.append(h('div', { class: 'empty-note' }, 'Kolleksiya yo\'q.', h('br'), h('br'),
        h('button', { class: 'btn sm', onclick: newCollection }, '+ Kolleksiya yaratish')));
      return;
    }
    const draw = (node, depth, isCol) => {
      if (f && !isCol && !matches(node, f)) return;
      const pad = { paddingLeft: 8 + depth * 14 + 'px' };
      if (node.type === 'request') {
        const r = node.req;
        const row = h('div', { class: 'tree-row' + (activeRef === node.id ? ' active' : ''), style: pad, title: r.url,
          onclick: () => openTab(r, { reqId: node.id }),
          oncontextmenu: (e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, requestMenu(node)); } },
        h('span', { class: 'caret' }), h('span', { class: 'm-badge m-' + r.method }, r.method === 'DELETE' ? 'DEL' : r.method === 'OPTIONS' ? 'OPT' : r.method),
        h('span', { class: 'name' }, r.name),
        h('button', { class: 'icon-btn more', onclick: (e) => { e.stopPropagation(); menuFromButton(e.currentTarget, requestMenu(node)); } }, '⋯'));
        body.append(row);
        return;
      }
      if (isCol && f && !matches(node, f)) return;
      const open = node.open || !!f;
      const row = h('div', { class: 'tree-row', style: pad,
        onclick: () => { node.open = !node.open; persist(); drawTree(); },
        oncontextmenu: (e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, folderMenu(node, isCol)); } },
      h('span', { class: 'caret' + (open ? ' open' : '') }, '▶'),
      isCol ? null : folderSvg(),
      h('span', { class: 'name', style: isCol ? { fontWeight: 600 } : null }, node.name),
      h('button', { class: 'icon-btn more', onclick: (e) => { e.stopPropagation(); menuFromButton(e.currentTarget, folderMenu(node, isCol)); } }, '⋯'));
      body.append(row);
      if (open) {
        if (!node.items.length) body.append(h('div', { class: 'muted', style: { paddingLeft: 30 + depth * 14 + 'px', fontSize: '12px', padding: '4px 0 6px ' + (30 + depth * 14) + 'px' } },
          'Bo\'sh. ', h('a', { href: '#', style: { color: 'var(--accent)' }, onclick: (e) => { e.preventDefault(); addRequestTo(node); } }, 'So\'rov qo\'shish')));
        node.items.forEach((c) => draw(c, depth + 1, false));
      }
    };
    S.collections.forEach((c) => draw(c, 0, true));
  }
  drawTree();
}
function requestMenu(node) {
  return [
    { label: 'Yangi tabda ochish', action: () => openTab(node.req, { reqId: node.id }) },
    { label: 'Nomini o\'zgartirish', action: async () => {
      const n = await askText('Nomini o\'zgartirish', 'So\'rov nomi', node.req.name);
      if (!n) return;
      node.req.name = n;
      S.tabs.forEach((t) => { if (t.ref && t.ref.reqId === node.id) t.req.name = n; });
      renderAll(); persist();
    } },
    { label: 'Nusxa (duplicate)', action: () => {
      const f = findNode(node.id); const c = reId(clone(node)); c.req.name += ' (nusxa)';
      f.list.splice(f.list.indexOf(node) + 1, 0, c); renderSidebar(); persist();
    } },
    { label: 'cURL nusxasini olish', action: () => copyText(genCode('curl', buildPayload(node.req))) },
    '-',
    { label: 'O\'chirish', danger: true, action: async () => {
      if (!await confirmBox('O\'chirish', `"${node.req.name}" so'rovi o'chirilsinmi?`)) return;
      const f = findNode(node.id); f.list.splice(f.list.indexOf(node), 1); detachTabs(); renderAll(); persist();
    } },
  ];
}
function folderMenu(node, isCol) {
  return [
    { label: 'So\'rov qo\'shish', action: () => addRequestTo(node) },
    { label: 'Papka qo\'shish', action: async () => {
      const n = await askText('Yangi papka', 'Papka nomi', 'Yangi papka'); if (!n) return;
      node.items.push(folderNode(n)); node.open = true; renderSidebar(); persist();
    } },
    '-',
    { label: 'Nomini o\'zgartirish', action: async () => {
      const n = await askText('Nomini o\'zgartirish', 'Nomi', node.name); if (!n) return;
      node.name = n; renderAll(); persist();
    } },
    { label: 'Nusxa (duplicate)', action: () => {
      const f = findNode(node.id); const c = reId(clone(node)); c.name += ' (nusxa)';
      f.list.splice(f.list.indexOf(node) + 1, 0, c); renderSidebar(); persist();
    } },
    isCol ? { label: 'Eksport (Postman v2.1)', action: () => exportCollection(node) } : null,
    '-',
    { label: 'O\'chirish', danger: true, action: async () => {
      if (!await confirmBox('O\'chirish', `"${node.name}" va ichidagi barcha so'rovlar o'chirilsinmi?`)) return;
      const f = findNode(node.id); f.list.splice(f.list.indexOf(node), 1); detachTabs(); renderAll(); persist();
    } },
  ];
}
function detachTabs() {
  S.tabs.forEach((t) => { if (t.ref && !findNode(t.ref.reqId)) { t.ref = null; t.dirty = true; } });
}
async function newCollection() {
  const n = await askText('Yangi kolleksiya', 'Kolleksiya nomi', 'Yangi kolleksiya');
  if (!n) return;
  S.collections.push({ id: uid(), name: n, items: [], open: true });
  S.panel = 'collections';
  renderSidebar(); persist();
}
function addRequestTo(parent) {
  const node = reqNode(newRequest());
  parent.items.push(node);
  parent.open = true;
  openTab(node.req, { reqId: node.id });
}

function renderEnvironments(sb) {
  sb.append(h('div', { class: 'side-head' },
    h('span', { class: 'title' }, 'Muhitlar (Environments)'),
    h('button', { class: 'icon-btn', title: 'Yangi muhit', onclick: async () => {
      const n = await askText('Yangi muhit', 'Muhit nomi', 'Yangi muhit'); if (!n) return;
      const env = { id: uid(), name: n, vars: [] }; S.environments.push(env); renderAll(); persist(); editEnv(env);
    } }, '+'),
    h('button', { class: 'icon-btn', title: 'Import', onclick: showImport }, '⤓')));
  const body = h('div', { class: 'side-body' });
  sb.append(body);
  body.append(h('div', { class: 'tree-row', style: { paddingLeft: '12px' }, onclick: () => editEnv(null) },
    h('span', { html: '🌐' }), h('span', { class: 'name' }, 'Globals'), h('span', { class: 'muted', style: { fontSize: '11px' } }, (S.globals || []).length + ' ta')));
  body.append(h('div', { class: 'hist-day' }, 'Muhitlar'));
  if (!S.environments.length) body.append(h('div', { class: 'empty-note' }, 'Muhit yo\'q'));
  for (const env of S.environments) {
    const active = env.id === S.activeEnv;
    const menu = () => [
      { label: active ? 'Faolsizlantirish' : 'Faol qilish', action: () => { S.activeEnv = active ? null : env.id; renderAll(); persist(); } },
      { label: 'Tahrirlash', action: () => editEnv(env) },
      { label: 'Nusxa (duplicate)', action: () => { const c = clone(env); c.id = uid(); c.name += ' (nusxa)'; S.environments.push(c); renderAll(); persist(); } },
      { label: 'Eksport (Postman)', action: () => exportEnv(env) },
      '-',
      { label: 'O\'chirish', danger: true, action: async () => {
        if (!await confirmBox('O\'chirish', `"${env.name}" muhiti o'chirilsinmi?`)) return;
        S.environments.splice(S.environments.indexOf(env), 1);
        if (S.activeEnv === env.id) S.activeEnv = null;
        renderAll(); persist();
      } },
    ];
    body.append(h('div', { class: 'tree-row' + (active ? ' active' : ''), style: { paddingLeft: '12px' }, onclick: () => editEnv(env),
      oncontextmenu: (e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, menu()); } },
    h('span', { style: { color: active ? 'var(--ok)' : 'var(--muted)' } }, active ? '●' : '○'),
    h('span', { class: 'name' }, env.name),
    h('span', { class: 'muted', style: { fontSize: '11px' } }, env.vars.length + ' ta'),
    h('button', { class: 'icon-btn more', onclick: (e) => { e.stopPropagation(); menuFromButton(e.currentTarget, menu()); } }, '⋯')));
  }
  body.append(h('div', { class: 'empty-note', style: { textAlign: 'left', fontSize: '12px' } },
    'O\'zgaruvchidan foydalanish: URL, header yoki body ichida ', h('b', { class: 'var' }, '{{baseUrl}}'), ' kabi yozing.'));
}
async function editEnv(env) {
  const isGlobal = !env;
  const vars = isGlobal ? (S.globals = S.globals || []) : env.vars;
  const nameInp = isGlobal ? null : h('input', { type: 'text', value: env.name, oninput: (e) => { env.name = e.target.value; persist(); renderEnvSelect(); } });
  const table = kvTable(vars, { onChange: persist, keyLabel: 'O\'zgaruvchi', valLabel: 'Qiymat', desc: false });
  const activeChk = isGlobal ? null : h('label', { class: 'switch-row', style: { color: 'var(--text)' } },
    h('input', { type: 'checkbox', checked: S.activeEnv === env.id, onchange: (e) => { S.activeEnv = e.target.checked ? env.id : null; persist(); } }),
    'Shu muhitni faol qilish');
  await openModal({
    title: isGlobal ? 'Globals (har doim ishlaydi)' : 'Muhitni tahrirlash',
    wide: true,
    body: [nameInp ? h('label', null, 'Nomi') : null, nameInp, activeChk, h('div', { style: { overflow: 'auto' } }, table)],
    buttons: [{ label: 'Tayyor', value: 'ok', primary: true }],
  });
  renderAll(); persist();
}

function renderHistory(sb) {
  sb.append(h('div', { class: 'side-head' },
    h('span', { class: 'title' }, 'Tarix'),
    S.history.length ? h('button', { class: 'btn ghost sm', onclick: async () => {
      if (!await confirmBox('Tarixni tozalash', 'Barcha tarix o\'chirilsinmi?', 'Tozalash')) return;
      S.history = []; renderSidebar(); persist();
    } }, 'Tozalash') : null));
  const body = h('div', { class: 'side-body' });
  sb.append(body);
  if (!S.history.length) { body.append(h('div', { class: 'empty-note' }, 'Yuborilgan so\'rovlar shu yerda ko\'rinadi.')); return; }
  let lastDay = '';
  for (const it of S.history) {
    const d = new Date(it.ts);
    const day = d.toLocaleDateString();
    if (day !== lastDay) { body.append(h('div', { class: 'hist-day' }, day === new Date().toLocaleDateString() ? 'Bugun' : day)); lastDay = day; }
    body.append(h('div', { class: 'tree-row hist-row', title: it.req.url, onclick: () => openTab({ ...it.req, name: it.req.name || it.req.url }, null) },
      h('span', { class: 'm-badge m-' + it.req.method }, it.req.method === 'DELETE' ? 'DEL' : it.req.method === 'OPTIONS' ? 'OPT' : it.req.method),
      h('span', { class: 'name' }, it.req.url),
      h('span', { class: 'status-dot st-' + String(it.status || 5)[0] }, it.status || 'ERR')));
  }
}

/* =========================================================== tabs bar */
function renderTabs() {
  const el = $('#tabs');
  el.innerHTML = '';
  for (const t of S.tabs) {
    const closeBtn = h('button', { class: 'icon-btn close' + (t.dirty ? ' hidden' : ''), title: 'Yopish (Ctrl+W)', onclick: (e) => { e.stopPropagation(); closeTab(t.id); } }, '×');
    el.append(h('div', {
      class: 'tab' + (t.id === S.activeTab ? ' active' : ''), title: t.req.url || t.req.name,
      onclick: () => { S.activeTab = t.id; renderAll(); persist(); },
      onauxclick: (e) => { if (e.button === 1) closeTab(t.id); },
      oncontextmenu: (e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, [
        { label: 'Nusxa (duplicate)', action: () => openTab({ ...clone(t.req), name: t.req.name + ' (nusxa)' }, null, { dirty: true }) },
        { label: 'Yopish', action: () => closeTab(t.id) },
        { label: 'Boshqalarini yopish', action: async () => { for (const o of S.tabs.filter((x) => x.id !== t.id)) await closeTab(o.id); } },
      ]); },
    },
    h('span', { class: 'm-badge m-' + t.req.method }, t.req.method),
    h('span', { class: 'name' }, t.req.name),
    t.dirty ? h('span', { class: 'dirty has-close' }) : null,
    closeBtn));
  }
  el.append(h('button', { class: 'tab-add', title: 'Yangi so\'rov (Ctrl+T)', onclick: newTab }, '+'));
  const act = el.querySelector('.tab.active');
  if (act) act.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/* =========================================================== key-value table */
function kvTable(rows, opts = {}) {
  const withDesc = opts.desc !== false;
  const isForm = !!opts.form;
  const changed = () => opts.onChange && opts.onChange();
  const tb = h('tbody');
  const tbl = h('table', { class: 'kv' },
    h('thead', null, h('tr', null,
      h('th', { class: 'chk' }), h('th', null, opts.keyLabel || 'Key'), h('th', null, opts.valLabel || 'Value'),
      withDesc ? h('th', null, 'Description') : null, h('th', { class: 'act' }))),
    tb);
  const blank = () => (isForm ? { key: '', value: '', enabled: true, desc: '', type: 'text' } : { key: '', value: '', enabled: true, desc: '' });

  function rowEl(row, ghost) {
    const tr = h('tr', { class: ghost ? 'ghost' : row.enabled === false ? 'off' : '' });
    const chk = h('input', { type: 'checkbox', checked: !ghost && row.enabled !== false, disabled: ghost,
      onchange: () => { row.enabled = chk.checked; tr.className = row.enabled ? '' : 'off'; changed(); } });
    const promote = () => {
      if (!ghost) return;
      ghost = false; rows.push(row); tr.className = ''; chk.disabled = false; chk.checked = true; delBtn.style.display = '';
      tb.append(rowEl(blank(), true));
    };
    const inp = (field, ph) => h('input', { type: 'text', value: row[field] || '', placeholder: ph, spellcheck: 'false',
      oninput: (e) => { promote(); row[field] = e.target.value; changed(); } });
    const valCell = h('td');
    const drawVal = () => {
      valCell.innerHTML = '';
      if (isForm && row.type === 'file') {
        const fname = row.value ? row.value.split(/[\\/]/).pop() : 'Fayl tanlanmagan';
        valCell.append(h('div', { class: 'file-cell' },
          h('button', { class: 'btn sm', onclick: async () => {
            const p = await pickFilePath(); if (!p) return; promote(); row.value = p; drawVal(); changed();
          } }, 'Fayl tanlash'),
          h('span', { class: 'fname', title: row.value }, fname)));
      } else valCell.append(inp('value', 'Value'));
    };
    drawVal();
    const keyCell = h('td', null, isForm ? h('div', { style: { display: 'flex', alignItems: 'center' } }, inp('key', 'Key'),
      h('select', { class: 'kind', onchange: (e) => { promote(); row.type = e.target.value; row.value = ''; drawVal(); changed(); } },
        h('option', { value: 'text', selected: row.type !== 'file' }, 'Text'), h('option', { value: 'file', selected: row.type === 'file' }, 'File'))) : inp('key', 'Key'));
    const delBtn = h('button', { class: 'icon-btn del', title: 'O\'chirish', style: ghost ? { display: 'none' } : null, onclick: () => {
      const i = rows.indexOf(row); if (i >= 0) rows.splice(i, 1); tr.remove(); changed();
    } }, '✕');
    tr.append(h('td', { class: 'chk' }, chk), keyCell, valCell, withDesc ? h('td', null, inp('desc', 'Description')) : null, h('td', { class: 'act' }, delBtn));
    return tr;
  }
  rows.forEach((r) => tb.append(rowEl(r, false)));
  tb.append(rowEl(blank(), true));
  return tbl;
}

/* =========================================================== editor */
const ui = {};
function renderEditor() {
  const ed = $('#editor');
  ed.innerHTML = '';
  const t = activeTab();
  if (!t) {
    ed.append(h('div', { class: 'welcome' },
      h('span', { html: '<svg viewBox="0 0 512 512" width="72" height="72"><rect x="16" y="16" width="480" height="480" rx="110" fill="#f0622c" opacity=".9"/><path d="M112 262 L388 140 L318 392 L252 300 Z" fill="#fff"/><path d="M252 300 L388 140 L230 282 Z" fill="#ffd9c4"/></svg>' }),
      h('h2', null, 'Kuryer — yengil API klient'),
      h('div', null, 'So\'rov yaratish uchun pastdagi tugmani bosing yoki chapdagi kolleksiyadan tanlang.'),
      h('div', { style: { display: 'flex', gap: '8px' } },
        h('button', { class: 'btn primary', onclick: newTab }, '+ Yangi so\'rov'),
        h('button', { class: 'btn', onclick: showImport }, 'Import (Postman / cURL)')),
      h('div', { class: 'hint', style: { marginTop: '10px', fontSize: '12px' } },
        h('kbd', null, 'Ctrl+Enter'), ' yuborish   ', h('kbd', null, 'Ctrl+S'), ' saqlash   ', h('kbd', null, 'Ctrl+T'), ' yangi tab   ', h('kbd', null, 'Ctrl+W'), ' yopish')));
    return;
  }
  const r = t.req;

  // breadcrumb + name
  const crumbPath = t.ref ? pathOf(t.ref.reqId) : null;
  const nameEl = h('span', { class: 'req-name', title: 'Nomini o\'zgartirish uchun bosing' }, r.name);
  nameEl.onclick = () => {
    const inp = h('input', { type: 'text', value: r.name });
    const done = () => {
      const v = inp.value.trim();
      if (v && v !== r.name) {
        r.name = v;
        if (t.ref) { const f = findNode(t.ref.reqId); if (f) f.node.req.name = v; renderSidebar(); }
        touch(t); renderTabs();
      }
      renderEditor();
    };
    inp.onblur = done;
    inp.onkeydown = (e) => { if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = r.name; inp.blur(); } };
    nameEl.replaceWith(inp); inp.focus(); inp.select();
  };
  ed.append(h('div', { class: 'crumb' },
    crumbPath ? crumbPath.map((p) => [h('span', null, p), h('span', null, '/')]) : h('span', null, 'Saqlanmagan /'),
    nameEl));

  // request bar
  const methodSel = h('select', { class: 'm-' + r.method, onchange: (e) => {
    r.method = e.target.value; methodSel.className = 'm-' + r.method; touch(t); renderTabs();
  } }, METHODS.map((m) => h('option', { value: m, class: 'm-' + m, selected: m === r.method }, m)));
  const urlInp = h('input', { type: 'text', value: r.url, placeholder: 'URL kiriting yoki cURL buyrug\'ini joylang', spellcheck: 'false',
    oninput: (e) => { r.url = e.target.value; syncParamsFromUrl(r); touch(t); if (t.sub === 'params') renderSubBody(); renderSubHead(); },
    onpaste: (e) => {
      const txt = (e.clipboardData || window.clipboardData).getData('text');
      if (/^\s*curl\s/i.test(txt)) {
        e.preventDefault();
        const parsed = parseCurl(txt);
        if (!parsed) { toast('cURL buyrug\'ini tushunib bo\'lmadi', true); return; }
        t.req = normReq({ ...parsed, name: r.name });
        touch(t); renderAll(); toast('cURL import qilindi');
      }
    } });
  ui.urlInp = urlInp;
  const sendBtn = h('button', { class: 'btn primary', onclick: () => (t.loading ? cancelSend(t) : send(t)) }, t.loading ? 'Bekor qilish' : 'Yuborish');
  ui.sendBtn = sendBtn;
  ed.append(h('div', { class: 'reqbar' },
    h('div', { class: 'url-group' }, methodSel, urlInp),
    sendBtn,
    h('button', { class: 'btn', title: 'Saqlash (Ctrl+S)', onclick: () => saveTab(t) }, 'Saqlash'),
    h('button', { class: 'btn', title: 'Kod (cURL, JS, Python)', onclick: () => showCode(t) }, '</>')));

  // split panes
  const reqPane = h('div', { class: 'req-pane' });
  const resPane = h('div', { class: 'res-pane' });
  const splitter = h('div', { class: 'splitter' });
  const split = h('div', { class: 'split' }, reqPane, splitter, resPane);
  ed.append(split);
  reqPane.style.flex = `0 0 ${Math.round(S.split * 100)}%`;
  splitter.onmousedown = (e) => {
    e.preventDefault(); splitter.classList.add('drag');
    const rect = split.getBoundingClientRect();
    const move = (ev) => {
      S.split = Math.min(0.85, Math.max(0.12, (ev.clientY - rect.top) / rect.height));
      reqPane.style.flex = `0 0 ${Math.round(S.split * 100)}%`;
    };
    const up = () => { splitter.classList.remove('drag'); removeEventListener('mousemove', move); removeEventListener('mouseup', up); persist(); };
    addEventListener('mousemove', move); addEventListener('mouseup', up);
  };

  ui.subHead = h('div', { class: 'subtabs' });
  ui.subBody = h('div', { class: 'subtab-body' });
  reqPane.append(ui.subHead, ui.subBody);
  ui.resPane = resPane;
  renderSubHead();
  renderSubBody();
  renderResponse();
}

function renderSubHead() {
  const t = activeTab(); if (!t || !ui.subHead) return;
  const r = t.req;
  const cnt = (n) => (n ? h('span', { class: 'cnt' }, '(' + n + ')') : null);
  const nParams = r.params.filter((p) => p.enabled !== false && p.key).length;
  const nHeaders = r.headers.filter((p) => p.enabled !== false && p.key).length;
  const items = [
    ['params', 'Params', cnt(nParams)],
    ['auth', 'Authorization', r.auth.type !== 'none' ? h('span', { class: 'dot' }) : null],
    ['headers', 'Headers', cnt(nHeaders)],
    ['body', 'Body', r.body.mode !== 'none' ? h('span', { class: 'dot' }) : null],
    ['settings', 'Settings', null],
  ];
  ui.subHead.innerHTML = '';
  for (const [id, label, extra] of items) {
    ui.subHead.append(h('div', { class: 'subtab' + (t.sub === id ? ' active' : ''), onclick: () => { t.sub = id; renderSubHead(); renderSubBody(); persist(); } }, label, extra));
  }
}

function renderSubBody() {
  const t = activeTab(); if (!t || !ui.subBody) return;
  const r = t.req;
  const box = ui.subBody;
  box.innerHTML = '';
  const changed = () => { touch(t); renderSubHead(); };

  if (t.sub === 'params') {
    box.append(h('div', { class: 'section-label' }, 'Query Params'));
    box.append(kvTable(r.params, { onChange: () => { syncUrlFromParams(r); ui.urlInp.value = r.url; changed(); } }));
  } else if (t.sub === 'headers') {
    box.append(h('div', { class: 'section-label' }, 'Headers',
      h('span', { class: 'muted', style: { marginLeft: '8px' } }, '— Content-Type body turiga qarab avtomatik qo\'shiladi')));
    box.append(kvTable(r.headers, { onChange: changed }));
  } else if (t.sub === 'auth') {
    const a = r.auth;
    const right = h('div', { class: 'auth-right' });
    const field = (label, key, type = 'text', ph = '') => [
      h('div', { class: 'lbl' }, label),
      h('input', { type, value: a[key], placeholder: ph, spellcheck: 'false', oninput: (e) => { a[key] = e.target.value; touch(t); } })];
    const drawRight = () => {
      right.innerHTML = '';
      if (a.type === 'none') right.append(h('div', { class: 'muted' }, 'Bu so\'rov avtorizatsiyasiz yuboriladi.'));
      else if (a.type === 'bearer') right.append(h('div', { class: 'form-grid' }, field('Token', 'token', 'text', '{{token}} yoki tokenni joylang')));
      else if (a.type === 'basic') right.append(h('div', { class: 'form-grid' }, field('Username', 'username'), field('Password', 'password', 'password')));
      else if (a.type === 'apikey') right.append(h('div', { class: 'form-grid' }, field('Key', 'apiKey', 'text', 'X-API-Key'), field('Value', 'apiValue'),
        h('div', { class: 'lbl' }, 'Qayerga qo\'shilsin'),
        h('select', { onchange: (e) => { a.apiIn = e.target.value; touch(t); } },
          h('option', { value: 'header', selected: a.apiIn === 'header' }, 'Header'),
          h('option', { value: 'query', selected: a.apiIn === 'query' }, 'Query Params'))));
    };
    drawRight();
    box.append(h('div', { class: 'auth-wrap' },
      h('div', { class: 'auth-left' }, 'Auth turi',
        h('select', { onchange: (e) => { a.type = e.target.value; drawRight(); changed(); } },
          [['none', 'No Auth'], ['bearer', 'Bearer Token'], ['basic', 'Basic Auth'], ['apikey', 'API Key']].map(([v, l]) => h('option', { value: v, selected: a.type === v }, l))),
        'Avtorizatsiya headeri so\'rov yuborilganda avtomatik yaratiladi.'),
      right));
  } else if (t.sub === 'body') {
    const b = r.body;
    const modes = [['none', 'none'], ['formdata', 'form-data'], ['urlencoded', 'x-www-form-urlencoded'], ['raw', 'raw'], ['binary', 'binary']];
    const content = h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } });
    const rawSel = h('select', { class: 'rt', onchange: (e) => { b.rawType = e.target.value; touch(t); } },
      Object.entries(RAW_TYPES).map(([v, l]) => h('option', { value: v, selected: b.rawType === v }, l)));
    const beautify = h('button', { class: 'btn ghost sm', onclick: () => {
      try { b.raw = JSON.stringify(JSON.parse(b.raw), null, 2); touch(t); renderSubBody(); }
      catch (e) { toast('JSON xato: ' + e.message, true); }
    } }, 'Beautify');
    const drawContent = () => {
      content.innerHTML = '';
      rawSel.style.display = b.mode === 'raw' ? '' : 'none';
      beautify.style.display = b.mode === 'raw' && b.rawType === 'json' ? '' : 'none';
      if (b.mode === 'none') content.append(h('div', { class: 'muted', style: { padding: '20px 0', textAlign: 'center' } }, 'Bu so\'rovda body yo\'q'));
      else if (b.mode === 'raw') {
        const ta = h('textarea', { class: 'code', spellcheck: 'false', placeholder: b.rawType === 'json' ? '{\n  "kalit": "qiymat"\n}' : '' });
        ta.value = b.raw;
        ta.oninput = () => { b.raw = ta.value; touch(t); };
        ta.onkeydown = (e) => {
          if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '  '); }
          else if (e.key === 'Enter' && !e.ctrlKey) {
            const s = ta.selectionStart; const line = ta.value.slice(0, s).split('\n').pop();
            let ind = (line.match(/^\s*/) || [''])[0];
            if (/[{[]\s*$/.test(line)) ind += '  ';
            e.preventDefault(); document.execCommand('insertText', false, '\n' + ind);
          }
        };
        content.append(ta);
      } else if (b.mode === 'urlencoded') content.append(kvTable(b.urlencoded, { onChange: changed }));
      else if (b.mode === 'formdata') content.append(kvTable(b.formdata, { onChange: changed, form: true }));
      else if (b.mode === 'binary') {
        content.append(h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center' } },
          h('button', { class: 'btn', onclick: async () => { const p = await pickFilePath(); if (p) { b.binary = p; touch(t); drawContent(); } } }, 'Fayl tanlash'),
          h('span', { class: 'muted' }, b.binary || 'Fayl tanlanmagan')));
      }
    };
    box.append(h('div', { class: 'body-modes' },
      modes.map(([v, l]) => h('label', null, h('input', { type: 'radio', name: 'bm', checked: b.mode === v, onchange: () => { b.mode = v; drawContent(); changed(); } }), l)),
      rawSel, h('span', { class: 'spacer' }), beautify));
    box.append(content);
    drawContent();
  } else if (t.sub === 'settings') {
    const s = r.settings;
    const chk = (key, label, desc) => [h('div', { class: 'lbl' }, h('b', null, label), desc),
      h('div', null, h('input', { type: 'checkbox', checked: s[key], onchange: (e) => { s[key] = e.target.checked; touch(t); } }))];
    box.append(h('div', { class: 'form-grid' },
      chk('followRedirects', 'Redirectlarga ergashish', '3xx javoblarda avtomatik yangi manzilga o\'tish'),
      chk('verifySsl', 'SSL sertifikatini tekshirish', 'Lokal self-signed sertifikatlar uchun o\'chiring'),
      h('div', { class: 'lbl' }, h('b', null, 'Timeout (ms)'), '0 — cheklovsiz'),
      h('div', null, h('input', { type: 'number', min: 0, value: s.timeout, style: { width: '140px' }, oninput: (e) => { s.timeout = Math.max(0, parseInt(e.target.value, 10) || 0); touch(t); } })),
      h('div', { class: 'lbl' }, h('b', null, 'Cookie\'lar'), 'Server o\'rnatgan cookie\'lar ilova yopilguncha saqlanadi'),
      h('div', null, h('button', { class: 'btn sm', onclick: async () => { if (invoke) await invoke('clear_cookies'); toast('Cookie\'lar tozalandi'); } }, 'Cookie\'larni tozalash'))));
  }
}

/* =========================================================== sending */
function buildPayload(r, vars = currentVars()) {
  const sub = (s) => substitute(s, vars);
  let url = sub((r.url || '').trim());
  if (url && !/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = 'http://' + url;
  const headers = r.headers.filter((x) => x.enabled !== false && x.key.trim()).map((x) => ({ key: sub(x.key), value: sub(x.value) }));
  const hasHeader = (n) => headers.some((x) => x.key.toLowerCase() === n.toLowerCase());
  const a = r.auth;
  if (a.type === 'bearer' && !hasHeader('authorization')) headers.push({ key: 'Authorization', value: 'Bearer ' + sub(a.token) });
  else if (a.type === 'basic' && !hasHeader('authorization')) headers.push({ key: 'Authorization', value: 'Basic ' + utf8ToB64(sub(a.username) + ':' + sub(a.password)) });
  else if (a.type === 'apikey' && a.apiKey) {
    if (a.apiIn === 'query') url += (url.includes('?') ? '&' : '?') + encodeURIComponent(sub(a.apiKey)) + '=' + encodeURIComponent(sub(a.apiValue));
    else headers.push({ key: sub(a.apiKey), value: sub(a.apiValue) });
  }
  const b = r.body;
  let body = { mode: 'none' };
  if (b.mode === 'raw') {
    body = { mode: 'raw', content: sub(b.raw) };
    if (!hasHeader('content-type')) headers.push({ key: 'Content-Type', value: RAW_CT[b.rawType] || 'text/plain' });
  } else if (b.mode === 'urlencoded') {
    body = { mode: 'urlencoded', fields: b.urlencoded.filter((x) => x.enabled !== false && x.key).map((x) => ({ key: sub(x.key), value: sub(x.value) })) };
  } else if (b.mode === 'formdata') {
    body = { mode: 'formdata', fields: b.formdata.filter((x) => x.enabled !== false && x.key).map((x) => ({ key: sub(x.key), value: x.type === 'file' ? x.value : sub(x.value), type: x.type || 'text' })) };
  } else if (b.mode === 'binary' && b.binary) {
    body = { mode: 'binary', path: b.binary };
  }
  return {
    method: r.method, url, headers, body,
    timeoutMs: r.settings.timeout || 0, followRedirects: !!r.settings.followRedirects, verifySsl: !!r.settings.verifySsl,
  };
}

async function httpSend(p) {
  if (invoke) return invoke('send_request', { req: p });
  // Brauzerda sinash uchun zaxira (CORS cheklovlari bilan)
  const t0 = performance.now();
  const init = { method: p.method, headers: {} };
  p.headers.forEach((x) => { init.headers[x.key] = x.value; });
  if (p.body.mode === 'raw') init.body = p.body.content;
  else if (p.body.mode === 'urlencoded') init.body = new URLSearchParams(p.body.fields.map((f) => [f.key, f.value]));
  else if (p.body.mode === 'formdata') { const fd = new FormData(); p.body.fields.forEach((f) => fd.append(f.key, f.value)); init.body = fd; }
  const res = await fetch(p.url, init);
  const text = await res.text();
  return {
    status: res.status, statusText: res.statusText, headers: [...res.headers], body: text, isBase64: false,
    contentType: res.headers.get('content-type') || '', size: new Blob([text]).size, headersSize: 0,
    timeMs: Math.round(performance.now() - t0), finalUrl: res.url, httpVersion: '',
  };
}

async function send(t) {
  const r = t.req;
  if (!r.url.trim()) { toast('Avval URL kiriting', true); ui.urlInp && ui.urlInp.focus(); return; }
  const payload = buildPayload(r);
  const unresolved = (payload.url.match(/\{\{[^}]+\}\}/g) || []);
  const token = uid();
  t.loading = token;
  t.response = null;
  if (t.id === S.activeTab) { ui.sendBtn.textContent = 'Bekor qilish'; renderResponse(); }
  let resp;
  try {
    resp = await httpSend(payload);
  } catch (e) {
    resp = { error: typeof e === 'string' ? e : (e && e.message) || String(e), unresolved };
  }
  if (t.loading !== token) return; // bekor qilingan
  t.loading = false;
  t.response = resp;
  t.resView = t.resView || 'pretty';
  S.history.unshift({ id: uid(), ts: Date.now(), status: resp.error ? 0 : resp.status, req: clone(r) });
  if (S.history.length > 150) S.history.length = 150;
  persist();
  if (S.panel === 'history') renderSidebar();
  if (t.id === S.activeTab) { ui.sendBtn.textContent = 'Yuborish'; renderResponse(); }
}
function cancelSend(t) {
  t.loading = false;
  t.response = { error: 'So\'rov bekor qilindi', cancelled: true };
  if (t.id === S.activeTab) { ui.sendBtn.textContent = 'Yuborish'; renderResponse(); }
}

/* =========================================================== response */
function highlightJson(text) {
  return escHtml(text).replace(/("(?:\\.|[^"\\])*"(\s*:)?|\b(?:true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g, (m) => {
    let cls = 'num';
    if (m[0] === '"') cls = /:\s*$/.test(m) ? 'key' : 'str';
    else if (m === 'true' || m === 'false') cls = 'bool';
    else if (m === 'null') cls = 'null';
    return `<span class="j-${cls}">${m}</span>`;
  });
}
function errorHint(msg) {
  const m = msg.toLowerCase();
  if (m.includes('10061') || m.includes('connection refused') || m.includes('actively refused')) return 'Server ishlamayapti yoki port noto\'g\'ri. Server yoqilganini va manzilni tekshiring.';
  if (m.includes('dns') || m.includes('11001') || m.includes('no such host') || m.includes('failed to lookup')) return 'Manzil (domen) topilmadi. URL\'ni yoki internet aloqasini tekshiring.';
  if (m.includes('timed out') || m.includes('timeout')) return 'Server javob bermadi — vaqt tugadi. Settings\'da timeout\'ni oshirib ko\'ring.';
  if (m.includes('certificate') || m.includes('ssl') || m.includes('tls')) return 'SSL sertifikat xatosi. Lokal server bo\'lsa, Settings → "SSL sertifikatini tekshirish"ni o\'chiring.';
  if (m.includes('relative url') || m.includes('invalid url') || m.includes('builder error')) return 'URL noto\'g\'ri yozilgan. Masalan: http://127.0.0.1:8000/api/';
  if (m.includes('failed to fetch')) return 'Brauzer rejimida CORS cheklovi bo\'lishi mumkin. Desktop ilovada bunday cheklov yo\'q.';
  return '';
}

function renderResponse() {
  const t = activeTab(); const pane = ui.resPane; if (!t || !pane) return;
  pane.innerHTML = '';
  if (t.loading) {
    pane.append(h('div', { class: 'res-empty' }, h('div', { class: 'spinner' }), 'So\'rov yuborilmoqda...',
      h('button', { class: 'btn sm', onclick: () => cancelSend(t) }, 'Bekor qilish')));
    return;
  }
  const res = t.response;
  if (!res) {
    pane.append(h('div', { class: 'res-head' }, h('div', { class: 'subtab active' }, 'Response')));
    pane.append(h('div', { class: 'res-empty' },
      h('span', { html: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="1.2" d="M4 12 20 5l-4 15-4.5-6.5zM11.5 13.5 20 5"/></svg>' }),
      'URL kiriting va javob olish uchun "Yuborish" tugmasini bosing'));
    return;
  }
  if (res.error) {
    const hint = res.cancelled ? '' : errorHint(res.error);
    pane.append(h('div', { class: 'res-head' }, h('div', { class: 'subtab active' }, 'Response')));
    pane.append(h('div', { class: 'res-error selectable' },
      h('h4', null, res.cancelled ? 'Bekor qilindi' : 'Javob olib bo\'lmadi'),
      h('div', { class: 'mono' }, res.error),
      hint ? h('div', { class: 'hint' }, '💡 ' + hint) : null,
      res.unresolved && res.unresolved.length ? h('div', { class: 'hint' }, '⚠ Aniqlanmagan o\'zgaruvchilar: ' + res.unresolved.join(', ') + ' — muhit (environment) tanlanganini tekshiring.') : null));
    return;
  }

  const cookies = res.headers.filter(([k]) => k.toLowerCase() === 'set-cookie').map(([, v]) => parseSetCookie(v));
  const st = String(res.status)[0];
  const head = h('div', { class: 'res-head' });
  const tabsDef = [['body', 'Body'], ['cookies', 'Cookies', cookies.length], ['headers', 'Headers', res.headers.length]];
  for (const [id, label, n] of tabsDef) {
    head.append(h('div', { class: 'subtab' + (t.resSub === id ? ' active' : ''), onclick: () => { t.resSub = id; renderResponse(); } },
      label, n ? h('span', { class: 'cnt' }, '(' + n + ')') : null));
  }
  head.append(h('span', { class: 'spacer', style: { flex: 1 } }));
  head.append(h('div', { class: 'res-meta' },
    h('span', null, 'Status: ', h('b', { class: 'st-' + st }, res.status + ' ' + (res.statusText || ''))),
    h('span', null, 'Vaqt: ', h('b', { class: 'st-2' }, fmtMs(res.timeMs))),
    h('span', { title: `Body: ${fmtSize(res.size)}, Headers: ${fmtSize(res.headersSize)}` }, 'Hajm: ', h('b', { class: 'st-2' }, fmtSize(res.size + res.headersSize)))));
  pane.append(head);

  if (t.resSub === 'headers') {
    pane.append(h('div', { class: 'res-body selectable' }, h('table', { class: 'res-table' },
      h('tr', null, h('th', null, 'Key'), h('th', null, 'Value')),
      res.headers.map(([k, v]) => h('tr', null, h('td', null, k), h('td', null, v))))));
    return;
  }
  if (t.resSub === 'cookies') {
    pane.append(h('div', { class: 'res-body selectable' }, cookies.length ? h('table', { class: 'res-table' },
      h('tr', null, ['Name', 'Value', 'Domain', 'Path', 'Expires', 'HttpOnly', 'Secure'].map((x) => h('th', null, x))),
      cookies.map((c) => h('tr', null, h('td', null, c.name), h('td', null, c.value), h('td', null, c.domain || ''), h('td', null, c.path || ''),
        h('td', null, c.expires || c['max-age'] || 'Session'), h('td', null, c.httponly ? 'true' : 'false'), h('td', null, c.secure ? 'true' : 'false')))) :
      h('div', { class: 'res-empty' }, 'Bu javobda cookie yo\'q')));
    return;
  }

  // body
  const ct = (res.contentType || '').toLowerCase();
  let text = res.isBase64 ? '' : res.body;
  let parsedJson;
  if (!res.isBase64 && (ct.includes('json') || /^\s*[[{]/.test(text))) {
    try { parsedJson = JSON.parse(text); } catch { /* json emas */ }
  }
  const isImage = ct.startsWith('image/');
  const isHtml = ct.includes('html');
  if (!res._pretty) res._pretty = parsedJson !== undefined ? JSON.stringify(parsedJson, null, 2) : text;
  const views = [['pretty', 'Pretty'], ['raw', 'Raw'], ['preview', 'Preview']];
  if (!['pretty', 'raw', 'preview'].includes(t.resView)) t.resView = 'pretty';
  if (res.isBase64 && t.resView !== 'preview') t.resView = 'preview';

  const findInp = h('input', { class: 'find', type: 'text', placeholder: 'Javobdan qidirish...', spellcheck: 'false' });
  const tools = h('div', { class: 'res-tools' },
    h('div', { class: 'seg' }, views.map(([v, l]) => h('button', { class: t.resView === v ? 'active' : '', onclick: () => { t.resView = v; renderResponse(); } }, l))),
    parsedJson !== undefined ? h('span', { class: 'muted', style: { fontSize: '12px', marginLeft: '6px' } }, 'JSON') : null,
    h('span', { class: 'spacer' }),
    t.resView !== 'preview' ? findInp : null,
    h('button', { class: 'btn ghost sm', title: 'Nusxa olish', onclick: () => copyText(t.resView === 'pretty' ? res._pretty : res.body) }, 'Nusxa'),
    h('button', { class: 'btn ghost sm', title: 'Faylga saqlash', onclick: () => {
      const ext = parsedJson !== undefined ? 'json' : isHtml ? 'html' : isImage ? ct.split('/')[1].split(';')[0].replace('svg+xml', 'svg') : 'txt';
      saveToFile('response.' + ext, res.body, res.isBase64);
    } }, 'Saqlash'));
  pane.append(tools);
  const body = h('div', { class: 'res-body' });
  pane.append(body);

  if (t.resView === 'preview') {
    if (isImage && res.isBase64) body.append(h('div', { class: 'img-wrap' }, h('img', { src: `data:${ct.split(';')[0]};base64,${res.body}` })));
    else if (isImage && ct.includes('svg')) body.append(h('div', { class: 'img-wrap' }, h('img', { src: 'data:image/svg+xml;base64,' + utf8ToB64(res.body) })));
    else if (res.isBase64) body.append(h('div', { class: 'res-empty' }, `Binary javob (${fmtSize(res.size)}). "Saqlash" orqali faylga yozing.`));
    else if (isHtml) { const fr = h('iframe', { sandbox: '' }); fr.srcdoc = res.body; body.append(fr); }
    else body.append(h('pre', { class: 'wrap selectable' }, res.body));
    return;
  }
  const shown = t.resView === 'pretty' ? res._pretty : text;
  const pre = h('pre', { class: 'selectable' + (t.resView === 'raw' ? ' wrap' : '') });
  const big = shown.length > 1500000;
  const paint = (q) => {
    if (q) {
      const lower = shown.toLowerCase(); const ql = q.toLowerCase();
      let out = ''; let i = 0; let n = 0; let j;
      while ((j = lower.indexOf(ql, i)) >= 0 && n < 5000) { out += escHtml(shown.slice(i, j)) + '<mark>' + escHtml(shown.slice(j, j + q.length)) + '</mark>'; i = j + q.length; n++; }
      pre.innerHTML = out + escHtml(shown.slice(i));
      const first = pre.querySelector('mark'); if (first) { first.classList.add('cur'); first.scrollIntoView({ block: 'center' }); }
      findInp.title = n + ' ta topildi';
    } else if (t.resView === 'pretty' && parsedJson !== undefined && !big) pre.innerHTML = highlightJson(shown);
    else pre.textContent = shown;
  };
  paint('');
  findInp.oninput = debounce(() => paint(findInp.value), 200);
  if (t.resView === 'pretty' && !big) {
    const lines = shown.split('\n').length;
    body.append(h('div', { class: 'gutter mono' }, Array.from({ length: lines }, (_, i) => i + 1).join('\n')));
  }
  body.append(pre);
  if (!shown) pre.append(h('span', { class: 'muted' }, '(bo\'sh javob)'));
}
function parseSetCookie(str) {
  const parts = str.split(';').map((s) => s.trim());
  const [nv, ...attrs] = parts;
  const i = nv.indexOf('=');
  const c = { name: nv.slice(0, i), value: nv.slice(i + 1) };
  for (const a of attrs) { const j = a.indexOf('='); if (j < 0) c[a.toLowerCase()] = true; else c[a.slice(0, j).toLowerCase()] = a.slice(j + 1); }
  return c;
}

/* =========================================================== code generation & cURL */
const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
function genCode(lang, p) {
  const hdrs = p.headers;
  if (lang === 'curl') {
    const lines = [`curl --location --request ${p.method} ${shq(p.url)}`];
    if (!p.verifySsl) lines[0] += ' --insecure';
    hdrs.forEach((x) => lines.push(`--header ${shq(x.key + ': ' + x.value)}`));
    if (p.body.mode === 'raw') lines.push(`--data ${shq(p.body.content)}`);
    else if (p.body.mode === 'urlencoded') p.body.fields.forEach((f) => lines.push(`--data-urlencode ${shq(f.key + '=' + f.value)}`));
    else if (p.body.mode === 'formdata') p.body.fields.forEach((f) => lines.push(`--form ${shq(f.type === 'file' ? `${f.key}=@"${f.value}"` : `${f.key}=${f.value}`)}`));
    else if (p.body.mode === 'binary') lines.push(`--data-binary ${shq('@' + p.body.path)}`);
    return lines.join(' \\\n');
  }
  if (lang === 'fetch') {
    let pre = '';
    let bodyLine = '';
    if (p.body.mode === 'raw') bodyLine = `  body: ${JSON.stringify(p.body.content)},\n`;
    else if (p.body.mode === 'urlencoded') {
      pre = `const body = new URLSearchParams();\n${p.body.fields.map((f) => `body.append(${JSON.stringify(f.key)}, ${JSON.stringify(f.value)});`).join('\n')}\n\n`;
      bodyLine = '  body,\n';
    } else if (p.body.mode === 'formdata') {
      pre = `const body = new FormData();\n${p.body.fields.map((f) => f.type === 'file' ? `body.append(${JSON.stringify(f.key)}, fileInput.files[0], ${JSON.stringify(f.value.split(/[\\/]/).pop())});` : `body.append(${JSON.stringify(f.key)}, ${JSON.stringify(f.value)});`).join('\n')}\n\n`;
      bodyLine = '  body,\n';
    }
    const hObj = hdrs.length ? `  headers: {\n${hdrs.map((x) => `    ${JSON.stringify(x.key)}: ${JSON.stringify(x.value)}`).join(',\n')}\n  },\n` : '';
    return `${pre}const response = await fetch(${JSON.stringify(p.url)}, {\n  method: ${JSON.stringify(p.method)},\n${hObj}${bodyLine}});\n\nconsole.log(response.status);\nconsole.log(await response.text());`;
  }
  if (lang === 'python') {
    const py = (s) => JSON.stringify(s);
    let out = `import requests\n\nurl = ${py(p.url)}\n`;
    out += `headers = {${hdrs.map((x) => `\n    ${py(x.key)}: ${py(x.value)}`).join(',')}${hdrs.length ? '\n' : ''}}\n`;
    let args = 'headers=headers';
    if (p.body.mode === 'raw') { out += `payload = ${py(p.body.content)}\n`; args += ', data=payload.encode("utf-8")'; }
    else if (p.body.mode === 'urlencoded') { out += `payload = {${p.body.fields.map((f) => `${py(f.key)}: ${py(f.value)}`).join(', ')}}\n`; args += ', data=payload'; }
    else if (p.body.mode === 'formdata') {
      const tx = p.body.fields.filter((f) => f.type !== 'file'); const fl = p.body.fields.filter((f) => f.type === 'file');
      out += `payload = {${tx.map((f) => `${py(f.key)}: ${py(f.value)}`).join(', ')}}\n`;
      out += `files = [${fl.map((f) => `(${py(f.key)}, open(${py(f.value)}, "rb"))`).join(', ')}]\n`;
      args += ', data=payload, files=files';
    } else if (p.body.mode === 'binary') { out += `payload = open(${py(p.body.path)}, "rb").read()\n`; args += ', data=payload'; }
    if (!p.verifySsl) args += ', verify=False';
    out += `\nresponse = requests.request(${py(p.method)}, url, ${args})\n\nprint(response.status_code)\nprint(response.text)\n`;
    return out;
  }
  return '';
}
function showCode(t) {
  const p = buildPayload(t.req);
  const out = h('pre', { class: 'code-out mono selectable' });
  let lang = 'curl';
  const sel = h('select', { onchange: (e) => { lang = e.target.value; out.textContent = genCode(lang, p); } },
    h('option', { value: 'curl' }, 'cURL'), h('option', { value: 'fetch' }, 'JavaScript — fetch'), h('option', { value: 'python' }, 'Python — requests'));
  out.textContent = genCode(lang, p);
  openModal({
    title: 'Kod namunasi', wide: true, body: [sel, out],
    buttons: [{ label: 'Nusxa olish', primary: true, onClick: () => copyText(out.textContent) }, { label: 'Yopish', value: null }],
  });
}

function shellSplit(s) {
  const out = []; let cur = ''; let i = 0; let has = false;
  while (i < s.length) {
    const c = s[i];
    if (c === '\'') { const j = s.indexOf('\'', i + 1); cur += s.slice(i + 1, j < 0 ? s.length : j); i = j < 0 ? s.length : j + 1; has = true; continue; }
    if (c === '"') {
      i++;
      while (i < s.length && s[i] !== '"') { if (s[i] === '\\' && i + 1 < s.length && '"\\$`'.includes(s[i + 1])) i++; cur += s[i++]; }
      i++; has = true; continue;
    }
    if (c === '$' && s[i + 1] === '\'') { i++; continue; }
    if (c === '\\' && i + 1 < s.length) { cur += s[i + 1]; i += 2; has = true; continue; }
    if (/\s/.test(c)) { if (has || cur) { out.push(cur); cur = ''; has = false; } i++; continue; }
    cur += c; i++;
  }
  if (has || cur) out.push(cur);
  return out;
}
function parseCurl(text) {
  const tk = shellSplit(text.replace(/\\\r?\n/g, ' ').replace(/\^\r?\n/g, ' ').replace(/`\r?\n/g, ' ').trim());
  if (!tk.length || tk[0].toLowerCase() !== 'curl') return null;
  const r = newRequest('cURL so\'rovi');
  let method = null; const data = []; const form = []; let getMode = false;
  for (let i = 1; i < tk.length; i++) {
    let a = tk[i];
    let val = null;
    const eq = a.startsWith('--') ? a.indexOf('=') : -1;
    if (eq > 0) { val = a.slice(eq + 1); a = a.slice(0, eq); }
    const next = () => (val != null ? val : tk[++i]);
    switch (a) {
      case '-X': case '--request': method = (next() || '').toUpperCase(); break;
      case '-H': case '--header': {
        const hv = next() || ''; const j = hv.indexOf(':');
        if (j > 0) r.headers.push(kv(hv.slice(0, j).trim(), hv.slice(j + 1).trim()));
        break;
      }
      case '-d': case '--data': case '--data-raw': case '--data-binary': case '--data-ascii': data.push(next() || ''); break;
      case '--data-urlencode': data.push(next() || ''); break;
      case '-F': case '--form': case '--form-string': form.push(next() || ''); break;
      case '-u': case '--user': { const u = next() || ''; const j = u.indexOf(':'); r.auth = { ...r.auth, type: 'basic', username: j < 0 ? u : u.slice(0, j), password: j < 0 ? '' : u.slice(j + 1) }; break; }
      case '-A': case '--user-agent': r.headers.push(kv('User-Agent', next() || '')); break;
      case '-b': case '--cookie': r.headers.push(kv('Cookie', next() || '')); break;
      case '-e': case '--referer': r.headers.push(kv('Referer', next() || '')); break;
      case '--url': r.url = next() || ''; break;
      case '-k': case '--insecure': r.settings.verifySsl = false; break;
      case '-G': case '--get': getMode = true; break;
      case '-o': case '--output': case '-m': case '--max-time': case '--connect-timeout': case '-w': case '--write-out': case '-x': case '--proxy': next(); break;
      default:
        if (!a.startsWith('-') && !r.url) r.url = tk[i];
    }
  }
  r.url = r.url.replace(/^['"]|['"]$/g, '');
  const ctH = r.headers.find((x) => x.key.toLowerCase() === 'content-type');
  const ct = ctH ? ctH.value.toLowerCase() : '';
  if (form.length) {
    r.body.mode = 'formdata';
    r.body.formdata = form.map((f) => {
      const j = f.indexOf('='); const k = f.slice(0, j); let v = f.slice(j + 1);
      if (v.startsWith('@')) { v = v.slice(1).replace(/^"|"$/g, '').split(';')[0]; return { ...kv(k, v), type: 'file' }; }
      return { ...kv(k, v), type: 'text' };
    });
  } else if (data.length && getMode) {
    r.url += (r.url.includes('?') ? '&' : '?') + data.join('&');
  } else if (data.length) {
    const joined = data.join('&');
    if (ct.includes('x-www-form-urlencoded') || (!ct && /^[^{[<\s][^=\s]*=/.test(joined) && !/^\s*[{[]/.test(joined))) {
      r.body.mode = 'urlencoded';
      r.body.urlencoded = joined.split('&').map((p) => { const j = p.indexOf('='); return j < 0 ? kv(p, '') : kv(p.slice(0, j), safeDecode(p.slice(j + 1))); });
      if (ctH) r.headers.splice(r.headers.indexOf(ctH), 1);
    } else {
      r.body.mode = 'raw'; r.body.raw = data.join('&');
      let isJson = ct.includes('json');
      try { JSON.parse(r.body.raw); isJson = true; r.body.raw = JSON.stringify(JSON.parse(r.body.raw), null, 2); } catch { /* json emas */ }
      r.body.rawType = isJson ? 'json' : ct.includes('xml') ? 'xml' : 'text';
      if (ctH && ctH.value.toLowerCase() === RAW_CT[r.body.rawType]) r.headers.splice(r.headers.indexOf(ctH), 1);
    }
  }
  r.method = method || ((data.length || form.length) && !getMode ? 'POST' : 'GET');
  syncParamsFromUrl(r);
  return r;
}
function safeDecode(s) { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; } }

/* =========================================================== Postman import / export */
const authVal = (arr, key) => (Array.isArray(arr) ? (arr.find((x) => x.key === key) || {}).value : arr && arr[key]);
const descStr = (d) => (typeof d === 'string' ? d : d && d.content) || '';
function convertAuth(pa) {
  const a = newRequest().auth;
  if (!pa || !pa.type || pa.type === 'noauth') return a;
  if (pa.type === 'bearer') return { ...a, type: 'bearer', token: authVal(pa.bearer, 'token') || '' };
  if (pa.type === 'basic') return { ...a, type: 'basic', username: authVal(pa.basic, 'username') || '', password: authVal(pa.basic, 'password') || '' };
  if (pa.type === 'apikey') return { ...a, type: 'apikey', apiKey: authVal(pa.apikey, 'key') || '', apiValue: authVal(pa.apikey, 'value') || '', apiIn: authVal(pa.apikey, 'in') === 'query' ? 'query' : 'header' };
  return a;
}
function urlFromObj(u) {
  if (!u) return '';
  if (typeof u === 'string') return u;
  if (u.raw) return u.raw;
  const host = Array.isArray(u.host) ? u.host.join('.') : (u.host || '');
  const path = Array.isArray(u.path) ? u.path.join('/') : (u.path || '');
  const q = (u.query || []).filter((x) => !x.disabled).map((x) => (x.value != null ? `${x.key}=${x.value}` : x.key)).join('&');
  return `${u.protocol ? u.protocol + '://' : ''}${host}${u.port ? ':' + u.port : ''}${path ? '/' + path : ''}${q ? '?' + q : ''}`;
}
function fromPostmanItem(it, parentAuth) {
  if (Array.isArray(it.item)) {
    const auth = it.auth || parentAuth;
    return { ...folderNode(it.name || 'Papka', it.item.map((c) => fromPostmanItem(c, auth))), open: false };
  }
  const pr = typeof it.request === 'string' ? { url: it.request } : (it.request || {});
  const r = newRequest(it.name || 'So\'rov');
  r.method = (pr.method || 'GET').toUpperCase();
  r.url = urlFromObj(pr.url);
  r.headers = (pr.header || []).map((x) => ({ key: x.key || '', value: x.value == null ? '' : String(x.value), enabled: !x.disabled, desc: descStr(x.description) }));
  if (pr.url && typeof pr.url === 'object' && Array.isArray(pr.url.query)) {
    r.params = pr.url.query.map((q) => ({ key: q.key || '', value: q.value == null ? '' : String(q.value), enabled: !q.disabled, desc: descStr(q.description) }));
  } else syncParamsFromUrl(r);
  const b = pr.body;
  if (b && b.mode && !b.disabled) {
    if (b.mode === 'raw') {
      r.body.mode = 'raw'; r.body.raw = b.raw || '';
      const lang = b.options && b.options.raw && b.options.raw.language;
      r.body.rawType = RAW_TYPES[lang] ? lang : (/^\s*[{[]/.test(r.body.raw) ? 'json' : 'text');
    } else if (b.mode === 'urlencoded') {
      r.body.mode = 'urlencoded';
      r.body.urlencoded = (b.urlencoded || []).map((x) => ({ key: x.key || '', value: x.value == null ? '' : String(x.value), enabled: !x.disabled, desc: descStr(x.description) }));
    } else if (b.mode === 'formdata') {
      r.body.mode = 'formdata';
      r.body.formdata = (b.formdata || []).map((x) => ({ key: x.key || '', value: x.type === 'file' ? (Array.isArray(x.src) ? x.src[0] : x.src) || '' : (x.value == null ? '' : String(x.value)), enabled: !x.disabled, desc: descStr(x.description), type: x.type === 'file' ? 'file' : 'text' }));
    } else if (b.mode === 'file') {
      r.body.mode = 'binary'; r.body.binary = (b.file && b.file.src) || '';
    } else if (b.mode === 'graphql') {
      r.body.mode = 'raw'; r.body.rawType = 'json';
      let vars = {}; try { vars = JSON.parse((b.graphql && b.graphql.variables) || '{}'); } catch { /* bo'sh */ }
      r.body.raw = JSON.stringify({ query: (b.graphql && b.graphql.query) || '', variables: vars }, null, 2);
    }
  }
  r.auth = convertAuth(pr.auth || parentAuth);
  return reqNode(r);
}
function importPostmanCollection(json) {
  const col = { id: uid(), name: (json.info && json.info.name) || 'Import qilingan kolleksiya', open: true, items: (json.item || []).map((it) => fromPostmanItem(it, json.auth)) };
  S.collections.push(col);
  if (Array.isArray(json.variable) && json.variable.length) {
    const env = { id: uid(), name: col.name + ' (o\'zgaruvchilar)', vars: json.variable.map((v) => ({ key: v.key || v.id || '', value: v.value == null ? '' : String(v.value), enabled: !v.disabled, desc: '' })) };
    S.environments.push(env);
    if (!S.activeEnv) S.activeEnv = env.id;
    toast(`"${col.name}" va uning o'zgaruvchilari import qilindi`);
  } else toast(`"${col.name}" import qilindi`);
}
function toPostmanItem(node) {
  if (node.type === 'folder') return { name: node.name, item: node.items.map(toPostmanItem) };
  const r = node.req;
  const req = {
    method: r.method,
    header: r.headers.filter((x) => x.key).map((x) => ({ key: x.key, value: x.value, type: 'text', ...(x.enabled === false ? { disabled: true } : {}) })),
    url: r.params.some((p) => p.enabled === false)
      ? { raw: r.url, query: r.params.map((p) => ({ key: p.key, value: p.value, ...(p.enabled === false ? { disabled: true } : {}) })) }
      : r.url,
  };
  const b = r.body;
  if (b.mode === 'raw') req.body = { mode: 'raw', raw: b.raw, options: { raw: { language: b.rawType } } };
  else if (b.mode === 'urlencoded') req.body = { mode: 'urlencoded', urlencoded: b.urlencoded.filter((x) => x.key).map((x) => ({ key: x.key, value: x.value, type: 'text', ...(x.enabled === false ? { disabled: true } : {}) })) };
  else if (b.mode === 'formdata') req.body = { mode: 'formdata', formdata: b.formdata.filter((x) => x.key).map((x) => (x.type === 'file' ? { key: x.key, type: 'file', src: x.value } : { key: x.key, value: x.value, type: 'text' })) };
  else if (b.mode === 'binary') req.body = { mode: 'file', file: { src: b.binary } };
  const a = r.auth;
  if (a.type === 'bearer') req.auth = { type: 'bearer', bearer: [{ key: 'token', value: a.token, type: 'string' }] };
  else if (a.type === 'basic') req.auth = { type: 'basic', basic: [{ key: 'username', value: a.username, type: 'string' }, { key: 'password', value: a.password, type: 'string' }] };
  else if (a.type === 'apikey') req.auth = { type: 'apikey', apikey: [{ key: 'key', value: a.apiKey, type: 'string' }, { key: 'value', value: a.apiValue, type: 'string' }, { key: 'in', value: a.apiIn, type: 'string' }] };
  return { name: r.name, request: req, response: [] };
}
function exportCollection(col) {
  const data = {
    info: { _postman_id: col.id, name: col.name, schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    item: col.items.map(toPostmanItem),
  };
  saveToFile(col.name.replace(/[\\/:*?"<>|]/g, '_') + '.postman_collection.json', JSON.stringify(data, null, 2));
}
function exportEnv(env) {
  const data = { id: env.id, name: env.name, values: env.vars.map((v) => ({ key: v.key, value: v.value, type: 'default', enabled: v.enabled !== false })), _postman_variable_scope: 'environment' };
  saveToFile(env.name.replace(/[\\/:*?"<>|]/g, '_') + '.postman_environment.json', JSON.stringify(data, null, 2));
}
function importText(text) {
  text = text.trim();
  if (!text) return false;
  if (/^curl\s/i.test(text)) {
    const r = parseCurl(text);
    if (!r) throw new Error('cURL buyrug\'ini tushunib bo\'lmadi');
    openTab(r, null, { dirty: true });
    toast('cURL import qilindi');
    return true;
  }
  let json;
  try { json = JSON.parse(text); } catch { throw new Error('Bu JSON ham, cURL ham emas'); }
  if (json && Array.isArray(json.item)) importPostmanCollection(json);
  else if (json && Array.isArray(json.values)) {
    S.environments.push({ id: uid(), name: json.name || 'Import qilingan muhit', vars: json.values.map((v) => ({ key: v.key || '', value: v.value == null ? '' : String(v.value), enabled: v.enabled !== false, desc: '' })) });
    toast(`"${json.name}" muhiti import qilindi`);
  } else if (json && json.v === 1 && Array.isArray(json.collections)) {
    json.collections.forEach((c) => S.collections.push(reId(c)));
    (json.environments || []).forEach((e) => S.environments.push({ ...e, id: uid() }));
    toast('Kuryer zaxirasi import qilindi');
  } else throw new Error('Noma\'lum format. Postman Collection v2/v2.1, Postman Environment yoki cURL kerak.');
  renderAll(); persist();
  return true;
}
async function showImport() {
  const ta = h('textarea', { class: 'code', style: { minHeight: '140px' }, placeholder: 'Postman kolleksiya JSON\'ini yoki cURL buyrug\'ini shu yerga joylang...' });
  const zone = h('div', { class: 'drop-zone' }, 'Faylni shu yerga tashlang yoki ',
    h('button', { class: 'btn sm', onclick: async () => {
      if (invoke) {
        const p = await invoke('pick_file', { jsonOnly: true });
        if (p) ta.value = await invoke('read_text_file', { path: p });
      } else {
        const fi = h('input', { type: 'file', accept: '.json', onchange: async () => { if (fi.files[0]) ta.value = await fi.files[0].text(); } }); fi.click();
      }
    } }, 'faylni tanlang'),
    h('div', { style: { marginTop: '6px', fontSize: '12px' } }, 'Postman Collection (v2.0 / v2.1), Postman Environment, cURL'));
  zone.ondragover = (e) => { e.preventDefault(); zone.classList.add('over'); };
  zone.ondragleave = () => zone.classList.remove('over');
  zone.ondrop = async (e) => { e.preventDefault(); zone.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) ta.value = await f.text(); };
  await openModal({
    title: 'Import', wide: true, body: [zone, ta],
    buttons: [
      { label: 'Zaxira nusxa (backup) olish', cls: 'ghost', left: true, onClick: () => {
        saveToFile('kuryer-backup.json', JSON.stringify({ v: 1, collections: S.collections, environments: S.environments }, null, 2));
      } },
      { label: 'Bekor qilish', value: null },
      { label: 'Import', primary: true, onClick: (close) => {
        try { if (importText(ta.value)) close('ok'); else toast('Matn bo\'sh', true); } catch (e) { toast(e.message, true); }
      } },
    ],
  });
}

/* =========================================================== top bar, layout, keys */
function renderEnvSelect() {
  const sel = $('#env-select');
  sel.innerHTML = '';
  sel.append(h('option', { value: '' }, 'Muhit yo\'q'));
  S.environments.forEach((e) => sel.append(h('option', { value: e.id, selected: e.id === S.activeEnv }, e.name)));
  sel.onchange = () => { S.activeEnv = sel.value || null; persist(); if (S.panel === 'environments') renderSidebar(); };
}
function applyTheme() { document.documentElement.dataset.theme = S.theme; }
function renderAll() {
  applyTheme();
  renderEnvSelect();
  renderSidebar();
  renderTabs();
  renderEditor();
}

document.querySelectorAll('.rail button').forEach((b) => b.addEventListener('click', () => { S.panel = b.dataset.panel; renderSidebar(); persist(); }));
$('#btn-theme').onclick = () => { S.theme = S.theme === 'dark' ? 'light' : 'dark'; applyTheme(); persist(); };
$('#btn-import').onclick = showImport;
$('#btn-new').onclick = newTab;

(function sidebarResize() {
  const rz = $('#sidebar-resizer');
  rz.onmousedown = (e) => {
    e.preventDefault(); rz.classList.add('drag');
    const sb = $('#sidebar'); const left = sb.getBoundingClientRect().left;
    const move = (ev) => { S.sidebarW = Math.min(600, Math.max(180, ev.clientX - left)); sb.style.width = S.sidebarW + 'px'; };
    const up = () => { rz.classList.remove('drag'); removeEventListener('mousemove', move); removeEventListener('mouseup', up); persist(); };
    addEventListener('mousemove', move); addEventListener('mouseup', up);
  };
}());

document.addEventListener('keydown', (e) => {
  if ($('#overlay-root').children.length) return;
  const mod = e.ctrlKey || e.metaKey;
  const t = activeTab();
  if (mod && e.key === 'Enter') { e.preventDefault(); if (t) (t.loading ? cancelSend(t) : send(t)); }
  else if (mod && (e.key === 's' || e.key === 'S')) { e.preventDefault(); if (t) saveTab(t); }
  else if (mod && (e.key === 't' || e.key === 'T' || e.key === 'n' || e.key === 'N')) { e.preventDefault(); newTab(); }
  else if (mod && (e.key === 'w' || e.key === 'W')) { e.preventDefault(); if (t) closeTab(t.id); }
  else if (mod && e.key === 'Tab' && S.tabs.length > 1) {
    e.preventDefault();
    const i = S.tabs.indexOf(t); const n = (i + (e.shiftKey ? -1 : 1) + S.tabs.length) % S.tabs.length;
    S.activeTab = S.tabs[n].id; renderAll();
  } else if (e.key === 'F5' || (mod && (e.key === 'r' || e.key === 'R' || e.key === 'p' || e.key === 'P' || e.key === 'f' || e.key === 'F' || e.key === 'g' || e.key === 'G'))) e.preventDefault();
});
// Brauzerning standart kontekst menyusini (Orqaga/Yangilash...) yashiramiz, matn maydonlaridan tashqari
document.addEventListener('contextmenu', (e) => {
  if (!e.target.closest('input, textarea, .selectable')) e.preventDefault();
});
// Fayl oynaga tashlanganda ilova uni ochib yubormasligi uchun
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  const f = e.dataTransfer && e.dataTransfer.files[0];
  if (f && /\.json$/i.test(f.name)) f.text().then((txt) => { try { importText(txt); } catch (err) { toast(err.message, true); } });
});

renderAll();
