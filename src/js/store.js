// Holat (state), saqlash, daraxt yordamchilari va o'zgaruvchilar
import { uid, clone, debounce, bus } from './util.js';

/* ------------------------------------------------------------ model */
export const kv = (key = '', value = '', extra = {}) => ({ key, value, enabled: true, desc: '', ...extra });
export const emptyAuth = (type = 'inherit') => ({
  type, token: '', username: '', password: '', apiKey: '', apiValue: '', apiIn: 'header',
  oauthToken: '', oauthPrefix: 'Bearer', digestUser: '', digestPass: '',
});
export const emptyScripts = () => ({ pre: '', post: '' });
export function newRequest(name = 'Untitled Request') {
  return {
    name, desc: '', method: 'GET', url: '', params: [], pathVars: [], headers: [],
    auth: emptyAuth('inherit'),
    body: { mode: 'none', rawType: 'json', raw: '', urlencoded: [], formdata: [], binary: '', gqlQuery: '', gqlVars: '' },
    scripts: emptyScripts(),
    settings: { followRedirects: true, verifySsl: null, timeout: null, autoOff: [] },
  };
}
export function normReq(r) {
  const d = newRequest();
  r = r || {};
  return {
    ...d, ...r,
    params: r.params || [], pathVars: r.pathVars || [], headers: r.headers || [],
    auth: { ...d.auth, ...(r.auth || {}) },
    body: { ...d.body, ...(r.body || {}) },
    scripts: { ...d.scripts, ...(r.scripts || {}) },
    settings: { ...d.settings, ...(r.settings || {}) },
  };
}
export const reqNode = (req) => ({ type: 'request', id: uid(), req: normReq(req), created: Date.now() });
export const folderNode = (name, items = []) => ({ type: 'folder', id: uid(), name, desc: '', auth: emptyAuth('inherit'), scripts: emptyScripts(), items, open: true });
export const collectionNode = (name, items = []) => ({ type: 'collection', id: uid(), name, desc: '', auth: emptyAuth('noauth'), scripts: emptyScripts(), vars: [], items, open: true, created: Date.now() });
export const environment = (name, vars = []) => ({ id: uid(), name, vars });

/* ------------------------------------------------------------ sample data */
function sampleWorkspace(name = 'My Workspace') {
  const R = (name, method, url, extra = {}) => reqNode({ ...newRequest(name), method, url, ...extra });
  const json = (obj) => ({ ...newRequest().body, mode: 'raw', rawType: 'json', raw: JSON.stringify(obj, null, 4) });
  const posts = folderNode('Posts', [
    R('Get all posts', 'GET', '{{baseUrl}}/posts', {
      desc: 'Barcha postlar ro\'yxatini qaytaradi.',
      scripts: { pre: '', post: 'pm.test("Status code is 200", function () {\n    pm.response.to.have.status(200);\n});\n\npm.test("Response is an array of 100 posts", function () {\n    const data = pm.response.json();\n    pm.expect(data).to.be.an("array");\n    pm.expect(data).to.have.lengthOf(100);\n});\n' },
    }),
    R('Get post by id', 'GET', '{{baseUrl}}/posts/:id', {
      pathVars: [kv('id', '1', { desc: 'Post ID' })],
      scripts: { pre: '', post: 'pm.test("Has title", function () {\n    const post = pm.response.json();\n    pm.expect(post).to.have.property("title");\n});\n' },
    }),
    R('Filter comments (query params)', 'GET', '{{baseUrl}}/comments?postId=1', { params: [kv('postId', '1', { desc: 'Qaysi postning izohlari' })] }),
    R('Create post', 'POST', '{{baseUrl}}/posts', {
      body: json({ title: 'Hello from NeoPost', body: 'Learning APIs', userId: 1 }),
      scripts: { pre: '', post: 'pm.test("Status code is 201", function () {\n    pm.response.to.have.status(201);\n});\n\n// Javobdagi id ni environment\'ga saqlaymiz\nconst body = pm.response.json();\npm.environment.set("postId", body.id);\nconsole.log("Saved postId =", body.id);\n' },
    }),
    R('Update post (PUT)', 'PUT', '{{baseUrl}}/posts/1', { body: json({ id: 1, title: 'Updated title', body: 'Updated body', userId: 1 }) }),
    R('Patch post (PATCH)', 'PATCH', '{{baseUrl}}/posts/1', { body: json({ title: 'Only title changed' }) }),
    R('Delete post', 'DELETE', '{{baseUrl}}/posts/1'),
  ]);
  const auth = folderNode('Auth examples (httpbin)', [
    R('Basic Auth', 'GET', 'https://httpbin.org/basic-auth/student/12345', { auth: { ...emptyAuth('basic'), username: 'student', password: '12345' } }),
    R('Bearer Token', 'GET', 'https://httpbin.org/bearer', { auth: { ...emptyAuth('bearer'), token: '{{token}}' } }),
    R('Headers echo', 'GET', 'https://httpbin.org/headers', { headers: [kv('X-Student', 'Ali')] }),
    R('Form data upload', 'POST', 'https://httpbin.org/post', { body: { ...newRequest().body, mode: 'formdata', formdata: [kv('name', 'Ali', { type: 'text' }), kv('course', 'Backend', { type: 'text' })] } }),
  ]);
  auth.open = false;
  const col = collectionNode('Bootcamp: JSONPlaceholder API', [posts, auth]);
  col.desc = 'Postman\'ni o\'rganish uchun namunaviy kolleksiya.\n\nJSONPlaceholder — bepul test API: https://jsonplaceholder.typicode.com';
  col.vars = [kv('baseUrl', 'https://jsonplaceholder.typicode.com')];
  const env = environment('Development', [kv('baseUrl', 'https://jsonplaceholder.typicode.com'), kv('token', 'my-secret-token', { type: 'secret' }), kv('postId', '')]);
  const local = environment('Local', [kv('baseUrl', 'http://127.0.0.1:8000')]);
  return { id: uid(), name, collections: [col], environments: [env, local], globals: [], history: [], activeEnv: env.id, tabs: [], activeTab: null };
}

