// Dialoglar: Import, Save Request, New, Settings, Cookies, Workspaces, Search
import { h, $, invoke, isDesktop, b64ToBytes, bus, methodShort, safeName, APP_VERSION } from './util.js';
import { S, ws, persist, changed, collectionNode, folderNode, walk, newWorkspace, sampleWorkspace, reId, allRequests, resetAll } from './store.js';
import { openModal, toast, menuAt, confirmBox, askText } from './widgets.js';
import { openNewRequest, openPage, openRequestNode, render, setActive } from './tabs.js';
import { newCollection, newEnvironment } from './sidebar.js';
import { importCollection, importEnvironment } from './postman.js';
import { parseCurl } from './http.js';
import { toggleBtn } from './reqview.js';

export async function saveToFile(defaultName, contents, isBase64 = false) {
  if (!isDesktop) {
    const blob = isBase64 ? new Blob([b64ToBytes(contents)]) : new Blob([contents]);
    h('a', { href: URL.createObjectURL(blob), download: defaultName }).click();
    return true;
  }
  const path = await invoke('save_file_dialog', { defaultName });
  if (!path) return false;
  await invoke('write_file', { path, contents, isBase64 });
  toast('Saved to ' + path, 'ok');
  return true;
}

/* ------------------------------------------------------------ Import */
export function importText(text) {
  text = text.trim();
  if (!text) throw new Error('Nothing to import');
  if (/^curl(\.exe)?\s/i.test(text)) {
    const r = parseCurl(text);
    if (!r) throw new Error('Could not parse cURL');
    openNewRequest(r, { dirty: true });
    return 'cURL request';
  }
  if (/^https?:\/\//i.test(text) && !text.includes('\n')) {
    const r = parseCurl('curl ' + JSON.stringify(text));
    openNewRequest(r, { dirty: true });
    return 'URL';
  }
  let json;
  try { json = JSON.parse(text); } catch { throw new Error('Error while importing: format not recognized'); }
  const w = ws();
  if (json && (Array.isArray(json.item) || (json.info && json.info.schema))) {
    const c = importCollection(json); w.collections.push(c); changed(); render(); return `collection "${c.name}"`;
  }
  if (json && Array.isArray(json.values)) {
    const e = importEnvironment(json); w.environments.push(e); changed(); render(); return `environment "${e.name}"`;
  }
  if (json && json.v === 2 && Array.isArray(json.workspaces)) {
    json.workspaces.forEach((x) => { x.id = x.id + '_i' + Date.now().toString(36); x.tabs = []; x.activeTab = null; S.workspaces.push(x); });
    changed(); render(); return `${json.workspaces.length} workspace(s)`;
  }
  if (json && Array.isArray(json.collections)) { // Postman data dump
    json.collections.forEach((c) => w.collections.push(importCollection(c)));
    (json.environments || []).forEach((e) => w.environments.push(importEnvironment(e)));
    changed(); render(); return 'data dump';
  }
  throw new Error('Unsupported format. Supported: Postman Collection v2.0/v2.1, Postman Environment, cURL, NeoPost backup.');
}
export async function importDialog() {
  const ta = h('textarea', { style: { width: '100%', minHeight: '90px', fontFamily: 'var(--mono)', fontSize: '12px' }, placeholder: 'Paste cURL, Raw text or URL...' });
  const files = [];
  const listEl = h('div', { class: 'muted' });
  const addFiles = async (fileList) => {
    for (const f of fileList) files.push({ name: f.name, text: await f.text() });
    listEl.textContent = files.map((f) => '📄 ' + f.name).join('   ');
  };
  const pick = async () => {
    if (isDesktop) {
      const p = await invoke('pick_file', { jsonOnly: true });
      if (p) { files.push({ name: p.split(/[\\/]/).pop(), text: await invoke('read_text_file', { path: p }) }); listEl.textContent = files.map((f) => '📄 ' + f.name).join('   '); }
    } else { const fi = h('input', { type: 'file', multiple: true, accept: '.json', onchange: () => addFiles(fi.files) }); fi.click(); }
  };
  const zone = h('div', { class: 'drop-zone' }, h('div', { style: { fontSize: '28px' } }, '📥'), h('b', null, 'Drop anywhere to import'),
    h('div', null, 'Or select ', h('a', { class: 'link', onclick: pick }, 'files'), ' or ', h('a', { class: 'link', onclick: pick }, 'folders')), listEl);
  zone.ondragover = (e) => { e.preventDefault(); zone.classList.add('over'); };
  zone.ondragleave = () => zone.classList.remove('over');
  zone.ondrop = (e) => { e.preventDefault(); zone.classList.remove('over'); addFiles(e.dataTransfer.files); };
  await openModal({
    title: 'Import', cls: 'lg', body: [ta, zone,
      h('div', { class: 'dim', style: { fontSize: '11.5px' } }, 'Supported: Postman Collection v2.0 / v2.1, Postman Environment, cURL, NeoPost backup'),
      S.settings.hints ? h('div', { class: 'uz-note' }, 'O\'qituvchi bergan Postman kolleksiyasini (.json) shu yerga tashlang yoki cURL buyrug\'ini yuqoriga joylang.') : null],
    buttons: [{ label: 'Cancel', value: null }, { label: 'Import', primary: true, onClick: (close) => {
      try {
        const done = [];
        if (ta.value.trim()) done.push(importText(ta.value));
        for (const f of files) done.push(importText(f.text));
        if (!done.length) { toast('Paste text or select a file first', 'err'); return; }
        toast('Imported ' + done.join(', '), 'ok');
        close('ok');
      } catch (e) { toast(e.message, 'err'); }
    } }],
  });
}
addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
addEventListener('drop', async (e) => {
  if (e.defaultPrevented || !e.dataTransfer || !e.dataTransfer.files.length) return;
  e.preventDefault();
  for (const f of e.dataTransfer.files) { try { toast('Imported ' + importText(await f.text()), 'ok'); } catch (err) { toast(err.message, 'err'); } }
});

