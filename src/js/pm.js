// Postman skript API'si (pm.*): Pre-request va Post-response (Tests) skriptlar.
// Worker ichida ishlaydi, shuning uchun DOM'ga va util.js/store.js ga bog'lanmaydi.
import { kv, curVal, substituteIn, resolveIn } from './vars.js';

class AssertionError extends Error { constructor(m) { super(m); this.name = 'AssertionError'; } }

function fmt(v) {
  if (typeof v === 'string') return `'${v.length > 80 ? v.slice(0, 80) + '…' : v}'`;
  if (v === undefined) return 'undefined';
  if (typeof v === 'function') return '[Function]';
  try { const s = JSON.stringify(v); return s.length > 100 ? s.slice(0, 100) + '…' : s; } catch { return String(v); }
}
function typeOf(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (v instanceof RegExp) return 'regexp';
  if (v instanceof Date) return 'date';
  return typeof v;
}
export function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return Number.isNaN(a) && Number.isNaN(b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a); const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => deepEqual(a[k], b[k]));
}
function getPath(obj, path) {
  if (path == null || path === '') return { found: true, value: obj };
  const parts = String(path).replace(/\[(\w+)\]/g, '.$1').split('.').filter(Boolean);
  let cur = obj;
  for (const p of parts) {
    if (cur == null || !(p in Object(cur))) return { found: false };
    cur = cur[p];
  }
  return { found: true, value: cur };
}
function isSubset(sub, sup) {
  if (typeOf(sub) !== 'object' || typeOf(sup) !== 'object') return deepEqual(sub, sup);
  return Object.keys(sub).every((k) => k in sup && deepEqual(sub[k], sup[k]));
}

