// Collection Runner: kolleksiyadagi so'rovlarni ketma-ket yuborish va testlarni tekshirish
import { h, fmtMs, fmtSize, safeName, methodShort, isDesktop, invoke, statusText, bus } from './util.js';
import { S, ws, findNode, allRequests, persist } from './store.js';
import { executeRequest } from './http.js';
import { ScriptSession } from './sandbox.js';
import { toast, emptyState } from './widgets.js';
import { render } from './tabs.js';

function parseCsv(text) {
  const rows = []; let row = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; continue; }
    if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; } else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  const [head, ...rest] = rows.filter((r) => r.some((x) => x !== ''));
  return rest.map((r) => Object.fromEntries(head.map((k, i) => [k.trim(), r[i] != null ? r[i] : ''])));
}

export function renderRunner(t, root) {
  const f = findNode(t.refId);
  if (!f) { root.append(emptyState('', 'Collection not found', '')); return; }
  const node = f.node;
  const all = allRequests(node);
  t.cfg = t.cfg || { iterations: 1, delay: 0, selected: null, data: null, dataName: '', stopOnError: false };
  const cfg = t.cfg;
  if (!cfg.selected) cfg.selected = all.map((x) => x.node.id);
  const run = t.run;

  const wrap = h('div', { class: 'pg' });
  root.append(wrap);
  wrap.append(h('div', { class: 'pg-head' }, h('h2', { style: { cursor: 'default' } }, 'Runner'), h('span', { class: 'muted' }, node.name),
    S.settings.hints ? h('span', { class: 'dim', style: { marginLeft: '10px' } }, '— kolleksiyani avtomatik test qilish (QA va CI uchun asosiy vosita)') : null));
  const box = h('div', { class: 'runner' });
  wrap.append(box);

  // ---- chap: tartib va sozlamalar
  const left = h('div', { class: 'runner-l' });
  const order = h('div', { class: 'run-order' });
  const allChk = h('input', { type: 'checkbox', checked: cfg.selected.length === all.length, onchange: (e) => { cfg.selected = e.target.checked ? all.map((x) => x.node.id) : []; render(); } });
  order.append(h('div', { class: 'run-item', style: { fontWeight: 600, color: 'var(--text-2)' } }, allChk, 'RUN ORDER', h('span', { class: 'spacer' }), h('span', { class: 'dim' }, `${cfg.selected.length}/${all.length} selected`)));
  for (const { node: rn, chain } of all) {
    order.append(h('label', { class: 'run-item' },
      h('input', { type: 'checkbox', checked: cfg.selected.includes(rn.id), onchange: (e) => { if (e.target.checked) cfg.selected.push(rn.id); else cfg.selected = cfg.selected.filter((x) => x !== rn.id); } }),
      h('span', { class: 'm-badge m-' + rn.req.method }, methodShort(rn.req.method)), h('span', null, rn.req.name),
      chain.length > 1 ? h('span', { class: 'dim', style: { fontSize: '11px' } }, chain.slice(1).map((c) => c.name).join(' / ')) : null));
  }
  const num = (key, min) => h('input', { type: 'number', min, value: cfg[key], style: { width: '100px' }, oninput: (e) => { cfg[key] = Math.max(min, parseInt(e.target.value, 10) || min); } });
  const dataBtn = h('button', { class: 'btn secondary sm', onclick: async () => {
    if (!isDesktop) return toast('Desktop only', 'err');
    const p = await invoke('pick_file', { jsonOnly: true }); if (!p) return;
    try {
      const txt = await invoke('read_text_file', { path: p });
      cfg.data = /\.json$/i.test(p) ? JSON.parse(txt) : parseCsv(txt);
      if (!Array.isArray(cfg.data)) throw new Error('JSON must be an array of objects');
      cfg.dataName = p.split(/[\\/]/).pop();
      cfg.iterations = cfg.data.length;
      render();
    } catch (e) { toast('Data file error: ' + e.message, 'err'); }
  } }, cfg.dataName ? 'Change' : 'Select File');
  left.append(order, h('div', { class: 'run-cfg' },
    h('div', { class: 'row' }, h('label', { hint: 'Necha marta takrorlansin' }, 'Iterations'), num('iterations', 1)),
    h('div', { class: 'row' }, h('label', { hint: 'So\'rovlar orasidagi kutish (ms)' }, 'Delay'), num('delay', 0), h('span', { class: 'dim' }, 'ms')),
    h('div', { class: 'row' }, h('label', { hint: 'CSV yoki JSON fayl: har bir qator — bitta iteratsiya. Qiymatlar {{ustun_nomi}} bilan olinadi.' }, 'Data'), dataBtn, cfg.dataName ? h('span', { class: 'muted' }, `${cfg.dataName} (${cfg.data.length} rows)`) : h('span', { class: 'dim' }, 'CSV / JSON')),
    h('label', { class: 'row', style: { gap: '8px' } }, h('input', { type: 'checkbox', checked: cfg.stopOnError, onchange: (e) => { cfg.stopOnError = e.target.checked; } }), 'Stop run if an error occurs'),
    h('div', { class: 'row' }, run && run.running
      ? h('button', { class: 'btn danger', onclick: () => run.stop() }, 'Stop')
      : h('button', { class: 'btn primary', style: { padding: '7px 22px' }, onclick: () => startRun(t, node, all) }, `Run ${node.name}`),
    run && !run.running && run.results.length ? h('button', { class: 'btn secondary', hint: 'Natijalarni JSON faylga saqlash', onclick: () => exportRun(run, node.name) }, 'Export Results') : null)));
  box.append(left);

  // ---- o'ng: natijalar
  t.runUi = null;
  const right = h('div', { class: 'runner-r' });
  box.append(right);
  if (!run) {
    right.append(emptyState('<svg width="80" height="80" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1"><path d="M7 5l11 7-11 7z"/></svg>', 'Run your collection',
      'Select requests, set iterations and click Run. Results of every request and test will appear here.'));
    return;
  }
  const sum = h('div', { class: 'run-sum' });
  t.runFilter = t.runFilter || 'all';
  const filterBox = h('div', { class: 'seg' }, [['all', 'All Tests'], ['passed', 'Passed'], ['failed', 'Failed']].map(([v, l]) =>
    h('button', { class: t.runFilter === v ? 'active' : '', onclick: (e) => {
      t.runFilter = v; filterBox.querySelector('.active').classList.remove('active'); e.currentTarget.classList.add('active');
      ui.list.textContent = ''; ui.shown = 0; ui.lastIter = -1; updateRun(t);
    } }, l)));
  const list = h('div', { class: 'run-res' });
  const ui = t.runUi = { sum, list, shown: 0, lastIter: -1 };
  right.append(sum, h('div', { class: 'run-filter' }, filterBox), list);
  updateRun(t);
}

