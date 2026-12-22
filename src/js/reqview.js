// So'rov tabi: URL qatori, Params / Authorization / Headers / Body / Scripts / Settings
import { h, METHODS, clone, bus, copyText, isDesktop, invoke, uid } from './util.js';
import { S, ws, persist, findNode, syncParamsFromUrl, syncUrlFromParams, syncPathVars, effectiveAuth, makeVarCtx, changed, emptyAuth } from './store.js';
import { varInput, kvTable, dropdown, toast, menuAt, openModal } from './widgets.js';
import { codeEditor } from './editor.js';
import { beautifyJson } from './json.js';
import { executeRequest, autoHeaders, RAW_TYPES, buildPayload, genCode, SNIPPET_LANGS, parseCurl, fetchOAuthToken } from './http.js';
import { markDirty, saveTab, makePermanent, render } from './tabs.js';
import { renderResponse } from './resview.js';

const ui = {};
export const chainOf = (t) => { const f = t.refId ? findNode(t.refId) : null; return f ? f.chain : []; };
export const ctxOf = (t) => makeVarCtx(chainOf(t)[0]);

export function copyCurl(node) {
  const f = findNode(node.id);
  copyText(genCode('curl', buildPayload(node.req, makeVarCtx(f && f.chain[0]), f ? f.chain : [])), toast);
}

