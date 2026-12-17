// UI bloklari: toast, menyu, modal, tooltip, o'zgaruvchili input, key-value jadval
import { h, $, escHtml, isDesktop, invoke } from './util.js';
import { S, resolveVar, listVars, dynamicVarNames, activeEnv, ws, kv, curVal, changed } from './store.js';

/* ------------------------------------------------------------ toast */
export function toast(msg, kind) {
  const t = h('div', { class: 'toast' + (kind ? ' ' + kind : '') }, msg);
  $('#toast-root').append(t);
  setTimeout(() => t.classList.add('out'), 2600);
  setTimeout(() => t.remove(), 2900);
}

/* ------------------------------------------------------------ menus */
let menuEl = null;
export function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }
export function showMenu(x, y, items, opts = {}) {
  closeMenu();
  menuEl = h('div', { class: 'menu' + (opts.cls ? ' ' + opts.cls : '') }, items.filter(Boolean).map((it) => {
    if (it === '-') return h('hr');
    if (it.header) return h('div', { class: 'menu-h' }, it.header);
    return h('div', { class: 'menu-i' + (it.danger ? ' danger' : '') + (it.checked ? ' checked' : '') + (it.disabled ? ' disabled' : ''),
      onclick: (e) => { e.stopPropagation(); if (it.disabled) return; closeMenu(); it.action(); } },
    it.icon ? h('span', { class: 'menu-ico' }, it.icon) : null,
    h('span', { class: 'menu-l', html: it.html }, it.html ? null : it.label),
    it.kbd ? h('span', { class: 'menu-k' }, it.kbd) : null);
  }));
  document.body.append(menuEl);
  const r = menuEl.getBoundingClientRect();
  menuEl.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 6)) + 'px';
  menuEl.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 6)) + 'px';
}
export function menuAt(el, items, opts = {}) {
  const r = el.getBoundingClientRect();
  showMenu(opts.right ? r.right - 200 : r.left, r.bottom + 2, items, opts);
}
document.addEventListener('mousedown', (e) => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); }, true);
addEventListener('blur', closeMenu);

/* ------------------------------------------------------------ modals */
export function openModal({ title, body, buttons = [], cls = '', focus, onClose }) {
  return new Promise((resolve) => {
    const bd = h('div', { class: 'backdrop' });
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(null); }
      else if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && !e.target.closest('.ce')) {
        const p = buttons.find((b) => b.primary);
        if (p) { e.preventDefault(); e.stopPropagation(); p.onClick ? p.onClick(close) : close(p.value); }
      }
    };
    const close = (v) => { bd.remove(); document.removeEventListener('keydown', onKey, true); if (onClose) onClose(v); resolve(v); };
    const m = h('div', { class: 'modal ' + cls },
      title ? h('div', { class: 'modal-head' }, h('span', null, title), h('button', { class: 'icon-btn', onclick: () => close(null) }, '✕')) : null,
      h('div', { class: 'modal-body' }, typeof body === 'function' ? body(close) : body),
      buttons.length ? h('div', { class: 'modal-foot' }, buttons.map((b) =>
        h('button', { class: 'btn ' + (b.cls || (b.primary ? 'primary' : 'secondary')) + (b.left ? ' left' : ''),
          onclick: () => (b.onClick ? b.onClick(close) : close(b.value)) }, b.label))) : null);
    bd.append(m);
    bd.addEventListener('mousedown', (e) => { if (e.target === bd) close(null); });
    document.addEventListener('keydown', onKey, true);
    $('#overlay-root').append(bd);
    const f = focus || m.querySelector('input:not([type=checkbox]):not([type=radio]), textarea');
    if (f) setTimeout(() => { f.focus(); if (f.select) f.select(); }, 30);
  });
}
export async function askText(title, label, value = '', okLabel = 'Save') {
  const inp = h('input', { type: 'text', value });
  const r = await openModal({ title, cls: 'sm', body: [h('label', { class: 'f-label' }, label), inp],
    buttons: [{ label: 'Cancel', value: null }, { label: okLabel, value: 'ok', primary: true }] });
  return r === 'ok' ? inp.value.trim() : null;
}
export async function confirmBox(title, text, okLabel = 'Delete', cls = 'danger') {
  const r = await openModal({ title, cls: 'sm', body: h('div', { class: 'confirm-text' }, text),
    buttons: [{ label: 'Cancel', value: null }, { label: okLabel, value: 'ok', cls, primary: true }] });
  return r === 'ok';
}