/** Chai'ning eng ko'p ishlatiladigan qismi */
export function expect(actual, isResp = false) {
  const flags = { contains: false, not: false, deep: false, any: false, all: false, nested: false, own: false, length: false };
  const A = {};
  const check = (pass, msg, negMsg) => {
    if (flags.not ? pass : !pass) throw new AssertionError(flags.not ? negMsg : msg);
    return A;
  };
  const words = ['to', 'be', 'been', 'is', 'that', 'which', 'and', 'has', 'have', 'with', 'at', 'of', 'same', 'but', 'does', 'still', 'also'];
  words.forEach((w) => Object.defineProperty(A, w, { get: () => A }));
  const flag = (name, key) => Object.defineProperty(A, name, { get: () => { flags[key || name] = key === 'not' ? !flags.not : true; return A; } });
  flag('not', 'not'); flag('deep'); flag('any'); flag('all'); flag('nested'); flag('own');
  /** Chai'dagi kabi ham funksiya, ham zanjir: .include(x) va .include.keys(...) */
  const both = (names, fn, onChain) => names.forEach((n) => Object.defineProperty(A, n, { get: () => new Proxy(fn, { get: (_, k) => { onChain(); return A[k]; } }) }));
  const sub = () => (flags.length ? (actual == null ? undefined : actual.length) : actual);
  const getter = (name, fn) => Object.defineProperty(A, name, { get: fn });

  if (isResp) {
    const R = actual;
    const codeIs = (fnc, desc) => () => check(fnc(R.code), `expected response code to be ${desc} but found ${R.code}`, `expected response code to not be ${desc} but found ${R.code}`);
    getter('ok', codeIs((c) => c >= 200 && c < 300, '2XX'));
    getter('success', codeIs((c) => c >= 200 && c < 300, '2XX'));
    getter('info', codeIs((c) => c >= 100 && c < 200, '1XX'));
    getter('redirection', codeIs((c) => c >= 300 && c < 400, '3XX'));
    getter('clientError', codeIs((c) => c >= 400 && c < 500, '4XX'));
    getter('serverError', codeIs((c) => c >= 500, '5XX'));
    getter('error', codeIs((c) => c >= 400, '4XX or 5XX'));
    getter('accepted', codeIs((c) => c === 202, '202'));
    getter('badRequest', codeIs((c) => c === 400, '400'));
    getter('unauthorized', codeIs((c) => c === 401, '401'));
    getter('forbidden', codeIs((c) => c === 403, '403'));
    getter('notFound', codeIs((c) => c === 404, '404'));
    getter('rateLimited', codeIs((c) => c === 429, '429'));
    getter('json', () => { let ok = true; try { JSON.parse(R.text()); } catch { ok = false; } return check(ok, 'expected response body to be a valid json', 'expected response body to not be a valid json'); });
    getter('withBody', () => check(R.text().length > 0, 'expected response to have content in body', 'expected response to not have content in body'));
    A.status = (s) => (typeof s === 'number'
      ? check(R.code === s, `expected response to have status code ${s} but got ${R.code}`, `expected response to not have status code ${s}`)
      : check(R.status === s, `expected response to have status reason '${s}' but got '${R.status}'`, `expected response to not have status reason '${s}'`));
    A.header = (k, v) => {
      const has = R.headers.has(k);
      if (v === undefined) return check(has, `expected response to have header with key '${k}'`, `expected response to not have header with key '${k}'`);
      const got = R.headers.get(k);
      return check(got === String(v), `expected '${k}' response header to be '${v}' but got '${got}'`, `expected '${k}' response header to not be '${v}'`);
    };
    A.body = (b) => {
      if (b === undefined) return check(R.text().length > 0, 'expected response to have content in body', 'expected response to not have content in body');
      if (typeof b === 'string') return check(R.text() === b, `expected response body to equal '${b}'`, `expected response body to not equal '${b}'`);
      if (b instanceof RegExp) return check(b.test(R.text()), `expected response body to match ${b}`, `expected response body to not match ${b}`);
      let j; try { j = R.json(); } catch { j = undefined; }
      return check(deepEqual(j, b), `expected response body json to equal ${fmt(b)} but got ${fmt(j)}`, `expected response body json to not equal ${fmt(b)}`);
    };
    A.jsonBody = (path, val) => {
      let j; try { j = R.json(); } catch { return check(false, 'expected response body to be a valid json', ''); }
      if (path === undefined) return check(true, '', 'expected response to not have a json body');
      if (typeof path === 'object') return check(deepEqual(j, path), `expected response body json to equal ${fmt(path)}`, `expected response body json to not equal ${fmt(path)}`);
      const r = getPath(j, path);
      if (val === undefined) return check(r.found, `expected ${fmt(j)} to have nested property '${path}'`, `expected response to not have json property '${path}'`);
      return check(r.found && deepEqual(r.value, val), `expected response body json at "${path}" to contain ${fmt(val)} but got ${fmt(r.value)}`, `expected json at "${path}" to not contain ${fmt(val)}`);
    };
    A.jsonSchema = (schema) => { let j; try { j = R.json(); } catch { j = undefined; } const errs = validateSchema(j, schema, '$'); return check(!errs.length, `expected response body to satisfy schema but found errors: ${errs.join(', ')}`, 'expected response body to not satisfy schema'); };
    A.cookie = (name, val) => {
      const c = R.cookies.get(name);
      if (val === undefined) return check(c !== undefined, `expected response to have cookie '${name}'`, `expected response to not have cookie '${name}'`);
      return check(c === val, `expected cookie '${name}' to have value '${val}' but got '${c}'`, `expected cookie '${name}' to not have value '${val}'`);
    };
    return A;
  }

  getter('ok', () => check(!!actual, `expected ${fmt(actual)} to be truthy`, `expected ${fmt(actual)} to be falsy`));
  getter('true', () => check(actual === true, `expected ${fmt(actual)} to be true`, `expected ${fmt(actual)} to be false`));
  getter('false', () => check(actual === false, `expected ${fmt(actual)} to be false`, `expected ${fmt(actual)} to be true`));
  getter('null', () => check(actual === null, `expected ${fmt(actual)} to be null`, `expected ${fmt(actual)} not to be null`));
  getter('undefined', () => check(actual === undefined, `expected ${fmt(actual)} to be undefined`, `expected ${fmt(actual)} not to be undefined`));
  getter('NaN', () => check(Number.isNaN(actual), `expected ${fmt(actual)} to be NaN`, `expected ${fmt(actual)} not to be NaN`));
  getter('exist', () => check(actual != null, `expected ${fmt(actual)} to exist`, `expected ${fmt(actual)} to not exist`));
  getter('empty', () => {
    const t = typeOf(actual);
    const n = t === 'string' || t === 'array' ? actual.length : t === 'object' ? Object.keys(actual).length : t === 'map' ? actual.size : NaN;
    return check(n === 0, `expected ${fmt(actual)} to be empty`, `expected ${fmt(actual)} not to be empty`);
  });
  const lenFn = (n) => check(actual != null && actual.length === n, `expected ${fmt(actual)} to have a length of ${n} but got ${actual == null ? 'undefined' : actual.length}`, `expected ${fmt(actual)} to not have a length of ${n}`);
  both(['length', 'lengthOf'], lenFn, () => { flags.length = true; });
  A.equal = A.equals = A.eq = (b) => (flags.deep ? A.eql(b) : check(actual === b, `expected ${fmt(actual)} to equal ${fmt(b)}`, `expected ${fmt(actual)} to not equal ${fmt(b)}`));
  A.eql = A.eqls = (b) => check(deepEqual(actual, b), `expected ${fmt(actual)} to deeply equal ${fmt(b)}`, `expected ${fmt(actual)} to not deeply equal ${fmt(b)}`);
  both(['a', 'an'], (t) => check(typeOf(actual) === String(t).toLowerCase(), `expected ${fmt(actual)} to be a${/^[aeiou]/.test(t) ? 'n' : ''} ${t}`, `expected ${fmt(actual)} not to be a${/^[aeiou]/.test(t) ? 'n' : ''} ${t}`), () => {});
  A.instanceof = A.instanceOf = (C) => check(actual instanceof C, `expected ${fmt(actual)} to be an instance of ${C.name}`, `expected ${fmt(actual)} to not be an instance of ${C.name}`);
  both(['include', 'includes', 'contain', 'contains'], (v) => {
    let pass;
    const t = typeOf(actual);
    if (t === 'string') pass = actual.includes(v);
    else if (t === 'array') pass = actual.some((x) => (flags.deep || typeof v === 'object' ? deepEqual(x, v) : x === v));
    else if (t === 'object') pass = typeOf(v) === 'object' ? isSubset(v, actual) : v in actual;
    else pass = false;
    return check(pass, `expected ${fmt(actual)} to include ${fmt(v)}`, `expected ${fmt(actual)} to not include ${fmt(v)}`);
  }, () => { flags.contains = true; });
  A.string = (s) => check(typeof actual === 'string' && actual.includes(s), `expected ${fmt(actual)} to contain ${fmt(s)}`, `expected ${fmt(actual)} to not contain ${fmt(s)}`);
  A.match = A.matches = (re) => check(re.test(actual), `expected ${fmt(actual)} to match ${re}`, `expected ${fmt(actual)} not to match ${re}`);
  A.property = (name, val) => {
    const r = flags.nested ? getPath(actual, name) : (actual != null && name in Object(actual) ? { found: true, value: actual[name] } : { found: false });
    if (val === undefined) { check(r.found, `expected ${fmt(actual)} to have property '${name}'`, `expected ${fmt(actual)} to not have property '${name}'`); }
    else check(r.found && (flags.deep ? deepEqual(r.value, val) : r.value === val), `expected ${fmt(actual)} to have property '${name}' of ${fmt(val)}, but got ${fmt(r.value)}`, `expected ${fmt(actual)} to not have property '${name}' of ${fmt(val)}`);
    const B = expect(r.value); return B;
  };
  A.ownProperty = A.haveOwnProperty = (name) => check(actual != null && Object.prototype.hasOwnProperty.call(actual, name), `expected ${fmt(actual)} to have own property '${name}'`, `expected ${fmt(actual)} to not have own property '${name}'`);
  A.keys = A.key = (...ks) => {
    if (ks.length === 1 && Array.isArray(ks[0])) ks = ks[0];
    const have = Object.keys(actual || {});
    const pass = flags.any ? ks.some((k) => have.includes(k)) : (ks.every((k) => have.includes(k)) && (flags.contains || have.length === ks.length));
    return check(pass, `expected ${fmt(actual)} to have ${flags.any ? 'any of ' : ''}keys ${ks.map(fmt).join(', ')}`, `expected ${fmt(actual)} to not have keys ${ks.map(fmt).join(', ')}`);
  };
  A.members = (arr) => check(Array.isArray(actual) && arr.every((m) => actual.some((x) => deepEqual(x, m))) && (flags.contains || actual.length === arr.length), `expected ${fmt(actual)} to have the same members as ${fmt(arr)}`, `expected ${fmt(actual)} to not have the same members as ${fmt(arr)}`);
  A.oneOf = (arr) => check(arr.some((x) => deepEqual(x, actual)), `expected ${fmt(actual)} to be one of ${fmt(arr)}`, `expected ${fmt(actual)} to not be one of ${fmt(arr)}`);
  const cmp = (op, word) => (n) => { const v = sub(); return check(op(v, n), `expected ${fmt(v)} to be ${word} ${n}`, `expected ${fmt(v)} to not be ${word} ${n}`); };
  A.above = A.gt = A.greaterThan = cmp((a, b) => a > b, 'above');
  A.below = A.lt = A.lessThan = cmp((a, b) => a < b, 'below');
  A.least = A.gte = A.greaterThanOrEqual = cmp((a, b) => a >= b, 'at least');
  A.most = A.lte = A.lessThanOrEqual = cmp((a, b) => a <= b, 'at most');
  A.within = (lo, hi) => { const v = sub(); return check(v >= lo && v <= hi, `expected ${fmt(v)} to be within ${lo}..${hi}`, `expected ${fmt(v)} to not be within ${lo}..${hi}`); };
  A.closeTo = A.approximately = (n, d) => check(Math.abs(actual - n) <= d, `expected ${fmt(actual)} to be close to ${n} +/- ${d}`, `expected ${fmt(actual)} not to be close to ${n} +/- ${d}`);
  A.satisfy = A.satisfies = (fn) => check(!!fn(actual), `expected ${fmt(actual)} to satisfy ${fn}`, `expected ${fmt(actual)} to not satisfy ${fn}`);
  A.throw = A.throws = () => { let threw = false; try { actual(); } catch { threw = true; } return check(threw, 'expected function to throw an error', 'expected function to not throw an error'); };
  A.jsonSchema = (schema) => { const errs = validateSchema(actual, schema, '$'); return check(!errs.length, `expected data to satisfy schema but found following errors: ${errs.join(', ')}`, 'expected data to not satisfy schema'); };
  return A;
}

