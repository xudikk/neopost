// Postman Console: har bir so'rov tafsilotlari va console.log natijalari
import { h, $, bus, fmtMs, fmtSize } from './util.js';
import { S, persist } from './store.js';

const entries = [];
let level = 'all';
let query = '';

const MAX = 1000;
const BODY_LIMIT = 20000;
let list = null; // qatorlar konteyneri (Console ochiq bo'lsa)
let queue = []; let scheduled = false;

bus.on('console', (e) => {
  // To'liq javob tablarda turadi; bu yerda qisqartirilgan nusxa — aks holda 1000 ta katta javob RAM'ni egallaydi
  const r = e.response;
  if (r && r.body.length > BODY_LIMIT) e.response = { ...r, body: r.isBase64 ? '' : r.body.slice(0, BODY_LIMIT) + '\n… (truncated)' };
  entries.push(e);
  if (entries.length > MAX) { const old = entries.shift(); if (old.el) old.el.remove(); }
  if (!list) return;
  queue.push(e);
  if (!scheduled) { scheduled = true; requestAnimationFrame(flush); }
});
bus.on('console-clear', clear);
function clear() { entries.length = 0; queue = []; if (list) drawList(); }
/** Yangi qatorlar oxiriga qo'shiladi, ro'yxat qayta chizilmaydi */
function flush() {
  scheduled = false;
  if (!list) { queue = []; return; }
  const bottom = list.scrollTop + list.clientHeight >= list.scrollHeight - 20;
  const add = queue.filter((e) => entries.includes(e) && visible(e)); queue = [];
  if (!add.length) return;
  const empty = list.querySelector('.console-empty'); if (empty) empty.remove();
  list.append(...add.map(entryEl));
  if (bottom) list.scrollTop = list.scrollHeight;
}
bus.on('console-open', () => { S.ui.consoleOpen = true; persist(); renderConsole(); bus.emit('status'); });

function fmtArg(a) {
  if (typeof a === 'string') return a;
  try { return JSON.stringify(a, null, 2); } catch { return String(a); }
}
const ts = (t) => new Date(t).toLocaleTimeString([], { hour12: false });

