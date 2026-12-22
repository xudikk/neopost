// Kirish nuqtasi: hammasini bog'laydi
import { h, $, bus, methodShort, invoke } from './util.js';
import { S, ws, persist, activeEnv, findNode, changed, loadInfo } from './store.js';
import { menuAt, showMenu, dropdown, toast, closeMenu, openModal } from './widgets.js';
import { tabs, activeTab, setActive, closeTab, closeAll, openNewRequest, openPage, tabInfo, saveTab, makePermanent, reopenTab } from './tabs.js';
import { prewarm } from './sandbox.js';
import { renderRail, renderSidebar, ico, startRename, duplicateNode, deleteNode } from './sidebar.js';
import { renderRequestTab, send, cancel } from './reqview.js';
import { renderContainerPage, renderEnvPage, renderHome } from './pages.js';
import { renderRunner } from './runner.js';
import { renderConsole } from './console.js';
import { renderLessons } from './lessons.js';
import { importDialog, newDialog, settingsDialog, cookiesDialog, workspaceMenu, searchDialog } from './dialogs.js';

/* ------------------------------------------------------------ theme */
function applyTheme() {
  document.documentElement.dataset.theme = S.settings.theme;
  document.documentElement.style.setProperty('--fs', S.settings.fontSize + 'px');
}
bus.on('theme', applyTheme);

/* ------------------------------------------------------------ tab bar */
function renderTabbar() {
  const bar = $('#tabbar');
  const scroll = bar.querySelector('.tabs') ? bar.querySelector('.tabs').scrollLeft : 0;
  bar.innerHTML = '';
  const list = h('div', { class: 'tabs' });
  for (const t of tabs()) {
    const info = tabInfo(t);
    const el = h('div', {
      class: 'tab' + (t.id === ws().activeTab ? ' active' : '') + (t.preview ? ' preview' : ''), title: t.kind === 'request' ? (t.req.url || t.req.name) : info.title,
      onclick: () => setActive(t.id),
      ondblclick: () => makePermanent(t),
      onauxclick: (e) => { if (e.button === 1) closeTab(t.id); },
      oncontextmenu: (e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, [
        t.kind === 'request' ? { label: 'Duplicate Tab', action: () => openNewRequest({ ...t.req, name: t.req.name + ' Copy' }, { dirty: true }) } : null,
        { label: 'Close Tab', kbd: 'Ctrl+W', action: () => closeTab(t.id) },
        { label: 'Force Close Tab', kbd: 'Ctrl+Alt+W', action: () => closeTab(t.id, { force: true }) },
        { label: 'Reopen Closed Tab', kbd: 'Ctrl+Shift+T', action: () => reopenTab() },
        { label: 'Close Other Tabs', action: () => closeAll(t.id) },
        { label: 'Close All Tabs', action: () => closeAll(null) },
      ]); },
    },
    info.method ? h('span', { class: 'm-badge m-' + info.method }, methodShort(info.method)) : ico(info.icon),
    h('span', { class: 'name' }, info.title),
    t.dirty ? h('span', { class: 'dot' }) : null,
    h('button', { class: 'icon-btn close', tip: 'Close tab', onclick: (e) => { e.stopPropagation(); closeTab(t.id); } }, '×'));
    list.append(el);
  }
  bar.append(list);
  bar.append(h('div', { class: 'tab-tools' },
    h('button', { class: 'icon-btn', tip: 'New Tab (Ctrl+T)', hint: 'Yangi so\'rov tabi', onclick: () => openNewRequest() }, '+'),
    h('button', { class: 'icon-btn', tip: 'View open tabs', onclick: (e) => menuAt(e.currentTarget, [
      { header: 'Open tabs' },
      ...tabs().map((t) => ({ label: tabInfo(t).title, checked: t.id === ws().activeTab, action: () => setActive(t.id) })),
      '-', { label: 'Close all tabs', action: () => closeAll(null) },
    ]) }, '⌄')));
  bar.append(h('span', { class: 'spacer' }));
  const w = ws();
  const envDd = dropdown({
    value: w.activeEnv || '', cls: '',
    options: [{ value: '', label: 'No environment' }, ...w.environments.map((e) => ({ value: e.id, label: e.name }))],
    onChange: (v) => { w.activeEnv = v || null; changed(); bus.emit('render'); },
  });
  envDd.dataset.hint = 'Faol muhit: {{o\'zgaruvchi}}lar shu muhitdan olinadi';
  const eye = h('button', { class: 'icon-btn', tip: 'Environment quick look', hint: 'Faol muhit va Globals qiymatlarini tez ko\'rish', onclick: (e) => quickLook(e.currentTarget) }, '👁');
  bar.append(h('div', { class: 'env-sel' }, envDd, eye));
  const act = list.querySelector('.tab.active');
  list.scrollLeft = scroll;
  if (act) act.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function quickLook(el) {
  const env = activeEnv(); const w = ws();
  const r = el.getBoundingClientRect();
  const pop = h('div', { class: 'menu', style: { width: '460px', padding: '12px', left: Math.max(8, r.right - 460) + 'px', top: r.bottom + 4 + 'px' } });
  const tbl = (rows) => h('table', { class: 'res-table' }, h('tr', null, h('th', null, 'Variable'), h('th', null, 'Initial value'), h('th', null, 'Current value')),
    rows.length ? rows.map((v) => h('tr', null, h('td', null, v.key), h('td', null, v.type === 'secret' ? '••••' : v.value), h('td', null, v.type === 'secret' ? '••••' : (v.current != null ? v.current : v.value)))) : h('tr', null, h('td', { colspan: 3, class: 'dim' }, 'No variables')));
  pop.append(h('div', { style: { display: 'flex', fontWeight: 600, marginBottom: '6px' } }, env ? env.name : 'No environment selected', h('span', { class: 'spacer' }), env ? h('a', { class: 'link', onclick: () => { pop.remove(); openPage('env', env.id); } }, 'Edit') : null));
  if (env) pop.append(tbl(env.vars));
  pop.append(h('div', { style: { display: 'flex', fontWeight: 600, margin: '12px 0 6px' } }, 'Globals', h('span', { class: 'spacer' }), h('a', { class: 'link', onclick: () => { pop.remove(); openPage('globals'); } }, 'Edit')));
  pop.append(tbl(w.globals));
  document.body.append(pop);
  const off = (e) => { if (!pop.contains(e.target)) { pop.remove(); document.removeEventListener('mousedown', off, true); } };
  setTimeout(() => document.addEventListener('mousedown', off, true));
}