/* ------------------------------------------------------------ Save request (collection browser) */
export async function saveDialog(name, title = 'SAVE REQUEST') {
  const w = ws();
  const nameInp = h('input', { type: 'text', value: name });
  let path = []; // tanlangan konteynerlar zanjiri
  let search = '';
  const list = h('div', { class: 'sbl' });
  const crumb = h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', flex: 1, overflow: 'hidden' } });
  const draw = () => {
    crumb.innerHTML = '';
    crumb.append(h('a', { class: 'link', onclick: () => { path = []; draw(); } }, 'All collections'));
    path.forEach((n, i) => crumb.append(h('span', { class: 'dim' }, '/'), h('a', { class: 'link', onclick: () => { path = path.slice(0, i + 1); draw(); } }, n.name)));
    list.innerHTML = '';
    const items = path.length ? path[path.length - 1].items.filter((x) => x.type !== 'request') : w.collections;
    const f = items.filter((x) => x.name.toLowerCase().includes(search));
    if (!f.length) list.append(h('div', { class: 'dim', style: { padding: '14px' } }, path.length ? 'No folders. You can save here or create a new folder.' : 'No collections yet. Create one below.'));
    f.forEach((n) => list.append(h('div', { class: 'sbi', onclick: () => { path.push(n); draw(); } }, n.type === 'collection' ? '🗂' : '📁', n.name)));
    saveBtn.textContent = path.length ? `Save to ${path[path.length - 1].name}` : 'Save';
    saveBtn.disabled = !path.length;
    newBtn.textContent = path.length ? '+ New Folder' : '+ New Collection';
  };
  const saveBtn = h('button', { class: 'btn primary' }, 'Save');
  const searchInp = h('input', { type: 'search', placeholder: 'Search for collection or folder', style: { width: '100%' }, oninput: (e) => { search = e.target.value.toLowerCase(); draw(); } });
  const newBtn = h('a', { class: 'link', onclick: async () => {
    if (!path.length) { const n = await askText('New Collection', 'Collection name', 'New Collection', 'Create'); if (!n) return; const c = collectionNode(n); w.collections.push(c); path = [c]; }
    else { const n = await askText('New Folder', 'Folder name', 'New Folder', 'Create'); if (!n) return; const fo = folderNode(n); path[path.length - 1].items.push(fo); path.push(fo); }
    changed(); draw();
  } }, '');
  let resolved = null;
  const res = await openModal({
    title, cls: '', body: (close) => {
      saveBtn.onclick = () => { if (!path.length) return; resolved = { name: nameInp.value.trim() || name, target: path[path.length - 1] }; close('ok'); };
      draw();
      return [h('label', { class: 'f-label' }, 'Request name'), nameInp,
        h('label', { class: 'f-label' }, 'Save to ', h('span', { class: 'dim' }, 'Select a collection/folder')),
        searchInp,
        h('div', { class: 'save-browser' }, h('div', { class: 'sbh' }, crumb), list),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' } }, newBtn, h('span', { class: 'spacer' }),
          h('button', { class: 'btn secondary', onclick: () => close(null) }, 'Cancel'), saveBtn)];
    },
  });
  return res === 'ok' ? resolved : null;
}

