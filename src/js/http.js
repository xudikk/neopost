// So'rovni qurish, yuborish (skriptlar bilan), cURL import va kod generatsiya
import { invoke, uid, utf8ToB64, bus, clone, APP_VERSION } from './util.js';
import { S, substitute, effectiveAuth, syncParamsFromUrl, newRequest, kv, makeVarCtx } from './store.js';
import { ScriptSession } from './sandbox.js';

export const RAW_TYPES = { text: 'Text', javascript: 'JavaScript', json: 'JSON', html: 'HTML', xml: 'XML' };
export const RAW_CT = { json: 'application/json', text: 'text/plain', xml: 'application/xml', html: 'text/html', javascript: 'application/javascript' };
export const USER_AGENT = `NeoPostRuntime/${APP_VERSION}`;

/** Postman'dagi "hidden headers" — avtomatik qo'shiladigan headerlar */
export function autoHeaders(req, chain, ctx) {
  const off = (req.settings && req.settings.autoOff) || [];
  const userHas = (k) => req.headers.some((x) => x.enabled !== false && x.key.trim().toLowerCase() === k);
  const out = [];
  const push = (key, value, o = {}) => { if (!userHas(key.toLowerCase())) out.push({ key, value, off: off.includes(key.toLowerCase()), ...o }); };
  const { auth } = effectiveAuth(req, chain);
  const authH = authHeader(auth, ctx);
  if (authH) push('Authorization', authH.display, { info: 'Authorization bo\'limidan avtomatik yaratiladi', hint: 'Bu header Authorization tabida tanlangan auth turidan yaratiladi.', toggleable: true });
  if (S.settings.sendNoCache) push('Cache-Control', 'no-cache', { toggleable: true, hint: 'Server keshlangan javob qaytarmasligi uchun.' });
  const b = req.body;
  if (b.mode === 'raw') push('Content-Type', RAW_CT[b.rawType] || 'text/plain', { toggleable: true, hint: 'Body turiga qarab avtomatik qo\'yiladi. Server ma\'lumot formatini shundan biladi.' });
  else if (b.mode === 'graphql') push('Content-Type', 'application/json', { toggleable: true });
  else if (b.mode === 'urlencoded') push('Content-Type', 'application/x-www-form-urlencoded', { hint: 'form-urlencoded body uchun avtomatik.' });
  else if (b.mode === 'formdata') push('Content-Type', 'multipart/form-data; boundary=<calculated when request is sent>', { hint: 'Fayl yuborish uchun multipart format.' });
  if (b.mode !== 'none') push('Content-Length', '<calculated when request is sent>', { hint: 'Body hajmi baytlarda.' });
  push('Host', '<calculated when request is sent>', { hint: 'URL dagi domen nomi.' });
  push('User-Agent', USER_AGENT, { toggleable: true, hint: 'So\'rov qaysi dasturdan yuborilganini bildiradi.' });
  push('Accept', '*/*', { toggleable: true, hint: 'Qanday formatdagi javobni qabul qilishimiz.' });
  push('Accept-Encoding', 'gzip, deflate, br', { hint: 'Siqilgan javobni qabul qilamiz.' });
  push('Connection', 'keep-alive');
  return out;
}

function authHeader(auth, ctx) {
  const sub = (s) => substitute(s, ctx);
  if (auth.type === 'bearer') return { value: 'Bearer ' + sub(auth.token), display: '<calculated when request is sent>' };
  if (auth.type === 'basic') return { value: 'Basic ' + utf8ToB64(sub(auth.username) + ':' + sub(auth.password)), display: '<calculated when request is sent>' };
  if (auth.type === 'oauth2' && auth.oauthToken) return { value: `${auth.oauthPrefix || 'Bearer'} ${sub(auth.oauthToken)}`.trim(), display: '<calculated when request is sent>' };
  return null;
}