export function renderRequestTab(t, root) {
  const r = t.req;
  const chain = chainOf(t);
  const ctxFn = () => makeVarCtx(chainOf(t)[0]);
  const dirty = () => { markDirty(t); renderSubHead(t); };
  const wrap = h('div', { class: 'req-wrap' });
  const main = h('div', { class: 'req-main' });
  wrap.append(main);
  root.append(wrap);

  // ---- breadcrumb
  const nameEl = h('span', { class: 'rname', tip: 'Click to rename', hint: 'So\'rov nomini o\'zgartirish' }, r.name);
  nameEl.onclick = () => {
    const inp = h('input', { type: 'text', class: 'rname-in', value: r.name });
    const done = () => {
      const v = inp.value.trim();
      if (v && v !== r.name) { r.name = v; if (t.refId) { const f = findNode(t.refId); if (f) f.node.req.name = v; changed(); } markDirty(t); bus.emit('sidebar'); }
      bus.emit('render');
    };
    inp.onblur = done;
    inp.onkeydown = (e) => { if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = r.name; inp.blur(); } };
    nameEl.replaceWith(inp); inp.focus(); inp.select();
  };
  const path = chain.map((n) => [h('span', { class: 'link', style: { color: 'var(--text-2)' }, onclick: async () => { const { openPage } = await import('./tabs.js'); openPage(n.type, n.id); } }, n.name), h('span', { class: 'sep' }, '/')]);
  main.append(h('div', { class: 'crumb' },
    h('span', { class: 'http-ico' }, 'HTTP'),
    h('div', { class: 'path' }, path, nameEl),
    h('span', { class: 'spacer' }),
    h('div', { class: 'split-btn' },
      h('button', { class: 'btn secondary', hint: 'Saqlash (Ctrl+S). Saqlanmagan so\'rov kolleksiyaga qo\'shiladi.', onclick: () => saveTab(t) }, '💾 Save'),
      h('button', { class: 'btn secondary', onclick: (e) => menuAt(e.currentTarget, [{ label: 'Save As', kbd: 'Ctrl+Shift+S', action: () => saveTab(t, true) }], { right: true }) }, '▾'))));

  // ---- URL bar
  const methodDd = dropdown({
    value: r.method, cls: 'method m-' + r.method,
    options: METHODS.map((m) => ({ value: m, label: m, html: `<span class="m-${m}">${m}</span>` })),
    render: (v) => h('span', { class: 'm-' + v }, v),
    onChange: (v) => { r.method = v; methodDd.className = 'dd method m-' + v; dirty(); bus.emit('tabs'); },
  });
  methodDd.dataset.hint = 'HTTP method: GET — olish, POST — yaratish, PUT/PATCH — yangilash, DELETE — o\'chirish';
  const url = varInput({
    value: r.url, placeholder: 'Enter URL or paste text', ctxFn,
    onInput: (v) => { r.url = v; syncParamsFromUrl(r); dirty(); if (t.sub === 'params') renderSubBody(t, ctxFn); },
    onEnter: () => send(t),
    onPaste: (e) => {
      const txt = (e.clipboardData || window.clipboardData).getData('text');
      if (/^\s*curl(\.exe)?\s/i.test(txt)) {
        e.preventDefault();
        const parsed = parseCurl(txt);
        if (!parsed) { toast('Could not parse cURL', 'err'); return; }
        t.req = { ...parsed, name: r.name === 'Untitled Request' || r.name === 'New Request' ? parsed.name : r.name };
        markDirty(t); render(); toast('cURL imported', 'ok');
      }
    },
  });
  ui.url = url;
  url.el.dataset.hint = 'So\'rov manzili. {{baseUrl}} kabi o\'zgaruvchilar to\'q sariq rangda ko\'rinadi. cURL buyrug\'ini shu yerga joylash mumkin.';
  const sendBtn = h('button', { class: 'btn primary', hint: 'So\'rovni yuborish (Ctrl+Enter)', onclick: () => (t.loading ? cancel(t) : send(t)) }, t.loading ? 'Cancel' : 'Send');
  ui.send = sendBtn;
  main.append(h('div', { class: 'urlbar' },
    h('div', { class: 'url-group' }, methodDd, url.el),
    h('div', { class: 'split-btn send' }, sendBtn,
      h('button', { class: 'btn primary', onclick: (e) => menuAt(e.currentTarget, [{ label: 'Send and Download', action: () => send(t, { download: true }) }], { right: true }) }, '▾'))));

  // ---- request / response split
  const horizontal = S.settings.layout === 'horizontal';
  const rr = h('div', { class: 'rr' + (horizontal ? ' horizontal' : '') });
  const rq = h('div', { class: 'rq-pane' }); const rs = h('div', { class: 'rs-pane' }); const sp = h('div', { class: 'splitter' });
  rr.append(rq, sp, rs);
  main.append(rr);
  const frac = horizontal ? S.ui.splitH : S.ui.split;
  rq.style.flex = `0 0 ${Math.round(frac * 100)}%`;
  sp.onmousedown = (e) => {
    e.preventDefault(); sp.classList.add('drag');
    const rect = rr.getBoundingClientRect();
    const move = (ev) => {
      const f = horizontal ? (ev.clientX - rect.left) / rect.width : (ev.clientY - rect.top) / rect.height;
      const v = Math.min(0.88, Math.max(0.1, f));
      if (horizontal) S.ui.splitH = v; else S.ui.split = v;
      rq.style.flex = `0 0 ${Math.round(v * 100)}%`;
    };
    const up = () => { sp.classList.remove('drag'); removeEventListener('mousemove', move); removeEventListener('mouseup', up); persist(); };
    addEventListener('mousemove', move); addEventListener('mouseup', up);
  };
  t.ui = { subHead: h('div', { class: 'subtabs' }), subBody: h('div', { class: 'subtab-body' }), res: rs };
  rq.append(t.ui.subHead, t.ui.subBody);
  if (!t.sub || t.sub === 'overview') t.sub = 'params';
  renderSubHead(t);
  renderSubBody(t, ctxFn);
  renderResponse(t);

  // ---- right context bar
  const panel = S.ui.right;
  if (panel) wrap.append(contextPanel(t, panel));
  wrap.append(h('div', { class: 'ctxbar' },
    [['docs', '📄', 'Documentation', 'So\'rov tavsifi (hujjat)'], ['code', '</>', 'Code', 'Bu so\'rovni cURL, JavaScript, Python va boshqa tillardagi kodga aylantirish'], ['info', 'ⓘ', 'Info', 'So\'rov haqida ma\'lumot']]
      .map(([id, icon, tip, hint]) => h('button', { class: 'icon-btn' + (panel === id ? ' active' : ''), tip, hint, onclick: () => { S.ui.right = S.ui.right === id ? null : id; persist(); render(); } }, icon))));
}