/* ------------------------------------------------------------ main content */
function renderContent() {
  const root = $('#tabcontent');
  root.innerHTML = '';
  const t = activeTab();
  if (!t) {
    const sc = (k, l) => h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '40px', padding: '3px 0' } }, h('span', { class: 'muted' }, l), h('kbd', null, k));
    root.append(h('div', { class: 'empty' },
      h('span', { html: '<svg width="96" height="96" viewBox="0 0 512 512"><circle cx="256" cy="256" r="240" fill="#ff6c37" opacity=".9"/><path d="M128 262 L384 150 L322 380 L262 296 Z" fill="#fff"/><path d="M262 296 L384 150 L242 280 Z" fill="#ffd2bf"/></svg>' }),
      h('div', { class: 'empty-t' }, 'Create a request or open one from the sidebar'),
      h('div', { class: 'empty-a' },
        h('button', { class: 'btn primary', onclick: () => openNewRequest() }, 'New Request'),
        h('button', { class: 'btn secondary', onclick: () => importDialog() }, 'Import'),
        h('button', { class: 'btn orange', onclick: () => openPage('lessons', null, { preview: false }) }, '🎓 Bootcamp')),
      h('div', { style: { marginTop: '18px', minWidth: '280px' } }, sc('Ctrl + T', 'New Tab'), sc('Ctrl + Enter', 'Send Request'), sc('Ctrl + S', 'Save Request'), sc('Ctrl + O', 'Import'), sc('Ctrl + K', 'Search'), sc('Ctrl + Alt + C', 'Console'))));
    return;
  }
  const page = h('div', { class: 'page' });
  root.append(page);
  if (t.kind === 'request') renderRequestTab(t, page);
  else if (t.kind === 'collection' || t.kind === 'folder') renderContainerPage(t, page);
  else if (t.kind === 'env' || t.kind === 'globals') renderEnvPage(t, page);
  else if (t.kind === 'runner') renderRunner(t, page);
  else if (t.kind === 'home') renderHome(t, page);
  else if (t.kind === 'lessons') renderLessons(t, page);
}

