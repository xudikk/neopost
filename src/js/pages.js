// Kolleksiya / papka sahifasi, Environment va Globals jadvali, Home
import { h, bus, fmtMs, methodShort } from './util.js';
import { S, ws, findNode, kv, changed, allRequests, persist, curVal, makeVarCtx } from './store.js';
import { toast, emptyState } from './widgets.js';
import { renderAuth, renderScripts } from './reqview.js';
import { openPage, openNewRequest, openRequestNode, render } from './tabs.js';
import { ico, newCollection, newEnvironment, addRequest } from './sidebar.js';

function editableTitle(get, set) {
  const el = h('h2', { tip: 'Click to rename' }, get());
  el.onclick = () => {
    const inp = h('input', { type: 'text', value: get(), style: { fontSize: '15px', fontWeight: 600 } });
    const done = () => { const v = inp.value.trim(); if (v && v !== get()) { set(v); changed(); } render(); };
    inp.onblur = done;
    inp.onkeydown = (e) => { if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = get(); inp.blur(); } };
    el.replaceWith(inp); inp.focus(); inp.select();
  };
  return el;
}

/* ------------------------------------------------------------ collection / folder */
export function renderContainerPage(t, root) {
  const f = findNode(t.refId);
  if (!f) { root.append(emptyState('', 'This item was deleted', '')); return; }
  const node = f.node;
  const isCol = node.type === 'collection';
  if (!t.sub || !['overview', 'auth', 'scripts', 'variables'].includes(t.sub)) t.sub = 'overview';
  const pg = h('div', { class: 'pg' });
  root.append(pg);
  pg.append(h('div', { class: 'pg-head' }, ico(node.type), editableTitle(() => node.name, (v) => { node.name = v; }),
    h('div', { class: 'actions' },
      h('button', { class: 'btn secondary', hint: 'Shu ' + (isCol ? 'kolleksiya' : 'papka') + 'ga yangi so\'rov qo\'shish', onclick: () => addRequest(node) }, '+ Add request'),
      h('button', { class: 'btn secondary', hint: 'Barcha so\'rovlarni ketma-ket yuborib testlarni tekshirish', onclick: () => openPage('runner', node.id, { preview: false }) }, '▷ Run'))));
  const tabs = [['overview', 'Overview'], ['auth', 'Authorization'], ['scripts', 'Scripts'], isCol ? ['variables', 'Variables'] : null].filter(Boolean);
  const head = h('div', { class: 'subtabs', style: { padding: '0 20px' } }, tabs.map(([id, l]) => h('div', { class: 'subtab' + (t.sub === id ? ' active' : ''), onclick: () => { t.sub = id; render(); } }, l,
    id === 'variables' && node.vars.length ? h('span', { class: 'cnt' }, `(${node.vars.length})`) : null)));
  pg.append(head);
  const body = h('div', { class: 'pg-body' });
  pg.append(body);
  const ctxFn = () => makeVarCtx(f.col);
  if (t.sub === 'overview') {
    const ta = h('textarea', { class: 'desc', placeholder: `Add ${node.type} description...` });
    ta.value = node.desc || '';
    ta.oninput = () => { node.desc = ta.value; persist(); };
    const reqs = allRequests(node);
    body.append(ta, h('div', { style: { marginTop: '18px', color: 'var(--text-2)', fontWeight: 600 } }, `${reqs.length} requests`));
    const list = h('div', { style: { marginTop: '6px', maxWidth: '820px' } });
    reqs.slice(0, 100).forEach(({ node: rn }) => list.append(h('div', { class: 'tree-row', onclick: () => openRequestNode(rn, { preview: true }) },
      h('span', { class: 'm-badge m-' + rn.req.method }, methodShort(rn.req.method)), h('span', { class: 'name' }, rn.req.name), h('span', { class: 'dim', style: { fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '50%' } }, rn.req.url))));
    body.append(list);
  } else if (t.sub === 'auth') {
    if (S.settings.hints) body.append(h('div', { class: 'uz-note', style: { maxWidth: '900px' } }, `💡 Bu yerda tanlangan auth "Inherit auth from parent" turidagi barcha so'rovlarga qo'llanadi. Tokenni bir marta shu yerga qo'ying.`));
    renderAuth(t, body, ctxFn, isCol ? [] : f.chain, node.auth, false, () => changed());
  } else if (t.sub === 'scripts') {
    body.append(h('div', { class: 'callout' }, `These scripts will execute ${'for every request in this ' + node.type}. Order: collection → folder → request.`));
    const holder = h('div', { style: { flex: 1, display: 'flex', minHeight: '320px' } });
    body.append(holder);
    renderScripts(t, holder, node.scripts, () => changed(), node.type);
  } else if (t.sub === 'variables') {
    body.append(h('div', { class: 'callout' }, h('b', null, 'Collection variables'), ' — These variables are specific to this collection and its requests.',
      S.settings.hints ? h('div', { class: 'uz-note' }, 'Kolleksiya o\'zgaruvchisi faqat shu kolleksiyada ishlaydi. Environment o\'zgaruvchisi bir xil nomda bo\'lsa — environment ustun turadi.') : null));
    body.append(varTable(node.vars));
  }
}