function renderSubHead(t) {
  if (!t.ui) return;
  const r = t.req;
  const n = (list) => list.filter((p) => p.enabled !== false && p.key).length;
  const nH = n(r.headers) + autoHeaders(r, chainOf(t), makeVarCtx(chainOf(t)[0])).filter((x) => !x.off).length;
  const hasScripts = (r.scripts.pre || '').trim() || (r.scripts.post || '').trim();
  const items = [
    ['params', 'Params', n(r.params) + n(r.pathVars) ? h('span', { class: 'dot' }) : null, 'Query parametrlar (?key=value) va path o\'zgaruvchilar (/:id)'],
    ['auth', 'Authorization', r.auth.type !== 'inherit' && r.auth.type !== 'noauth' ? h('span', { class: 'dot' }) : null, 'Avtorizatsiya: token, login-parol, API kalit'],
    ['headers', 'Headers', h('span', { class: 'cnt' }, `(${nH})`), 'Headerlar: so\'rov haqida qo\'shimcha ma\'lumot (Content-Type, Authorization...)'],
    ['body', 'Body', r.body.mode !== 'none' ? h('span', { class: 'dot' }) : null, 'So\'rov tanasi: serverga yuboriladigan ma\'lumot (POST/PUT uchun)'],
    ['scripts', 'Scripts', hasScripts ? h('span', { class: 'dot' }) : null, 'JavaScript skriptlar: so\'rovdan oldin (Pre-request) va keyin (Post-response, testlar)'],
    ['settings', 'Settings', null, 'Bu so\'rov uchun sozlamalar'],
  ];
  t.ui.subHead.innerHTML = '';
  for (const [id, label, extra, hint] of items) {
    t.ui.subHead.append(h('div', { class: 'subtab' + (t.sub === id ? ' active' : ''), hint, onclick: () => { t.sub = id; renderSubHead(t); renderSubBody(t, () => makeVarCtx(chainOf(t)[0])); persist(); } }, label, extra));
  }
  t.ui.subHead.append(h('div', { class: 'right' }, h('a', { class: 'link', hint: 'Serverdan kelgan cookie\'larni ko\'rish va tahrirlash', onclick: async () => { const { cookiesDialog } = await import('./dialogs.js'); cookiesDialog(); } }, 'Cookies')));
}

function renderSubBody(t, ctxFn) {
  if (!t.ui) return;
  const r = t.req;
  const box = t.ui.subBody;
  box.innerHTML = '';
  const dirty = () => { markDirty(t); renderSubHead(t); };

  if (t.sub === 'params') {
    box.append(kvTable(r.params, { title: 'Query Params', ctxFn, onChange: () => { syncUrlFromParams(r); ui.url.setValue(r.url); dirty(); } }));
    if (r.pathVars.length) {
      box.append(h('div', { style: { height: '14px' } }));
      box.append(kvTable(r.pathVars, { title: 'Path Variables', ctxFn, fixedKeys: true, bulk: false, onChange: dirty }));
    }
    if (!r.params.length && !r.pathVars.length && S.settings.hints) {
      box.append(h('div', { class: 'uz-note' }, '💡 Query params URL oxiriga ', h('code', null, '?page=1&limit=10'), ' ko\'rinishida qo\'shiladi. Path variable uchun URL ichida ', h('code', null, '/users/:id'), ' deb yozing — pastda "Path Variables" jadvali paydo bo\'ladi.'));
    }
  } else if (t.sub === 'headers') {
    const autos = autoHeaders(r, chainOf(t), ctxFn());
    const show = !!t.showHidden;
    const toggle = h('span', { class: 'hidden-toggle', onclick: () => { t.showHidden = !show; renderSubBody(t, ctxFn); } }, show ? '👁 Hide auto-generated headers' : `👁 ${autos.length} hidden`);
    const hidden = show ? autos.map((a) => ({ ...a, toggle: a.toggleable ? (on) => {
      const off = r.settings.autoOff = r.settings.autoOff || [];
      const k = a.key.toLowerCase(); const i = off.indexOf(k);
      if (on && i >= 0) off.splice(i, 1); else if (!on && i < 0) off.push(k);
      dirty(); renderSubBody(t, ctxFn);
    } : null })) : [];
    const kvt = kvTable(r.headers, { title: '', ctxFn, onChange: dirty, hiddenRows: hidden });
    kvt.querySelector('.kv-title span').replaceWith(h('span', null, 'Headers ', toggle));
    box.append(kvt);
  } else if (t.sub === 'auth') renderAuth(t, box, ctxFn, chainOf(t), r.auth, true, dirty);
  else if (t.sub === 'body') renderBody(t, box, ctxFn, dirty);
  else if (t.sub === 'scripts') renderScripts(t, box, r.scripts, dirty, 'request');
  else if (t.sub === 'settings') {
    const s = r.settings;
    const tri = (key, label, hint) => {
      const val = s[key] == null ? 'default' : s[key] ? 'on' : 'off';
      return h('div', { class: 'set-row', style: { maxWidth: '760px' } }, h('div', { class: 't' }, h('b', null, label), h('span', null, hint)),
        h('select', { onchange: (e) => { s[key] = e.target.value === 'default' ? null : e.target.value === 'on'; dirty(); } },
          h('option', { value: 'default', selected: val === 'default' }, 'Use global setting'), h('option', { value: 'on', selected: val === 'on' }, 'ON'), h('option', { value: 'off', selected: val === 'off' }, 'OFF')));
    };
    box.append(
      tri('verifySsl', 'Enable SSL certificate verification', 'Lokal self-signed sertifikatli serverlar uchun OFF qiling.'),
      h('div', { class: 'set-row', style: { maxWidth: '760px' } }, h('div', { class: 't' }, h('b', null, 'Automatically follow redirects'), h('span', null, '3xx javoblarda yangi manzilga avtomatik o\'tish.')),
        toggleBtn(s.followRedirects !== false, (v) => { s.followRedirects = v; dirty(); })),
      h('div', { class: 'set-row', style: { maxWidth: '760px' } }, h('div', { class: 't' }, h('b', null, 'Request timeout'), h('span', null, 'Millisekundlarda. Bo\'sh — global sozlama.')),
        h('input', { type: 'number', min: 0, value: s.timeout == null ? '' : s.timeout, placeholder: String(S.settings.timeout || 0), style: { width: '120px' }, oninput: (e) => { s.timeout = e.target.value === '' ? null : Math.max(0, parseInt(e.target.value, 10) || 0); dirty(); } })));
  }
}
export function toggleBtn(on, onChange) {
  const b = h('button', { class: 'toggle' + (on ? ' on' : '') });
  b.onclick = () => { on = !on; b.classList.toggle('on', on); onChange(on); };
  return b;
}

