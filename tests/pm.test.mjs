import test from 'node:test';
import assert from 'node:assert/strict';
import { runInWorker, expect } from '../src/js/pm.js';

const resp = (body, status = 200) => ({ status, statusText: 'OK', headers: [['content-type', 'application/json'], ['set-cookie', 'sid=9; Path=/']], body: JSON.stringify(body), isBase64: false, timeMs: 12, size: 10 });
async function run(code, o = {}) {
  const ops = []; const logs = [];
  const scopes = o.scopes || { env: { name: 'Dev', vars: [{ key: 'host', value: 'h', enabled: true }] }, col: { name: 'C', vars: [] }, globals: [{ key: 'g', value: '1' }], data: null, local: {} };
  const out = await runInWorker({ event: o.event || 'test', code, source: 'T', info: {}, request: o.request || { name: 'T', method: 'GET', url: 'http://x/', headers: [], body: { mode: 'raw', raw: '{}' } }, response: o.response === undefined ? resp({ id: 1, list: [1, 2] }) : o.response, scopes },
    { log: (l, a) => logs.push([l, ...a]), clear() {}, op: (...a) => ops.push(a), send: o.send || (async () => resp({ token: 't' })) });
  return { ...out, ops, logs };
}

test('pm.test va pm.response', async () => {
  const r = await run(`
    pm.test('ok', () => { pm.response.to.have.status(200); pm.expect(pm.response.json()).to.have.property('id', 1); });
    pm.test('bad', () => pm.expect(1).to.equal(2));
    pm.test('cb', (done) => setTimeout(done, 5));
    pm.test.skip('s');
    pm.expect(pm.cookies.get('sid')).to.equal('9');`);
  assert.equal(r.error, null);
  assert.deepEqual(r.tests.map((t) => t.passed), [true, false, true, null]);
});
test('o\'zgaruvchilar asosiy oynaga uzatiladi va darhol o\'qiladi', async () => {
  const r = await run('pm.environment.set("a", {x:1}); pm.collectionVariables.set("b", 2); pm.globals.unset("g"); pm.variables.set("l", "{{host}}"); console.log(pm.environment.get("a"), pm.variables.get("l"), pm.globals.has("g"));');
  assert.deepEqual(r.ops, [['env', 'set', 'a', '{"x":1}'], ['col', 'set', 'b', '2'], ['glob', 'unset', 'g'], ['local', 'set', 'l', '{{host}}']]);
  assert.deepEqual(r.logs, [['log', '{"x":1}', 'h', false]]);
});
test('pre-request so\'rovni o\'zgartiradi', async () => {
  const r = await run('pm.request.headers.upsert({key:"X", value:1}); pm.request.url = "http://y/"; pm.request.body.raw = "new"; pm.execution.setNextRequest(null);', { event: 'prerequest', response: null });
  assert.deepEqual(r.request, { method: 'GET', url: 'http://y/', headers: [{ key: 'X', value: '1', enabled: true }], raw: 'new' });
  assert.equal(r.next, null);
});
test('sendRequest: callback, promise va setTimeout kutiladi', async () => {
  const r = await run(`
    pm.sendRequest({url: 'http://a', header: {A: 1}}, (e, res) => pm.environment.set('t', res.json().token));
    const x = await pm.sendRequest('http://b'); console.log(x.code);
    setTimeout(() => pm.test('late', () => {}), 20);`);
  assert.equal(r.ops[0][3], 't'); assert.equal(r.logs[0][1], 200); assert.equal(r.tests.length, 1);
});
test('callback ichidagi xato ko\'rsatiladi', async () => {
  const r = await run('pm.sendRequest("http://a", () => { yoq.x; });');
  assert.match(r.error, /ReferenceError/);
});
test('sintaksis xatosi', async () => { assert.match((await run('let = ;')).error, /SyntaxError/); });
test('eski uslub', async () => {
  const r = await run('tests["ok"] = responseCode.code === 200; postman.setEnvironmentVariable("z", 1);');
  assert.equal(r.tests[0].passed, true); assert.equal(r.ops[0][2], 'z');
});
test('chai mosligi', () => {
  const ok = (f) => assert.doesNotThrow(f); const no = (f) => assert.throws(f);
  ok(() => expect([1, 2]).to.have.length(2)); ok(() => expect([1, 2, 3]).to.have.length.above(2)); ok(() => expect('abc').to.have.lengthOf(3));
  ok(() => expect([]).to.be.an('array').that.is.empty); ok(() => expect([1]).to.be.an.instanceof(Array));
  ok(() => expect({ a: 1, b: 2 }).to.have.keys('a', 'b')); no(() => expect({ a: 1, b: 2 }).to.have.keys('a'));
  ok(() => expect({ a: 1, b: 2 }).to.include.keys('a')); ok(() => expect({ a: 1 }).to.have.any.keys('a', 'z')); ok(() => expect({ a: 1, b: 2 }).to.contain.all.keys('a'));
  ok(() => expect([1, 2]).to.include.members([1])); no(() => expect([1, 2]).to.have.members([1])); ok(() => expect([1, 2]).to.have.members([2, 1]));
  ok(() => expect('hello').to.include('ell')); ok(() => expect('x').to.not.include('y')); no(() => expect(5).to.not.equal(5));
  ok(() => expect({ a: { b: 1 } }).to.have.nested.property('a.b', 1)); ok(() => expect(5).to.be.within(1, 5));
});