/* ------------------------------------------------------------ tooltip (+ o'zbekcha o'quv izohlari) */
let tipEl = null; let tipTimer = null;
function hideTip() { clearTimeout(tipTimer); if (tipEl) { tipEl.remove(); tipEl = null; } }
document.addEventListener('mouseover', (e) => {
  const t = e.target.closest && e.target.closest('[data-tip],[data-hint]');
  hideTip();
  if (!t) return;
  const tip = t.dataset.tip; const hint = S.settings.hints ? t.dataset.hint : null;
  if (!tip && !hint) return;
  tipTimer = setTimeout(() => {
    if (!document.body.contains(t)) return;
    tipEl = h('div', { class: 'tooltip' }, tip ? h('div', null, tip) : null, hint ? h('div', { class: 'tip-hint' }, '💡 ' + hint) : null);
    document.body.append(tipEl);
    const r = t.getBoundingClientRect(); const tr = tipEl.getBoundingClientRect();
    let top = r.bottom + 6; if (top + tr.height > innerHeight - 4) top = r.top - tr.height - 6;
    tipEl.style.top = top + 'px';
    tipEl.style.left = Math.max(4, Math.min(r.left + r.width / 2 - tr.width / 2, innerWidth - tr.width - 4)) + 'px';
  }, hint ? 350 : 500);
});
document.addEventListener('mousedown', hideTip, true);

/* ------------------------------------------------------------ dropdown select (Postman uslubida) */
export function dropdown({ value, options, onChange, cls = '', render }) {
  const lbl = () => { const o = options.find((x) => x.value === value); return o ? o.label : value; };
  const btn = h('button', { class: 'dd ' + cls, type: 'button' });
  const draw = () => { btn.innerHTML = ''; btn.append(render ? render(value) : h('span', { class: 'dd-l' }, lbl()), h('span', { class: 'dd-caret' }, '▾')); };
  btn.onclick = () => menuAt(btn, options.map((o) => ({ label: o.label, html: o.html, checked: o.value === value, action: () => { value = o.value; draw(); onChange(o.value); } })), { cls: 'dd-menu' });
  draw();
  btn.set = (v) => { value = v; draw(); };
  return btn;
}