/* ------------------------------------------------------------ Authorization */
const AUTH_TYPES = [
  ['inherit', 'Inherit auth from parent'], ['noauth', 'No Auth'], ['apikey', 'API Key'], ['bearer', 'Bearer Token'], ['basic', 'Basic Auth'], ['oauth2', 'OAuth 2.0'],
];
const AUTH_UZ = {
  inherit: 'So\'rov ota papka yoki kolleksiyaning auth sozlamasini oladi. Kolleksiyada bir marta token qo\'yib, hamma so\'rovlarda ishlatish qulay.',
  noauth: 'Avtorizatsiyasiz — ochiq API\'lar uchun.',
  apikey: 'API kalit header yoki query param sifatida yuboriladi (masalan X-API-Key).',
  bearer: 'Eng ko\'p ishlatiladigan usul: login qilib olingan JWT tokenni "Authorization: Bearer <token>" headerida yuborish.',
  basic: 'Login va parol base64 ko\'rinishida "Authorization: Basic ..." headerida yuboriladi.',
  oauth2: 'OAuth 2.0 access token headerga qo\'shiladi. Tayyor tokenni joylang yoki pastdagi maydonlarni to\'ldirib "Get New Access Token" ni bosing.',
};
export function renderAuth(t, box, ctxFn, chain, a, isRequest, dirty) {
  const types = isRequest || chain.length ? AUTH_TYPES : AUTH_TYPES.filter(([v]) => v !== 'inherit');
  const right = h('div', { class: 'auth-right' });
  const vfield = (label, key, ph = '', secret) => [h('div', { class: 'lbl' }, label),
    varInput({ value: a[key] || '', placeholder: ph, ctxFn, type: secret ? 'password' : 'text', onInput: (v) => { a[key] = v; dirty(); } }).el];
  const drawRight = () => {
    right.innerHTML = '';
    if (a.type === 'inherit') {
      const { auth, from } = effectiveAuth({ auth: a }, chain);
      right.append(h('div', { class: 'inherit-box' }, from
        ? ['This request is using ', h('b', null, (AUTH_TYPES.find((x) => x[0] === auth.type) || [0, auth.type])[1]), ' from ', h('a', { class: 'link', onclick: async () => { const { openPage } = await import('./tabs.js'); openPage(from.type, from.id); } }, `${from.type} ${from.name}`), '.']
        : 'This request is not inheriting any authorization helper at the moment. Save it in a collection to use the parent\'s authorization helper.'));
    } else if (a.type === 'noauth') right.append(h('div', { class: 'muted' }, 'This request does not use any authorization.'));
    else if (a.type === 'bearer') right.append(h('div', { class: 'form-grid' }, vfield('Token', 'token', 'Token')));
    else if (a.type === 'basic') right.append(h('div', { class: 'form-grid' }, vfield('Username', 'username', 'Username'), vfield('Password', 'password', 'Password', true)));
    else if (a.type === 'apikey') right.append(h('div', { class: 'form-grid' }, vfield('Key', 'apiKey', 'Key'), vfield('Value', 'apiValue', 'Value'),
      h('div', { class: 'lbl' }, 'Add to'), dropdown({ value: a.apiIn, cls: 'boxed', options: [{ value: 'header', label: 'Header' }, { value: 'query', label: 'Query Params' }], onChange: (v) => { a.apiIn = v; dirty(); } })));
    else if (a.type === 'oauth2') {
      const pick = (label, key, def, options) => [h('div', { class: 'lbl' }, label), dropdown({ value: a[key] || def, cls: 'boxed', options: options.map(([value, l]) => ({ value, label: l })), onChange: (v) => { a[key] = v; dirty(); drawRight(); } })];
      const note = h('span', { class: 'muted' });
      const btn = h('button', { class: 'btn orange', hint: 'Token serveriga so\'rov yuborib, access token oladi va yuqoridagi maydonga qo\'yadi', onclick: async () => {
        btn.disabled = true; note.textContent = 'Requesting token...';
        try {
          const r = await fetchOAuthToken(a, ctxFn());
          a.oauthToken = r.token; dirty(); drawRight();
          toast('Token received' + (r.expiresIn ? ` (expires in ${r.expiresIn} s)` : ''), 'ok');
        } catch (e) { btn.disabled = false; note.textContent = ''; toast('Could not get token: ' + e.message, 'err'); }
      } }, 'Get New Access Token');
      right.append(h('div', { class: 'form-grid' }, vfield('Access Token', 'oauthToken', 'Access Token'), vfield('Header Prefix', 'oauthPrefix', 'Bearer')),
        h('div', { class: 'f-label', style: { margin: '16px 0 8px' } }, 'CONFIGURE NEW TOKEN'),
        h('div', { class: 'form-grid' },
          pick('Grant type', 'oauthGrant', 'client_credentials', [['client_credentials', 'Client Credentials'], ['password', 'Password Credentials']]),
          vfield('Access Token URL', 'oauthTokenUrl', 'https://example.com/oauth/token'), vfield('Client ID', 'oauthClientId', 'Client ID'), vfield('Client Secret', 'oauthClientSecret', 'Client Secret', true),
          a.oauthGrant === 'password' ? [vfield('Username', 'oauthUser', 'Username'), vfield('Password', 'oauthPass', 'Password', true)] : null,
          vfield('Scope', 'oauthScope', 'e.g. read:org'),
          pick('Client Authentication', 'oauthClientAuth', 'header', [['header', 'Send as Basic Auth header'], ['body', 'Send client credentials in body']])),
        h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', marginTop: '12px' } }, btn, note));
    }
  };
  const typeDd = dropdown({ value: a.type, cls: 'boxed', options: types.map(([value, label]) => ({ value, label })), onChange: (v) => { a.type = v; drawRight(); uz.textContent = '💡 ' + AUTH_UZ[v]; dirty(); } });
  const uz = h('div', { class: 'uz-note' }, '💡 ' + AUTH_UZ[a.type]);
  box.append(h('div', { class: 'auth-wrap' },
    h('div', { class: 'auth-left' }, h('div', { class: 'f-label' }, 'Auth Type'), typeDd,
      h('p', null, 'The authorization header will be automatically generated when you send the request. ', h('a', { class: 'link', onclick: () => toast('Authorization header so\'rov yuborilganda avtomatik qo\'shiladi') }, 'Learn more about authorization ↗')),
      S.settings.hints ? uz : null),
    right));
  drawRight();
}

/* ------------------------------------------------------------ Body */
function renderBody(t, box, ctxFn, dirty) {
  const b = t.req.body;
  const modes = [['none', 'none'], ['formdata', 'form-data'], ['urlencoded', 'x-www-form-urlencoded'], ['raw', 'raw'], ['binary', 'binary'], ['graphql', 'GraphQL']];
  const content = h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } });
  let editor = null;
  const rawDd = dropdown({ value: b.rawType, options: Object.entries(RAW_TYPES).map(([value, label]) => ({ value, label })), onChange: (v) => { b.rawType = v; if (editor) editor.setLang(v); dirty(); } });
  const beautify = h('a', { class: 'link', hint: 'JSON\'ni chiroyli formatlash (Ctrl+B)', onclick: () => doBeautify() }, 'Beautify');
  const doBeautify = () => {
    if (b.mode !== 'raw' || b.rawType !== 'json') return;
    try {
      b.raw = beautifyJson(b.raw);
      editor && editor.setValue(b.raw); dirty();
    } catch (e) { toast('Invalid JSON: ' + e.message, 'err'); }
  };
  t.beautify = doBeautify;
  const draw = () => {
    content.innerHTML = '';
    editor = null;
    rawDd.style.display = b.mode === 'raw' ? '' : 'none';
    beautify.style.display = b.mode === 'raw' && b.rawType === 'json' ? '' : 'none';
    if (b.mode === 'none') content.append(h('div', { class: 'note' }, 'This request does not have a body'));
    else if (b.mode === 'raw') {
      editor = codeEditor({ value: b.raw, lang: b.rawType, onChange: (v) => { b.raw = v; markDirty(t); } });
      content.append(editor.el);
    } else if (b.mode === 'urlencoded') content.append(kvTable(b.urlencoded, { ctxFn, onChange: dirty }));
    else if (b.mode === 'formdata') content.append(kvTable(b.formdata, { ctxFn, onChange: dirty, form: true }));
    else if (b.mode === 'binary') {
      const fname = b.binary ? b.binary.split(/[\\/]/).pop() : '';
      content.append(h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', padding: '8px 0' } },
        h('button', { class: 'btn secondary', onclick: async () => { if (!isDesktop) return toast('Desktop only', 'err'); const p = await invoke('pick_file', { jsonOnly: false }); if (p) { b.binary = p; dirty(); draw(); } } }, fname ? 'Change file' : 'Select File'),
        h('span', { class: 'muted', title: b.binary }, fname || 'No file selected')));
    } else if (b.mode === 'graphql') {
      const q = codeEditor({ value: b.gqlQuery, lang: 'graphql', placeholder: 'query {\n  users {\n    id\n    name\n  }\n}', onChange: (v) => { b.gqlQuery = v; markDirty(t); } });
      const v = codeEditor({ value: b.gqlVars, lang: 'json', placeholder: '{ "id": 1 }', onChange: (val) => { b.gqlVars = val; markDirty(t); } });
      content.append(h('div', { style: { display: 'flex', gap: '12px', flex: 1, minHeight: 0 } },
        h('div', { style: { flex: 2, display: 'flex', flexDirection: 'column' } }, h('div', { class: 'f-label' }, 'QUERY'), q.el),
        h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column' } }, h('div', { class: 'f-label' }, 'GRAPHQL VARIABLES'), v.el)));
    }
  };
  const modesEl = h('div', { class: 'body-modes' },
    modes.map(([v, l]) => h('label', { class: b.mode === v ? 'on' : '' }, h('input', { type: 'radio', name: 'bm' + t.id, checked: b.mode === v, onchange: () => { b.mode = v; modesEl.querySelectorAll('label').forEach((x) => x.classList.remove('on')); modesEl.querySelectorAll('label')[modes.findIndex((m) => m[0] === v)].classList.add('on'); draw(); dirty(); } }), l)),
    rawDd, h('span', { class: 'spacer' }), beautify);
  box.append(modesEl, content);
  if (S.settings.hints && b.mode === 'none') box.append(h('div', { class: 'uz-note' }, '💡 JSON yuborish uchun "raw" ni tanlab, o\'ng tomondagi turini "JSON" qiling. Fayl yuborish uchun "form-data" → kalit yonidagi "Text"ni "File"ga o\'zgartiring.'));
  draw();
}