/* ------------------------------------------------------------ status bar */
function renderStatus() {
  const s = $('#status');
  s.innerHTML = '';
  s.append(
    h('button', { tip: 'Toggle sidebar (Ctrl+\\)', onclick: () => { S.ui.sidebarHidden = !S.ui.sidebarHidden; persist(); renderSidebar(); } }, '◧'),
    h('button', { class: 'online', tip: 'Ready' }, '● Online'),
    h('button', { class: S.ui.consoleOpen ? 'on' : '', hint: 'Console: yuborilgan so\'rovlar tafsilotlari va console.log natijalari', onclick: () => { S.ui.consoleOpen = !S.ui.consoleOpen; persist(); renderConsole(); renderStatus(); } }, '▤ Console'),
    h('span', { class: 'spacer' }),
    h('button', { class: 'uz-toggle' + (S.settings.hints ? ' on' : ''), tip: 'O\'zbekcha o\'quv izohlari', onclick: () => { S.settings.hints = !S.settings.hints; persist(); toast(S.settings.hints ? 'O\'quv izohlari yoqildi' : 'O\'quv izohlari o\'chirildi'); renderAll(); } }, '💡 UZ izoh'),
    h('button', { hint: 'Kolleksiyani avtomatik ishga tushirish', onclick: () => { const t = activeTab(); const f = t && t.refId ? findNode(t.refId) : null; const c = f ? f.col : ws().collections[0]; if (c) openPage('runner', c.id, { preview: false }); else toast('Create a collection first'); } }, '▷ Runner'),
    h('button', { hint: 'Saqlangan cookie\'lar', onclick: () => cookiesDialog() }, '🍪 Cookies'),
    h('button', { tip: 'Two-pane view', onclick: () => { S.settings.layout = S.settings.layout === 'horizontal' ? 'vertical' : 'horizontal'; persist(); renderContent(); } }, S.settings.layout === 'horizontal' ? '◫' : '⊟'),
    h('button', { tip: 'Help', onclick: () => openPage('lessons', null, { preview: false }) }, '?'));
}

/* ------------------------------------------------------------ header */
function setupHeader() {
  $('#hdr-home').onclick = () => openPage('home', null, { preview: false });
  $('#hdr-ws').onclick = (e) => workspaceMenu(e.currentTarget);
  $('#hdr-learn').onclick = () => openPage('lessons', null, { preview: false });
  $('#hdr-search').onclick = () => searchDialog();
  $('#hdr-settings').onclick = () => settingsDialog();
  $('#hdr-theme').onclick = () => { S.settings.theme = S.settings.theme === 'dark' ? 'light' : 'dark'; persist(); applyTheme(); };
  $('#ws-name').onclick = (e) => workspaceMenu(e.currentTarget);
  $('#btn-new').onclick = () => newDialog();
  $('#btn-import').onclick = () => importDialog();
  const rz = $('#sb-resizer');
  rz.onmousedown = (e) => {
    e.preventDefault(); rz.classList.add('drag');
    const sb = $('#sb'); const left = sb.getBoundingClientRect().left;
    const move = (ev) => { S.ui.sidebarW = Math.min(600, Math.max(220, ev.clientX - left)); sb.style.width = S.ui.sidebarW + 'px'; };
    const up = () => { rz.classList.remove('drag'); removeEventListener('mousemove', move); removeEventListener('mouseup', up); persist(); };
    addEventListener('mousemove', move); addEventListener('mouseup', up);
  };
}

/* ------------------------------------------------------------ render orchestration */
let scheduled = false;
export function renderAll() {
  applyTheme();
  renderRail();
  renderSidebar();
  renderTabbar();
  renderContent();
  renderStatus();
  renderConsole();
}
bus.on('render', () => {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => { scheduled = false; renderAll(); });
});
bus.on('tabs', renderTabbar);
bus.on('sidebar', renderSidebar);
bus.on('status', renderStatus);

