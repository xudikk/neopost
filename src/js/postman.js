// Postman Collection v2.0/v2.1 va Environment formatlari bilan import/eksport
import { uid, APP_VERSION } from './util.js';
import { newRequest, reqNode, folderNode, collectionNode, emptyAuth, emptyScripts, kv, syncParamsFromUrl, syncPathVars, curVal } from './store.js';
import { RAW_TYPES } from './http.js';

const authVal = (arr, key) => (Array.isArray(arr) ? (arr.find((x) => x.key === key) || {}).value : arr && arr[key]);
const descStr = (d) => (typeof d === 'string' ? d : (d && d.content) || '');
const str = (v) => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export function convertAuth(pa, fallback = 'inherit') {
  const a = emptyAuth(fallback);
  if (!pa) return a;
  if (pa.type === 'noauth') return { ...a, type: 'noauth' };
  if (pa.type === 'bearer') return { ...a, type: 'bearer', token: str(authVal(pa.bearer, 'token')) };
  if (pa.type === 'basic') return { ...a, type: 'basic', username: str(authVal(pa.basic, 'username')), password: str(authVal(pa.basic, 'password')) };
  if (pa.type === 'apikey') return { ...a, type: 'apikey', apiKey: str(authVal(pa.apikey, 'key')), apiValue: str(authVal(pa.apikey, 'value')), apiIn: authVal(pa.apikey, 'in') === 'query' ? 'query' : 'header' };
  if (pa.type === 'oauth2') return { ...a, type: 'oauth2', oauthToken: str(authVal(pa.oauth2, 'accessToken')), oauthPrefix: str(authVal(pa.oauth2, 'headerPrefix')).trim() || 'Bearer',
    oauthGrant: String(authVal(pa.oauth2, 'grant_type') || '').startsWith('password') ? 'password' : 'client_credentials',
    oauthTokenUrl: str(authVal(pa.oauth2, 'accessTokenUrl')), oauthClientId: str(authVal(pa.oauth2, 'clientId')), oauthClientSecret: str(authVal(pa.oauth2, 'clientSecret')),
    oauthScope: str(authVal(pa.oauth2, 'scope')), oauthUser: str(authVal(pa.oauth2, 'username')), oauthPass: str(authVal(pa.oauth2, 'password')),
    oauthClientAuth: authVal(pa.oauth2, 'client_authentication') === 'body' ? 'body' : 'header' };
  return a;
}
function convertEvents(events) {
  const s = emptyScripts();
  for (const ev of events || []) {
    const code = ev.script && ev.script.exec ? [].concat(ev.script.exec).join('\n') : '';
    if (ev.listen === 'prerequest') s.pre = code; else if (ev.listen === 'test') s.post = code;
  }
  return s;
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
function fromItem(it) {
  if (Array.isArray(it.item)) {
    const f = folderNode(it.name || 'New Folder', it.item.map(fromItem));
    f.desc = descStr(it.description); f.auth = convertAuth(it.auth); f.scripts = convertEvents(it.event); f.open = false;
    return f;
  }
  const pr = typeof it.request === 'string' ? { url: it.request } : (it.request || {});
  const r = newRequest(it.name || 'New Request');
  r.desc = descStr(pr.description || it.description);
  r.method = (pr.method || 'GET').toUpperCase();
  r.url = urlFromObj(pr.url);
  r.headers = (pr.header || []).map((x) => ({ key: x.key || '', value: str(x.value), enabled: !x.disabled, desc: descStr(x.description) }));
  if (pr.url && typeof pr.url === 'object' && Array.isArray(pr.url.query)) {
    r.params = pr.url.query.map((q) => ({ key: q.key || '', value: str(q.value), enabled: !q.disabled, desc: descStr(q.description) }));
  } else syncParamsFromUrl(r);
  syncPathVars(r);
  if (pr.url && Array.isArray(pr.url.variable)) {
    for (const v of pr.url.variable) { const p = r.pathVars.find((x) => x.key === v.key); if (p) { p.value = str(v.value); p.desc = descStr(v.description); } }
  }
  const b = pr.body;
  if (b && b.mode && !b.disabled) {
    if (b.mode === 'raw') {
      r.body.mode = 'raw'; r.body.raw = b.raw || '';
      const lang = b.options && b.options.raw && b.options.raw.language;
      r.body.rawType = RAW_TYPES[lang] ? lang : (/^\s*[{[]/.test(r.body.raw) ? 'json' : 'text');
    } else if (b.mode === 'urlencoded') {
      r.body.mode = 'urlencoded';
      r.body.urlencoded = (b.urlencoded || []).map((x) => ({ key: x.key || '', value: str(x.value), enabled: !x.disabled, desc: descStr(x.description) }));
    } else if (b.mode === 'formdata') {
      r.body.mode = 'formdata';
      r.body.formdata = (b.formdata || []).map((x) => ({ key: x.key || '', value: x.type === 'file' ? str(Array.isArray(x.src) ? x.src[0] : x.src) : str(x.value), enabled: !x.disabled, desc: descStr(x.description), type: x.type === 'file' ? 'file' : 'text' }));
    } else if (b.mode === 'file') { r.body.mode = 'binary'; r.body.binary = (b.file && b.file.src) || ''; }
    else if (b.mode === 'graphql') { r.body.mode = 'graphql'; r.body.gqlQuery = (b.graphql && b.graphql.query) || ''; r.body.gqlVars = (b.graphql && b.graphql.variables) || ''; }
  }
  r.auth = convertAuth(pr.auth, 'inherit');
  r.scripts = convertEvents(it.event);
  const n = reqNode(r);
  return n;
}
export function importCollection(json) {
  const info = json.info || {};
  const c = collectionNode(info.name || json.name || 'Imported Collection', (json.item || []).map(fromItem));
  c.desc = descStr(info.description);
  c.auth = convertAuth(json.auth, 'noauth');
  c.scripts = convertEvents(json.event);
  c.vars = (json.variable || []).map((v) => ({ key: v.key || v.id || '', value: str(v.value), enabled: !v.disabled, desc: descStr(v.description), type: v.type === 'secret' ? 'secret' : 'default' }));
  return c;
}
export function importEnvironment(json) {
  return { id: uid(), name: json.name || 'Imported Environment', vars: (json.values || []).map((v) => ({ key: v.key || '', value: str(v.value), enabled: v.enabled !== false, desc: '', type: v.type === 'secret' ? 'secret' : 'default' })) };
}

/* ------------------------------------------------------------ export */
function authOut(a) {
  if (!a || a.type === 'inherit') return undefined;
  const kvs = (o) => Object.entries(o).map(([key, value]) => ({ key, value, type: 'string' }));
  if (a.type === 'noauth') return { type: 'noauth' };
  if (a.type === 'bearer') return { type: 'bearer', bearer: kvs({ token: a.token }) };
  if (a.type === 'basic') return { type: 'basic', basic: kvs({ username: a.username, password: a.password }) };
  if (a.type === 'apikey') return { type: 'apikey', apikey: kvs({ key: a.apiKey, value: a.apiValue, in: a.apiIn }) };
  if (a.type === 'oauth2') return { type: 'oauth2', oauth2: kvs({ accessToken: a.oauthToken, headerPrefix: a.oauthPrefix, addTokenTo: 'header',
    ...(a.oauthTokenUrl ? { grant_type: a.oauthGrant === 'password' ? 'password_credentials' : 'client_credentials', accessTokenUrl: a.oauthTokenUrl, clientId: a.oauthClientId || '', clientSecret: a.oauthClientSecret || '',
      scope: a.oauthScope || '', client_authentication: a.oauthClientAuth || 'header', ...(a.oauthGrant === 'password' ? { username: a.oauthUser || '', password: a.oauthPass || '' } : {}) } : {}) }) };
  return undefined;
}
function eventsOut(s) {
  const ev = [];
  if (s && s.pre && s.pre.trim()) ev.push({ listen: 'prerequest', script: { type: 'text/javascript', exec: s.pre.split('\n'), packages: {} } });
  if (s && s.post && s.post.trim()) ev.push({ listen: 'test', script: { type: 'text/javascript', exec: s.post.split('\n'), packages: {} } });
  return ev.length ? ev : undefined;
}
function urlOut(r) {
  const raw = r.url;
  let rest = raw; let protocol;
  const m = raw.match(/^([a-z][a-z0-9+.-]*):\/\//i);
  if (m) { protocol = m[1]; rest = raw.slice(m[0].length); }
  const [hp] = rest.split('?');
  const segs = hp.split('/');
  const hostPort = segs.shift() || '';
  const pm = hostPort.match(/^(.*?)(?::(\d+))?$/);
  const o = { raw };
  if (protocol) o.protocol = protocol;
  o.host = pm[1].startsWith('{{') ? [pm[1]] : pm[1].split('.');
  if (pm[2]) o.port = pm[2];
  if (segs.length) o.path = segs;
  if (r.params.length) o.query = r.params.map((p) => ({ key: p.key, value: p.value, ...(p.desc ? { description: p.desc } : {}), ...(p.enabled === false ? { disabled: true } : {}) }));
  if (r.pathVars.length) o.variable = r.pathVars.map((p) => ({ key: p.key, value: p.value, ...(p.desc ? { description: p.desc } : {}) }));
  return o;
}
function itemOut(node) {
  if (node.type === 'folder') {
    return { name: node.name, ...(node.desc ? { description: node.desc } : {}), item: node.items.map(itemOut), ...(authOut(node.auth) ? { auth: authOut(node.auth) } : {}), ...(eventsOut(node.scripts) ? { event: eventsOut(node.scripts) } : {}) };
  }
  const r = node.req;
  const req = {
    ...(authOut(r.auth) ? { auth: authOut(r.auth) } : {}),
    method: r.method,
    header: r.headers.filter((x) => x.key).map((x) => ({ key: x.key, value: x.value, type: 'text', ...(x.desc ? { description: x.desc } : {}), ...(x.enabled === false ? { disabled: true } : {}) })),
    url: urlOut(r),
    ...(r.desc ? { description: r.desc } : {}),
  };
  const b = r.body;
  const kvOut = (list) => list.filter((x) => x.key).map((x) => ({ key: x.key, value: x.value, type: 'text', ...(x.enabled === false ? { disabled: true } : {}) }));
  if (b.mode === 'raw') req.body = { mode: 'raw', raw: b.raw, options: { raw: { language: b.rawType } } };
  else if (b.mode === 'urlencoded') req.body = { mode: 'urlencoded', urlencoded: kvOut(b.urlencoded) };
  else if (b.mode === 'formdata') req.body = { mode: 'formdata', formdata: b.formdata.filter((x) => x.key).map((x) => (x.type === 'file' ? { key: x.key, type: 'file', src: x.value } : { key: x.key, value: x.value, type: 'text' })) };
  else if (b.mode === 'binary') req.body = { mode: 'file', file: { src: b.binary } };
  else if (b.mode === 'graphql') req.body = { mode: 'graphql', graphql: { query: b.gqlQuery, variables: b.gqlVars } };
  return { name: r.name, ...(eventsOut(r.scripts) ? { event: eventsOut(r.scripts) } : {}), request: req, response: [] };
}
export function exportCollection(col) {
  return {
    info: { _postman_id: col.id.length === 36 ? col.id : crypto.randomUUID(), name: col.name, ...(col.desc ? { description: col.desc } : {}), schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    item: col.items.map(itemOut),
    ...(authOut(col.auth) && col.auth.type !== 'noauth' ? { auth: authOut(col.auth) } : {}),
    ...(eventsOut(col.scripts) ? { event: eventsOut(col.scripts) } : {}),
    ...(col.vars.length ? { variable: col.vars.map((v) => ({ key: v.key, value: v.value, type: 'string' })) } : {}),
  };
}
export function exportEnvironment(env) {
  return {
    id: crypto.randomUUID(), name: env.name,
    values: env.vars.map((v) => ({ key: v.key, value: v.value, type: v.type === 'secret' ? 'secret' : 'default', enabled: v.enabled !== false })),
    _postman_variable_scope: 'environment', _postman_exported_using: `NeoPost/${APP_VERSION}`,
  };
}
export { curVal };
