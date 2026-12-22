// Javob paneli: Body (Pretty/Raw/Preview), Cookies, Headers, Test Results
import { h, fmtSize, fmtMs, escHtml, utf8ToB64, copyText, STATUS_INFO, statusText, debounce, bus } from './util.js';
import { S, persist } from './store.js';
import { bigView } from './bigview.js';
import { formatJson, parseKeepingBigInts, queryJson } from './json.js';
import { toast, dropdown } from './widgets.js';
import { errorHint } from './http.js';

let popEl = null;
function hidePop() { if (popEl) { popEl.remove(); popEl = null; } }
function hoverPop(el, build) {
  let tm;
  el.addEventListener('mouseenter', () => {
    tm = setTimeout(() => {
      hidePop();
      popEl = h('div', { class: 'meta-pop' }, build());
      document.body.append(popEl);
      const r = el.getBoundingClientRect(); const pr = popEl.getBoundingClientRect();
      popEl.style.left = Math.min(r.left, innerWidth - pr.width - 8) + 'px';
      popEl.style.top = (r.bottom + pr.height + 6 > innerHeight ? r.top - pr.height - 6 : r.bottom + 6) + 'px';
    }, 250);
  });
  el.addEventListener('mouseleave', () => { clearTimeout(tm); hidePop(); });
}