/** Faqat yangi natijalar qo'shiladi: uzun run'da ham ekran va scroll joyida qoladi */
function updateRun(t) {
  const { runUi: ui, run } = t;
  if (!ui || !run) return;
  const { passed, failed } = run;
  ui.sum.replaceChildren(...[[run.running ? '⏳' : failed || run.errors ? '❌' : '✅', run.running ? 'Running' : run.stopped ? 'Stopped' : 'Completed'], [run.results.length, 'Requests'], [passed, 'Passed', 'st-2'], [failed, 'Failed', failed ? 'run-bad' : ''],
    [fmtMs(run.duration || 0), 'Duration'], [run.timed ? fmtMs(Math.round(run.timeSum / run.timed)) : '-', 'Avg. Resp. Time']]
    .map(([n, l, c]) => h('div', null, h('div', { class: 'n ' + (c || '') }, n), h('div', { class: 'lbl' }, l))));
  const bottom = ui.list.scrollTop + ui.list.clientHeight >= ui.list.scrollHeight - 30;
  const add = [];
  for (; ui.shown < run.results.length; ui.shown++) {
    const r = run.results[ui.shown];
    const tl = (r.tests || []).filter((x) => t.runFilter === 'all' || (t.runFilter === 'passed' ? x.passed === true : x.passed === false));
    if (t.runFilter !== 'all' && !tl.length) continue;
    if (r.iteration !== ui.lastIter) { add.push(h('div', { class: 'run-iter' }, `Iteration ${r.iteration + 1}`)); ui.lastIter = r.iteration; }
    add.push(resultRow(r, tl));
  }
  ui.list.append(...add);
  if (run.running && bottom) ui.list.scrollTop = ui.list.scrollHeight;
}
function resultRow(r, tl) {
  const st = r.status ? `${r.status} ${statusText(r.status, r.statusText)}` : (r.skipped ? 'Skipped' : 'Error');
  return h('div', { class: 'run-req' },
    h('div', { class: 'top' }, h('span', { class: 'm-badge m-' + r.method, style: { textAlign: 'left', width: '48px' } }, methodShort(r.method)), h('b', null, r.name),
      h('span', { class: 'u' }, r.url), h('span', { class: 'st-' + (r.status ? String(r.status)[0] : '0') }, st), h('span', { class: 'dim' }, r.time != null ? fmtMs(r.time) : ''), h('span', { class: 'dim' }, r.size != null ? fmtSize(r.size) : '')),
    r.error ? h('div', { class: 'tests' }, h('div', null, h('span', { class: 'badge fail' }, 'ERROR'), h('span', { class: 'test-err' }, r.error))) : null,
    tl.length ? h('div', { class: 'tests' }, tl.map((x) => h('div', null, h('span', { class: 'badge ' + (x.skipped ? 'skip' : x.passed ? 'pass' : 'fail') }, x.skipped ? 'SKIP' : x.passed ? 'PASS' : 'FAIL'), h('span', null, x.name), x.error ? h('span', { class: 'test-err' }, '| ' + x.error) : null))) : null);
}
async function exportRun(run, name) {
  const { saveToFile } = await import('./dialogs.js');
  saveToFile(safeName(name) + '.test_run.json', JSON.stringify({
    name, startedAt: new Date(run.started).toISOString(), durationMs: run.duration, stopped: !!run.stopped,
    summary: { requests: run.results.length, passed: run.passed, failed: run.failed, errors: run.errors }, results: run.results,
  }, null, 2));
}