/** JSON Schema'ning asosiy qismi (type, required, properties, items, enum, min/max) */
function validateSchema(v, s, path) {
  const errs = [];
  if (!s || typeof s !== 'object') return errs;
  if (s.type) {
    const types = [].concat(s.type);
    const t = typeOf(v) === 'number' && Number.isInteger(v) && types.includes('integer') ? 'integer' : typeOf(v);
    if (!types.includes(t) && !(t === 'integer' && types.includes('number'))) errs.push(`${path} should be ${types.join('|')}`);
  }
  if (s.enum && !s.enum.some((e) => deepEqual(e, v))) errs.push(`${path} should be one of ${fmt(s.enum)}`);
  if (typeOf(v) === 'object') {
    (s.required || []).forEach((k) => { if (!(k in v)) errs.push(`${path} should have required property '${k}'`); });
    Object.entries(s.properties || {}).forEach(([k, ps]) => { if (k in v) errs.push(...validateSchema(v[k], ps, `${path}.${k}`)); });
  }
  if (Array.isArray(v)) {
    if (s.items) v.forEach((x, i) => errs.push(...validateSchema(x, s.items, `${path}[${i}]`)));
    if (s.minItems != null && v.length < s.minItems) errs.push(`${path} should have at least ${s.minItems} items`);
    if (s.maxItems != null && v.length > s.maxItems) errs.push(`${path} should have at most ${s.maxItems} items`);
  }
  if (typeof v === 'number') {
    if (s.minimum != null && v < s.minimum) errs.push(`${path} should be >= ${s.minimum}`);
    if (s.maximum != null && v > s.maximum) errs.push(`${path} should be <= ${s.maximum}`);
  }
  if (typeof v === 'string') {
    if (s.minLength != null && v.length < s.minLength) errs.push(`${path} should have at least ${s.minLength} characters`);
    if (s.pattern && !new RegExp(s.pattern).test(v)) errs.push(`${path} should match pattern "${s.pattern}"`);
  }
  return errs;
}

