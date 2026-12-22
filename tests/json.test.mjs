import test from 'node:test';
import assert from 'node:assert/strict';
import { formatJson, beautifyJson, queryJson, parseKeepingBigInts } from '../src/js/json.js';

test('formatJson JSON.stringify bilan bir xil natija beradi', () => {
  for (const v of [{ a: 1, b: [1, 2, { c: null }], d: {}, e: [], s: 'x "q" \\ {[,:]} \n' }, [], {}, 'str', 5, [[[]]], { 'k:,': [true, false] }]) {
    for (const src of [JSON.stringify(v), JSON.stringify(v, null, 2)]) assert.equal(formatJson(src), JSON.stringify(v, null, 4));
  }
  assert.equal(formatJson('[ \n ]'), '[]');
});
test('katta sonlar va 1.0 buzilmaydi', () => {
  assert.equal(formatJson('{"id":12345678901234567890,"p":1.0}'), '{\n    "id": 12345678901234567890,\n    "p": 1.0\n}');
});
test('beautify {{var}} larni saqlaydi', () => {
  assert.equal(beautifyJson('{"a":"x {{b}} y","n":{{num}}}'), '{\n    "a": "x {{b}} y",\n    "n": {{num}}\n}');
  assert.throws(() => beautifyJson('{"a":}'));
});
test('JSONPath', () => {
  const d = { items: [{ id: 1, name: 'a', price: 5 }, { id: 2, name: 'b', price: 20, tags: ['x'] }], 'a b': 1 };
  const q = (p) => queryJson(d, p).value;
  assert.equal(q('$.items[0].name'), 'a');
  assert.equal(q('items[-1].id'), 2);
  assert.deepEqual(q('$.items[*].name'), ['a', 'b']);
  assert.deepEqual(q('$..id'), [1, 2]);
  assert.deepEqual(q('$.items[?(@.price > 10)].name'), ['b']);
  assert.deepEqual(q("$.items[?(@.name == 'a')].id"), [1]);
  assert.deepEqual(q('$.items[?(@.tags)].id'), [2]);
  assert.deepEqual(q('$.items[?(@.name =~ /^B$/i)].id'), [2]);
  assert.deepEqual(q('items[0:1].id'), [1]);
  assert.equal(q("$['a b']"), 1);
  assert.deepEqual(q('$'), d);
  assert.equal(queryJson(d, 'yoq').found, false);
  assert.equal(queryJson({}, 'constructor').found, false);
  assert.throws(() => q('items[abc]'));
});
test('filtr natijasida katta sonlar', () => {
  const v = queryJson(parseKeepingBigInts('{"id":12345678901234567890}'), '$').value;
  if (JSON.rawJSON) assert.equal(JSON.stringify(v), '{"id":12345678901234567890}');
});