/** Javob tili va pretty matni bir marta hisoblanadi (katta JSON'da qayta parse qilinmaydi) */
const langCache = new WeakMap(); const prettyCache = new WeakMap();
const langOf = (res) => { if (!langCache.has(res)) langCache.set(res, res.isBase64 ? 'text' : detectLang(res.contentType, res.body)); return langCache.get(res); };
function prettyOf(res, lang) {
  let c = prettyCache.get(res);
  if (!c) prettyCache.set(res, c = {});
  if (c[lang] == null) {
    c[lang] = res.body;
    if (lang === 'json' && langOf(res) === 'json') c[lang] = formatJson(res.body);
    else if ((lang === 'xml' || lang === 'html') && res.body.length < 3000000) c[lang] = prettyXml(res.body);
  }
  return c[lang];
}
function detectLang(ct, text) {
  ct = (ct || '').toLowerCase();
  if (ct.includes('json') || /^\s*[[{]/.test(text)) { try { JSON.parse(text); return 'json'; } catch { /* json emas */ } }
  if (ct.includes('html')) return 'html';
  if (ct.includes('xml') || /^\s*<\?xml/.test(text)) return 'xml';
  if (ct.includes('javascript')) return 'javascript';
  return 'text';
}
function prettyXml(xml) {
  let pad = 0;
  return xml.replace(/>\s*</g, '>\n<').split('\n').map((line) => {
    if (/^<\/\w/.test(line)) pad = Math.max(pad - 1, 0);
    const out = '    '.repeat(pad) + line;
    if (/^<\w[^>]*[^/]>.*$/.test(line) && !/<\/\w/.test(line)) pad++;
    return out;
  }).join('\n');
}

export function renderResponse(t) {
  const pane = t.ui && t.ui.res;
  if (!pane) return;
  if (t.ui.view) { t.ui.view.destroy(); t.ui.view = null; }
  t.focusFind = null;
  pane.innerHTML = '';
  const head = h('div', { class: 'res-head' });
  pane.append(head);

  if (t.loading) {
    head.append(h('div', { class: 'subtab active' }, 'Response'));
    pane.append(h('div', { class: 'res-empty' }, h('div', { class: 'spinner' }), 'Sending request...',
      h('button', { class: 'btn secondary sm', onclick: () => bus.emit('cancel', t) }, 'Cancel')));
    return;
  }
  const result = t.result;
  const res = t.response;
  if (!res && !(result && (result.error || result.cancelled))) {
    head.append(h('div', { class: 'subtab active' }, 'Response'), h('span', { class: 'spacer' }),
      S.settings.hints ? h('span', { class: 'dim', style: { fontSize: '11px' } }, 'Javob shu yerda chiqadi') : null);
    pane.append(h('div', { class: 'res-empty' },
      h('span', { html: '<svg width="120" height="90" viewBox="0 0 120 90" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="20" y="10" width="80" height="60" rx="6"/><path d="M20 24h80"/><circle cx="29" cy="17" r="2"/><circle cx="36" cy="17" r="2"/><path d="M34 40h30M34 50h50M34 60h20"/><path d="M92 58 l18 18" stroke-width="3"/><circle cx="84" cy="50" r="12"/></svg>' }),
      h('div', null, 'Enter the URL and click Send to get a response')));
    return;
  }
  if (!res) {
    const msg = result.error || 'Unknown error';
    const [title, uz] = result.cancelled ? ['Request cancelled', ''] : result.phase === 'prerequest' ? ['Error in Pre-request Script', 'Pre-request skriptda xato bor — Scripts tabini va Console\'ni tekshiring.'] : errorHint(msg);
    head.append(h('div', { class: 'subtab active' }, 'Response'));
    pane.append(h('div', { class: 'res-error selectable' },
      h('span', { html: '<svg width="90" height="70" viewBox="0 0 90 70" fill="none" stroke="currentColor" stroke-width="1.4" opacity=".5"><rect x="10" y="8" width="70" height="50" rx="6"/><path d="M35 25l20 20M55 25L35 45"/></svg>' }),
      h('div', { class: 'err-t' }, title),
      result.cancelled ? null : h('div', { class: 'err-m' }, 'Error: ' + msg),
      uz ? h('div', { class: 'err-h' }, '💡 ' + uz) : null,
      h('a', { class: 'link', onclick: () => bus.emit('console-open') }, 'View in Console')));
    return;
  }

  // ---- tabs + meta
  const cookies = res.headers.filter(([k]) => k.toLowerCase() === 'set-cookie').map(([, v]) => parseSetCookie(v));
  const tests = result ? result.tests : [];
  const passed = tests.filter((x) => x.passed === true).length;
  const failedAny = tests.some((x) => x.passed === false);
  const tabsDef = [
    ['body', 'Body', null, 'Serverdan kelgan javob tanasi'],
    ['cookies', 'Cookies', cookies.length ? `(${cookies.length})` : null, 'Server o\'rnatgan cookie\'lar (Set-Cookie)'],
    ['headers', 'Headers', `(${res.headers.length})`, 'Javob headerlari'],
    ['tests', 'Test Results', tests.length ? `(${passed}/${tests.length})` : null, 'Scripts → Post-response ichidagi pm.test natijalari'],
  ];
  for (const [id, label, n, hint] of tabsDef) {
    head.append(h('div', { class: 'subtab' + (t.resSub === id ? ' active' : ''), hint, onclick: () => { t.resSub = id; renderResponse(t); } },
      label, n ? h('span', { class: 'cnt', style: id === 'tests' && failedAny ? { color: 'var(--red-t)' } : null }, n) : null));
  }
  const cls = 'st-' + String(res.status)[0];
  const stEl = h('span', { class: 'mi' }, h('b', { class: cls }, `${res.status} ${statusText(res.status, res.statusText)}`));
  hoverPop(stEl, () => {
    const info = STATUS_INFO[res.status];
    return [h('h4', { class: cls }, `${res.status} ${statusText(res.status, res.statusText)}`), h('div', { class: 'muted' }, info ? info[0] : 'HTTP status code'),
      info && S.settings.hints ? h('div', { class: 'uz' }, '💡 ' + info[1]) : null];
  });
  const timeEl = h('span', { class: 'mi' }, h('b', { class: cls === 'st-2' ? 'st-2' : '' }, fmtMs(res.timeMs)));
  hoverPop(timeEl, () => {
    const total = Math.max(res.timeMs, 1);
    const row = (l, v) => [h('div', { class: 'mrow' }, h('span', null, l), h('b', null, fmtMs(v))), h('div', { class: 'bar', style: { width: Math.max(2, (v / total) * 100) + '%' } })];
    return [h('h4', null, 'Response Time'), row('Waiting (TTFB)', res.ttfbMs || 0), row('Download', res.downloadMs || 0),
      h('div', { class: 'mrow' }, h('span', null, 'Total'), h('b', null, fmtMs(res.timeMs))),
      S.settings.hints ? h('div', { class: 'uz' }, '💡 TTFB — server javobning birinchi baytini yuborguncha ketgan vaqt. Download — javobni yuklab olish.') : null];
  });
  const sizeEl = h('span', { class: 'mi' }, h('b', { class: cls === 'st-2' ? 'st-2' : '' }, fmtSize(res.size + res.headersSize)));
  hoverPop(sizeEl, () => [h('h4', null, 'Response Size'),
    h('div', { class: 'mrow' }, h('span', null, 'Body'), h('b', null, fmtSize(res.size))),
    h('div', { class: 'mrow' }, h('span', null, 'Headers'), h('b', null, fmtSize(res.headersSize))),
    h('h4', { style: { marginTop: '10px' } }, 'Request Size'),
    h('div', { class: 'mrow' }, h('span', null, 'Body'), h('b', null, fmtSize(res.sentBodySize || 0)))]);
  const netEl = h('span', { class: 'mi', html: '🌐' });
  hoverPop(netEl, () => [h('h4', null, 'Network'),
    h('div', { class: 'mrow' }, h('span', null, 'HTTP Version'), h('b', null, res.httpVersion || '-')),
    h('div', { class: 'mrow' }, h('span', null, 'Remote Address'), h('b', null, res.remoteAddr || '-')),
    h('div', { class: 'mrow' }, h('span', null, 'Final URL'), h('b', { style: { wordBreak: 'break-all' } }, res.finalUrl || '-'))]);
  head.append(h('div', { class: 'res-meta' }, netEl, stEl, timeEl, sizeEl,
    h('button', { class: 'btn tertiary sm', hint: 'Javobni faylga saqlash', onclick: async () => {
      const { saveToFile } = await import('./dialogs.js');
      const lang = langOf(res);
      const ext = res.isBase64 ? ((res.contentType.split('/')[1] || 'bin').split(';')[0].replace('svg+xml', 'svg')) : { json: 'json', html: 'html', xml: 'xml', javascript: 'js' }[lang] || 'txt';
      saveToFile('response.' + ext, res.body, res.isBase64);
    } }, 'Save Response')));

  if (t.resSub === 'headers') {
    pane.append(h('div', { class: 'res-body selectable', style: { display: 'block' } }, h('table', { class: 'res-table' },
      h('tr', null, h('th', null, 'Key'), h('th', null, 'Value')),
      res.headers.map(([k, v]) => h('tr', null, h('td', null, k), h('td', null, v))))));
    return;
  }
  if (t.resSub === 'cookies') {
    pane.append(h('div', { class: 'res-body selectable', style: { display: 'block' } }, cookies.length ? h('table', { class: 'res-table' },
      h('tr', null, ['Name', 'Value', 'Domain', 'Path', 'Expires', 'HttpOnly', 'Secure'].map((x) => h('th', null, x))),
      cookies.map((c) => h('tr', null, h('td', null, c.name), h('td', null, c.value), h('td', null, c.domain || ''), h('td', null, c.path || '/'),
        h('td', null, c.expires || (c['max-age'] ? `Max-Age=${c['max-age']}` : 'Session')), h('td', null, c.httponly ? 'true' : 'false'), h('td', null, c.secure ? 'true' : 'false')))) :
      h('div', { class: 'res-empty', style: { padding: '40px' } }, 'No cookies received from the server')));
    return;
  }
  if (t.resSub === 'tests') {
    t.testFilter = t.testFilter || 'all';
    const failed = tests.filter((x) => x.passed === false).length;
    const skipped = tests.filter((x) => x.skipped).length;
    const list = tests.filter((x) => t.testFilter === 'all' || (t.testFilter === 'passed' && x.passed === true) || (t.testFilter === 'failed' && x.passed === false) || (t.testFilter === 'skipped' && x.skipped));
    const errs = (result.scriptErrors || []);
    pane.append(h('div', { class: 'res-tools' }, h('div', { class: 'seg' },
      [['all', `All`], ['passed', `Passed`], ['skipped', `Skipped`], ['failed', `Failed`]].map(([v, l]) => h('button', { class: t.testFilter === v ? 'active' : '', onclick: () => { t.testFilter = v; renderResponse(t); } }, l))),
    h('span', { class: 'muted', style: { marginLeft: '10px' } }, `${passed} passed, ${failed} failed${skipped ? `, ${skipped} skipped` : ''}`)));
    const body = h('div', { class: 'res-body', style: { display: 'block' } });
    errs.forEach((e) => body.append(h('div', { class: 'test-row' }, h('span', { class: 'badge fail' }, 'ERROR'), h('span', { class: 'test-err', style: { color: 'var(--red-t)' } }, e))));
    if (!tests.length && !errs.length) {
      body.append(h('div', { class: 'res-empty', style: { padding: '30px' } }, 'There are no tests for this request',
        h('div', { class: 'muted' }, 'Write a test script to automate debugging'),
        S.settings.hints ? h('div', { class: 'uz-note', style: { textAlign: 'left' } }, '💡 Test yozish: Scripts → Post-response → o\'ngdagi "Status code: Code is 200" snippetini bosing va qayta Send qiling.') : null));
    }
    list.forEach((x) => body.append(h('div', { class: 'test-row' },
      h('span', { class: 'badge ' + (x.skipped ? 'skip' : x.passed ? 'pass' : 'fail') }, x.skipped ? 'SKIPPED' : x.passed ? 'PASS' : 'FAIL'),
      h('div', null, h('div', null, x.name), x.error ? h('div', { class: 'test-err' }, x.error) : null))));
    pane.append(body);
    return;
  }

  // ---- body
  const text = res.isBase64 ? '' : res.body;
  const ct = (res.contentType || '').toLowerCase();
  const isImage = ct.startsWith('image/');
  const isHtml = ct.includes('html');
  const autoLang = langOf(res);
  if (!t.resLang || t.resLangFor !== res) { t.resLang = autoLang; t.resLangFor = res; }
  const lang = t.resLang;
  if (res.isBase64 && t.resView !== 'preview') t.resView = 'preview';
  const pretty = () => prettyOf(res, lang);
  const findInp = h('input', { type: 'search', placeholder: 'Find in response', style: { width: '170px', padding: '3px 8px' } });
  const findCnt = h('span', { class: 'dim find-cnt' });
  const canFilter = autoLang === 'json' && lang === 'json' && t.resView === 'pretty';
  const filterInp = h('input', { type: 'text', class: 'json-filter', spellcheck: 'false', placeholder: 'Filter: data[0].name  ·  $..id  ·  [?(@.price > 10)]', value: t.resFilter || '',
    hint: 'JSONPath filtri: javobdan faqat kerakli qismini ko\'rsatadi. Masalan: items[*].name yoki [?(@.id == 5)]' });
  let filtered = null; let parsed = null;
  const shownText = () => (filtered != null ? filtered : pretty());
  const showCnt = ({ count, cur }) => { findCnt.textContent = findInp.value ? `${cur}/${count}` : ''; };
  const step = (dir) => { if (t.ui.view) showCnt(t.ui.view.step(dir)); };
  const wrapOn = S.settings.wrapResponse;
  const tools = h('div', { class: 'res-tools' },
    h('div', { class: 'seg', hint: 'Pretty — formatlangan, Raw — xom matn, Preview — HTML/rasm ko\'rinishi' }, [['pretty', 'Pretty'], ['raw', 'Raw'], ['preview', 'Preview']].map(([v, l]) =>
      h('button', { class: t.resView === v ? 'active' : '', onclick: () => { t.resView = v; persist(); renderResponse(t); } }, l))),
    t.resView === 'pretty' ? dropdown({ value: lang, options: [['json', 'JSON'], ['xml', 'XML'], ['html', 'HTML'], ['text', 'Text'], ['javascript', 'JavaScript']].map(([value, label]) => ({ value, label })), onChange: (v) => { t.resLang = v; renderResponse(t); } }) : null,
    t.resView !== 'preview' ? h('button', { class: 'icon-btn' + (wrapOn ? ' on' : ''), tip: 'Wrap lines', onclick: () => { S.settings.wrapResponse = !wrapOn; persist(); renderResponse(t); } }, '↵') : null,
    h('span', { class: 'spacer' }),
    t.resView !== 'preview' ? [findInp, findCnt,
      h('button', { class: 'icon-btn', tip: 'Previous match (Shift+Enter)', onclick: () => step(-1) }, '↑'), h('button', { class: 'icon-btn', tip: 'Next match (Enter)', onclick: () => step(1) }, '↓')] : null,
    h('button', { class: 'icon-btn', tip: 'Copy response body', onclick: () => copyText(t.resView === 'pretty' ? shownText() : res.body, toast) }, '⧉'));
  pane.append(tools);
  const filterErr = h('span', { class: 'filter-err' });
  if (canFilter) pane.append(h('div', { class: 'res-filter' }, filterInp, filterErr));
  const body = h('div', { class: 'res-body' });
  pane.append(body);

  if (t.resView === 'preview') {
    if (isImage && res.isBase64) body.append(h('div', { class: 'img-wrap' }, h('img', { src: `data:${ct.split(';')[0]};base64,${res.body}` })));
    else if (isImage && ct.includes('svg')) body.append(h('div', { class: 'img-wrap' }, h('img', { src: 'data:image/svg+xml;base64,' + utf8ToB64(res.body) })));
    else if (res.isBase64) body.append(h('div', { class: 'res-empty' }, `Binary response (${fmtSize(res.size)}). Use "Save Response" to save it to a file.`));
    else { const fr = h('iframe', { sandbox: '' }); fr.srcdoc = isHtml ? res.body : `<pre style="font:12px monospace;white-space:pre-wrap">${escHtml(res.body)}</pre>`; body.append(fr); }
    return;
  }
  if (!text) { body.append(h('div', { class: 'res-empty' }, 'Response body is empty')); return; }
  const paint = () => {
    if (t.ui.view) t.ui.view.destroy();
    body.innerHTML = ''; body.scrollTop = 0;
    const isPretty = t.resView === 'pretty';
    t.ui.view = bigView(isPretty ? shownText() : text, isPretty ? lang : 'text', body, { wrap: wrapOn || t.resView === 'raw', gutter: isPretty });
    body.append(t.ui.view.el);
    if (findInp.value) showCnt(t.ui.view.search(findInp.value)); else findCnt.textContent = '';
  };
  const applyFilter = () => {
    const q = (t.resFilter || '').trim();
    filtered = null; filterErr.textContent = '';
    if (q && canFilter) {
      try {
        const r = queryJson(parsed || (parsed = parseKeepingBigInts(text)), q);
        if (r.found) filtered = JSON.stringify(r.value, null, 4); else filterErr.textContent = 'No matches';
        if (r.found && r.count > 1) filterErr.textContent = `${r.count} matches`;
      } catch (e) { filterErr.textContent = e.message; }
    }
    paint();
  };
  applyFilter();
  filterInp.oninput = debounce(() => { t.resFilter = filterInp.value; applyFilter(); }, 250);
  findInp.oninput = debounce(() => showCnt(t.ui.view.search(findInp.value)), 200);
  findInp.onkeydown = (e) => { if (e.key === 'Enter' && !e.ctrlKey) { e.preventDefault(); step(e.shiftKey ? -1 : 1); } if (e.key === 'Escape') { findInp.value = ''; showCnt(t.ui.view.search('')); } };
  t.focusFind = () => { findInp.focus(); findInp.select(); };
}

export function parseSetCookie(str) {
  const parts = str.split(';').map((s) => s.trim());
  const [nv, ...attrs] = parts;
  const i = nv.indexOf('=');
  const c = { name: nv.slice(0, i), value: nv.slice(i + 1) };
  for (const a of attrs) { const j = a.indexOf('='); if (j < 0) c[a.toLowerCase()] = true; else c[a.slice(0, j).toLowerCase()] = a.slice(j + 1); }
  return c;
}