const defaultSettings = () => ({
  theme: 'dark', timeout: 0, verifySsl: true, followRedirects: true, maxRedirects: 10,
  sendNoCache: true, sendToken: true, hints: true, fontSize: 13, editorFontSize: 12,
  layout: 'vertical', autoCloseBrackets: true, wrapResponse: false, historyLimit: 300,
});

/* ------------------------------------------------------------ load / migrate / save */
const KEY = 'neopost.state.v2';
function migrateV1(old) {
  const w = sampleWorkspace();
  const conv = (it) => {
    if (it.type === 'request') return { ...it, req: normReq({ ...it.req, auth: it.req.auth && it.req.auth.type === 'none' ? { ...emptyAuth('noauth'), ...it.req.auth, type: 'noauth' } : it.req.auth }) };
    return { ...folderNode(it.name), ...it, auth: emptyAuth('inherit'), scripts: emptyScripts(), items: it.items.map(conv) };
  };
  const cols = (old.collections || []).map((c) => ({ ...collectionNode(c.name), ...c, type: 'collection', auth: emptyAuth('noauth'), scripts: emptyScripts(), vars: [], items: c.items.map(conv) }));
  w.collections = [...w.collections, ...cols];
  w.environments = [...w.environments, ...(old.environments || []).map((e) => ({ ...e, vars: e.vars.map((v) => ({ type: 'default', ...v })) }))];
  w.globals = old.globals || [];
  w.history = [];
  return w;
}
function load() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(KEY)); } catch { s = null; }
  if (!s || s.v !== 2) {
    let old = null;
    try { old = JSON.parse(localStorage.getItem('neopost.state.v1')); } catch { old = null; }
    const w = old && old.v === 1 ? migrateV1(old) : sampleWorkspace();
    s = { v: 2, workspaces: [w], ws: w.id, settings: defaultSettings(), ui: {}, lessons: {} };
  }
  s.settings = { ...defaultSettings(), ...(s.settings || {}) };
  s.ui = { panel: 'collections', sidebarW: 300, split: 0.5, splitH: 0.5, consoleOpen: false, consoleH: 220, sidebarHidden: false, right: null, ...(s.ui || {}) };
  s.lessons = s.lessons || {};
  for (const w of s.workspaces) {
    w.tabs = (w.tabs || []).map((t) => ({ ...t, response: null, result: null, run: null, ui: null, loading: false, preview: false }));
    w.history = w.history || [];
  }
  return s;
}
export const S = load();
export const ws = () => S.workspaces.find((w) => w.id === S.ws) || S.workspaces[0];
export function newWorkspace(name) {
  const w = { id: uid(), name, collections: [], environments: [], globals: [], history: [], activeEnv: null, tabs: [], activeTab: null };
  S.workspaces.push(w);
  return w;
}
export { sampleWorkspace };

