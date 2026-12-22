// O'zgaruvchilarni hal qilish. DOM'siz toza modul: asosiy oynada ham, skript Worker'ida ham ishlaydi
export const kv = (key = '', value = '', extra = {}) => ({ key, value, enabled: true, desc: '', ...extra });
export const curVal = (row) => (row.current !== undefined && row.current !== null ? row.current : row.value);

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const DYN = {
  $guid: () => crypto.randomUUID(), $randomUUID: () => crypto.randomUUID(),
  $timestamp: () => String(Math.floor(Date.now() / 1000)), $isoTimestamp: () => new Date().toISOString(),
  $randomInt: () => String(Math.floor(Math.random() * 1001)),
  $randomFirstName: () => pick(['Ali', 'Vali', 'Aziz', 'Dilnoza', 'Madina', 'Jasur', 'Nodira', 'Bekzod', 'Sardor', 'Malika']),
  $randomLastName: () => pick(['Karimov', 'Rahimova', 'Toshmatov', 'Yusupova', 'Aliyev', 'Saidova']),
  $randomEmail: () => `user${Math.floor(Math.random() * 100000)}@example.com`,
  $randomPhoneNumber: () => '+99890' + String(Math.floor(1000000 + Math.random() * 8999999)),
  $randomBoolean: () => String(Math.random() < 0.5),
  $randomCity: () => pick(['Tashkent', 'Samarkand', 'Bukhara', 'Andijan', 'Namangan', 'Fergana']),
  $randomWord: () => pick(['alpha', 'bravo', 'delta', 'echo', 'kilo', 'lima', 'sierra']),
  $randomColor: () => pick(['red', 'green', 'blue', 'orange', 'purple']),
  $randomPassword: () => Math.random().toString(36).slice(2, 12),
  $randomPrice: () => (Math.random() * 1000).toFixed(2),
};
export const dynamicVarNames = Object.keys(DYN);

const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
/**
 * scopes: {local, data, env:{name,vars}|null, col:{name,vars}|null, globals:[rows]}
 * Postman tartibi (pastdan yuqoriga ustunlik): Global < Collection < Environment < Data < Local
 */
export function resolveIn(name, s) {
  if (own(s.local, name)) return { value: String(s.local[name]), scope: 'Local' };
  if (own(s.data, name)) return { value: String(s.data[name]), scope: 'Data' };
  const find = (rows) => rows && rows.find((r) => r.enabled !== false && r.key === name);
  let r;
  if (s.env && (r = find(s.env.vars))) return { value: curVal(r), scope: 'Environment', row: r, owner: s.env };
  if (s.col && (r = find(s.col.vars))) return { value: curVal(r), scope: 'Collection', row: r, owner: s.col };
  if ((r = find(s.globals))) return { value: curVal(r), scope: 'Global', row: r, owner: 'globals' };
  return null;
}
/** {{x}} larni almashtiradi; qiymat ichidagi {{y}} ham hal qilinadi (o'ziga havola cheksiz aylanmaydi) */
export function substituteIn(str, s) {
  if (str == null) return '';
  let out = String(str);
  for (let pass = 0; pass < 10 && out.includes('{{') && (pass < 2 || out.length < 1e6); pass++) {
    const next = out.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (m, name) => {
      if (name[0] === '$' && own(DYN, name)) return DYN[name]();
      const r = resolveIn(name, s);
      return r ? r.value : m;
    });
    if (next === out) break;
    out = next;
  }
  return out;
}