/* ------------------------------------------------------------ Scripts */
const SNIPPETS = {
  pre: [
    ['Get an environment variable', 'pm.environment.get("variable_key");'],
    ['Get a global variable', 'pm.globals.get("variable_key");'],
    ['Get a variable', 'pm.variables.get("variable_key");'],
    ['Get a collection variable', 'pm.collectionVariables.get("variable_key");'],
    ['Set an environment variable', 'pm.environment.set("variable_key", "variable_value");'],
    ['Set a global variable', 'pm.globals.set("variable_key", "variable_value");'],
    ['Set a collection variable', 'pm.collectionVariables.set("variable_key", "variable_value");'],
    ['Clear an environment variable', 'pm.environment.unset("variable_key");'],
    ['Clear a global variable', 'pm.globals.unset("variable_key");'],
    ['Set a random timestamp', 'pm.environment.set("timestamp", Date.now());'],
    ['Send a request', 'pm.sendRequest("https://postman-echo.com/get", function (err, response) {\n    console.log(response.json());\n});'],
  ],
  post: [
    ['Status code: Code is 200', 'pm.test("Status code is 200", function () {\n    pm.response.to.have.status(200);\n});'],
    ['Status code: Successful POST request', 'pm.test("Successful POST request", function () {\n    pm.expect(pm.response.code).to.be.oneOf([201, 202]);\n});'],
    ['Status code: Code name has string', 'pm.test("Status code name has string", function () {\n    pm.response.to.have.status("Created");\n});'],
    ['Response body: Contains string', 'pm.test("Body matches string", function () {\n    pm.expect(pm.response.text()).to.include("string_you_want_to_search");\n});'],
    ['Response body: JSON value check', 'pm.test("Your test name", function () {\n    var jsonData = pm.response.json();\n    pm.expect(jsonData.value).to.eql(100);\n});'],
    ['Response body: Is equal to a string', 'pm.test("Body is correct", function () {\n    pm.response.to.have.body("response_body_string");\n});'],
    ['Response headers: Content-Type header check', 'pm.test("Content-Type is present", function () {\n    pm.response.to.have.header("Content-Type");\n});'],
    ['Response time is less than 200ms', 'pm.test("Response time is less than 200ms", function () {\n    pm.expect(pm.response.responseTime).to.be.below(200);\n});'],
    ['Response body: Has property', 'pm.test("Response has id", function () {\n    const data = pm.response.json();\n    pm.expect(data).to.have.property("id");\n});'],
    ['Response body: Is array', 'pm.test("Response is an array", function () {\n    pm.expect(pm.response.json()).to.be.an("array");\n});'],
    ['Validate JSON schema', 'const schema = {\n    type: "object",\n    required: ["id"],\n    properties: {\n        id: { type: "number" }\n    }\n};\n\npm.test("Schema is valid", function () {\n    pm.response.to.have.jsonSchema(schema);\n});'],
    ['Save token from response', 'const data = pm.response.json();\npm.environment.set("token", data.token);'],
    ['Set an environment variable', 'pm.environment.set("variable_key", "variable_value");'],
    ['Log response to Console', 'console.log(pm.response.json());'],
  ],
};
export function renderScripts(t, box, scripts, dirty, owner) {
  t.scriptTab = t.scriptTab || (!(scripts.pre || '').trim() && (scripts.post || '').trim() ? 'post' : 'pre');
  const side = h('div', { class: 'scripts-side' });
  const mainEl = h('div', { class: 'scripts-main' });
  const snip = h('div', { class: 'snippets' });
  let editor;
  const draw = () => {
    side.innerHTML = ''; mainEl.innerHTML = ''; snip.innerHTML = '';
    for (const [k, l, hint] of [['pre', 'Pre-request', 'So\'rov YUBORILISHIDAN OLDIN ishlaydi: o\'zgaruvchi tayyorlash, token yaratish'], ['post', 'Post-response', 'Javob KELGANDAN KEYIN ishlaydi: testlar yozish, javobdan token saqlash']]) {
      side.append(h('div', { class: 'st' + (t.scriptTab === k ? ' active' : ''), hint, onclick: () => { t.scriptTab = k; draw(); } }, l, (scripts[k] || '').trim() ? h('span', { class: 'dot', style: { display: 'inline-block', width: '6px', height: '6px', borderRadius: '50%', background: 'var(--green)', marginTop: '6px' } }) : null));
    }
    editor = codeEditor({ value: scripts[t.scriptTab] || '', lang: 'javascript', placeholder: t.scriptTab === 'pre' ? '// Use JavaScript to write scripts that run before the request is sent.' : '// Use JavaScript to write tests and scripts that run after the response is received.', onChange: (v) => { scripts[t.scriptTab] = v; dirty(); } });
    mainEl.append(editor.el);
    snip.append(h('h5', null, 'Snippets'), h('p', null, owner === 'request' ? 'Click a snippet to add it to the editor.' : 'Scripts here run for every request in this ' + owner + '.'));
    for (const [name, code] of SNIPPETS[t.scriptTab]) snip.append(h('a', { onclick: () => { const v = editor.value; editor.insert((v && !v.endsWith('\n') ? '\n' : '') + code + '\n'); } }, name));
    if (S.settings.hints) snip.append(h('div', { class: 'uz-note', style: { marginTop: '10px', fontSize: '11px' } }, t.scriptTab === 'pre' ? 'Pre-request: so\'rovdan oldin. Masalan vaqt belgisini yoki tasodifiy email yaratish.' : 'Post-response: testlar. pm.test("nom", () => {...}) natijasi pastda "Test Results" tabida ko\'rinadi. console.log natijasi — Console\'da.'));
  };
  draw();
  box.append(h('div', { class: 'scripts' }, side, mainEl, snip));
}

