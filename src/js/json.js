// JSON matnini formatlash va filtrlash (DOM'siz)

/**
 * Matnni token darajasida formatlaydi. JSON.parse → stringify dan farqi: katta sonlar
 * (12345678901234567890), 1.0 va takroriy kalitlar serverdan kelgan holicha qoladi.
 * Qo'shtirnoqsiz {{o'zgaruvchi}} ham token hisoblanadi. Kirish to'g'ri JSON bo'lishi kerak.
 */
export function formatJson(src, tab = '    ') {
  const n = src.length;
  const pads = ['\n'];
  const nl = (d) => { while (pads.length <= d) pads.push(pads[pads.length - 1] + tab); return pads[d]; };
  let out = ''; let depth = 0; let i = 0;
  while (i < n) {
    const c = src.charCodeAt(i);
    if (c === 32 || c === 10 || c === 13 || c === 9) { i++; continue; }
    if (c === 34) { const j = stringEnd(src, i); out += src.slice(i, j); i = j; continue; }
    if (c === 123 && src.charCodeAt(i + 1) === 123) { // {{var}}
      const j = src.indexOf('}}', i);
      if (j > 0) { out += src.slice(i, j + 2); i = j + 2; continue; }
    }
    if (c === 123 || c === 91) {
      let j = i + 1;
      while (j < n && ' \n\r\t'.includes(src[j])) j++;
      if (src.charCodeAt(j) === c + 2) { out += src[i] + src[j]; i = j + 1; continue; }
      out += src[i] + nl(++depth); i++; continue;
    }
    if (c === 125 || c === 93) { depth = Math.max(0, depth - 1); out += nl(depth) + src[i++]; continue; }
    if (c === 44) { out += ',' + nl(depth); i++; continue; }
    if (c === 58) { out += ': '; i++; continue; }
    let j = i + 1;
    while (j < n && !',:]} \n\r\t'.includes(src[j])) j++;
    out += src.slice(i, j); i = j;
  }
  return out;
}
function stringEnd(src, i) {
  let j = i + 1;
  while (j < src.length) {
    const c = src.charCodeAt(j);
    if (c === 92) j += 2; else if (c === 34) return j + 1; else j++;
  }
  return src.length;
}
/** Tekshirish uchun: qatordan tashqaridagi {{var}} larni null bilan almashtiradi */
export function maskVars(src) {
  return src.replace(/"(?:\\.|[^"\\])*"|\{\{[^{}]+\}\}/g, (m) => (m[0] === '"' ? m : 'null'));
}
/** So'rov body'si uchun Beautify; noto'g'ri JSON bo'lsa xato tashlaydi */
export function beautifyJson(src) {
  JSON.parse(maskVars(src));
  return formatJson(src);
}

/** Xavfsiz butun son chegarasidan katta sonlar filtr natijasida ham buzilmaydi */
export function parseKeepingBigInts(text) {
  if (typeof JSON.rawJSON !== 'function' || !/\d{16}/.test(text)) return JSON.parse(text);
  return JSON.parse(text, (k, v, c) => (typeof v === 'number' && c && c.source && /^-?\d+$/.test(c.source) && !Number.isSafeInteger(v) ? JSON.rawJSON(c.source) : v));
}

