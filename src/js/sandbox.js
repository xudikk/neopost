// Skript Worker'ini boshqarish: ishga tushirish, o'zgaruvchilarni qo'llash, vaqt chegarasi, bekor qilish
import { bus } from './util.js';
import { ws, activeEnv, kv, changed } from './store.js';

const IDLE_LIMIT = 30000;
const mkWorker = () => new Worker(new URL('./script-worker.js', import.meta.url), { type: 'module' });
let spare = null;
/** Bitta tayyor Worker ushlab turiladi — skript kutmasdan boshlanadi */
function takeWorker() { const w = spare || mkWorker(); spare = null; setTimeout(prewarm, 0); return w; }
export function prewarm() { if (!spare) spare = mkWorker(); }

function applyOp(ctx, { scope, op, key, value }) {
  if (scope === 'local') { if (op === 'set') ctx.local[key] = value; else delete ctx.local[key]; return; }
  const env = activeEnv();
  const rows = scope === 'env' ? env && env.vars : scope === 'col' ? ctx.col && ctx.col.vars : ws().globals;
  if (!rows) return;
  const i = rows.findIndex((r) => r.key === key);
  if (op === 'set') { if (i >= 0) { rows[i].current = value; rows[i].enabled = true; } else rows.push(kv(key, '', { current: value })); } else if (op === 'unset') { if (i >= 0) rows.splice(i, 1); } else if (op === 'clear') rows.length = 0;
}

/**
 * Bitta so'rovning barcha skriptlari uchun bitta sessiya. Har bir so'rov yangi Worker oladi,
 * shuning uchun bir kolleksiyaning skripti boshqasiga ta'sir qila olmaydi.
 */
export class ScriptSession {
  constructor(signal) { this.signal = signal; this.worker = null; }

  dispose() { if (this.worker) { this.worker.terminate(); this.worker = null; } }

  /**
   * env: {event:'prerequest'|'test', code, source, request, response|null, ctx, tests[], info, runner:{setNext, skip}, sendRequest}
   */
  async run(env) {
    const { ctx, source, tests } = env;
    const w = this.worker = this.worker || takeWorker();
    const e = activeEnv();
    const plain = (o) => (o ? { name: o.name, vars: o.vars } : null);
    let varsChanged = false; let inflight = 0; let timer = null; let finished = false;
    const log = (level, args) => bus.emit('console', { kind: 'log', level, args, source, ts: Date.now() });

    const out = await new Promise((resolve) => {
      const finish = (r) => { finished = true; clearTimeout(timer); if (this.signal) this.signal.removeEventListener('abort', onAbort); w.onmessage = w.onerror = null; resolve(r); };
      const kill = (error, cancelled) => { this.dispose(); finish({ error, cancelled, tests: [] }); };
      const onAbort = () => kill('Request cancelled', true);
      // pm.sendRequest javobini kutish vaqti hisobga olinmaydi
      const arm = () => { clearTimeout(timer); if (!inflight) timer = setTimeout(() => kill(`Error: script did not finish in ${IDLE_LIMIT / 1000} s and was stopped`), IDLE_LIMIT); };
      if (this.signal) { if (this.signal.aborted) { onAbort(); return; } this.signal.addEventListener('abort', onAbort); }
      w.onerror = (ev) => { if (ev.preventDefault) ev.preventDefault(); kill('Error: ' + (ev.message || 'script worker failed')); };
      w.onmessage = ({ data: m }) => {
        if (m.type === 'log') log(m.level, m.args);
        else if (m.type === 'clear') bus.emit('console-clear');
        else if (m.type === 'op') { applyOp(ctx, m); if (m.scope !== 'local') varsChanged = true; } else if (m.type === 'send') {
          inflight++; clearTimeout(timer);
          const reply = (r) => { if (finished) return; inflight--; arm(); w.postMessage({ type: 'sent', rid: m.rid, ...r }); };
          env.sendRequest(m.opt).then((res) => reply({ res }), (err) => reply({ error: typeof err === 'string' ? err : (err && err.message) || String(err) }));
        } else if (m.type === 'done') finish(m);
      };
      arm();
      w.postMessage({ type: 'run', env: {
        event: env.event, code: env.code, source, info: env.info, response: env.response || null,
        request: { name: env.request.name, method: env.request.method, url: env.request.url, headers: env.request.headers, body: env.request.body },
        scopes: { env: plain(e), col: plain(ctx.col), globals: ws().globals, data: ctx.data, local: ctx.local },
      } });
    });

    tests.push(...out.tests);
    if (varsChanged) changed();
    if (out.request) {
      // Faqat ma'lum maydonlar qaytariladi: skript fayl yo'li kabi narsalarni o'zgartira olmaydi
      const { method, url, headers, raw } = out.request;
      env.request.method = method; env.request.url = url;
      env.request.headers.splice(0, env.request.headers.length, ...headers);
      if (raw != null && env.request.body && env.request.body.mode === 'raw') env.request.body.raw = raw;
    }
    if (out.next !== undefined) env.runner.setNext(out.next);
    if (out.skip) env.runner.skip();
    if (out.error && !out.cancelled) log('error', [`There was an error in evaluating the ${env.event === 'prerequest' ? 'Pre-request Script' : 'Post-response Script'} (${source}): ${out.error}`]);
    return { error: out.error, cancelled: out.cancelled };
  }
}