/* ------------------------------------------------------------ right context panels */
function contextPanel(t, kind) {
  const r = t.req;
  const close = h('button', { class: 'icon-btn', onclick: () => { S.ui.right = null; persist(); render(); } }, '✕');
  if (kind === 'docs') {
    const ta = h('textarea', { class: 'doc', placeholder: 'Make things easier for your teammates with a complete request description.' });
    ta.value = r.desc || '';
    ta.oninput = () => { r.desc = ta.value; markDirty(t); };
    return h('div', { class: 'ctxpanel' }, h('div', { class: 'ctxpanel-h' }, 'Documentation', h('span', { class: 'spacer' }), close), h('div', { class: 'ctxpanel-b' }, ta));
  }
  if (kind === 'code') {
    S.ui.codeLang = S.ui.codeLang || 'curl';
    const out = h('pre', { class: 'code-out selectable' });
    const gen = () => { out.textContent = genCode(S.ui.codeLang, buildPayload(r, makeVarCtx(chainOf(t)[0]), chainOf(t))); };
    const dd = dropdown({ value: S.ui.codeLang, cls: 'boxed', options: SNIPPET_LANGS.map(([value, label]) => ({ value, label })), onChange: (v) => { S.ui.codeLang = v; persist(); gen(); } });
    gen();
    t.refreshCode = gen;
    return h('div', { class: 'ctxpanel' }, h('div', { class: 'ctxpanel-h' }, 'Code snippet', h('span', { class: 'spacer' }), h('button', { class: 'icon-btn', tip: 'Copy snippet', onclick: () => copyText(out.textContent, toast) }, '⧉'), close),
      h('div', { class: 'ctxpanel-b' }, dd, out));
  }
  const f = t.refId ? findNode(t.refId) : null;
  return h('div', { class: 'ctxpanel' }, h('div', { class: 'ctxpanel-h' }, 'Request details', h('span', { class: 'spacer' }), close),
    h('div', { class: 'ctxpanel-b' }, h('div', { class: 'info-grid' },
      h('span', { class: 'k' }, 'ID'), h('span', { class: 'v' }, t.refId || 'Unsaved'),
      h('span', { class: 'k' }, 'Created'), h('span', { class: 'v' }, f && f.node.created ? new Date(f.node.created).toLocaleString() : '-'),
      h('span', { class: 'k' }, 'Collection'), h('span', { class: 'v' }, f ? f.col.name : '-'),
      h('span', { class: 'k' }, 'Method'), h('span', { class: 'v' }, r.method),
      h('span', { class: 'k' }, 'URL'), h('span', { class: 'v' }, r.url))));
}