/* ------------------------------------------------------------ variable popover */
let popEl = null; let popTimer = null;
function hidePop() { clearTimeout(popTimer); if (popEl) { popEl.remove(); popEl = null; } }
document.addEventListener('mousedown', (e) => { if (popEl && !popEl.contains(e.target)) hidePop(); }, true);
function showVarPop(name, rect, ctx, onUpdate) {
  hidePop();
  const r = resolveVar(name, ctx);
  const dyn = name[0] === '$';
  let body;
  if (dyn) {
    body = [h('div', { class: 'vp-row' }, h('span', { class: 'vp-scope dyn' }, 'Dynamic'), h('b', null, name)),
      h('div', { class: 'vp-note' }, dynamicVarNames.includes(name) ? 'Har safar yuborilganda tasodifiy qiymat yaratiladi.' : 'Noma\'lum dinamik o\'zgaruvchi')];
  } else if (r) {
    const inp = h('input', { type: r.row && r.row.type === 'secret' ? 'password' : 'text', value: r.value, disabled: !r.row });
    inp.oninput = () => { if (r.row) { r.row.current = inp.value; changed(); onUpdate && onUpdate(); } };
    body = [h('div', { class: 'vp-row' }, h('span', { class: 'vp-scope s-' + r.scope.toLowerCase() }, r.scope[0]), h('b', null, name),
      h('span', { class: 'vp-scope-name' }, r.owner && r.owner.name ? r.owner.name : r.scope)),
    h('label', { class: 'f-label' }, 'CURRENT VALUE'), inp];
  } else {
    const env = activeEnv();
    const scopes = [env ? ['env', 'Environment: ' + env.name] : null, ctx.col ? ['col', 'Collection: ' + ctx.col.name] : null, ['glob', 'Globals']].filter(Boolean);
    const sel = h('select', null, scopes.map(([v, l]) => h('option', { value: v }, l)));
    const val = h('input', { type: 'text', placeholder: 'Value' });
    body = [h('div', { class: 'vp-row' }, h('span', { class: 'vp-scope unres' }, '!'), h('b', null, name)),
      h('div', { class: 'vp-note warn' }, 'Unresolved Variable', h('div', { class: 'muted' }, 'Bu o\'zgaruvchi hech qayerda topilmadi. Uni qo\'shing:')),
      h('label', { class: 'f-label' }, 'Value'), val, h('label', { class: 'f-label' }, 'Scope'), sel,
      h('button', { class: 'btn primary sm', style: { marginTop: '8px' }, onclick: () => {
        const row = kv(name, val.value);
        if (sel.value === 'env') env.vars.push(row); else if (sel.value === 'col') ctx.col.vars.push(row); else ws().globals.push(row);
        changed(); hidePop(); onUpdate && onUpdate(); toast(`Variable "${name}" added`);
      } }, 'Set variable')];
  }
  popEl = h('div', { class: 'var-pop' }, body);
  popEl.addEventListener('mouseenter', () => clearTimeout(popTimer));
  popEl.addEventListener('mouseleave', () => { popTimer = setTimeout(hidePop, 300); });
  document.body.append(popEl);
  const pr = popEl.getBoundingClientRect();
  popEl.style.left = Math.min(rect.left, innerWidth - pr.width - 8) + 'px';
  popEl.style.top = (rect.bottom + pr.height + 8 > innerHeight ? rect.top - pr.height - 4 : rect.bottom + 4) + 'px';
}

/* ------------------------------------------------------------ autocomplete */
let acEl = null;
function hideAc() { if (acEl) { acEl.remove(); acEl = null; } }

/* ------------------------------------------------------------ variable-aware input */
const measureCanvas = document.createElement('canvas').getContext('2d');
/**
 * {{o'zgaruvchi}} larni rangli ko'rsatadigan input. Postman'dagi kabi:
 * hal bo'lgan — to'q sariq, hal bo'lmagan — qizil, ustiga borganda qiymati ko'rinadi,
 * "{{" yozilganda ro'yxat chiqadi.
 */
