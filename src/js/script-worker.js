// Skriptlar shu Worker ichida ishlaydi: DOM, fayl tizimi va Tauri buyruqlariga yo'l yo'q.
import { runInWorker } from './pm.js';

const waiting = new Map();
let seq = 0;

/** postMessage nusxalay olmaydigan qiymatlarni (funksiya, proxy) matnga aylantiradi */
function safeArg(a) {
  if (a instanceof Error) return `${a.name}: ${a.message}`;
  if (typeof a === 'function') return '[Function]';
  try { return structuredClone(a); } catch { try { return JSON.parse(JSON.stringify(a)); } catch { return String(a); } }
}

self.onmessage = async ({ data: m }) => {
  if (m.type === 'sent') {
    const w = waiting.get(m.rid); waiting.delete(m.rid);
    if (w) m.error != null ? w.reject(new Error(m.error)) : w.resolve(m.res);
    return;
  }
  if (m.type !== 'run') return;
  const out = await runInWorker(m.env, {
    log: (level, args) => postMessage({ type: 'log', level, args: args.map(safeArg) }),
    clear: () => postMessage({ type: 'clear' }),
    op: (scope, op, key, value) => postMessage({ type: 'op', scope, op, key, value }),
    send: (opt) => new Promise((resolve, reject) => { const rid = ++seq; waiting.set(rid, { resolve, reject }); postMessage({ type: 'send', rid, opt }); }),
  });
  postMessage({ type: 'done', ...out });
};