/* ------------------------------------------------------------ send */
export async function send(t, { download = false } = {}) {
  if (t.kind !== 'request') return;
  const r = t.req;
  if (!r.url.trim()) { toast('Enter a URL to send the request', 'err'); if (ui.url) ui.url.focus(); return; }
  makePermanent(t);
  const token = uid();
  const ac = new AbortController();
  t.loading = token; t.abort = ac; t.response = null; t.result = null;
  if (ui.send && t.id === ws().activeTab) ui.send.textContent = 'Cancel';
  renderResponse(t);
  const nodeChain = chainOf(t);
  const res = await executeRequest({ req: r, chain: nodeChain, nodeId: t.refId, signal: ac.signal });
  if (t.loading !== token) return;
  t.loading = false;
  t.result = res;
  t.response = res.response;
  const w = ws();
  if (res.payload) {
    w.history.unshift({ id: uid(), ts: Date.now(), status: res.response ? res.response.status : 0, req: clone(r) });
    if (w.history.length > S.settings.historyLimit) w.history.length = S.settings.historyLimit;
  }
  persist();
  if (S.ui.panel === 'history') bus.emit('sidebar');
  if (t.id === ws().activeTab) { if (ui.send) ui.send.textContent = 'Send'; renderResponse(t); renderSubHead(t); }
  if (download && res.response) {
    const { saveToFile } = await import('./dialogs.js');
    saveToFile('response', res.response.body, res.response.isBase64);
  }
}
export function cancel(t) {
  if (t.abort) t.abort.abort();
  t.loading = false;
  t.result = { error: 'Request cancelled', cancelled: true, tests: [] };
  t.response = null;
  if (ui.send && t.id === ws().activeTab) ui.send.textContent = 'Send';
  renderResponse(t);
}
bus.on('cancel', (t) => cancel(t));
export { renderSubHead, emptyAuth };