export function normalizeUrl(url) {
  url = url.trim();
  if (url && !/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = 'http://' + url;
  return url;
}

/** Variables hal qilingan, yuborishga tayyor payload */
export function buildPayload(req, ctx, chain) {
  const sub = (s) => substitute(s, ctx);
  let url = sub(req.url || '');
  for (const p of req.pathVars || []) {
    url = url.replace(new RegExp(`/:${p.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=/|\\?|#|$)`, 'g'), () => '/' + sub(p.value));
  }
  url = normalizeUrl(url);
  const headers = req.headers.filter((x) => x.enabled !== false && x.key.trim()).map((x) => ({ key: sub(x.key), value: sub(x.value) }));
  const off = req.settings.autoOff || [];
  const hasUser = (k) => headers.some((x) => x.key.toLowerCase() === k.toLowerCase());
  const { auth } = effectiveAuth(req, chain);
  const ah = authHeader(auth, ctx);
  if (ah && !hasUser('authorization') && !off.includes('authorization')) headers.push({ key: 'Authorization', value: ah.value });
  if (auth.type === 'apikey' && auth.apiKey) {
    if (auth.apiIn === 'query') url += (url.includes('?') ? '&' : '?') + encodeURIComponent(sub(auth.apiKey)) + '=' + encodeURIComponent(sub(auth.apiValue));
    else if (!hasUser(sub(auth.apiKey))) headers.push({ key: sub(auth.apiKey), value: sub(auth.apiValue) });
  }
  if (S.settings.sendNoCache && !hasUser('cache-control') && !off.includes('cache-control')) headers.push({ key: 'Cache-Control', value: 'no-cache' });
  if (!hasUser('user-agent') && !off.includes('user-agent')) headers.push({ key: 'User-Agent', value: USER_AGENT });
  if (!hasUser('accept') && !off.includes('accept')) headers.push({ key: 'Accept', value: '*/*' });
  const b = req.body;
  let body = { mode: 'none' };
  if (b.mode === 'raw') {
    body = { mode: 'raw', content: sub(b.raw) };
    if (!hasUser('content-type') && !off.includes('content-type')) headers.push({ key: 'Content-Type', value: RAW_CT[b.rawType] || 'text/plain' });
  } else if (b.mode === 'graphql') {
    let vars = {}; try { vars = b.gqlVars.trim() ? JSON.parse(sub(b.gqlVars)) : {}; } catch { vars = {}; }
    body = { mode: 'raw', content: JSON.stringify({ query: sub(b.gqlQuery), variables: vars }) };
    if (!hasUser('content-type') && !off.includes('content-type')) headers.push({ key: 'Content-Type', value: 'application/json' });
  } else if (b.mode === 'urlencoded') {
    body = { mode: 'urlencoded', fields: b.urlencoded.filter((x) => x.enabled !== false && x.key).map((x) => ({ key: sub(x.key), value: sub(x.value) })) };
  } else if (b.mode === 'formdata') {
    body = { mode: 'formdata', fields: b.formdata.filter((x) => x.enabled !== false && x.key).map((x) => ({ key: sub(x.key), value: x.type === 'file' ? x.value : sub(x.value), type: x.type || 'text', contentType: '' })) };
  } else if (b.mode === 'binary' && b.binary) body = { mode: 'binary', path: b.binary };
  const set = req.settings || {};
  return {
    id: uid(), method: req.method, url, headers, body,
    timeoutMs: set.timeout != null ? set.timeout : S.settings.timeout,
    followRedirects: set.followRedirects !== false && S.settings.followRedirects,
    verifySsl: set.verifySsl != null ? set.verifySsl : S.settings.verifySsl,
    maxRedirects: S.settings.maxRedirects,
    proxy: sub(S.settings.proxy || ''),
  };
}

const CANCELLED = 'Request cancelled';
/** Haqiqiy HTTP yuborish (Rust). Brauzerda sinash uchun fetch zaxirasi. */
export async function httpSend(p, signal) {
  if (signal && signal.aborted) throw new Error(CANCELLED);
  if (invoke) {
    const stop = () => invoke('cancel_request', { id: p.id });
    if (signal) signal.addEventListener('abort', stop, { once: true });
    try { return await invoke('send_request', { req: p }); } finally { if (signal) signal.removeEventListener('abort', stop); }
  }
  const t0 = performance.now();
  const init = { method: p.method, headers: {}, signal };
  p.headers.forEach((x) => { if (!/^(user-agent|cache-control)$/i.test(x.key)) init.headers[x.key] = x.value; });
  if (p.body.mode === 'raw') init.body = p.body.content;
  else if (p.body.mode === 'urlencoded') init.body = new URLSearchParams(p.body.fields.map((f) => [f.key, f.value]));
  else if (p.body.mode === 'formdata') { const fd = new FormData(); p.body.fields.forEach((f) => fd.append(f.key, f.value)); init.body = fd; }
  const res = await fetch(p.url, init);
  const t1 = performance.now();
  const text = await res.text();
  const t2 = performance.now();
  return {
    status: res.status, statusText: res.statusText, headers: [...res.headers], body: text, isBase64: false,
    contentType: res.headers.get('content-type') || '', size: new Blob([text]).size, headersSize: [...res.headers].reduce((a, [k, v]) => a + k.length + v.length + 4, 0),
    timeMs: Math.round(t2 - t0), ttfbMs: Math.round(t1 - t0), downloadMs: Math.round(t2 - t1), finalUrl: res.url, httpVersion: 'HTTP/1.1', remoteAddr: '', sentBodySize: 0,
  };
}

/** OAuth 2.0 access token olish (client credentials / password) */
export async function fetchOAuthToken(a, ctx) {
  const sub = (k) => substitute(a[k] || '', ctx).trim();
  const r = newRequest('OAuth token');
  r.method = 'POST'; r.url = sub('oauthTokenUrl');
  if (!r.url) throw new Error('Access Token URL is required');
  r.auth.type = 'noauth';
  const f = [['grant_type', a.oauthGrant === 'password' ? 'password' : 'client_credentials']];
  if (a.oauthGrant === 'password') f.push(['username', sub('oauthUser')], ['password', substitute(a.oauthPass || '', ctx)]);
  if (sub('oauthScope')) f.push(['scope', sub('oauthScope')]);
  const id = sub('oauthClientId'); const secret = sub('oauthClientSecret');
  if (a.oauthClientAuth === 'body') { if (id) f.push(['client_id', id]); if (secret) f.push(['client_secret', secret]); } else if (id) r.headers.push(kv('Authorization', 'Basic ' + utf8ToB64(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`)));
  r.headers.push(kv('Accept', 'application/json'));
  const payload = buildPayload(r, ctx, []);
  payload.body = { mode: 'urlencoded', fields: f.map(([key, value]) => ({ key, value })) };
  const log = (x) => bus.emit('console', { kind: 'request', payload, ts: Date.now(), ...x });
  let res;
  try { res = await httpSend(payload); } catch (e) { const error = String((e && e.message) || e); log({ error }); throw new Error(error); }
  log({ response: res });
  let j = null; try { j = JSON.parse(res.body); } catch { /* json emas */ }
  if (!j || !j.access_token) throw new Error((j && (j.error_description || j.error)) || `Server returned ${res.status} without access_token`);
  return { token: j.access_token, type: j.token_type || '', expiresIn: j.expires_in };
}

/** pm.sendRequest uchun obyekt/URL dan payload */
function payloadFromScriptOpt(opt, ctx) {
  if (typeof opt === 'string') opt = { url: opt };
  const r = newRequest();
  r.method = (opt.method || 'GET').toUpperCase();
  r.url = typeof opt.url === 'string' ? opt.url : String(opt.url);
  const hdr = opt.header || opt.headers;
  if (Array.isArray(hdr)) r.headers = hdr.map((x) => kv(x.key, String(x.value)));
  else if (hdr && typeof hdr === 'object') r.headers = Object.entries(hdr).map(([k, v]) => kv(k, String(v)));
  if (opt.body) {
    const b = opt.body;
    if (b.mode === 'raw') { r.body.mode = 'raw'; r.body.raw = typeof b.raw === 'string' ? b.raw : JSON.stringify(b.raw); r.body.rawType = (b.options && b.options.raw && b.options.raw.language) || (/^\s*[{[]/.test(r.body.raw) ? 'json' : 'text'); }
    else if (b.mode === 'urlencoded') { r.body.mode = 'urlencoded'; r.body.urlencoded = (b.urlencoded || []).map((x) => kv(x.key, String(x.value))); }
    else if (b.mode === 'formdata') { r.body.mode = 'formdata'; r.body.formdata = (b.formdata || []).map((x) => kv(x.key, String(x.value), { type: 'text' })); }
  }
  r.auth.type = 'noauth';
  return buildPayload(r, ctx, []);
}

/**
 * To'liq bajarish zanjiri (Postman tartibida):
 * Collection pre → Folder pre → Request pre → HTTP → Collection test → Folder test → Request test
 * opts: {req, chain, nodeId, data, local, iteration, iterationCount, signal(AbortSignal), scripts(ScriptSession)}
 */
export async function executeRequest(opts) {
  // Runner bitta kolleksiya uchun bitta sessiya beradi — har so'rovda yangi Worker ochilmaydi
  if (opts.scripts) return runChain(opts, opts.scripts);
  const scripts = new ScriptSession(opts.signal);
  try { return await runChain(opts, scripts); } finally { scripts.dispose(); }
}
async function runChain(opts, scripts) {
  const req = clone(opts.req);
  const chain = opts.chain || [];
  const ctx = makeVarCtx(chain[0], { data: opts.data, local: opts.local || {} });
  const tests = [];
  const info = { iteration: opts.iteration || 0, iterationCount: opts.iterationCount || 1, requestName: req.name, requestId: opts.nodeId || '' };
  const result = { tests, scriptErrors: [], payload: null, response: null, error: null, skipped: false };
  let skip = false;
  const runner = { setNext: (n) => { result.nextRequest = n; }, skip: () => { skip = true; } };
  const sendRequest = async (o) => { const p = payloadFromScriptOpt(o, ctx); const res = await httpSend(p, opts.signal); bus.emit('console', { kind: 'request', payload: p, response: res, ts: Date.now(), viaScript: true }); return res; };

  // pre-request
  const preSrc = { name: req.name, method: req.method, url: req.url, headers: req.headers, body: req.body };
  const owners = [...chain, { name: req.name, scripts: req.scripts, isReq: true }];
  for (const n of owners) {
    const code = n.scripts && n.scripts.pre;
    if (!code || !code.trim()) continue;
    const r = await scripts.run({ event: 'prerequest', code, source: n.isReq ? req.name : n.name, request: preSrc, response: null, ctx, tests, info, runner, sendRequest });
    if (r.cancelled) { result.error = CANCELLED; result.cancelled = true; return result; }
    if (r.error) { result.scriptErrors.push(r.error); result.error = r.error; result.phase = 'prerequest'; return result; }
    if (skip) { result.skipped = true; return result; }
  }
  req.method = preSrc.method; req.url = preSrc.url;

  const payload = buildPayload(req, ctx, chain);
  result.payload = payload;
  try {
    result.response = await httpSend(payload, opts.signal);
  } catch (e) {
    result.error = opts.signal && opts.signal.aborted ? CANCELLED : typeof e === 'string' ? e : (e && e.message) || String(e);
    result.cancelled = result.error === CANCELLED;
    bus.emit('console', { kind: 'request', payload, error: result.error, ts: Date.now() });
    return result;
  }
  bus.emit('console', { kind: 'request', payload, response: result.response, ts: Date.now() });

  // post-response (tests)
  const postSrc = { name: req.name, method: payload.method, url: payload.url, headers: payload.headers.map((x) => ({ ...x, enabled: true })), body: payload.body };
  for (const n of owners) {
    const code = n.scripts && n.scripts.post;
    if (!code || !code.trim()) continue;
    const r = await scripts.run({ event: 'test', code, source: n.isReq ? req.name : n.name, request: postSrc, response: result.response, ctx, tests, info, runner, sendRequest });
    if (r.cancelled) break;
    if (r.error) result.scriptErrors.push(r.error);
  }
  result.ctx = ctx;
  return result;
}

/* ------------------------------------------------------------ cURL */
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
const safeDecode = (s) => { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; } };
export function parseCurl(text) {
  const tk = shellSplit(text.replace(/\\\r?\n/g, ' ').replace(/\^\r?\n/g, ' ').replace(/`\r?\n/g, ' ').replace(/\^"/g, '"').trim());
  if (!tk.length || !/^curl(\.exe)?$/i.test(tk[0])) return null;
  const r = newRequest();
  r.auth.type = 'noauth';
  let method = null; const data = []; const form = []; let getMode = false;
  for (let i = 1; i < tk.length; i++) {
    let a = tk[i]; let val = null;
    const eq = a.startsWith('--') ? a.indexOf('=') : -1;
    if (eq > 0) { val = a.slice(eq + 1); a = a.slice(0, eq); }
    const next = () => (val != null ? val : tk[++i]);
    switch (a) {
      case '-X': case '--request': method = (next() || '').toUpperCase(); break;
      case '-H': case '--header': { const hv = next() || ''; const j = hv.indexOf(':'); if (j > 0) r.headers.push(kv(hv.slice(0, j).trim(), hv.slice(j + 1).trim())); break; }
      case '-d': case '--data': case '--data-raw': case '--data-binary': case '--data-ascii': case '--data-urlencode': data.push(next() || ''); break;
      case '-F': case '--form': case '--form-string': form.push(next() || ''); break;
      case '-u': case '--user': { const u = next() || ''; const j = u.indexOf(':'); r.auth = { ...r.auth, type: 'basic', username: j < 0 ? u : u.slice(0, j), password: j < 0 ? '' : u.slice(j + 1) }; break; }
      case '-A': case '--user-agent': r.headers.push(kv('User-Agent', next() || '')); break;
      case '-b': case '--cookie': r.headers.push(kv('Cookie', next() || '')); break;
      case '-e': case '--referer': r.headers.push(kv('Referer', next() || '')); break;
      case '--url': r.url = next() || ''; break;
      case '-k': case '--insecure': r.settings.verifySsl = false; break;
      case '-G': case '--get': getMode = true; break;
      case '-I': case '--head': method = 'HEAD'; break;
      case '-o': case '--output': case '-m': case '--max-time': case '--connect-timeout': case '-w': case '--write-out': case '-x': case '--proxy': next(); break;
      default: if (!a.startsWith('-') && !r.url) r.url = tk[i];
    }
  }
  const ctH = r.headers.find((x) => x.key.toLowerCase() === 'content-type');
  const ct = ctH ? ctH.value.toLowerCase() : '';
  const authH = r.headers.find((x) => x.key.toLowerCase() === 'authorization' && /^bearer\s/i.test(x.value));
  if (authH) { r.auth = { ...r.auth, type: 'bearer', token: authH.value.replace(/^bearer\s+/i, '') }; r.headers.splice(r.headers.indexOf(authH), 1); }
  if (form.length) {
    r.body.mode = 'formdata';
    r.body.formdata = form.map((f) => {
      const j = f.indexOf('='); const k = f.slice(0, j); let v = f.slice(j + 1);
      if (v.startsWith('@')) { v = v.slice(1).replace(/^"|"$/g, '').split(';')[0]; return kv(k, v, { type: 'file' }); }
      return kv(k, v, { type: 'text' });
    });
  } else if (data.length && getMode) {
    r.url += (r.url.includes('?') ? '&' : '?') + data.join('&');
  } else if (data.length) {
    const joined = data.join('&');
    if (ct.includes('x-www-form-urlencoded') || (!ct && /^[^{[<\s][^=\s]*=/.test(joined))) {
      r.body.mode = 'urlencoded';
      r.body.urlencoded = joined.split('&').map((p) => { const j = p.indexOf('='); return j < 0 ? kv(p, '') : kv(p.slice(0, j), safeDecode(p.slice(j + 1))); });
      if (ctH) r.headers.splice(r.headers.indexOf(ctH), 1);
    } else {
      r.body.mode = 'raw'; r.body.raw = joined;
      let isJson = ct.includes('json');
      try { const j = JSON.parse(joined); isJson = true; r.body.raw = JSON.stringify(j, null, 4); } catch { /* json emas */ }
      r.body.rawType = isJson ? 'json' : ct.includes('xml') ? 'xml' : 'text';
      if (ctH && ctH.value.toLowerCase().startsWith(RAW_CT[r.body.rawType])) r.headers.splice(r.headers.indexOf(ctH), 1);
    }
  }
  r.method = method || ((data.length || form.length) && !getMode ? 'POST' : 'GET');
  r.name = r.url.replace(/^https?:\/\//, '').split('?')[0] || 'Imported cURL';
  syncParamsFromUrl(r);
  return r;
}

/* ------------------------------------------------------------ code snippets */
const shq = (s) => `'${String(s).replace(/'/g, '\'\\\'\'')}'`;
const js = (s) => JSON.stringify(s);
export const SNIPPET_LANGS = [
  ['curl', 'cURL'], ['http', 'HTTP'], ['fetch', 'JavaScript - Fetch'], ['axios', 'NodeJs - Axios'],
  ['python', 'Python - Requests'], ['php', 'PHP - cURL'], ['csharp', 'C# - HttpClient'], ['go', 'Go - Native'],
];
export function genCode(lang, p) {
  const H = p.headers.filter((x) => !/^(user-agent|cache-control|accept)$/i.test(x.key) || !['*/*', 'no-cache', USER_AGENT].includes(x.value));
  const b = p.body;
  const bodyStr = b.mode === 'raw' ? b.content : b.mode === 'urlencoded' ? b.fields.map((f) => `${encodeURIComponent(f.key)}=${encodeURIComponent(f.value)}`).join('&') : '';
  if (lang === 'curl') {
    const L = [`curl --location${p.method !== 'GET' || b.mode !== 'none' ? (p.method === 'GET' ? ' --request GET' : p.method === 'POST' && b.mode !== 'none' ? '' : ` --request ${p.method}`) : ''} ${shq(p.url)}`];
    if (!p.verifySsl) L[0] += ' --insecure';
    H.forEach((x) => L.push(`--header ${shq(x.key + ': ' + x.value)}`));
    if (b.mode === 'raw') L.push(`--data ${shq(b.content)}`);
    else if (b.mode === 'urlencoded') b.fields.forEach((f) => L.push(`--data-urlencode ${shq(f.key + '=' + f.value)}`));
    else if (b.mode === 'formdata') b.fields.forEach((f) => L.push(`--form ${shq(f.type === 'file' ? `${f.key}=@"${f.value}"` : `${f.key}="${f.value}"`)}`));
    else if (b.mode === 'binary') L.push(`--data-binary ${shq('@' + b.path)}`);
    return L.join(' \\\n');
  }
  if (lang === 'http') {
    let u; try { u = new URL(p.url); } catch { u = { pathname: p.url, search: '', host: '' }; }
    let s = `${p.method} ${u.pathname}${u.search} HTTP/1.1\nHost: ${u.host}\n`;
    H.forEach((x) => { s += `${x.key}: ${x.value}\n`; });
    if (b.mode === 'urlencoded') s += 'Content-Type: application/x-www-form-urlencoded\n';
    if (bodyStr) s += `Content-Length: ${new Blob([bodyStr]).size}\n\n${bodyStr}`;
    return s;
  }
  if (lang === 'fetch') {
    let s = '';
    if (H.length) { s += 'const myHeaders = new Headers();\n'; H.forEach((x) => { s += `myHeaders.append(${js(x.key)}, ${js(x.value)});\n`; }); s += '\n'; }
    let bodyName = null;
    if (b.mode === 'raw') { s += `const raw = ${b.content.includes('\n') ? '`' + b.content.replace(/`/g, '\\`').replace(/\$\{/g, '\\${') + '`' : js(b.content)};\n\n`; bodyName = 'raw'; }
    else if (b.mode === 'urlencoded') { s += 'const urlencoded = new URLSearchParams();\n' + b.fields.map((f) => `urlencoded.append(${js(f.key)}, ${js(f.value)});`).join('\n') + '\n\n'; bodyName = 'urlencoded'; }
    else if (b.mode === 'formdata') { s += 'const formdata = new FormData();\n' + b.fields.map((f) => (f.type === 'file' ? `formdata.append(${js(f.key)}, fileInput.files[0], ${js(f.value.split(/[\\/]/).pop())});` : `formdata.append(${js(f.key)}, ${js(f.value)});`)).join('\n') + '\n\n'; bodyName = 'formdata'; }
    s += `const requestOptions = {\n  method: ${js(p.method)},\n${H.length ? '  headers: myHeaders,\n' : ''}${bodyName ? `  body: ${bodyName},\n` : ''}  redirect: "follow"\n};\n\n`;
    s += `fetch(${js(p.url)}, requestOptions)\n  .then((response) => response.text())\n  .then((result) => console.log(result))\n  .catch((error) => console.error(error));`;
    return s;
  }
  if (lang === 'axios') {
    let s = 'const axios = require(\'axios\');\n';
    let data = null;
    if (b.mode === 'raw') { try { data = 'JSON.stringify(' + JSON.stringify(JSON.parse(b.content), null, 2).replace(/\n/g, '\n') + ')'; } catch { data = js(b.content); } }
    else if (b.mode === 'urlencoded') { s += 'const qs = require(\'qs\');\n'; data = `qs.stringify({\n${b.fields.map((f) => `  ${js(f.key)}: ${js(f.value)}`).join(',\n')}\n})`; }
    else if (b.mode === 'formdata') { s += 'const FormData = require(\'form-data\');\nconst fs = require(\'fs\');\nconst data = new FormData();\n' + b.fields.map((f) => (f.type === 'file' ? `data.append(${js(f.key)}, fs.createReadStream(${js(f.value)}));` : `data.append(${js(f.key)}, ${js(f.value)});`)).join('\n') + '\n'; data = 'data'; }
    if (data && data !== 'data') s += `let data = ${data};\n`;
    s += `\nlet config = {\n  method: ${js(p.method.toLowerCase())},\n  maxBodyLength: Infinity,\n  url: ${js(p.url)},\n  headers: { ${H.map((x) => `\n    ${js(x.key)}: ${js(x.value)}`).join(',')}${H.length ? '\n  ' : ''}}${data ? ',\n  data : data' : ''}\n};\n\n`;
    s += 'axios.request(config)\n.then((response) => {\n  console.log(JSON.stringify(response.data));\n})\n.catch((error) => {\n  console.log(error);\n});';
    return s;
  }
  if (lang === 'python') {
    let s = `import requests\n\nurl = ${js(p.url)}\n\n`;
    let args = '';
    if (b.mode === 'raw') { s += `payload = ${b.content.includes('\n') ? '"""' + b.content + '"""' : js(b.content)}\n`; args = ', data=payload'; }
    else if (b.mode === 'urlencoded') { s += `payload = ${js(bodyStr)}\n`; args = ', data=payload'; }
    else if (b.mode === 'formdata') {
      s += `payload = {${b.fields.filter((f) => f.type !== 'file').map((f) => `${js(f.key)}: ${js(f.value)}`).join(', ')}}\n`;
      s += `files = [\n${b.fields.filter((f) => f.type === 'file').map((f) => `  (${js(f.key)}, (${js(f.value.split(/[\\/]/).pop())}, open(${js(f.value)}, 'rb')))`).join(',\n')}\n]\n`;
      args = ', data=payload, files=files';
    } else s += 'payload = {}\n';
    s += `headers = {${H.map((x) => `\n  ${js(x.key)}: ${js(x.value)}`).join(',')}${H.length ? '\n' : ''}}\n\n`;
    s += `response = requests.request(${js(p.method)}, url, headers=headers${args || ', data=payload'}${p.verifySsl ? '' : ', verify=False'})\n\nprint(response.text)\n`;
    return s;
  }
  if (lang === 'php') {
    let s = `<?php\n\n$curl = curl_init();\n\ncurl_setopt_array($curl, array(\n  CURLOPT_URL => ${js(p.url)},\n  CURLOPT_RETURNTRANSFER => true,\n  CURLOPT_ENCODING => '',\n  CURLOPT_MAXREDIRS => 10,\n  CURLOPT_TIMEOUT => 0,\n  CURLOPT_FOLLOWLOCATION => true,\n  CURLOPT_HTTP_VERSION => CURL_HTTP_VERSION_1_1,\n  CURLOPT_CUSTOMREQUEST => '${p.method}',\n`;
    if (b.mode === 'raw' || b.mode === 'urlencoded') s += `  CURLOPT_POSTFIELDS => '${bodyStr.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}',\n`;
    else if (b.mode === 'formdata') s += `  CURLOPT_POSTFIELDS => array(${b.fields.map((f) => (f.type === 'file' ? `'${f.key}'=> new CURLFILE('${f.value}')` : `'${f.key}' => '${f.value}'`)).join(',')}),\n`;
    if (H.length) s += `  CURLOPT_HTTPHEADER => array(\n${H.map((x) => `    '${x.key}: ${x.value.replace(/'/g, "\\'")}'`).join(',\n')}\n  ),\n`;
    s += '));\n\n$response = curl_exec($curl);\n\ncurl_close($curl);\necho $response;\n';
    return s;
  }
  if (lang === 'csharp') {
    let s = `var client = new HttpClient();\nvar request = new HttpRequestMessage(HttpMethod.${p.method[0] + p.method.slice(1).toLowerCase()}, ${js(p.url)});\n`;
    H.filter((x) => x.key.toLowerCase() !== 'content-type').forEach((x) => { s += `request.Headers.Add(${js(x.key)}, ${js(x.value)});\n`; });
    const ct = (H.find((x) => x.key.toLowerCase() === 'content-type') || {}).value;
    if (b.mode === 'raw') s += `var content = new StringContent(${js(b.content)}, null, ${js(ct || 'text/plain')});\nrequest.Content = content;\n`;
    else if (b.mode === 'urlencoded') s += `var collection = new List<KeyValuePair<string, string>>();\n${b.fields.map((f) => `collection.Add(new(${js(f.key)}, ${js(f.value)}));`).join('\n')}\nvar content = new FormUrlEncodedContent(collection);\nrequest.Content = content;\n`;
    else if (b.mode === 'formdata') s += `var content = new MultipartFormDataContent();\n${b.fields.map((f) => (f.type === 'file' ? `content.Add(new StreamContent(File.OpenRead(${js(f.value)})), ${js(f.key)}, ${js(f.value.split(/[\\/]/).pop())});` : `content.Add(new StringContent(${js(f.value)}), ${js(f.key)});`)).join('\n')}\nrequest.Content = content;\n`;
    s += 'var response = await client.SendAsync(request);\nresponse.EnsureSuccessStatusCode();\nConsole.WriteLine(await response.Content.ReadAsStringAsync());\n';
    return s;
  }
  if (lang === 'go') {
    let s = 'package main\n\nimport (\n  "fmt"\n';
    if (bodyStr) s += '  "strings"\n';
    s += `  "net/http"\n  "io"\n)\n\nfunc main() {\n\n  url := ${js(p.url)}\n  method := ${js(p.method)}\n\n`;
    if (bodyStr) s += `  payload := strings.NewReader(${'`' + bodyStr.replace(/`/g, '` + "`" + `') + '`'})\n\n`;
    s += `  client := &http.Client {\n  }\n  req, err := http.NewRequest(method, url, ${bodyStr ? 'payload' : 'nil'})\n\n  if err != nil {\n    fmt.Println(err)\n    return\n  }\n`;
    H.forEach((x) => { s += `  req.Header.Add(${js(x.key)}, ${js(x.value)})\n`; });
    if (b.mode === 'urlencoded') s += '  req.Header.Add("Content-Type", "application/x-www-form-urlencoded")\n';
    s += '\n  res, err := client.Do(req)\n  if err != nil {\n    fmt.Println(err)\n    return\n  }\n  defer res.Body.Close()\n\n  body, err := io.ReadAll(res.Body)\n  if err != nil {\n    fmt.Println(err)\n    return\n  }\n  fmt.Println(string(body))\n}';
    return s;
  }
  return '';
}

/** Xato xabariga o'zbekcha yo'l-yo'riq */
export function errorHint(msg) {
  const m = String(msg).toLowerCase();
  if (m.includes('10061') || m.includes('connection refused') || m.includes('actively refused') || m.includes('econnrefused')) return ['Could not connect to the server', 'Server ishlamayapti yoki port noto\'g\'ri. Server yoqilganini (masalan, python manage.py runserver) va manzildagi portni tekshiring.'];
  if (m.includes('dns') || m.includes('11001') || m.includes('no such host') || m.includes('failed to lookup') || m.includes('enotfound')) return ['Could not resolve host', 'Domen topilmadi. URL\'da xato yo\'qligini va internet ulanganini tekshiring.'];
  if (m.includes('timed out') || m.includes('timeout')) return ['Request timed out', 'Server javob bermadi. Settings\'da timeout\'ni oshiring yoki server ishini tekshiring.'];
  if (m.includes('proxy')) return ['Proxy error', 'Proksiga ulanib bo\'lmadi. Settings → Proxy manzilini tekshiring yoki bo\'sh qoldiring.'];
  if (m.includes('certificate') || m.includes('ssl') || m.includes('tls')) return ['SSL Error', 'SSL sertifikat xatosi. Lokal server bo\'lsa: Settings → "SSL certificate verification" ni o\'chiring.'];
  if (m.includes('relative url') || m.includes('invalid url') || m.includes('builder error') || m.includes('empty host')) return ['Invalid URL', 'URL noto\'g\'ri yozilgan. Masalan: http://127.0.0.1:8000/api/users'];
  if (m.includes('failed to fetch')) return ['Could not send request', 'Brauzer rejimida CORS cheklovi. Desktop ilovada bunday cheklov yo\'q.'];
  if (m.includes('cancel')) return ['Request cancelled', ''];
  return ['Could not send request', ''];
}
