// Collection Runner: kolleksiyadagi so'rovlarni ketma-ket yuborish va testlarni tekshirish
import { h, fmtMs, methodShort, isDesktop, invoke, statusText, bus } from './util.js';
import { S, ws, findNode, allRequests, persist } from './store.js';
import { executeRequest } from './http.js';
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
      ? h('button', { class: 'btn danger', onclick: () => { run.stop = true; } }, 'Stop')
      : h('button', { class: 'btn primary', style: { padding: '7px 22px' }, onclick: () => startRun(t, node, all) }, `Run ${node.name}`))));
  box.append(left);

  // ---- o'ng: natijalar
  const right = h('div', { class: 'runner-r' });
  box.append(right);
  if (!run) {
    right.append(emptyState('<svg width="80" height="80" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1"><path d="M7 5l11 7-11 7z"/></svg>', 'Run your collection',
      'Select requests, set iterations and click Run. Results of every request and test will appear here.'));
    return;
  }
  const tests = run.results.flatMap((r) => r.tests || []);
  const passed = tests.filter((x) => x.passed === true).length;
  const failed = tests.filter((x) => x.passed === false).length;
  right.append(h('div', { class: 'run-sum' },
    h('div', null, h('div', { class: 'n' }, run.running ? '⏳' : failed || run.errors ? '❌' : '✅'), h('div', { class: 'lbl' }, run.running ? 'Running' : 'Completed')),
    h('div', null, h('div', { class: 'n' }, run.results.length), h('div', { class: 'lbl' }, 'Requests')),
    h('div', null, h('div', { class: 'n st-2' }, passed), h('div', { class: 'lbl' }, 'Passed')),
    h('div', null, h('div', { class: 'n', style: { color: failed ? 'var(--red-t)' : '' } }, failed), h('div', { class: 'lbl' }, 'Failed')),
    h('div', null, h('div', { class: 'n' }, fmtMs(run.duration || 0)), h('div', { class: 'lbl' }, 'Duration')),
    h('div', null, h('div', { class: 'n' }, run.results.length ? fmtMs(Math.round(run.results.reduce((a, r) => a + (r.time || 0), 0) / run.results.length)) : '-'), h('div', { class: 'lbl' }, 'Avg. Resp. Time'))));
  t.runFilter = t.runFilter || 'all';
  right.append(h('div', { class: 'run-filter' }, h('div', { class: 'seg' }, [['all', 'All Tests'], ['passed', 'Passed'], ['failed', 'Failed']].map(([v, l]) =>
    h('button', { class: t.runFilter === v ? 'active' : '', onclick: () => { t.runFilter = v; render(); } }, l)))));
  const list = h('div', { class: 'run-res' });
  let lastIter = -1;
  for (const r of run.results) {
    const tl = (r.tests || []).filter((x) => t.runFilter === 'all' || (t.runFilter === 'passed' ? x.passed === true : x.passed === false));
    if (t.runFilter !== 'all' && !tl.length) continue;
    if (r.iteration !== lastIter) { list.append(h('div', { class: 'run-iter' }, `Iteration ${r.iteration + 1}`)); lastIter = r.iteration; }
    const st = r.status ? `${r.status} ${statusText(r.status, r.statusText)}` : (r.skipped ? 'Skipped' : 'Error');
    list.append(h('div', { class: 'run-req' },
      h('div', { class: 'top' }, h('span', { class: 'm-badge m-' + r.method, style: { textAlign: 'left', width: '48px' } }, methodShort(r.method)), h('b', null, r.name),
        h('span', { class: 'u' }, r.url), h('span', { class: 'st-' + (r.status ? String(r.status)[0] : '0') }, st), h('span', { class: 'dim' }, r.time != null ? fmtMs(r.time) : ''), h('span', { class: 'dim' }, r.size != null ? r.size + ' B' : '')),
      r.error ? h('div', { class: 'tests' }, h('div', null, h('span', { class: 'badge fail' }, 'ERROR'), h('span', { class: 'test-err' }, r.error))) : null,
      tl.length ? h('div', { class: 'tests' }, tl.map((x) => h('div', null, h('span', { class: 'badge ' + (x.skipped ? 'skip' : x.passed ? 'pass' : 'fail') }, x.skipped ? 'SKIP' : x.passed ? 'PASS' : 'FAIL'), h('span', null, x.name), x.error ? h('span', { class: 'test-err' }, '| ' + x.error) : null))) : null));
  }
  right.append(list);
}

async function startRun(t, node, all) {
  const cfg = t.cfg;
  const queue = all.filter((x) => cfg.selected.includes(x.node.id));
  if (!queue.length) { toast('Select at least one request', 'err'); return; }
  const run = t.run = { running: true, results: [], stop: false, started: Date.now(), errors: 0 };
  render();
  const iterations = cfg.data ? Math.min(cfg.iterations, cfg.data.length) || cfg.iterations : cfg.iterations;
  for (let it = 0; it < iterations && !run.stop; it++) {
    const local = {};
    let i = 0; let guard = 0;
    while (i < queue.length && !run.stop && guard++ < 1000) {
      const { node: rn } = queue[i];
      const chain = (findNode(rn.id) || queue[i]).chain;
      const res = await executeRequest({ req: rn.req, chain, nodeId: rn.id, data: cfg.data ? cfg.data[it] : null, local, iteration: it, iterationCount: iterations });
      const rr = res.response;
      run.results.push({ iteration: it, name: rn.req.name, method: rn.req.method, url: res.payload ? res.payload.url : rn.req.url,
        status: rr ? rr.status : 0, statusText: rr ? rr.statusText : '', time: rr ? rr.timeMs : null, size: rr ? rr.size : null,
        tests: res.tests, error: rr ? (res.scriptErrors[0] || null) : res.error, skipped: res.skipped });
      if (!rr && !res.skipped) run.errors++;
      run.duration = Date.now() - run.started;
      if (ws().activeTab === t.id) render();
      if (cfg.stopOnError && !rr && !res.skipped) { run.stop = true; break; }
      if (res.nextRequest !== undefined) {
        if (res.nextRequest === null) break;
        const j = queue.findIndex((q) => q.node.req.name === res.nextRequest || q.node.id === res.nextRequest);
        if (j >= 0) { i = j; } else i++;
      } else i++;
      if (cfg.delay) await new Promise((r) => setTimeout(r, cfg.delay));
    }
  }
  run.running = false;
  run.duration = Date.now() - run.started;
  persist();
  render();
  const tests = run.results.flatMap((r) => r.tests || []);
  const failed = tests.filter((x) => x.passed === false).length;
  toast(`Run completed: ${tests.length - failed} passed, ${failed} failed`, failed ? 'err' : 'ok');
}
export { bus };