export const persist = debounce(() => {
  const strip = (t) => { const { ui, result, response, loading, run, payloadId, resLangFor, ...rest } = t; return rest; };
  const data = { ...S, workspaces: S.workspaces.map((w) => ({ ...w, tabs: w.tabs.map(strip) })) };
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { console.warn('save failed', e); }
}, 400);
addEventListener('beforeunload', () => persist.flush());

/* ------------------------------------------------------------ tree */
export function walk(items, fn, parent, chain = []) {
  for (const it of items) {
    if (fn(it, items, parent, chain) === true) return true;
    if (it.items && walk(it.items, fn, it, [...chain, it])) return true;
  }
  return false;
}
/** id bo'yicha tugunni topadi: {node, list, parent, col, chain:[collection, ...folders]} */
export function findNode(id, w = ws()) {
  if (!id) return null;
  for (const c of w.collections) {
    if (c.id === id) return { node: c, list: w.collections, parent: null, col: c, chain: [] };
    let res = null;
    walk(c.items, (it, list, parent, chain) => {
      if (it.id === id) { res = { node: it, list, parent: parent || c, col: c, chain: [c, ...chain] }; return true; }
      return false;
    }, c, []);
    if (res) return res;
  }
  return null;
}
export function reId(node) {
  node.id = uid();
  if (node.items) node.items.forEach(reId);
  return node;
}
export function allRequests(container) {
  const out = [];
  walk(container.items || [], (it, list, parent, chain) => { if (it.type === 'request') out.push({ node: it, chain: [container, ...chain] }); });
  return out;
}

/* ------------------------------------------------------------ variables */
export const activeEnv = () => { const w = ws(); return w.environments.find((e) => e.id === w.activeEnv) || null; };
export const curVal = (row) => (row.current !== undefined && row.current !== null ? row.current : row.value);

/**
 * O'zgaruvchilar konteksti. Postman tartibi (pastdan yuqoriga ustunlik):
 * Global < Collection < Environment < Data (runner) < Local
 */
export function makeVarCtx(col, extra = {}) {
  return { col: col || null, data: extra.data || null, local: extra.local || {} };
}
export function resolveVar(name, ctx) {
  if (ctx.local && Object.prototype.hasOwnProperty.call(ctx.local, name)) return { value: String(ctx.local[name]), scope: 'Local' };
  if (ctx.data && Object.prototype.hasOwnProperty.call(ctx.data, name)) return { value: String(ctx.data[name]), scope: 'Data' };
  const env = activeEnv();
  const find = (rows) => rows && rows.find((r) => r.enabled !== false && r.key === name);
  let r;
  if (env && (r = find(env.vars))) return { value: curVal(r), scope: 'Environment', row: r, owner: env };
  if (ctx.col && (r = find(ctx.col.vars))) return { value: curVal(r), scope: 'Collection', row: r, owner: ctx.col };
  if ((r = find(ws().globals))) return { value: curVal(r), scope: 'Global', row: r, owner: 'globals' };
  return null;
}
const DYN = {
  $guid: () => crypto.randomUUID(), $randomUUID: () => crypto.randomUUID(),
  $timestamp: () => String(Math.floor(Date.now() / 1000)), $isoTimestamp: () => new Date().toISOString(),
  $randomInt: () => String(Math.floor(Math.random() * 1001)),
  $randomFirstName: () => pick(['Ali', 'Vali', 'Aziz', 'Dilnoza', 'Madina', 'Jasur', 'Nodira', 'Bekzod', 'Sardor', 'Malika']),
  $randomLastName: () => pick(['Karimov', 'Rahimova', 'Toshmatov', 'Yusupova', 'Aliyev', 'Saidova']),
  $randomEmail: () => `user${Math.floor(Math.random() * 100000)}@example.com`,
  $randomPhoneNumber: () => '+99890' + String(Math.floor(1000000 + Math.random() * 8999999)),
  $randomBoolean: () => String(Math.random() < 0.5),
  $randomCity: () => pick(['Tashkent', 'Samarkand', 'Bukhara', 'Andijan', 'Namangan', 'Fergana']),
  $randomWord: () => pick(['alpha', 'bravo', 'delta', 'echo', 'kilo', 'lima', 'sierra']),
  $randomColor: () => pick(['red', 'green', 'blue', 'orange', 'purple']),
  $randomPassword: () => Math.random().toString(36).slice(2, 12),
  $randomPrice: () => (Math.random() * 1000).toFixed(2),
};
function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
export const dynamicVarNames = Object.keys(DYN);