/* ------------------------------------------------------------ environment table (Initial / Current value) */
export function varTable(rows) {
  const tb = h('tbody');
  let q = '';
  const tbl = h('table', { class: 'env-table' },
    h('thead', null, h('tr', null, h('th', { class: 'chk' }), h('th', null, 'Variable'), h('th', { class: 'type' }, 'Type'),
      h('th', { hint: 'Initial value — eksport qilinganda/ulashilganda boradigan qiymat' }, 'Initial value'),
      h('th', { hint: 'Current value — hozir ishlatiladigan qiymat. Skriptlardagi pm.environment.set() shu ustunni o\'zgartiradi.' }, 'Current value'), h('th', { class: 'act' }))), tb);
  const blank = () => kv('', '', { type: 'default' });
  const rowEl = (row, ghost) => {
    const tr = h('tr', { class: ghost ? 'ghost' : row.enabled === false ? 'off' : '' });
    const chk = h('input', { type: 'checkbox', checked: !ghost && row.enabled !== false, disabled: ghost, onchange: () => { row.enabled = chk.checked; tr.className = row.enabled ? '' : 'off'; changed(); } });
    const promote = () => { if (!ghost) return; ghost = false; rows.push(row); tr.className = ''; chk.disabled = false; chk.checked = true; del.style.visibility = ''; tb.append(rowEl(blank(), true)); };
    const secret = () => row.type === 'secret';
    const mk = (field, ph) => {
      const i = h('input', { type: secret() && field !== 'key' ? 'password' : 'text', class: 'cell-in', placeholder: ph, spellcheck: 'false' });
      i.value = field === 'current' ? (row.current != null ? row.current : row.value || '') : row[field] || '';
      i.oninput = () => {
        promote();
        if (field === 'value' && (row.current == null || row.current === row._lastInit)) { row.current = undefined; }
        if (field === 'current') row.current = i.value; else row[field] = i.value;
        if (field === 'value') { const c = tr.querySelector('.cur'); if (c && row.current == null) c.value = i.value; }
        changed();
      };
      if (field === 'current') i.classList.add('cur');
      return i;
    };
    const typeSel = h('select', { onchange: (e) => { promote(); row.type = e.target.value; tr.replaceWith(rowEl(row, false)); changed(); } },
      h('option', { value: 'default', selected: row.type !== 'secret' }, 'default'), h('option', { value: 'secret', selected: row.type === 'secret' }, 'secret'));
    const del = h('button', { class: 'icon-btn del', style: ghost ? { visibility: 'hidden' } : null, onclick: () => { rows.splice(rows.indexOf(row), 1); tr.remove(); changed(); } }, '🗑');
    tr.append(h('td', { class: 'chk' }, chk), h('td', null, mk('key', 'Add new variable')), h('td', null, typeSel), h('td', null, mk('value', '')), h('td', null, mk('current', '')), h('td', { class: 'act' }, del));
    if (q && !ghost && !row.key.toLowerCase().includes(q)) tr.style.display = 'none';
    return tr;
  };
  const draw = () => { tb.innerHTML = ''; rows.forEach((r) => tb.append(rowEl(r, false))); tb.append(rowEl(blank(), true)); };
  draw();
  const search = h('input', { type: 'search', placeholder: 'Filter variables', style: { width: '220px' }, oninput: (e) => { q = e.target.value.toLowerCase(); draw(); } });
  const tools = h('div', { style: { display: 'flex', gap: '12px', alignItems: 'center', marginBottom: '8px' } }, search, h('span', { class: 'spacer' }),
    h('a', { class: 'link', hint: 'Current value\'larni Initial value\'ga ko\'chirish', onclick: () => { rows.forEach((r) => { if (r.current != null) { r.value = r.current; r.current = undefined; } }); changed(); draw(); toast('Persisted all values'); } }, 'Persist All'),
    h('a', { class: 'link', hint: 'Current value\'larni Initial value holatiga qaytarish', onclick: () => { rows.forEach((r) => { r.current = undefined; }); changed(); draw(); toast('Reset all values'); } }, 'Reset All'));
  return h('div', { style: { maxWidth: '1100px' } }, tools, tbl);
}