export function varInput({ value = '', placeholder = '', onInput, ctxFn, cls = '', onEnter, onPaste, readOnly, type }) {
  const bd = h('div', { class: 'vi-bd' });
  const inp = h('input', { type: 'text', class: 'vi-in', spellcheck: 'false', autocomplete: 'off', placeholder, value, readonly: readOnly || null });
  const el = h('div', { class: 'vi ' + cls }, bd, inp);
  const secret = type === 'password';
  if (secret) inp.type = 'password';
  const ctx = () => (ctxFn ? ctxFn() : { col: null });
  const paint = () => {
    if (secret) { bd.innerHTML = ''; inp.classList.remove('vi-clear'); return; }
    inp.classList.add('vi-clear');
    const v = inp.value; const c = ctx();
    bd.innerHTML = escHtml(v).replace(/\{\{([^{}]+)\}\}/g, (m, n) => {
      const name = n.trim();
      const ok = name[0] === '$' ? dynamicVarNames.includes(name) : !!resolveVar(name, c);
      return `<span class="${ok ? 'v-ok' : 'v-bad'}">${m}</span>`;
    }) + ' ';
    bd.scrollLeft = inp.scrollLeft;
  };
  const syncScroll = () => { bd.scrollLeft = inp.scrollLeft; };
  ['scroll', 'keyup', 'select', 'mouseup', 'focus', 'blur'].forEach((ev) => inp.addEventListener(ev, syncScroll));

  let acIndex = 0; let acItems = [];
  const acPick = (item) => {
    const pos = inp.selectionStart; const v = inp.value;
    const start = v.lastIndexOf('{{', pos);
    let end = pos; if (v.slice(pos, pos + 2) === '}}') end = pos + 2;
    inp.value = v.slice(0, start) + '{{' + item.key + '}}' + v.slice(end);
    const np = start + item.key.length + 4;
    inp.setSelectionRange(np, np);
    hideAc(); paint(); onInput && onInput(inp.value);
  };
  const acUpdate = () => {
    const pos = inp.selectionStart; const before = inp.value.slice(0, pos);
    const m = before.match(/\{\{([^{}\s]*)$/);
    if (!m || document.activeElement !== inp) { hideAc(); return; }
    const q = m[1].toLowerCase();
    const all = [...listVars(ctx()), ...dynamicVarNames.map((n) => ({ key: n, value: 'dynamic', scope: 'Dynamic' }))];
    acItems = all.filter((x) => x.key.toLowerCase().includes(q)).slice(0, 30);
    if (!acItems.length) { hideAc(); return; }
    acIndex = Math.min(acIndex, acItems.length - 1);
    hideAc();
    acEl = h('div', { class: 'ac' }, acItems.map((it, i) => h('div', { class: 'ac-i' + (i === acIndex ? ' sel' : ''), onmousedown: (e) => { e.preventDefault(); acPick(it); } },
      h('span', { class: 'vp-scope s-' + it.scope.toLowerCase() }, it.scope[0]), h('span', { class: 'ac-k' }, it.key), h('span', { class: 'ac-v' }, it.scope === 'Dynamic' ? '' : it.value))));
    document.body.append(acEl);
    const r = inp.getBoundingClientRect();
    acEl.style.left = r.left + 'px'; acEl.style.top = r.bottom + 2 + 'px'; acEl.style.minWidth = Math.min(r.width, 360) + 'px';
  };

  inp.addEventListener('input', () => { paint(); acIndex = 0; acUpdate(); onInput && onInput(inp.value); });
  inp.addEventListener('blur', () => setTimeout(hideAc, 100));
  inp.addEventListener('keydown', (e) => {
    if (acEl) {
      if (e.key === 'ArrowDown') { e.preventDefault(); acIndex = (acIndex + 1) % acItems.length; acUpdate(); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); acIndex = (acIndex - 1 + acItems.length) % acItems.length; acUpdate(); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); acPick(acItems[acIndex]); return; }
      if (e.key === 'Escape') { e.stopPropagation(); hideAc(); return; }
    }
    if (e.key === 'Enter' && onEnter && !e.ctrlKey) onEnter(e);
  });
  if (onPaste) inp.addEventListener('paste', onPaste);

  // ustiga borganda o'zgaruvchi qiymatini ko'rsatish
  inp.addEventListener('mousemove', (e) => {
    if (secret) return;
    const st = getComputedStyle(inp);
    measureCanvas.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
    const x = e.offsetX - parseFloat(st.paddingLeft) + inp.scrollLeft;
    const v = inp.value;
    let lo = 0; let hi = v.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (measureCanvas.measureText(v.slice(0, mid + 1)).width < x) lo = mid + 1; else hi = mid; }
    const idx = lo;
    const re = /\{\{([^{}]+)\}\}/g; let m; let found = null;
    while ((m = re.exec(v))) if (idx >= m.index && idx < m.index + m[0].length) { found = m; break; }
    if (!found) { clearTimeout(popTimer); return; }
    const name = found[1].trim();
    if (popEl && popEl.dataset.name === name) return;
    clearTimeout(popTimer);
    popTimer = setTimeout(() => {
      const r = inp.getBoundingClientRect();
      const left = r.left + parseFloat(st.paddingLeft) + measureCanvas.measureText(v.slice(0, found.index)).width - inp.scrollLeft;
      showVarPop(name, { left, top: r.top, bottom: r.bottom }, ctx(), paint);
      if (popEl) popEl.dataset.name = name;
    }, 350);
  });
  inp.addEventListener('mouseleave', () => { clearTimeout(popTimer); popTimer = setTimeout(() => { if (popEl && !popEl.matches(':hover')) hidePop(); }, 300); });

  paint();
  return {
    el, input: inp,
    get value() { return inp.value; },
    setValue(v) { inp.value = v; paint(); },
    refresh: paint,
    focus() { inp.focus(); },
  };
}