function visible(e) {
  if (level === 'request' && e.kind !== 'request') return false;
  if (!['all', 'request'].includes(level) && (e.kind !== 'log' || e.level !== level)) return false;
  if (!query) return true;
  const s = e.kind === 'request' ? `${e.payload.method} ${e.payload.url}` : e.args.map(fmtArg).join(' ');
  return s.toLowerCase().includes(query);
}
function drawList() {
  queue = [];
  const shown = entries.filter(visible);
  list.replaceChildren(...(shown.length ? shown.map(entryEl)
    : [h('div', { class: 'dim console-empty', style: { padding: '16px', fontFamily: 'inherit' } }, 'No logs yet. Send a request to view its details in the console.')]));
  list.scrollTop = list.scrollHeight;
}
function entryEl(e) {
  e.el = h('div', { class: 'cl-item' });
  if (e.kind === 'log') {
    e.el.append(h('div', { class: 'cl ' + e.level }, h('span', { class: 'arrow' }, ''), h('span', { class: 'u', style: { whiteSpace: 'pre-wrap' } }, e.args.map(fmtArg).join(' ')), h('span', { class: 'ts' }, ts(e.ts))));
    return e.el;
  }
  const p = e.payload; const r = e.response;
  const arrow = h('span', { class: 'arrow' });
  const draw = () => {
    arrow.textContent = e.open ? '▾' : '▸';
    const d = e.el.querySelector('.cl-detail'); if (d) d.remove();
    if (e.open) e.el.append(detail(e));
  };
  e.el.append(h('div', { class: 'cl req' + (e.error ? ' error' : ''), onclick: () => { e.open = !e.open; draw(); } }, arrow,
    h('b', { class: 'm-' + p.method }, p.method),
    h('span', { class: 'u' }, p.url),
    r ? h('span', { class: 'st-' + String(r.status)[0] }, r.status) : h('span', { class: 'st-0' }, 'Error'),
    r ? h('span', { class: 'dim' }, fmtMs(r.timeMs)) : null,
    e.viaScript ? h('span', { class: 'dim' }, 'pm.sendRequest') : null,
    h('span', { class: 'ts' }, ts(e.ts))));
  draw();
  return e.el;
}
function detail(e) {
  const p = e.payload; const r = e.response;
  const reqBody = p.body.mode === 'raw' ? p.body.content : p.body.mode === 'urlencoded' || p.body.mode === 'formdata' ? p.body.fields.map((f) => `${f.key}: ${f.type === 'file' ? '[file] ' : ''}${f.value}`).join('\n') : p.body.mode === 'binary' ? '[binary] ' + p.body.path : '';
  const resBody = r ? (r.isBase64 ? `[binary ${fmtSize(r.size)}]` : r.body) : '';
  return h('div', { class: 'cl-detail' },
    e.error ? [h('h6', null, 'Error'), h('pre', { style: { color: 'var(--red-t)' } }, e.error)] : null,
    r ? [h('h6', null, 'Network'), h('pre', null, `${r.httpVersion}  •  ${r.remoteAddr || '-'}  •  ${fmtSize(r.size)}`)] : null,
    h('h6', null, '▾ Request Headers'), h('pre', null, p.headers.map((x) => `${x.key}: ${x.value}`).join('\n') || '-'),
    reqBody ? [h('h6', null, '▾ Request Body'), h('pre', null, reqBody)] : null,
    r ? [h('h6', null, '▾ Response Headers'), h('pre', null, r.headers.map(([k, v]) => `${k}: ${v}`).join('\n')), h('h6', null, '▾ Response Body'), h('pre', null, resBody || '(empty)')] : null);
}

let builtHints = null;
export function renderConsole() {
  const el = $('#console');
  el.classList.toggle('open', !!S.ui.consoleOpen);
  if (!S.ui.consoleOpen) { el.innerHTML = ''; list = null; return; }
  el.style.height = S.ui.consoleH + 'px';
  if (list && list.isConnected && builtHints === S.settings.hints) return;
  builtHints = S.settings.hints;
  el.innerHTML = '';
  const rz = h('div', { class: 'console-resizer' });
  rz.onmousedown = (e) => {
    e.preventDefault();
    const startY = e.clientY; const startH = S.ui.consoleH;
    const move = (ev) => { S.ui.consoleH = Math.min(innerHeight - 200, Math.max(100, startH - (ev.clientY - startY))); el.style.height = S.ui.consoleH + 'px'; };
    const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); persist(); };
    addEventListener('mousemove', move); addEventListener('mouseup', up);
  };
  const search = h('input', { type: 'search', placeholder: 'Search messages', value: query, style: { width: '200px', padding: '2px 8px' }, oninput: (e) => { query = e.target.value.toLowerCase(); drawList(); } });
  const lvl = h('select', { style: { padding: '2px 6px' }, onchange: (e) => { level = e.target.value; drawList(); } },
    [['all', 'All Logs'], ['request', 'Requests'], ['log', 'Log'], ['info', 'Info'], ['warn', 'Warning'], ['error', 'Error']].map(([v, l]) => h('option', { value: v, selected: level === v }, l)));
  list = h('div', { class: 'console-b selectable' });
  el.append(rz, h('div', { class: 'console-h' }, h('b', null, 'Console'), search, lvl,
    S.settings.hints ? h('span', { class: 'dim', style: { fontSize: '11px' } }, 'So\'rov qatorini bosing — headerlar va body ko\'rinadi') : null,
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn tertiary sm', onclick: clear }, 'Clear'),
    h('button', { class: 'icon-btn', tip: 'Close', onclick: () => { S.ui.consoleOpen = false; persist(); renderConsole(); bus.emit('status'); } }, '✕')), list);
  drawList();
}