/* ------------------------------------------------------------ New */
export function newDialog() {
  const card = (icon, title, desc, fn) => h('div', { class: 'new-card', onclick: () => { close(); fn(); } }, h('span', { class: 'nc-ico' }, icon), h('b', null, title), h('span', null, desc));
  let close;
  openModal({ title: 'Create New', cls: 'lg', body: (c) => { close = () => c(null); return h('div', { class: 'new-grid' },
    card('🌐', 'HTTP', 'Create a basic HTTP request', () => openNewRequest()),
    card('◈', 'GraphQL', 'Test and debug your GraphQL request', () => { const t = openNewRequest(); t.req.method = 'POST'; t.req.body.mode = 'graphql'; t.req.name = 'GraphQL Request'; t.sub = 'body'; render(); }),
    card('🗂', 'Collection', 'Save your requests in a collection for reuse and sharing', () => newCollection()),
    card('📋', 'Environment', 'Save values you frequently use in an environment', () => newEnvironment()),
    card('🏢', 'Workspace', 'Create a workspace to organize your work', () => createWorkspace()),
    card('🎓', 'Bootcamp', 'O\'zbekcha darslar: Postman\'ni o\'rganish', () => openPage('lessons', null, { preview: false })));
  } });
}

/* ------------------------------------------------------------ Workspaces */
export function workspaceMenu(el) {
  menuAt(el, [
    { header: 'Your workspaces' },
    ...S.workspaces.map((w) => ({ label: w.name, checked: w.id === S.ws, action: () => { S.ws = w.id; persist(); render(); } })),
    '-',
    { label: '+ Create Workspace', action: () => createWorkspace() },
    { label: 'Rename current workspace', action: async () => { const n = await askText('Rename workspace', 'Name', ws().name); if (n) { ws().name = n; changed(); render(); } } },
    S.workspaces.length > 1 ? { label: 'Delete current workspace', danger: true, action: async () => {
      if (!(await confirmBox('Delete workspace?', `"${ws().name}" and everything in it will be deleted.`))) return;
      S.workspaces = S.workspaces.filter((w) => w.id !== S.ws); S.ws = S.workspaces[0].id; changed(); render();
    } } : null,
  ]);
}
async function createWorkspace() {
  const n = await askText('Create Workspace', 'Name', 'New Workspace', 'Create');
  if (!n) return;
  const w = newWorkspace(n);
  S.ws = w.id; changed(); render();
}

