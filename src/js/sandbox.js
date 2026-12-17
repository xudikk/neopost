// Postman skript API'si (pm.*): Pre-request va Post-response (Tests) skriptlar
import { bus, uuid } from './util.js';
import { ws, activeEnv, kv, curVal, substitute, changed } from './store.js';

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
  const flags = { not: false, deep: false, any: false, all: false, nested: false, own: false, length: false };
  const A = {};
  const check = (pass, msg, negMsg) => {
    if (flags.not ? pass : !pass) throw new AssertionError(flags.not ? negMsg : msg);
    return A;
  };
  const words = ['to', 'be', 'been', 'is', 'that', 'which', 'and', 'has', 'have', 'with', 'at', 'of', 'same', 'but', 'does', 'still', 'also'];
  words.forEach((w) => Object.defineProperty(A, w, { get: () => A }));
  const flag = (name, key) => Object.defineProperty(A, name, { get: () => { flags[key || name] = key === 'not' ? !flags.not : true; return A; } });
  flag('not', 'not'); flag('deep'); flag('any'); flag('all'); flag('nested'); flag('own');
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
  getter('length', () => { flags.length = true; return A; });
  const lenFn = (n) => check(actual != null && actual.length === n, `expected ${fmt(actual)} to have a length of ${n} but got ${actual == null ? 'undefined' : actual.length}`, `expected ${fmt(actual)} to not have a length of ${n}`);
  A.lengthOf = lenFn;
  A.equal = A.equals = A.eq = (b) => (flags.deep ? A.eql(b) : check(actual === b, `expected ${fmt(actual)} to equal ${fmt(b)}`, `expected ${fmt(actual)} to not equal ${fmt(b)}`));
  A.eql = A.eqls = (b) => check(deepEqual(actual, b), `expected ${fmt(actual)} to deeply equal ${fmt(b)}`, `expected ${fmt(actual)} to not deeply equal ${fmt(b)}`);
  A.a = A.an = (t) => check(typeOf(actual) === String(t).toLowerCase(), `expected ${fmt(actual)} to be a${/^[aeiou]/.test(t) ? 'n' : ''} ${t}`, `expected ${fmt(actual)} not to be a${/^[aeiou]/.test(t) ? 'n' : ''} ${t}`);
  A.instanceof = A.instanceOf = (C) => check(actual instanceof C, `expected ${fmt(actual)} to be an instance of ${C.name}`, `expected ${fmt(actual)} to not be an instance of ${C.name}`);
  A.include = A.includes = A.contain = A.contains = (v) => {
    let pass;
    const t = typeOf(actual);
    if (t === 'string') pass = actual.includes(v);
    else if (t === 'array') pass = actual.some((x) => (flags.deep || typeof v === 'object' ? deepEqual(x, v) : x === v));
    else if (t === 'object') pass = typeOf(v) === 'object' ? isSubset(v, actual) : v in actual;
    else pass = false;
    return check(pass, `expected ${fmt(actual)} to include ${fmt(v)}`, `expected ${fmt(actual)} to not include ${fmt(v)}`);
  };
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
    const pass = flags.any ? ks.some((k) => have.includes(k)) : (ks.every((k) => have.includes(k)) && (flags.all ? have.length === ks.length : true));
    return check(pass, `expected ${fmt(actual)} to have ${flags.any ? 'any of ' : ''}keys ${ks.map(fmt).join(', ')}`, `expected ${fmt(actual)} to not have keys ${ks.map(fmt).join(', ')}`);
  };
  A.members = (arr) => check(Array.isArray(actual) && arr.every((m) => actual.some((x) => deepEqual(x, m))) && (flags.all || true), `expected ${fmt(actual)} to have the same members as ${fmt(arr)}`, `expected ${fmt(actual)} to not have the same members as ${fmt(arr)}`);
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
      return { mode: b.mode, raw: b.raw != null ? b.raw : b.content, urlencoded: b.urlencoded || b.fields, formdata: b.formdata || b.fields, toString: () => (b.raw != null ? b.raw : b.content || '') };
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
function scopeApi(getRows, opts = {}) {
  const rows = () => getRows() || [];
  const find = (k) => rows().find((r) => r.key === k && r.enabled !== false);
  const api = {
    get: (k) => { const r = find(k); return r ? curVal(r) : undefined; },
    has: (k) => !!find(k),
    set: (k, v) => {
      const list = getRows();
      if (!list) { log('warn', [`${opts.name}.set: ${opts.missing}`]); return; }
      const val = typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v);
      const r = list.find((x) => x.key === k);
      if (r) { r.current = val; r.enabled = true; } else list.push(kv(k, '', { current: val }));
      opts.dirty();
    },
    unset: (k) => { const list = getRows(); if (!list) return; const i = list.findIndex((x) => x.key === k); if (i >= 0) { list.splice(i, 1); opts.dirty(); } },
    clear: () => { const list = getRows(); if (list) { list.splice(0, list.length); opts.dirty(); } },
    toObject: () => Object.fromEntries(rows().filter((r) => r.enabled !== false).map((r) => [r.key, curVal(r)])),
    replaceIn: (s) => String(s).replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (m, n) => { const r = find(n); return r ? curVal(r) : m; }),
  };
  return api;
}
function log(level, args, source) { bus.emit('console', { kind: 'log', level, args, source, ts: Date.now() }); }