export function renderEnvPage(t, root) {
  const w = ws();
  const isGlobals = t.kind === 'globals';
  const env = isGlobals ? null : w.environments.find((e) => e.id === t.refId);
  if (!isGlobals && !env) { root.append(emptyState('', 'Environment deleted', '')); return; }
  const pg = h('div', { class: 'pg' });
  root.append(pg);
  const active = env && w.activeEnv === env.id;
  pg.append(h('div', { class: 'pg-head' }, ico('env'),
    isGlobals ? h('h2', null, 'Globals') : editableTitle(() => env.name, (v) => { env.name = v; }),
    h('div', { class: 'actions' }, env ? h('button', { class: 'btn ' + (active ? 'secondary' : 'primary'), onclick: () => { w.activeEnv = active ? null : env.id; changed(); render(); } }, active ? '✓ Active' : 'Set active') : null)));
  const body = h('div', { class: 'pg-body' });
  pg.append(body);
  body.append(h('div', { class: 'callout' },
    isGlobals ? 'Global variables are available throughout the workspace regardless of the active environment.' : 'Use variables to reuse values in different places. Work with the current value of a variable to prevent sharing sensitive values with your team.',
    S.settings.hints ? h('div', { class: 'uz-note' }, isGlobals ? 'Globals — qaysi muhit tanlanganidan qat\'i nazar ishlaydi. Ustunlik: Global < Collection < Environment.' : 'O\'zgaruvchini so\'rovda {{nomi}} ko\'rinishida ishlating. Ishlashi uchun muhitni yuqori o\'ngdagi ro\'yxatdan "faol" qiling.') : null));
  body.append(varTable(isGlobals ? w.globals : env.vars));
}

/* ------------------------------------------------------------ home */
export function renderHome(t, root) {
  const w = ws();
  const recent = w.history.slice(0, 6);
  const pg = h('div', { class: 'home' });
  root.append(pg);
  pg.append(h('h1', null, 'Welcome to ', w.name), h('div', { class: 'muted' }, 'NeoPost — lightweight API client with the familiar Postman workflow.'));
  pg.append(h('div', { class: 'grid' },
    h('div', { class: 'card' }, h('h3', null, '🚀 Send your first request'), h('p', null, 'Open a new tab, enter a URL and click Send.'), h('div', null, h('button', { class: 'btn primary sm', onclick: () => openNewRequest() }, 'New HTTP request'))),
    h('div', { class: 'card' }, h('h3', null, '📁 Create a collection'), h('p', null, 'Group your requests, share auth and variables.'), h('div', null, h('button', { class: 'btn secondary sm', onclick: () => newCollection() }, 'Create collection'))),
    h('div', { class: 'card' }, h('h3', null, '🌐 Create an environment'), h('p', null, 'Switch between Local, Dev and Production in one click.'), h('div', null, h('button', { class: 'btn secondary sm', onclick: () => newEnvironment() }, 'Create environment'))),
    h('div', { class: 'card' }, h('h3', null, '🎓 Bootcamp (o\'zbekcha darslar)'), h('p', null, 'Postman\'ni qadam-baqadam o\'rganing: so\'rovlar, muhitlar, auth, testlar, runner.'), h('div', null, h('button', { class: 'btn orange sm', onclick: () => openPage('lessons', null, { preview: false }) }, 'Start learning'))),
    h('div', { class: 'card' }, h('h3', null, '📥 Import'), h('p', null, 'Import Postman collections, environments or cURL commands.'), h('div', null, h('button', { class: 'btn secondary sm', onclick: async () => { const { importDialog } = await import('./dialogs.js'); importDialog(); } }, 'Import'))),
  ));
  if (recent.length) {
    pg.append(h('h3', { style: { marginTop: '26px', fontSize: '13px' } }, 'Recently sent'));
    recent.forEach((it) => pg.append(h('div', { class: 'tree-row', style: { maxWidth: '760px' }, onclick: () => openNewRequest({ ...it.req, name: it.req.url }) },
      h('span', { class: 'm-badge m-' + it.req.method }, methodShort(it.req.method)), h('span', { class: 'name' }, it.req.url), h('span', { class: 'dim' }, new Date(it.ts).toLocaleString()))));
  }
}
export { curVal, fmtMs, bus };