/* ------------------------------------------------------------ wrappers */
function headerList(list) {
  const find = (k) => list.find((x) => x.enabled !== false && x.key.toLowerCase() === String(k).toLowerCase());
  return {
    get: (k) => { const f = find(k); return f ? f.value : undefined; },
    has: (k, v) => { const f = find(k); return !!f && (v === undefined || f.value === v); },
    add: (o) => { list.push({ key: o.key, value: String(o.value), enabled: true }); },
    upsert: (o) => { const f = find(o.key); if (f) f.value = String(o.value); else list.push({ key: o.key, value: String(o.value), enabled: true }); },
    remove: (k) => { for (let i = list.length - 1; i >= 0; i--) if (list[i].key.toLowerCase() === String(k).toLowerCase()) list.splice(i, 1); },
    toObject: () => Object.fromEntries(list.filter((x) => x.enabled !== false).map((x) => [x.key, x.value])),
    all: () => list.filter((x) => x.enabled !== false).map((x) => ({ key: x.key, value: x.value })),
    each: (fn) => list.filter((x) => x.enabled !== false).forEach((x) => fn({ key: x.key, value: x.value })),
    count: () => list.filter((x) => x.enabled !== false).length,
    toString: () => list.filter((x) => x.enabled !== false).map((x) => `${x.key}: ${x.value}`).join('\n'),
  };
}
function urlObject(get, set) {
  return {
    toString: () => get(),
    getHost: () => { try { return new URL(get()).hostname; } catch { return ''; } },
    getPath: () => { try { return new URL(get()).pathname; } catch { return ''; } },
    getQueryString: () => { const u = get(); const i = u.indexOf('?'); return i < 0 ? '' : u.slice(i + 1); },
    get query() {
      return {
        get: (k) => { try { return new URL(get()).searchParams.get(k); } catch { return null; } },
        add: (o) => { const u = get(); set(u + (u.includes('?') ? '&' : '?') + `${o.key}=${o.value}`); },
        toObject: () => { try { return Object.fromEntries(new URL(get()).searchParams); } catch { return {}; } },
      };
    },
  };
}
function requestWrapper(src) {
  // src: {name, method, url, headers:[{key,value,enabled}], body:{mode, raw|content, ...}}
  const w = {
    get id() { return src.id; },
    get name() { return src.name; },
    get method() { return src.method; }, set method(v) { src.method = String(v).toUpperCase(); },
    get url() { return urlObject(() => src.url, (v) => { src.url = v; }); }, set url(v) { src.url = String(v); },
    headers: headerList(src.headers),
    get body() {
      const b = src.body || {};
      return { mode: b.mode, get raw() { return b.raw != null ? b.raw : b.content; }, set raw(v) { b.raw = String(v); },
        update: (v) => { b.raw = typeof v === 'string' ? v : typeof v.raw === 'string' ? v.raw : JSON.stringify(v); }, urlencoded: b.urlencoded || b.fields, formdata: b.formdata || b.fields, toString: () => (b.raw != null ? b.raw : b.content || '') };
    },
    addHeader: (o) => w.headers.add(o), removeHeader: (k) => w.headers.remove(k), upsertHeader: (o) => w.headers.upsert(o),
  };
  return w;
}
export function responseWrapper(res) {
  const hdrs = res.headers.map(([k, v]) => ({ key: k, value: v, enabled: true }));
  const cookies = res.headers.filter(([k]) => k.toLowerCase() === 'set-cookie').map(([, v]) => {
    const nv = v.split(';')[0]; const i = nv.indexOf('='); return { name: nv.slice(0, i).trim(), value: nv.slice(i + 1).trim() };
  });
  let jsonCache;
  const R = {
    code: res.status, status: res.statusText, responseTime: res.timeMs, responseSize: res.size,
    headers: headerList(hdrs),
    cookies: { get: (n) => { const c = cookies.find((x) => x.name === n); return c ? c.value : undefined; }, has: (n) => cookies.some((x) => x.name === n), toObject: () => Object.fromEntries(cookies.map((c) => [c.name, c.value])), all: () => cookies },
    text: () => (res.isBase64 ? '' : res.body),
    json: () => { if (jsonCache === undefined) { try { jsonCache = JSON.parse(res.body); } catch (e) { throw new SyntaxError('JSONError: ' + e.message); } } return jsonCache; },
    reason: () => res.statusText,
    get to() { return expect(R, true); },
    get not() { return expect(R, true).not; },
  };
  return R;
}