/* ------------------------------------------------------------ Settings */
export function settingsDialog(start = 'general') {
  let sec = start;
  const st = S.settings;
  const nav = h('div', { class: 'set-nav' });
  const body = h('div', { class: 'set-body' });
  const row = (title, desc, ctrl) => h('div', { class: 'set-row' }, h('div', { class: 't' }, h('b', null, title), h('span', null, desc)), ctrl);
  const tg = (key, after) => toggleBtn(!!st[key], (v) => { st[key] = v; persist(); if (after) after(); });
  const numIn = (key, w = 100) => h('input', { type: 'number', min: 0, value: st[key], style: { width: w + 'px' }, oninput: (e) => { st[key] = Math.max(0, parseInt(e.target.value, 10) || 0); persist(); } });
  const draw = () => {
    nav.innerHTML = ''; body.innerHTML = '';
    for (const [id, l] of [['general', 'General'], ['themes', 'Themes'], ['shortcuts', 'Shortcuts'], ['data', 'Data'], ['about', 'About']]) nav.append(h('div', { class: sec === id ? 'active' : '', onclick: () => { sec = id; draw(); } }, l));
    if (sec === 'general') {
      body.append(h('div', { class: 'f-label' }, 'REQUEST'),
        row('Request timeout in ms', 'Set how long a request should wait for a response before timing out. To never time out, set to 0.', numIn('timeout')),
        row('SSL certificate verification', 'Verify SSL certificates when sending a request. Lokal serverlarda o\'chirish mumkin.', tg('verifySsl')),
        row('Automatically follow redirects', 'Prevent requests that return a 300-series response from being automatically redirected.', tg('followRedirects')),
        row('Maximum number of redirects', 'Set a cap on the maximum number of redirects to follow.', numIn('maxRedirects')),
        row('Proxy', 'Masalan http://127.0.0.1:8080. Bo\'sh — tizim proksisi. localhost har doim to\'g\'ridan-to\'g\'ri.', h('input', { type: 'text', placeholder: 'System proxy', value: st.proxy, spellcheck: 'false', style: { width: '200px' }, oninput: (e) => { st.proxy = e.target.value.trim(); persist(); } })),
        row('Send no-cache header', 'Adding a no-cache header makes sure you get the freshest server-side response.', tg('sendNoCache')),
        h('div', { class: 'f-label', style: { marginTop: '14px' } }, 'USER INTERFACE'),
        row('Two-pane view', 'Request va response yonma-yon (aks holda ustma-ust).', toggleBtn(st.layout === 'horizontal', (v) => { st.layout = v ? 'horizontal' : 'vertical'; persist(); render(); })),
        row('Auto-close brackets', 'Muharrirda qavs va qo\'shtirnoqlarni avtomatik yopish.', tg('autoCloseBrackets')),
        row('Editor font size (px)', 'Kod muharriri shrift o\'lchami.', numIn('editorFontSize', 70)),
        row('UI font size (px)', 'Interfeys shrift o\'lchami (Postman: 12).', h('input', { type: 'number', min: 11, max: 16, value: st.fontSize, style: { width: '70px' }, oninput: (e) => { st.fontSize = Math.min(16, Math.max(11, parseInt(e.target.value, 10) || 12)); persist(); bus.emit('theme'); } })),
        row('O\'quv izohlari (UZ)', 'Elementlar ustiga borganda o\'zbekcha tushuntirish va maslahatlar ko\'rsatish.', tg('hints', () => render())),
        row('History limit', 'Tarixda saqlanadigan so\'rovlar soni.', numIn('historyLimit')));
    } else if (sec === 'themes') {
      body.append(h('div', { style: { display: 'flex', gap: '16px', paddingTop: '10px' } }, ['light', 'dark'].map((th) =>
        h('div', { class: 'new-card', style: { width: '180px', borderColor: st.theme === th ? 'var(--orange)' : '' }, onclick: () => { st.theme = th; persist(); bus.emit('theme'); draw(); } },
          h('div', { style: { height: '70px', borderRadius: '4px', background: th === 'dark' ? '#212121' : '#f9f9f9', border: '1px solid var(--line)' } }), h('b', null, th === 'dark' ? 'Dark' : 'Light')))));
    } else if (sec === 'shortcuts') {
      const K = [['Send request', 'Ctrl + Enter'], ['Save request', 'Ctrl + S'], ['Save request as', 'Ctrl + Shift + S'], ['New tab', 'Ctrl + T'], ['New...', 'Ctrl + N'], ['Close tab', 'Ctrl + W'], ['Reopen closed tab', 'Ctrl + Shift + T'], ['Force close tab', 'Ctrl + Alt + W'],
        ['Switch to next tab', 'Ctrl + Tab'], ['Switch to previous tab', 'Ctrl + Shift + Tab'], ['Focus URL bar', 'Ctrl + L'], ['Import', 'Ctrl + O'], ['Search', 'Ctrl + K'], ['Toggle sidebar', 'Ctrl + \\'],
        ['Toggle Console', 'Ctrl + Alt + C'], ['Settings', 'Ctrl + ,'], ['Beautify JSON body', 'Ctrl + B'], ['Find in response', 'Ctrl + F'], ['Rename (sidebar)', 'Ctrl + E'], ['Duplicate (sidebar)', 'Ctrl + D'], ['Delete (sidebar)', 'Del'], ['Toggle comment (scripts)', 'Ctrl + /']];
      body.append(h('table', { class: 'kbd-table' }, K.map(([a, k]) => h('tr', null, h('td', null, a), h('td', null, h('kbd', null, k))))));
    } else if (sec === 'data') {
      body.append(row('Export data', 'Barcha workspace, kolleksiya, muhitlarni bitta faylga zaxiralash.', h('button', { class: 'btn secondary sm', onclick: () => saveToFile('neopost-backup.json', JSON.stringify({ v: 2, workspaces: S.workspaces.map((w) => ({ ...w, tabs: [], activeTab: null })) }, null, 1)) }, 'Export Data')),
        row('Import data', 'Zaxira faylini yoki Postman fayllarini import qilish.', h('button', { class: 'btn secondary sm', onclick: () => importDialog() }, 'Import Data')),
        row('Restore sample workspace', 'Namunaviy "Bootcamp" workspace qo\'shish.', h('button', { class: 'btn secondary sm', onclick: () => { const w = sampleWorkspace('Bootcamp Workspace'); S.workspaces.push(w); S.ws = w.id; changed(); render(); toast('Sample workspace added', 'ok'); } }, 'Add sample')),
        row('Clear cookies', 'Barcha saqlangan cookie\'larni o\'chirish.', h('button', { class: 'btn secondary sm', onclick: () => { if (isDesktop) invoke('cookies_clear', { domain: null }); toast('Cookies cleared'); } }, 'Clear')),
        row('Delete all data', 'Hamma narsani o\'chirib, boshlang\'ich holatga qaytarish.', h('button', { class: 'btn danger sm', onclick: async () => { if (await confirmBox('Delete all data?', 'All workspaces, collections, environments and history will be permanently deleted.', 'Delete all')) { if (isDesktop) await invoke('cookies_clear', { domain: null }); await resetAll(); } } }, 'Delete')));
    } else {
      body.append(h('div', { style: { padding: '10px 0', lineHeight: 1.8 } }, h('h3', { style: { margin: 0 } }, 'NeoPost ' + APP_VERSION),
        h('div', { class: 'muted' }, 'Lightweight API client with the Postman workflow. Native Rust networking + system WebView2.'),
        h('div', { class: 'muted' }, 'Collections are compatible with Postman Collection v2.1 format.'),
        h('div', { class: 'uz-note' }, 'NeoPost kuchsiz kompyuterli o\'quvchilar uchun yaratilgan: bu yerda o\'rganilgan hamma narsa Postman\'da xuddi shunday ishlaydi.')));
    }
  };
  draw();
  openModal({ title: 'Settings', cls: 'xl', body: h('div', { class: 'set-wrap' }, nav, body) });
}