/* ------------------------------------------------------------ key-value table */
/**
 * Postman uslubidagi jadval: oxirida doim bo'sh qator, checkbox, Bulk Edit.
 * opts: {onChange, keyLabel, valLabel, desc, form, ctxFn, fixedKeys, bulk, title, hiddenRows}
 */
export function kvTable(rows, opts = {}) {
  const withDesc = opts.desc !== false;
  const isForm = !!opts.form;
  const fixed = !!opts.fixedKeys;
  const changedFn = () => opts.onChange && opts.onChange();
  const wrap = h('div', { class: 'kv-wrap' });
  let bulkMode = false;
  const blank = () => (isForm ? kv('', '', { type: 'text' }) : kv());

  const draw = () => {
    wrap.innerHTML = '';
    const bulkBtn = opts.bulk === false ? null : h('a', { class: 'link', onclick: () => { bulkMode = !bulkMode; draw(); } }, bulkMode ? 'Key-Value Edit' : 'Bulk Edit');
    if (opts.title || bulkBtn) wrap.append(h('div', { class: 'kv-title' }, h('span', null, opts.title || ''), h('span', { class: 'spacer' }), bulkBtn));
    if (bulkMode) {
      const ta = h('textarea', { class: 'bulk', spellcheck: 'false', placeholder: 'Rows are separated by new lines\nKeys and values are separated by :\nPrepend // to any row you want to add but keep disabled' });
      ta.value = rows.map((r) => `${r.enabled === false ? '//' : ''}${r.key}:${r.type === 'file' ? '' : r.value}`).join('\n');
      ta.oninput = () => {
        const next = ta.value.split('\n').filter((l) => l.trim()).map((l) => {
          const dis = l.startsWith('//'); if (dis) l = l.slice(2);
          const i = l.indexOf(':');
          return { ...blank(), key: (i < 0 ? l : l.slice(0, i)).trim(), value: i < 0 ? '' : l.slice(i + 1).trim(), enabled: !dis };
        });
        rows.splice(0, rows.length, ...next); changedFn();
      };
      wrap.append(ta);
      return;
    }
    const tb = h('tbody');
    const tbl = h('table', { class: 'kv' },
      h('thead', null, h('tr', null,
        h('th', { class: 'chk' }), h('th', null, opts.keyLabel || 'Key'), h('th', null, opts.valLabel || 'Value'),
        withDesc ? h('th', null, 'Description') : null, h('th', { class: 'act' }))),
      tb);
    (opts.hiddenRows || []).forEach((r) => tb.append(hiddenRow(r)));
    rows.forEach((r) => tb.append(rowEl(r, false)));
    if (!fixed) tb.append(rowEl(blank(), true));
    wrap.append(tbl);
  };
  function hiddenRow(r) {
    return h('tr', { class: 'auto' + (r.off ? ' off' : '') },
      h('td', { class: 'chk' }, h('input', { type: 'checkbox', checked: !r.off, disabled: !r.toggle, onchange: (e) => { r.toggle(e.target.checked); } })),
      h('td', null, h('div', { class: 'cell-ro' }, r.key, r.info ? h('span', { class: 'info-i', tip: r.info, hint: r.hint }, 'ⓘ') : null)),
      h('td', null, h('div', { class: 'cell-ro muted' }, r.value)),
      withDesc ? h('td') : null, h('td'));
  }
  function rowEl(row, ghost) {
    const tr = h('tr', { class: ghost ? 'ghost' : row.enabled === false ? 'off' : '' });
    const chk = h('input', { type: 'checkbox', checked: !ghost && row.enabled !== false, disabled: ghost,
      onchange: () => { row.enabled = chk.checked; tr.className = row.enabled ? '' : 'off'; changedFn(); } });
    const promote = () => {
      if (!ghost) return;
      ghost = false; rows.push(row); tr.className = ''; chk.disabled = false; chk.checked = true; delBtn.style.visibility = '';
      tr.parentNode.append(rowEl(blank(), true));
    };
    const cellInput = (field, ph, useVars) => {
      if (useVars && opts.ctxFn) {
        const vi = varInput({ value: row[field] || '', placeholder: ph, ctxFn: opts.ctxFn, cls: 'cell', onInput: (v) => { promote(); row[field] = v; changedFn(); } });
        return vi.el;
      }
      return h('input', { type: 'text', class: 'cell-in', value: row[field] || '', placeholder: ph, spellcheck: 'false', readonly: field === 'key' && fixed ? true : null,
        oninput: (e) => { promote(); row[field] = e.target.value; changedFn(); } });
    };
    const valCell = h('td');
    const drawVal = () => {
      valCell.innerHTML = '';
      if (isForm && row.type === 'file') {
        const fname = row.value ? row.value.split(/[\\/]/).pop() : '';
        valCell.append(h('div', { class: 'file-cell' },
          fname ? h('span', { class: 'file-chip', tip: row.value }, fname, h('span', { class: 'x', onclick: () => { row.value = ''; drawVal(); changedFn(); } }, '×')) : null,
          h('button', { class: 'btn sm secondary', onclick: async () => {
            if (!isDesktop) { toast('Fayl tanlash faqat desktop ilovada ishlaydi', 'err'); return; }
            const p = await invoke('pick_file', { jsonOnly: false }); if (!p) return; promote(); row.value = p; drawVal(); changedFn();
          } }, fname ? 'Change' : 'Select Files')));
      } else valCell.append(cellInput('value', opts.valLabel || 'Value', true));
    };
    drawVal();
    const keyCell = h('td', null, h('div', { class: 'key-cell' }, cellInput('key', opts.keyLabel || 'Key', !fixed && opts.varKeys),
      isForm ? h('select', { class: 'kind', onchange: (e) => { promote(); row.type = e.target.value; row.value = ''; drawVal(); changedFn(); } },
        h('option', { value: 'text', selected: row.type !== 'file' }, 'Text'), h('option', { value: 'file', selected: row.type === 'file' }, 'File')) : null));
    const delBtn = h('button', { class: 'icon-btn del', tip: 'Delete', style: ghost || fixed ? { visibility: 'hidden' } : null, onclick: () => {
      const i = rows.indexOf(row); if (i >= 0) rows.splice(i, 1); tr.remove(); changedFn();
    } }, '🗑');
    tr.append(h('td', { class: 'chk' }, fixed ? null : chk), keyCell, valCell, withDesc ? h('td', null, cellInput('desc', 'Description')) : null, h('td', { class: 'act' }, delBtn));
    return tr;
  }
  draw();
  wrap.redraw = draw;
  return wrap;
}

/* ------------------------------------------------------------ misc */
export function emptyState(icon, title, text, actions) {
  return h('div', { class: 'empty' }, icon ? h('div', { class: 'empty-ico', html: icon }) : null,
    h('div', { class: 'empty-t' }, title), text ? h('div', { class: 'empty-d' }, text) : null, actions ? h('div', { class: 'empty-a' }, actions) : null);
}
export { curVal };
