// Tablar: ochish, yopish, saqlash (Postman'dagi "preview tab" xatti-harakati bilan)
import { uid, clone, bus } from './util.js';
import { S, ws, persist, findNode, newRequest, normReq, reqNode } from './store.js';
import { openModal, toast } from './widgets.js';

export const tabs = () => ws().tabs;
export const activeTab = () => tabs().find((t) => t.id === ws().activeTab) || null;
export function render() { bus.emit('render'); }

function mkTab(kind, extra) {
  return { id: uid(), kind, refId: null, dirty: false, preview: false, sub: null, resSub: 'body', resView: 'pretty', response: null, loading: false, ...extra };
}
export function setActive(id) { ws().activeTab = id; persist(); render(); }

function placeTab(t, preview) {
  const list = tabs();
  if (preview) {
    const pv = list.findIndex((x) => x.preview && !x.dirty);
    if (pv >= 0) { list.splice(pv, 1, t); t.preview = true; ws().activeTab = t.id; return; }
    t.preview = true;
  }
  const ai = list.findIndex((x) => x.id === ws().activeTab);
  list.splice(ai >= 0 ? ai + 1 : list.length, 0, t);
  ws().activeTab = t.id;
}

/** Sidebar'dagi saqlangan so'rovni ochish */
export function openRequestNode(node, { preview = true } = {}) {
  const ex = tabs().find((t) => t.kind === 'request' && t.refId === node.id);
  if (ex) { if (!preview) ex.preview = false; setActive(ex.id); return ex; }
  const t = mkTab('request', { refId: node.id, req: normReq(clone(node.req)), sub: defaultSub(node.req) });
  placeTab(t, preview);
  persist(); render();
  return t;
}
function defaultSub(req) {
  if (req.body && req.body.mode !== 'none' && req.method !== 'GET') return 'body';
  return 'params';
}
/** Yangi (saqlanmagan) so'rov */
export function openNewRequest(req, { dirty = false } = {}) {
  const r = normReq(req ? clone(req) : newRequest());
  if (!req) r.auth.type = 'noauth';
  const t = mkTab('request', { req: r, dirty, sub: defaultSub(r) });
  placeTab(t, false);
  persist(); render();
  setTimeout(() => { const u = document.querySelector('.url-group .vi-in'); if (u && !r.url) u.focus(); }, 30);
  return t;
}
/** Kolleksiya / papka / muhit / runner / boshqa sahifalar */
export function openPage(kind, refId = null, { preview = true } = {}) {
  const ex = tabs().find((t) => t.kind === kind && t.refId === refId);
  if (ex) { if (!preview) ex.preview = false; setActive(ex.id); return ex; }
  const t = mkTab(kind, { refId, sub: 'overview' });
  placeTab(t, preview);
  persist(); render();
  return t;
}
export function makePermanent(t) { if (t && t.preview) { t.preview = false; bus.emit('tabs'); persist(); } }
export function markDirty(t) {
  if (t.preview) t.preview = false;
  if (!t.dirty) { t.dirty = true; bus.emit('tabs'); }
  persist();
}

export function tabInfo(t) {
  const w = ws();
  if (t.kind === 'request') return { title: t.req.name, method: t.req.method };
  if (t.kind === 'collection' || t.kind === 'folder') { const f = findNode(t.refId); return { title: f ? f.node.name : 'Deleted', icon: t.kind }; }
  if (t.kind === 'env') { const e = w.environments.find((x) => x.id === t.refId); return { title: e ? e.name : 'Deleted', icon: 'env' }; }
  if (t.kind === 'globals') return { title: 'Globals', icon: 'env' };
  if (t.kind === 'runner') { const f = findNode(t.refId); return { title: 'Runner' + (f ? ' - ' + f.node.name : ''), icon: 'runner' }; }
  if (t.kind === 'home') return { title: 'Home', icon: 'home' };
  if (t.kind === 'lessons') return { title: 'Bootcamp', icon: 'learn' };
  return { title: t.kind };
}