/* ------------------------------------------------------------ variable scopes */
const toStr = (v) => (typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v));
/** Worker'dagi nusxani o'zgartiradi va har bir amalni asosiy oynaga yuboradi (host.op) */
function scopeApi(rows, scope, host, missing) {
  const find = (k) => (rows || []).find((r) => r.key === k && r.enabled !== false);
  const guard = () => { if (!rows) host.log('warn', [missing]); return !!rows; };
  return {
    get: (k) => { const r = find(k); return r ? curVal(r) : undefined; },
    has: (k) => !!find(k),
    set: (k, v) => {
      if (!guard()) return;
      const val = toStr(v); const r = rows.find((x) => x.key === k);
      if (r) { r.current = val; r.enabled = true; } else rows.push(kv(k, '', { current: val }));
      host.op(scope, 'set', String(k), val);
    },
    unset: (k) => { if (!rows) return; const i = rows.findIndex((x) => x.key === k); if (i >= 0) { rows.splice(i, 1); host.op(scope, 'unset', String(k)); } },
    clear: () => { if (rows) { rows.length = 0; host.op(scope, 'clear'); } },
    toObject: () => Object.fromEntries((rows || []).filter((r) => r.enabled !== false).map((r) => [r.key, curVal(r)])),
    replaceIn: (s) => String(s).replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (m, n) => { const r = find(n); return r ? curVal(r) : m; }),
  };
}
/** pm.sendRequest argumentini postMessage nusxalay oladigan oddiy obyektga keltiradi */
function plainSendOpt(opt) {
  if (typeof opt === 'string' || opt instanceof URL) return { url: String(opt) };
  const hd = opt.header || opt.headers;
  const u = opt.url;
  return JSON.parse(JSON.stringify({
    method: opt.method, url: u && typeof u === 'object' && u.raw ? u.raw : String(u),
    header: hd && typeof hd.all === 'function' ? hd.all() : hd, body: opt.body,
  }));
}