/* ------------------------------------------------------------ Cookies manager */
export async function cookiesDialog() {
  const body = h('div', { class: 'cookie-domains' });
  const domInp = h('input', { type: 'text', placeholder: 'Type a domain name', style: { flex: 1 } });
  const draw = async () => {
    body.innerHTML = '';
    if (!isDesktop) { body.append(h('div', { class: 'muted' }, 'Cookie manager is available in the desktop app.')); return; }
    const list = await invoke('cookies_list');
    const byDom = {};
    list.forEach((c) => { (byDom[c.domain] = byDom[c.domain] || []).push(c); });
    const doms = Object.keys(byDom).sort();
    if (!doms.length) body.append(h('div', { class: 'muted', style: { padding: '20px', textAlign: 'center' } }, 'No cookies yet. Cookies set by servers (Set-Cookie) will appear here.',
      S.settings.hints ? h('div', { class: 'uz-note', style: { textAlign: 'left' } }, 'Cookie — server brauzerda saqlab qo\'yadigan kichik ma\'lumot (masalan, sessionid). Keyingi so\'rovlarda avtomatik yuboriladi.') : null));
    for (const d of doms) {
      body.append(h('div', { class: 'cookie-dom' },
        h('div', { class: 'dh' }, d, h('span', { class: 'dim' }, `${byDom[d].length} cookie${byDom[d].length > 1 ? 's' : ''}`), h('span', { class: 'spacer' }),
          h('a', { class: 'link', onclick: () => addCookie(d) }, '+ Add Cookie'),
          h('button', { class: 'icon-btn', tip: 'Delete domain cookies', onclick: async () => { await invoke('cookies_clear', { domain: d }); draw(); } }, '🗑')),
        byDom[d].map((c) => h('span', { class: 'cookie-chip', title: `${c.name}=${c.value}; Path=${c.path}; Expires=${c.expires}${c.httpOnly ? '; HttpOnly' : ''}${c.secure ? '; Secure' : ''}`, onclick: () => addCookie(d, c) },
          c.name, h('span', { class: 'x', onclick: async (e) => { e.stopPropagation(); await invoke('cookie_delete', { domain: d, path: c.path, name: c.name }); draw(); } }, '✕')))));
    }
  };
  const addCookie = async (domain, c) => {
    const ta = h('textarea', { style: { width: '100%', minHeight: '80px', fontFamily: 'var(--mono)' } });
    ta.value = c ? `${c.name}=${c.value}; Path=${c.path};${c.expires !== 'Session' ? ' Expires=' + c.expires + ';' : ''}${c.httpOnly ? ' HttpOnly;' : ''}${c.secure ? ' Secure;' : ''}` : 'Cookie_1=value; Path=/;';
    const r = await openModal({ title: (c ? 'Edit' : 'Add') + ' cookie — ' + domain, cls: 'sm', body: ta, buttons: [{ label: 'Cancel', value: null }, { label: 'Save', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    try {
      if (c) await invoke('cookie_delete', { domain, path: c.path, name: c.name });
      await invoke('cookie_set', { url: `http${ta.value.includes('Secure') ? 's' : ''}://${domain.replace(/^\./, '')}/`, raw: ta.value });
    } catch (e) { toast('Invalid cookie: ' + e, 'err'); }
    draw();
  };
  draw();
  openModal({ title: 'Cookies', cls: 'lg', body: [h('div', { style: { display: 'flex', gap: '8px' } }, domInp, h('button', { class: 'btn secondary', onclick: () => { const d = domInp.value.trim().replace(/^https?:\/\//, '').split('/')[0]; if (d) addCookie(d); } }, 'Add domain')), body] });
}

/* ------------------------------------------------------------ Search (Ctrl+K) */
export function searchDialog() {
  const w = ws();
  const inp = h('input', { type: 'text', placeholder: 'Search collections, requests, environments' });
  const res = h('div', { class: 'search-res' });
  let items = []; let sel = 0; let closeFn;
  const all = [];
  for (const c of w.collections) {
    all.push({ kind: 'collection', label: c.name, path: 'Collection', open: () => openPage('collection', c.id) });
    walk(c.items, (it, l, p, chain) => {
      const pth = [c.name, ...chain.map((x) => x.name)].join(' / ');
      if (it.type === 'request') all.push({ kind: 'request', method: it.req.method, label: it.req.name, sub: it.req.url, path: pth, open: () => openRequestNode(it, { preview: false }) });
      else all.push({ kind: 'folder', label: it.name, path: pth, open: () => openPage('folder', it.id) });
    });
  }
  w.environments.forEach((e) => all.push({ kind: 'env', label: e.name, path: 'Environment', open: () => openPage('env', e.id) }));
  const draw = () => {
    const q = inp.value.toLowerCase();
    items = all.filter((x) => (x.label + ' ' + (x.sub || '')).toLowerCase().includes(q)).slice(0, 50);
    sel = Math.min(sel, Math.max(0, items.length - 1));
    res.innerHTML = '';
    if (!items.length) res.append(h('div', { class: 'dim', style: { padding: '12px' } }, 'No results found'));
    items.forEach((x, i) => res.append(h('div', { class: 'sr' + (i === sel ? ' sel' : ''), onclick: () => { closeFn(); x.open(); } },
      x.method ? h('span', { class: 'm-badge m-' + x.method, style: { textAlign: 'left' } }, methodShort(x.method)) : h('span', { style: { width: '38px' } }, x.kind === 'env' ? '📋' : x.kind === 'folder' ? '📁' : '🗂'),
      h('span', null, x.label), h('span', { class: 'p' }, x.path))));
  };
  inp.oninput = () => { sel = 0; draw(); };
  inp.onkeydown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(sel + 1, items.length - 1); draw(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(sel - 1, 0); draw(); }
    if (e.key === 'Enter' && items[sel]) { e.preventDefault(); e.stopPropagation(); closeFn(); items[sel].open(); }
  };
  draw();
  openModal({ title: null, cls: 'search-modal', body: (c) => { closeFn = () => c(null); return [inp, res]; } });
}
export { setActive, allRequests, reId, safeName, $ };