const closed = [];
/** Ctrl+Shift+T: oxirgi yopilgan tabni (saqlanmagan o'zgarishlari bilan) qaytaradi */
export function reopenTab() {
  while (closed.length) {
    const i = closed.findLastIndex((c) => c.wsId === ws().id);
    if (i < 0) return;
    const { t, idx } = closed.splice(i, 1)[0];
    const alive = t.kind === 'env' ? ws().environments.some((e) => e.id === t.refId) : !t.refId || findNode(t.refId);
    if (!alive && t.kind !== 'request') continue;
    if (!alive) { t.refId = null; t.dirty = true; }
    const same = t.refId && tabs().find((x) => x.kind === t.kind && x.refId === t.refId);
    if (same) { setActive(same.id); return; }
    t.ui = null; t.preview = false;
    tabs().splice(Math.min(idx, tabs().length), 0, t);
    setActive(t.id);
    return;
  }
}
export async function closeTab(id, { force = false } = {}) {
  const list = tabs();
  const t = list.find((x) => x.id === id);
  if (!t) return true;
  if (!force && t.kind === 'request' && t.dirty) {
    const r = await openModal({
      title: 'Do you want to save changes?', cls: 'sm',
      body: `This tab "${t.req.name}" has unsaved changes which will be lost if you choose to close it. Save these changes to avoid losing your work.`,
      buttons: [
        { label: 'Don\'t save', value: 'discard', cls: 'tertiary', left: true },
        { label: 'Cancel', value: null },
        { label: 'Save changes', value: 'save', primary: true },
      ],
    });
    if (!r) return false;
    if (r === 'save' && !(await saveTab(t))) return false;
  }
  if (t.loading) bus.emit('cancel', t);
  if (t.run && t.run.running) t.run.stop();
  const idx = list.indexOf(t);
  list.splice(idx, 1);
  closed.push({ t, idx, wsId: ws().id });
  if (closed.length > 20) closed.shift();
  if (ws().activeTab === id) { const nt = list[idx] || list[idx - 1]; ws().activeTab = nt ? nt.id : null; }
  persist(); render();
  return true;
}
export async function closeAll(exceptId) {
  for (const t of [...tabs()]) if (t.id !== exceptId) { if (!(await closeTab(t.id))) return; }
}

/** Ctrl+S: saqlangan bo'lsa yozadi, aks holda "Save Request" oynasi */
export async function saveTab(t, saveAs = false) {
  if (!t || t.kind !== 'request') return true;
  if (t.refId && !saveAs) {
    const f = findNode(t.refId);
    if (f) {
      f.node.req = clone(t.req);
      f.node.updated = Date.now();
      t.dirty = false; t.preview = false;
      persist(); render();
      return true;
    }
    t.refId = null;
  }
  const { saveDialog } = await import('./dialogs.js');
  const res = await saveDialog(t.req.name, saveAs ? 'SAVE REQUEST AS' : 'SAVE REQUEST');
  if (!res) return false;
  t.req.name = res.name;
  const node = reqNode(clone(t.req));
  res.target.items.push(node);
  res.target.open = true;
  let p = findNode(res.target.id); while (p && p.parent) { p.parent.open = true; p = findNode(p.parent.id); }
  if (saveAs) {
    // Save As: yangi tab ochiladi, eskisi o'zgarishsiz qoladi
    const nt = mkTab('request', { refId: node.id, req: normReq(clone(node.req)), sub: t.sub });
    placeTab(nt, false);
  } else { t.refId = node.id; t.dirty = false; t.preview = false; }
  persist(); render();
  toast(`Saved "${res.name}" to ${res.target.name}`, 'ok');
  return true;
}

/** O'chirilgan tugunlarga bog'langan tablarni tozalash */
export function detachTabs() {
  for (const t of [...tabs()]) {
    if (!t.refId) continue;
    if (t.kind === 'request' && !findNode(t.refId)) { t.refId = null; t.dirty = true; }
    if ((t.kind === 'collection' || t.kind === 'folder' || t.kind === 'runner') && !findNode(t.refId)) closeTab(t.id, { force: true });
    if (t.kind === 'env' && !ws().environments.find((e) => e.id === t.refId)) closeTab(t.id, { force: true });
  }
}
export { S };
