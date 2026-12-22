// Brauzer obyektlarining minimal o'rnini bosuvchilar (DOM'siz modullarni Node'da sinash uchun)
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
