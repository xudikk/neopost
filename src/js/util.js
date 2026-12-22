// Umumiy yordamchi funksiyalar
export const APP_VERSION = '2.1.0';
const T = window.__TAURI__;
export const invoke = T && T.core ? T.core.invoke : null;
export const isDesktop = !!invoke;

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** Kichik DOM quruvchi: h('div', {class:'x', onclick}, ...children) */
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'tip') el.dataset.tip = v;
      else if (k === 'hint') el.dataset.hint = v;
      else if (k === 'ref') v(el);
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, children);
  return el;
}
export function append(el, children) {
  for (const c of [children].flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
export const svg = (inner, size = 16, cls = 'ico') =>
  h('span', { class: cls, html: `<svg viewBox="0 0 24 24" width="${size}" height="${size}">${inner}</svg>` });

export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-5);
export const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
  const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
}));
export const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
export const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const escAttr = (s) => escHtml(s).replace(/"/g, '&quot;');
export function debounce(fn, ms) { let t; const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; d.flush = (...a) => { clearTimeout(t); return fn(...a); }; return d; }
export function fmtSize(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(2) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}
export const fmtMs = (ms) => (ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(2) + ' s');
export function b64ToBytes(b64) { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
export const utf8ToB64 = (s) => btoa(unescape(encodeURIComponent(s)));
export const b64ToUtf8 = (s) => decodeURIComponent(escape(atob(s)));
export const safeName = (s) => String(s).replace(/[\\/:*?"<>|]/g, '_');
export function timeAgo(ts) {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
export const methodShort = (m) => ({ DELETE: 'DEL', OPTIONS: 'OPT' }[m] || m);

// Postman'dagi kabi HTTP statuslar tavsifi + o'zbekcha izoh
export const STATUS_INFO = {
  100: ['Continue', 'Server so\'rov boshini qabul qildi, davomini yuborish mumkin.'],
  101: ['Switching Protocols', 'Server protokolni almashtiryapti (masalan WebSocket).'],
  200: ['Request successful. The server has responded as required.', 'So\'rov muvaffaqiyatli bajarildi.'],
  201: ['Created. The request has been fulfilled, resulting in the creation of a new resource.', 'Yangi resurs yaratildi (odatda POST dan keyin).'],
  202: ['Accepted. The request has been accepted for processing, but the processing has not been completed.', 'So\'rov qabul qilindi, lekin hali bajarilmadi.'],
  204: ['No Content. The server successfully processed the request and is not returning any content.', 'Bajarildi, lekin javob tanasi bo\'sh (ko\'pincha DELETE dan keyin).'],
  301: ['Moved Permanently. This and all future requests should be directed to the given URI.', 'Resurs butunlay boshqa manzilga ko\'chgan.'],
  302: ['Found. The resource was found at a different URI.', 'Vaqtincha boshqa manzilga yo\'naltirildi.'],
  304: ['Not Modified. The resource has not been modified since the last request.', 'O\'zgarmagan — keshdagi nusxadan foydalaning.'],
  307: ['Temporary Redirect.', 'Vaqtincha yo\'naltirish (method saqlanadi).'],
  308: ['Permanent Redirect.', 'Doimiy yo\'naltirish (method saqlanadi).'],
  400: ['Bad Request. The server cannot or will not process the request due to an apparent client error.', 'So\'rov noto\'g\'ri: body, params yoki format xato bo\'lishi mumkin.'],
  401: ['Unauthorized. Authentication is required and has failed or has not yet been provided.', 'Avtorizatsiya kerak: token yo\'q yoki noto\'g\'ri. Authorization bo\'limini tekshiring.'],
  403: ['Forbidden. The request was valid, but the server is refusing action.', 'Ruxsat yo\'q: foydalanuvchida bu amalga huquq yo\'q.'],
  404: ['Not Found. The requested resource could not be found but may be available in the future.', 'Topilmadi: URL yoki ID noto\'g\'ri.'],
  405: ['Method Not Allowed. A request method is not supported for the requested resource.', 'Bu manzil uchun bunday method ruxsat etilmagan (masalan GET o\'rniga POST kerak).'],
  406: ['Not Acceptable.', 'Server so\'ralgan formatda javob bera olmaydi (Accept header).'],
  408: ['Request Timeout.', 'Server so\'rovni kutib charchadi.'],
  409: ['Conflict. The request could not be processed because of conflict in the request.', 'Ziddiyat: masalan bunday yozuv allaqachon mavjud.'],
  413: ['Payload Too Large.', 'Yuborilgan ma\'lumot juda katta.'],
  415: ['Unsupported Media Type.', 'Content-Type noto\'g\'ri: masalan JSON yuborish kerak edi.'],
  422: ['Unprocessable Entity. The request was well-formed but was unable to be followed due to semantic errors.', 'Ma\'lumot validatsiyadan o\'tmadi: maydonlarni tekshiring.'],
  429: ['Too Many Requests. The user has sent too many requests in a given amount of time.', 'Juda ko\'p so\'rov yuborildi, biroz kuting.'],
  500: ['Internal Server Error. A generic error message, given when an unexpected condition was encountered.', 'Serverning ichki xatosi — server kodida muammo.'],
  501: ['Not Implemented.', 'Server bu imkoniyatni qo\'llab-quvvatlamaydi.'],
  502: ['Bad Gateway. The server was acting as a gateway or proxy and received an invalid response.', 'Proxy/gateway orqa serverdan noto\'g\'ri javob oldi.'],
  503: ['Service Unavailable. The server is currently unavailable.', 'Server vaqtincha ishlamayapti yoki band.'],
  504: ['Gateway Timeout.', 'Gateway orqa serverdan javob kutib ulgurmadi.'],
};
const REASONS = { 100: 'Continue', 101: 'Switching Protocols', 200: 'OK', 201: 'Created', 202: 'Accepted', 204: 'No Content', 206: 'Partial Content', 301: 'Moved Permanently', 302: 'Found', 303: 'See Other', 304: 'Not Modified', 307: 'Temporary Redirect', 308: 'Permanent Redirect', 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 405: 'Method Not Allowed', 406: 'Not Acceptable', 408: 'Request Timeout', 409: 'Conflict', 410: 'Gone', 413: 'Payload Too Large', 415: 'Unsupported Media Type', 422: 'Unprocessable Entity', 429: 'Too Many Requests', 500: 'Internal Server Error', 501: 'Not Implemented', 502: 'Bad Gateway', 503: 'Service Unavailable', 504: 'Gateway Timeout' };
export function statusText(code, given) {
  if (!given && REASONS[code]) return REASONS[code];
  const generic = { 1: 'Informational', 2: 'Success', 3: 'Redirect', 4: 'Client Error', 5: 'Server Error' };
  return given || (STATUS_INFO[code] ? STATUS_INFO[code][0].split('.')[0] : generic[String(code)[0]] || '');
}

/** Oddiy hodisalar shinasi: modullar orasidagi bog'lanish uchun */
const listeners = {};
export const bus = {
  on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
  emit(ev, ...a) { (listeners[ev] || []).forEach((f) => f(...a)); },
};

export async function copyText(text, toastFn) {
  try { await navigator.clipboard.writeText(text); } catch {
    const ta = h('textarea', { style: { position: 'fixed', opacity: 0 } }); ta.value = text;
    document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
  }
  if (toastFn) toastFn('Copied to clipboard');
}
