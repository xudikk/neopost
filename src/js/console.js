// Postman Console: har bir so'rov tafsilotlari va console.log natijalari
import { h, $, bus, fmtMs, fmtSize } from './util.js';
import { S, persist } from './store.js';

const entries = [];
let level = 'all';
let query = '';

bus.on('console', (e) => { entries.push(e); if (entries.length > 1000) entries.shift(); if (S.ui.consoleOpen) renderConsole(); });
bus.on('console-clear', () => { entries.length = 0; renderConsole(); });
bus.on('console-open', () => { S.ui.consoleOpen = true; persist(); renderConsole(); bus.emit('status'); });

function fmtArg(a) {
  if (typeof a === 'string') return a;
  try { return JSON.stringify(a, null, 2); } catch { return String(a); }
}
const ts = (t) => new Date(t).toLocaleTimeString([], { hour12: false });

export function renderConsole() {
  const el = $('#console');
  el.classList.toggle('open', !!S.ui.consoleOpen);
  if (!S.ui.consoleOpen) { el.innerHTML = ''; return; }
  el.style.height = S.ui.consoleH + 'px';
  const bodyEl = el.querySelector('.console-b');
  const keepBottom = !bodyEl || bodyEl.scrollTop + bodyEl.clientHeight >= bodyEl.scrollHeight - 20;
  el.innerHTML = '';
  const rz = h('div', { class: 'console-resizer' });
  rz.onmousedown = (e) => {
    e.preventDefault();
    const startY = e.clientY; const startH = S.ui.consoleH;
    const move = (ev) => { S.ui.consoleH = Math.min(innerHeight - 200, Math.max(100, startH - (ev.clientY - startY))); el.style.height = S.ui.consoleH + 'px'; };
    const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); persist(); };
    addEventListener('mousemove', move); addEventListener('mouseup', up);
  };
  const search = h('input', { type: 'search', placeholder: 'Search messages', value: query, style: { width: '200px', padding: '2px 8px' }, oninput: (e) => { query = e.target.value.toLowerCase(); renderConsole(); setTimeout(() => { const i = $('#console input[type=search]'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); } });
  const lvl = h('select', { style: { padding: '2px 6px' }, onchange: (e) => { level = e.target.value; renderConsole(); } },
    [['all', 'All Logs'], ['request', 'Requests'], ['log', 'Log'], ['info', 'Info'], ['warn', 'Warning'], ['error', 'Error']].map(([v, l]) => h('option', { value: v, selected: level === v }, l)));
  el.append(rz, h('div', { class: 'console-h' }, h('b', null, 'Console'), search, lvl,
    S.settings.hints ? h('span', { class: 'dim', style: { fontSize: '11px' } }, 'So\'rov qatorini bosing — headerlar va body ko\'rinadi') : null,
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn tertiary sm', onclick: () => { entries.length = 0; renderConsole(); } }, 'Clear'),
    h('button', { class: 'icon-btn', tip: 'Close', onclick: () => { S.ui.consoleOpen = false; persist(); renderConsole(); bus.emit('status'); } }, '✕')));
  const body = h('div', { class: 'console-b selectable' });
  el.append(body);
  const shown = entries.filter((e) => {
    if (level === 'request' && e.kind !== 'request') return false;
    if (!['all', 'request'].includes(level) && (e.kind !== 'log' || e.level !== level)) return false;
    if (query) {
      const s = e.kind === 'request' ? `${e.payload.method} ${e.payload.url}` : e.args.map(fmtArg).join(' ');
      if (!s.toLowerCase().includes(query)) return false;
    }
    return true;
  });
  if (!shown.length) body.append(h('div', { class: 'dim', style: { padding: '16px', fontFamily: 'inherit' } }, 'No logs yet. Send a request to view its details in the console.'));
  for (const e of shown) {
    if (e.kind === 'log') {
      body.append(h('div', { class: 'cl ' + e.level }, h('span', { class: 'arrow' }, ''), h('span', { class: 'u', style: { whiteSpace: 'pre-wrap' } }, e.args.map(fmtArg).join(' ')), h('span', { class: 'ts' }, ts(e.ts))));
      continue;
    }
    const p = e.payload; const r = e.response;
    const row = h('div', { class: 'cl req' + (e.error ? ' error' : '') },
      h('span', { class: 'arrow' }, e.open ? '▾' : '▸'),
      h('b', { class: 'm-' + p.method }, p.method),
      h('span', { class: 'u' }, p.url),
      r ? h('span', { class: 'st-' + String(r.status)[0] }, r.status) : h('span', { class: 'st-0' }, 'Error'),
      r ? h('span', { class: 'dim' }, fmtMs(r.timeMs)) : null,
      e.viaScript ? h('span', { class: 'dim' }, 'pm.sendRequest') : null,
      h('span', { class: 'ts' }, ts(e.ts)));
    row.onclick = () => { e.open = !e.open; renderConsole(); };
    body.append(row);
    if (e.open) {
      const reqBody = p.body.mode === 'raw' ? p.body.content : p.body.mode === 'urlencoded' || p.body.mode === 'formdata' ? p.body.fields.map((f) => `${f.key}: ${f.type === 'file' ? '[file] ' : ''}${f.value}`).join('\n') : p.body.mode === 'binary' ? '[binary] ' + p.body.path : '';
      let resBody = r ? (r.isBase64 ? `[binary ${fmtSize(r.size)}]` : r.body) : '';
      if (resBody.length > 20000) resBody = resBody.slice(0, 20000) + '\n… (truncated)';
      body.append(h('div', { class: 'cl-detail' },
        e.error ? [h('h6', null, 'Error'), h('pre', { style: { color: 'var(--red-t)' } }, e.error)] : null,
        r ? [h('h6', null, 'Network'), h('pre', null, `${r.httpVersion}  •  ${r.remoteAddr || '-'}  •  ${fmtSize(r.size)}`)] : null,
        h('h6', null, '▾ Request Headers'), h('pre', null, p.headers.map((x) => `${x.key}: ${x.value}`).join('\n') || '-'),
        reqBody ? [h('h6', null, '▾ Request Body'), h('pre', null, reqBody)] : null,
        r ? [h('h6', null, '▾ Response Headers'), h('pre', null, r.headers.map(([k, v]) => `${k}: ${v}`).join('\n')), h('h6', null, '▾ Response Body'), h('pre', null, resBody || '(empty)')] : null));
    }
  }
  if (keepBottom) body.scrollTop = body.scrollHeight;
}