/**
 * Skriptni bajaradi.
 * env: {event:'prerequest'|'test', code, source, request, response|null, info, scopes:{env, col, globals, data, local}}
 * host: {log, clear, op, send}
 */
export async function runInWorker(env, host) {
  const { code, scopes, request, response } = env;
  scopes.local = scopes.local || {};
  const tests = []; let next; let skip = false;
  const pending = []; let asyncError = null;
  const consoleProxy = { clear: host.clear };
  ['log', 'info', 'warn', 'error', 'debug'].forEach((lv) => { consoleProxy[lv] = (...args) => host.log(lv, args); });
  const resWrap = response ? responseWrapper(response) : null;

  const pm = {
    info: { eventName: env.event, iteration: env.info.iteration || 0, iterationCount: env.info.iterationCount || 1, requestName: env.info.requestName, requestId: env.info.requestId },
    environment: Object.assign(scopeApi(scopes.env && scopes.env.vars, 'env', host, 'pm.environment.set: no environment is selected'), { name: scopes.env ? scopes.env.name : undefined }),
    collectionVariables: scopeApi(scopes.col && scopes.col.vars, 'col', host, 'pm.collectionVariables.set: request is not part of a collection'),
    globals: scopeApi(scopes.globals, 'glob', host),
    variables: {
      get: (k) => { const r = resolveIn(k, scopes); return r ? substituteIn(r.value, scopes) : undefined; },
      has: (k) => !!resolveIn(k, scopes),
      set: (k, v) => { scopes.local[k] = toStr(v); host.op('local', 'set', String(k), scopes.local[k]); },
      unset: (k) => { delete scopes.local[k]; host.op('local', 'unset', String(k)); },
      replaceIn: (s) => substituteIn(s, scopes),
      toObject: () => ({ ...pm.globals.toObject(), ...pm.collectionVariables.toObject(), ...pm.environment.toObject(), ...(scopes.data || {}), ...scopes.local }),
    },
    iterationData: {
      get: (k) => (scopes.data ? scopes.data[k] : undefined), has: (k) => !!scopes.data && k in scopes.data,
      toObject: () => ({ ...(scopes.data || {}) }), toJSON: () => ({ ...(scopes.data || {}) }),
    },
    request: requestWrapper(request),
    response: resWrap,
    cookies: resWrap ? resWrap.cookies : { get: () => undefined, has: () => false, toObject: () => ({}) },
    expect: (v) => expect(v),
    test: (name, fn) => {
      const entry = { name: String(name), passed: true, error: null };
      tests.push(entry);
      const fail = (e) => { entry.passed = false; entry.error = e && e.name ? `${e.name}: ${e.message}` : String(e); };
      try {
        if (fn.length > 0) {
          pending.push(new Promise((resolve) => {
            const t = setTimeout(() => { fail(new Error('test timed out waiting for done()')); resolve(); }, 10000);
            fn((err) => { clearTimeout(t); if (err) fail(err); resolve(); });
          }));
        } else {
          const r = fn();
          if (r && typeof r.then === 'function') pending.push(r.catch(fail));
        }
      } catch (e) { fail(e); }
      return pm;
    },
    sendRequest: (opt, cb) => {
      let plain;
      try { plain = plainSendOpt(opt); } catch (e) { return Promise.reject(e); }
      const p = host.send(plain).then((res) => { const r = responseWrapper(res); if (cb) cb(null, r); return r; },
        (err) => { if (cb) cb(err, null); else throw err; });
      // Callback ichidagi xato yutilib ketmasin; promise variantida xatoni skript o'zi ushlaydi
      pending.push(p.catch((e) => { if (cb) asyncError = asyncError || e; }));
      return p;
    },
    execution: {
      setNextRequest: (n) => { next = n == null ? null : String(n); },
      skipRequest: () => { skip = true; },
      location: { current: env.source },
    },
    visualizer: { set: () => host.log('warn', ['pm.visualizer is not supported in this app']), clear: () => {} },
    require: (m) => req(m),
  };
  pm.test.skip = (name) => { tests.push({ name: String(name), passed: null, skipped: true }); return pm; };
  const legacyTests = {};
  const postman = {
    setEnvironmentVariable: (k, v) => pm.environment.set(k, v), getEnvironmentVariable: (k) => pm.environment.get(k), clearEnvironmentVariable: (k) => pm.environment.unset(k),
    setGlobalVariable: (k, v) => pm.globals.set(k, v), getGlobalVariable: (k) => pm.globals.get(k), clearGlobalVariable: (k) => pm.globals.unset(k),
    setNextRequest: (n) => pm.execution.setNextRequest(n),
  };
  function req(m) {
    if (m === 'uuid') return { v4: () => crypto.randomUUID() };
    if (m === 'chai') return { expect };
    throw new Error(`Cannot find module '${m}'. NeoPost'da faqat 'uuid' va 'chai' mavjud.`);
  }
  // Skript tugagach ham setTimeout ichidagi kod kutiladi (Postman'dagi kabi)
  const timers = new Map();
  const later = (fn, ms, ...a) => {
    let id;
    pending.push(new Promise((resolve) => {
      id = setTimeout(() => { timers.delete(id); try { fn(...a); } catch (e) { asyncError = asyncError || e; } resolve(); }, ms);
      timers.set(id, resolve);
    }));
    return id;
  };
  const clearLater = (id) => { clearTimeout(id); const r = timers.get(id); timers.delete(id); if (r) r(); };

  let error = null;
  try {
    const params = {
      pm, console: consoleProxy, postman, require: req, tests: legacyTests, setTimeout: later, clearTimeout: clearLater,
      responseBody: response ? (response.isBase64 ? '' : response.body) : undefined,
      responseCode: response ? { code: response.status, name: response.statusText, detail: response.statusText } : undefined,
      responseTime: response ? response.timeMs : undefined,
      responseHeaders: response ? Object.fromEntries(response.headers) : undefined,
      request: { url: request.url, method: request.method, headers: Object.fromEntries((request.headers || []).map((x) => [x.key, x.value])), name: request.name },
      environment: pm.environment.toObject(), globals: pm.globals.toObject(), iteration: env.info.iteration || 0,
    };
    // eslint-disable-next-line no-new-func
    await new Function(...Object.keys(params), `return (async () => {\n${code}\n})();`)(...Object.values(params));
    while (pending.length) await Promise.all(pending.splice(0));
    if (asyncError) throw asyncError;
  } catch (e) {
    error = `${e && e.name ? e.name : 'Error'}: ${e && e.message ? e.message : e}`;
  }
  for (const [name, val] of Object.entries(legacyTests)) tests.push({ name, passed: !!val, error: val ? null : 'AssertionError: legacy test failed' });
  const b = request.body || {};
  return { tests, error, next, skip, request: env.event === 'prerequest' ? { method: request.method, url: request.url, headers: request.headers, raw: b.mode === 'raw' ? b.raw : null } : null };
}
