import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { APP_VERSION } = await import('../src/js/util.js');
const { S, ws, substitute, makeVarCtx, newRequest, kv, persist, activeEnv } = await import('../src/js/store.js');
const { parseCurl, buildPayload, genCode, fetchOAuthToken } = await import('../src/js/http.js');
const { importCollection, exportCollection } = await import('../src/js/postman.js');
const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('versiya hamma joyda bir xil', () => {
  assert.equal(JSON.parse(read('package.json')).version, APP_VERSION);
  assert.equal(JSON.parse(read('src-tauri/tauri.conf.json')).version, APP_VERSION);
  assert.match(read('src-tauri/Cargo.toml'), new RegExp(`version = "${APP_VERSION.replaceAll('.', '\\.')}"`));
});
test('ichma-ich o\'zgaruvchilar, sikl osilib qolmaydi', () => {
  activeEnv().vars.push(kv('host', 'api.uz'), kv('full', 'https://{{host}}/v1'), kv('a', '{{b}}'), kv('b', '{{a}}'));
  const ctx = makeVarCtx(ws().collections[0]);
  assert.equal(substitute('{{full}}/x', ctx), 'https://api.uz/v1/x');
  assert.equal(substitute('{{yoq}}', ctx), '{{yoq}}');
  assert.match(substitute('{{a}}', ctx), /^\{\{[ab]\}\}$/);
  assert.match(substitute('{{$guid}}', ctx), /^[0-9a-f-]{36}$/);
});
test('buildPayload: path variable ichidagi $ va proxy', () => {
  const r = newRequest(); r.url = 'x.uz/u/:id?a=1'; r.pathVars = [kv('id', '$&5')]; S.settings.proxy = 'http://p:1';
  const p = buildPayload(r, makeVarCtx(null), []);
  assert.equal(p.url, 'http://x.uz/u/$&5?a=1'); assert.equal(p.proxy, 'http://p:1');
});
test('cURL import va eksport', () => {
  const r = parseCurl(`curl -X POST https://a.uz/x -H 'Authorization: Bearer T' -H "Content-Type: application/json" -d '{"a":1}'`);
  assert.equal(r.method, 'POST'); assert.equal(r.auth.token, 'T'); assert.equal(r.body.rawType, 'json');
  assert.match(genCode('curl', buildPayload(r, makeVarCtx(null), [])), /--header 'Authorization: Bearer T'/);
});
test('kolleksiya import → eksport → import', () => {
  const src = exportCollection(ws().collections[0]);
  src.auth = { type: 'oauth2', oauth2: [{ key: 'accessTokenUrl', value: 'https://t' }, { key: 'clientId', value: 'c' }, { key: 'grant_type', value: 'password_credentials' }, { key: 'username', value: 'u' }] };
  const col = importCollection(src);
  assert.equal(col.auth.oauthGrant, 'password'); assert.equal(col.auth.oauthTokenUrl, 'https://t');
  const again = exportCollection(col);
  assert.deepEqual(again.item, src.item);
  assert.equal(again.auth.oauth2.find((x) => x.key === 'username').value, 'u');
});
test('OAuth token olish', async () => {
  const seen = []; const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => { seen.push([url, init.headers.Authorization, String(init.body)]); return new Response(JSON.stringify(seen.length === 1 ? { access_token: 'AT', expires_in: 60 } : { error: 'invalid_client' })); };
  const a = { oauthGrant: 'client_credentials', oauthTokenUrl: 'https://t/token', oauthClientId: 'id', oauthClientSecret: 's', oauthScope: 'r w', oauthClientAuth: 'header' };
  assert.equal((await fetchOAuthToken(a, makeVarCtx(null))).token, 'AT');
  assert.deepEqual(seen[0], ['https://t/token', 'Basic ' + btoa('id:s'), 'grant_type=client_credentials&scope=r+w']);
  await assert.rejects(fetchOAuthToken({ ...a, oauthClientAuth: 'body' }, makeVarCtx(null)), /invalid_client/);
  assert.match(seen[1][2], /client_id=id&client_secret=s/);
  globalThis.fetch = real;
});
test('saqlashda vaqtinchalik maydonlar yozilmaydi', async () => {
  ws().tabs.push({ id: 't', kind: 'request', req: newRequest(), response: { body: 'x'.repeat(10) }, run: {}, abort: new AbortController() });
  await persist.flush();
  const t = JSON.parse(localStorage.getItem('neopost.state.v2')).workspaces[0].tabs.at(-1);
  assert.deepEqual([t.response, t.run, t.abort], [undefined, undefined, undefined]);
});