/* ------------------------------------------------------------ keyboard (Postman bilan bir xil) */
document.addEventListener('keydown', (e) => {
  if ($('#overlay-root').children.length) return;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  const t = activeTab();
  const inField = e.target.closest && e.target.closest('input, textarea');
  if (mod && k === 'enter') { e.preventDefault(); if (t && t.kind === 'request') (t.loading ? cancel(t) : send(t)); return; }
  if (mod && e.shiftKey && k === 's') { e.preventDefault(); if (t) saveTab(t, true); return; }
  if (mod && k === 's') { e.preventDefault(); if (t) saveTab(t); return; }
  if (mod && e.shiftKey && k === 't') { e.preventDefault(); reopenTab(); return; }
  if (mod && k === 't') { e.preventDefault(); openNewRequest(); return; }
  if (mod && k === 'n') { e.preventDefault(); newDialog(); return; }
  if (mod && k === 'o') { e.preventDefault(); importDialog(); return; }
  if (mod && k === 'k') { e.preventDefault(); searchDialog(); return; }
  if (mod && e.altKey && k === 'w') { e.preventDefault(); if (t) closeTab(t.id, { force: true }); return; }
  if (mod && k === 'w') { e.preventDefault(); if (t) closeTab(t.id); return; }
  if (mod && k === ',') { e.preventDefault(); settingsDialog(); return; }
  if (mod && k === '\\') { e.preventDefault(); S.ui.sidebarHidden = !S.ui.sidebarHidden; persist(); renderSidebar(); return; }
  if (mod && e.altKey && k === 'c') { e.preventDefault(); S.ui.consoleOpen = !S.ui.consoleOpen; persist(); renderConsole(); renderStatus(); return; }
  if (mod && k === 'l') { e.preventDefault(); const u = $('.url-group .vi-in'); if (u) { u.focus(); u.select(); } return; }
  if (mod && k === 'b') { e.preventDefault(); if (t && t.beautify) t.beautify(); return; }
  if (mod && k === 'f' && t && t.focusFind && !inField) { e.preventDefault(); t.focusFind(); return; }
  if (mod && k === 'tab' && tabs().length > 1) {
    e.preventDefault();
    const list = tabs(); const i = list.indexOf(t);
    setActive(list[(i + (e.shiftKey ? -1 : 1) + list.length) % list.length].id);
    return;
  }
  if (!inField && t && t.refId && ((mod && k === 'd') || k === 'delete')) {
    const f = findNode(t.refId);
    if (f && t.kind !== 'runner') { e.preventDefault(); if (k === 'delete') deleteNode(f.node); else duplicateNode(f.node); return; }
  }
  if (!inField && mod && k === 'e' && t && t.refId) { e.preventDefault(); startRename(t.refId); return; }
  if (e.key === 'F5' || (mod && ['r', 'p', 'g', 'u', 'j'].includes(k))) e.preventDefault();
  if (e.key === 'Escape') closeMenu();
});
document.addEventListener('contextmenu', (e) => {
  if (!e.target.closest('input, textarea, .selectable')) e.preventDefault();
});

/* ------------------------------------------------------------ boot */
setupHeader();
let saveFailed = false;
bus.on('save-error', (msg) => { if (!saveFailed) toast('Could not save data: ' + msg, 'err'); saveFailed = true; });
bus.on('saved', () => { if (saveFailed) toast('Data saved', 'ok'); saveFailed = false; });
if (invoke) window.__TAURI__.event.listen('app-closing', async () => { try { await persist.flush(); } finally { invoke('exit_app'); } });

if (!S.ui.welcomed && !tabs().length && !localStorage.getItem('neopost.welcomed')) {
  openPage('lessons', null, { preview: false });
  const c = ws().collections[0];
  if (c) openPage('collection', c.id, { preview: false });
}
S.ui.welcomed = true;
persist();
renderAll();
setTimeout(prewarm, 300);
if (loadInfo.recovered) toast('Data file was damaged and has been restored from the backup');
if (loadInfo.error) {
  openModal({ title: 'Could not read your data', cls: 'sm', body: ['NeoPost could not open its data file, so nothing will be saved in this session. Close the app, check the file and try again.', h('div', { class: 'uz-note' }, 'Ma\'lumotlar faylini o\'qib bo\'lmadi. Uni buzib qo\'ymaslik uchun bu safar hech narsa saqlanmaydi.'), h('div', { class: 'dim selectable' }, loadInfo.error)], buttons: [{ label: 'OK', value: 'ok', primary: true }] });
}
window.__neopost = { S, renderAll };