/**
 * Skriptni bajaradi.
 * env: {event:'prerequest'|'test', code, source, request(src obj), response(raw)|null,
 *       ctx (var ctx), tests[], info:{}, runner:{setNext, skip}, httpSend}
 */
export async function runScript(env) {
  const { code, ctx } = env;
  let dirty = false; const markDirty = () => { dirty = true; };
  const envObj = activeEnv();
  const pending = [];
  const consoleProxy = {};
  ['log', 'info', 'warn', 'error', 'debug'].forEach((lv) => { consoleProxy[lv] = (...args) => log(lv, args, env.source); });
  consoleProxy.clear = () => bus.emit('console-clear');
  const tests = env.tests;
  const resWrap = env.response ? responseWrapper(env.response) : null;

  const pm = {
    info: { eventName: env.event, iteration: env.info.iteration || 0, iterationCount: env.info.iterationCount || 1, requestName: env.info.requestName, requestId: env.info.requestId },
    environment: Object.assign(scopeApi(() => (envObj ? envObj.vars : null), { name: 'pm.environment', missing: 'no environment is selected', dirty: markDirty }), { name: envObj ? envObj.name : undefined }),
    collectionVariables: scopeApi(() => (ctx.col ? ctx.col.vars : null), { name: 'pm.collectionVariables', missing: 'request is not part of a collection', dirty: markDirty }),
    globals: scopeApi(() => ws().globals, { name: 'pm.globals', dirty: markDirty }),
    variables: {
      get: (k) => { const s = substitute(`{{${k}}}`, ctx); return s === `{{${k}}}` ? undefined : s; },
      has: (k) => substitute(`{{${k}}}`, ctx) !== `{{${k}}}`,
      set: (k, v) => { ctx.local[k] = typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v); },
      unset: (k) => { delete ctx.local[k]; },
      replaceIn: (s) => substitute(s, ctx),
      toObject: () => ({ ...ctx.local }),
    },
    iterationData: {
      get: (k) => (ctx.data ? ctx.data[k] : undefined), has: (k) => !!ctx.data && k in ctx.data,
      toObject: () => ({ ...(ctx.data || {}) }), toJSON: () => ({ ...(ctx.data || {}) }),
    },
    request: requestWrapper(env.request),
    response: resWrap,
    cookies: resWrap ? resWrap.cookies : { get: () => undefined, has: () => false, toObject: () => ({}) },
    expect: (v) => expect(v),
    test: (name, fn) => {
      const entry = { name, passed: true, error: null };
      tests.push(entry);
      const fail = (e) => { entry.passed = false; entry.error = e && e.name ? `${e.name}: ${e.message}` : String(e); };
      try {
        if (fn.length > 0) {
          const p = new Promise((resolve) => {
            const t = setTimeout(() => { fail(new Error('test timed out waiting for done()')); resolve(); }, 10000);
            fn((err) => { clearTimeout(t); if (err) fail(err); resolve(); });
          });
          pending.push(p);
        } else {
          const r = fn();
          if (r && typeof r.then === 'function') pending.push(r.catch(fail));
        }
      } catch (e) { fail(e); }
      return pm;
    },
    sendRequest: (opt, cb) => {
      const p = env.sendRequest(opt).then((res) => { if (cb) cb(null, responseWrapper(res)); return responseWrapper(res); },
        (err) => { if (cb) cb(err, null); else throw err; });
      pending.push(p.catch(() => {}));
      return p;
    },
    execution: {
      setNextRequest: (n) => env.runner && env.runner.setNext(n),
      skipRequest: () => env.runner && env.runner.skip(),
      location: { current: env.source },
    },
    visualizer: { set: () => log('warn', ['pm.visualizer is not supported in this app'], env.source), clear: () => {} },
    require: (m) => req(m),
  };
  pm.test.skip = (name) => { tests.push({ name, passed: null, skipped: true }); return pm; };
  const legacyTests = {};
  const postman = {
    setEnvironmentVariable: (k, v) => pm.environment.set(k, v), getEnvironmentVariable: (k) => pm.environment.get(k), clearEnvironmentVariable: (k) => pm.environment.unset(k),
    setGlobalVariable: (k, v) => pm.globals.set(k, v), getGlobalVariable: (k) => pm.globals.get(k), clearGlobalVariable: (k) => pm.globals.unset(k),
    setNextRequest: (n) => pm.execution.setNextRequest(n),
  };
  function req(m) {
    if (m === 'uuid') return { v4: uuid };
    if (m === 'chai') return { expect };
    throw new Error(`Cannot find module '${m}'. NeoPost'da faqat 'uuid' va 'chai' mavjud.`);
  }
  const legacy = env.response ? {
    responseBody: env.response.isBase64 ? '' : env.response.body,
    responseCode: { code: env.response.status, name: env.response.statusText, detail: env.response.statusText },
    responseTime: env.response.timeMs,
    responseHeaders: Object.fromEntries(env.response.headers),
  } : {};

  let error = null;
  try {
    // eslint-disable-next-line no-new-func
    const fn = new Function('pm', 'console', 'postman', 'require', 'tests', 'responseBody', 'responseCode', 'responseTime', 'responseHeaders', 'request', 'environment', 'globals', 'iteration',
      `return (async () => {\n${code}\n})();`);
    await fn(pm, consoleProxy, postman, req, legacyTests, legacy.responseBody, legacy.responseCode, legacy.responseTime, legacy.responseHeaders,
      { url: env.request.url, method: env.request.method, headers: Object.fromEntries((env.request.headers || []).map((x) => [x.key, x.value])), name: env.request.name },
      pm.environment.toObject(), pm.globals.toObject(), env.info.iteration || 0);
    await Promise.all(pending);
  } catch (e) {
    error = `${e && e.name ? e.name : 'Error'}: ${e && e.message ? e.message : e}`;
    log('error', [`There was an error in evaluating the ${env.event === 'prerequest' ? 'Pre-request Script' : 'Post-response Script'} (${env.source}): ${error}`], env.source);
  }
  for (const [name, val] of Object.entries(legacyTests)) tests.push({ name, passed: !!val, error: val ? null : 'AssertionError: legacy test failed' });
  if (dirty) changed();
  return { error };
}