/* ------------------------------------------------------------ JSONPath */
function parsePath(expr) {
  let s = expr.trim();
  if (s[0] === '$') s = s.slice(1); else if (s && s[0] !== '.' && s[0] !== '[') s = '.' + s;
  const steps = []; let i = 0;
  const bad = () => new Error('Invalid path near: ' + (s.slice(i, i + 20) || 'end'));
  while (i < s.length) {
    let deep = false;
    if (s[i] === '.') {
      if (s[i + 1] === '.') { deep = true; i++; }
      i++;
      if (s[i] !== '[') {
        const m = /^(\*|[^.[\]\s]+)/.exec(s.slice(i));
        if (!m) throw bad();
        steps.push(m[1] === '*' ? { deep, all: true } : { deep, keys: [m[1]] });
        i += m[1].length; continue;
      }
    }
    if (s[i] !== '[') throw bad();
    let j = i + 1; let q = ''; let depth = 0;
    for (; j < s.length; j++) {
      const c = s[j];
      if (q) { if (c === q) q = ''; } else if (c === '"' || c === '\'') q = c; else if (c === '[') depth++; else if (c === ']' && depth-- === 0) break;
    }
    if (j >= s.length) throw bad();
    const inner = s.slice(i + 1, j).trim(); let m;
    if (inner === '*') steps.push({ deep, all: true });
    else if ((m = /^\?\s*\(([\s\S]*)\)$/.exec(inner))) steps.push({ deep, filter: parseFilter(m[1]) });
    else if ((m = /^(-?\d+)?\s*:\s*(-?\d+)?$/.exec(inner))) steps.push({ deep, slice: [m[1] ? +m[1] : undefined, m[2] ? +m[2] : undefined] });
    else if (/^-?\d+(\s*,\s*-?\d+)*$/.test(inner)) steps.push({ deep, idx: inner.split(',').map(Number) });
    else if (/^(["'])[\s\S]*\1$/.test(inner)) steps.push({ deep, keys: [inner.slice(1, -1)] });
    else throw bad();
    i = j + 1;
  }
  return steps;
}
function parseFilter(src) {
  const m = /^\s*@((?:\.[\w$-]+|\[[^\]]+\])*)\s*(?:(==|!=|>=|<=|>|<|=~)\s*([\s\S]+?))?\s*$/.exec(src);
  if (!m) throw new Error('Invalid filter: ' + src);
  const path = parsePath('$' + m[1]);
  const get = (v) => evalSteps(v, path)[0];
  if (!m[2]) return (v) => { const x = get(v); return x !== undefined && x !== null && x !== false; };
  if (m[2] === '=~') {
    const r = /^\/(.*)\/([a-z]*)$/.exec(m[3]);
    if (!r) throw new Error('Invalid regex: ' + m[3]);
    const re = new RegExp(r[1], r[2].replace(/[gy]/g, ''));
    return (v) => { const x = get(v); return x != null && re.test(String(x)); };
  }
  const lit = /^'[\s\S]*'$/.test(m[3]) ? m[3].slice(1, -1) : JSON.parse(m[3]);
  const ops = { '==': (a) => a === lit, '!=': (a) => a !== lit, '>': (a) => a > lit, '<': (a) => a < lit, '>=': (a) => a >= lit, '<=': (a) => a <= lit };
  return (v) => { const x = get(v); return (m[2] === '!=' || x !== undefined) && ops[m[2]](x); };
}
const isObj = (v) => v !== null && typeof v === 'object';
function evalSteps(root, steps) {
  let cur = [root];
  for (const st of steps) {
    if (st.deep) {
      const all = []; const stack = [...cur].reverse();
      while (stack.length) { const v = stack.pop(); if (!isObj(v)) continue; all.push(v); const ch = Object.values(v); for (let i = ch.length - 1; i >= 0; i--) stack.push(ch[i]); }
      cur = all;
    }
    const next = [];
    for (const v of cur) {
      if (!isObj(v)) continue;
      if (st.all) for (const x of Object.values(v)) next.push(x);
      else if (st.keys) { for (const k of st.keys) if (Object.prototype.hasOwnProperty.call(v, k)) next.push(v[k]); } else if (st.idx) { if (Array.isArray(v)) for (const k of st.idx) { const x = v.at(k); if (x !== undefined) next.push(x); } } else if (st.slice) { if (Array.isArray(v)) for (const x of v.slice(...st.slice)) next.push(x); } else if (st.filter) for (const x of Object.values(v)) if (st.filter(x)) next.push(x);
    }
    cur = next;
  }
  return cur;
}
/** Aniq yo'l bitta qiymat qaytaradi; *, .., [a:b], [?()] ishlatilsa — ro'yxat */
export function queryJson(data, expr) {
  const steps = parsePath(expr);
  const res = evalSteps(data, steps);
  const definite = steps.every((s) => !s.deep && ((s.keys && s.keys.length === 1) || (s.idx && s.idx.length === 1)));
  return { value: definite ? res[0] : res, found: res.length > 0, count: res.length };
}