export function substitute(str, ctx) {
  if (str == null) return '';
  return String(str).replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (m, name) => {
    if (name[0] === '$' && DYN[name]) return DYN[name]();
    const r = resolveVar(name, ctx);
    return r ? r.value : m;
  });
}
/** Avtokomplit uchun hamma ko'rinadigan o'zgaruvchilar */
export function listVars(ctx) {
  const out = new Map();
  for (const r of ws().globals) if (r.key) out.set(r.key, { key: r.key, value: curVal(r), scope: 'Global' });
  if (ctx.col) for (const r of ctx.col.vars || []) if (r.key) out.set(r.key, { key: r.key, value: curVal(r), scope: 'Collection' });
  const env = activeEnv();
  if (env) for (const r of env.vars) if (r.key) out.set(r.key, { key: r.key, value: curVal(r), scope: 'Environment' });
  return [...out.values()];
}

/* ------------------------------------------------------------ url helpers */
export function splitUrl(url) {
  const qi = url.indexOf('?');
  return qi < 0 ? [url, ''] : [url.slice(0, qi), url.slice(qi + 1)];
}
export function parseQuery(url) {
  let [, q] = splitUrl(url);
  const hash = q.indexOf('#');
  if (hash >= 0) q = q.slice(0, hash);
  if (!q) return [];
  return q.split('&').map((p) => {
    const j = p.indexOf('=');
    return j < 0 ? { key: p, value: '' } : { key: p.slice(0, j), value: p.slice(j + 1) };
  });
}
export function syncParamsFromUrl(req) {
  const parsed = parseQuery(req.url);
  const old = req.params.filter((p) => p.enabled !== false);
  const disabled = req.params.filter((p) => p.enabled === false);
  req.params = parsed.map((p, i) => ({ key: p.key, value: p.value, enabled: true, desc: (old[i] && old[i].desc) || '' })).concat(disabled);
  syncPathVars(req);
}
export function syncUrlFromParams(req) {
  const [base] = splitUrl(req.url);
  const q = req.params.filter((p) => p.enabled !== false && (p.key || p.value))
    .map((p) => (p.value !== '' ? `${p.key}=${p.value}` : p.key)).join('&');
  req.url = q ? `${base}?${q}` : base;
}
export function pathVarNames(url) {
  let [base] = splitUrl(url);
  base = base.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '').replace(/^\{\{[^}]+\}\}/, '');
  const names = [];
  base.replace(/(?:^|\/):([A-Za-z0-9_.-]+)/g, (m, n) => { if (!names.includes(n)) names.push(n); return m; });
  return names;
}
export function syncPathVars(req) {
  const names = pathVarNames(req.url);
  const old = new Map(req.pathVars.map((p) => [p.key, p]));
  req.pathVars = names.map((n) => old.get(n) || kv(n, ''));
}

/** Auth meros: inherit bo'lsa ota papka / kolleksiyadan oladi */
export function effectiveAuth(req, chain) {
  if (req.auth.type !== 'inherit') return { auth: req.auth, from: null };
  for (let i = (chain || []).length - 1; i >= 0; i--) {
    const n = chain[i];
    if (n.auth && n.auth.type !== 'inherit') return { auth: n.auth, from: n };
  }
  return { auth: emptyAuth('noauth'), from: chain && chain[0] ? chain[0] : null };
}

export function changed() { persist(); bus.emit('changed'); }