async function startRun(t, node, all) {
  const cfg = t.cfg;
  const queue = all.filter((x) => cfg.selected.includes(x.node.id));
  if (!queue.length) { toast('Select at least one request', 'err'); return; }
  const ac = new AbortController();
  const run = t.run = { running: true, results: [], started: Date.now(), errors: 0, passed: 0, failed: 0, timeSum: 0, timed: 0,
    stop: () => { run.stopped = true; ac.abort(); } };
  const scripts = new ScriptSession(ac.signal);
  let paintAt = 0;
  render();
  const iterations = cfg.data ? Math.min(cfg.iterations, cfg.data.length) || cfg.iterations : cfg.iterations;
  for (let it = 0; it < iterations && !run.stopped; it++) {
    const local = {};
    let i = 0; let guard = 0; const limit = queue.length * 100 + 1000; // setNextRequest cheksiz aylanib qolmasin
    while (i < queue.length && !run.stopped && guard++ < limit) {
      const { node: rn } = queue[i];
      const chain = (findNode(rn.id) || queue[i]).chain;
      const res = await executeRequest({ req: rn.req, chain, nodeId: rn.id, data: cfg.data ? cfg.data[it] : null, local, iteration: it, iterationCount: iterations, signal: ac.signal, scripts });
      if (res.cancelled) break;
      const rr = res.response;
      run.results.push({ iteration: it, name: rn.req.name, method: rn.req.method, url: res.payload ? res.payload.url : rn.req.url,
        status: rr ? rr.status : 0, statusText: rr ? rr.statusText : '', time: rr ? rr.timeMs : null, size: rr ? rr.size : null,
        tests: res.tests, error: rr ? (res.scriptErrors[0] || null) : res.error, skipped: res.skipped });
      if (!rr && !res.skipped) run.errors++;
      if (rr) { run.timeSum += rr.timeMs; run.timed++; }
      for (const x of res.tests) { if (x.passed === true) run.passed++; else if (x.passed === false) run.failed++; }
      run.duration = Date.now() - run.started;
      if (run.duration - paintAt > 100) { paintAt = run.duration; updateRun(t); }
      if (cfg.stopOnError && !rr && !res.skipped) { run.stopped = true; break; }
      if (res.nextRequest !== undefined) {
        if (res.nextRequest === null) break;
        const j = queue.findIndex((q) => q.node.req.name === res.nextRequest || q.node.id === res.nextRequest);
        if (j >= 0) { i = j; } else i++;
      } else i++;
      if (cfg.delay) await new Promise((r) => { setTimeout(r, cfg.delay); ac.signal.addEventListener('abort', r, { once: true }); });
    }
  }
  scripts.dispose();
  run.running = false;
  run.duration = Date.now() - run.started;
  persist();
  if (ws().activeTab === t.id) render();
  toast(`Run ${run.stopped ? 'stopped' : 'completed'}: ${run.passed} passed, ${run.failed} failed`, run.failed || run.errors ? 'err' : 'ok');
}
export { bus };
