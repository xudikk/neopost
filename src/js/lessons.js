// Bootcamp: Postman'ni o'rganish uchun o'zbekcha darslar
import { h } from './util.js';
import { S, persist, ws, findNode } from './store.js';
import { openNewRequest, openPage, render } from './tabs.js';

const C = (s) => `<code>${s}</code>`;
const try1 = (label, fn) => ({ label, fn });

export const LESSONS = [
  {
    id: 'ui', title: 'Interfeys bilan tanishuv',
    html: `<p>NeoPost interfeysi Postman bilan bir xil joylashgan. Ishga kirganingizda Postman'ni ochsangiz, hammasi tanish bo'ladi.</p>
<ul>
<li><b>Chap panel (Sidebar)</b> — <b>Collections</b> (saqlangan so'rovlar), <b>Environments</b> (o'zgaruvchilar), <b>History</b> (tarix).</li>
<li><b>Yuqori qism</b> — <b>Workspaces</b> (ish joylari), qidiruv (${C('Ctrl+K')}), Settings.</li>
<li><b>Tablar</b> — har bir so'rov alohida tabda ochiladi. Bir marta bosilsa — <i>preview</i> (kursiv nom), ikki marta bosilsa — doimiy tab.</li>
<li><b>Yuqori o'ngda</b> — faol <b>Environment</b> tanlovi ("No environment").</li>
<li><b>Pastki panel</b> — <b>Console</b>, <b>Runner</b>, <b>Cookies</b>.</li>
</ul>
<div class="tip">💡 Settings → "O'quv izohlari (UZ)" yoqilgan bo'lsa, ko'p tugmalar ustiga sichqonchani olib borsangiz o'zbekcha tushuntirish chiqadi.</div>`,
    steps: ['Chap paneldagi Collections, Environments, History orasida almashib ko\'ring', 'Ctrl+K bosib qidiruvni sinang', 'Pastdagi "Console" tugmasini bosib oching'],
  },
  {
    id: 'get', title: 'Birinchi GET so\'rov',
    html: `<p><b>GET</b> — serverdan ma'lumot <b>olish</b> uchun. Masalan, postlar ro'yxatini olish.</p>
<pre>GET https://jsonplaceholder.typicode.com/posts/1</pre>
<p>Send tugmasini bosgandan so'ng pastda javob chiqadi:</p>
<ul><li><b>Status</b> — ${C('200 OK')} (muvaffaqiyatli). Ustiga borsangiz izoh chiqadi.</li>
<li><b>Time</b> — javob qancha vaqtda keldi. <b>Size</b> — javob hajmi.</li>
<li><b>Pretty</b> — formatlangan JSON, <b>Raw</b> — xom matn, <b>Preview</b> — HTML ko'rinish.</li>
<li><b>Headers</b> tabida server yuborgan headerlar.</li></ul>`,
    tries: [try1('Shu so\'rovni ochish', () => openNewRequest({ name: 'My first request', method: 'GET', url: 'https://jsonplaceholder.typicode.com/posts/1' }))],
    steps: ['So\'rovni oching va Send bosing (yoki Ctrl+Enter)', 'Status, Time, Size ustiga sichqonchani olib boring', 'Pretty / Raw / Preview orasida almashing', 'Ctrl+S bilan so\'rovni kolleksiyaga saqlang'],
  },
  {
    id: 'params', title: 'Query Params va Path Variables',
    html: `<p><b>Query params</b> — URL oxiridagi ${C('?kalit=qiymat&...')}. Filtrlash, sahifalash uchun.</p>
<pre>GET {{baseUrl}}/comments?postId=1</pre>
<p>URL ga yozsangiz — Params jadvali o'zi to'ladi. Jadvalga yozsangiz — URL o'zgaradi. Checkboxni o'chirib, parametrni vaqtincha o'chirish mumkin.</p>
<p><b>Path variable</b> — URL ichidagi o'zgaruvchan qism: ${C('/users/:id')}. Ikki nuqta bilan yozing — pastda <b>Path Variables</b> jadvali paydo bo'ladi.</p>
<pre>GET https://jsonplaceholder.typicode.com/users/:id     (id = 3)</pre>`,
    tries: [try1('Path variable misolini ochish', () => openNewRequest({ name: 'Get user', method: 'GET', url: 'https://jsonplaceholder.typicode.com/users/:id', pathVars: [{ key: 'id', value: '3', enabled: true, desc: '' }], sub: 'params' }))],
    steps: ['URL ga ?postId=1 qo\'shib, Params jadvalini kuzating', 'Params jadvalida checkboxni o\'chirib ko\'ring', 'Path Variables jadvalida id qiymatini o\'zgartirib Send qiling'],
  },
  {
    id: 'post', title: 'POST: JSON body yuborish',
    html: `<p><b>POST</b> — yangi ma'lumot <b>yaratish</b>. Ma'lumot <b>Body</b> tabida yuboriladi.</p>
<ol><li>Method: ${C('POST')}</li><li>Body → <b>raw</b> → o'ngdan <b>JSON</b></li><li>JSON yozing va Send.</li></ol>
<pre>{
    "title": "Salom",
    "body": "Birinchi post",
    "userId": 1
}</pre>
<p>Javob ${C('201 Created')} bo'ladi. <b>Headers</b> tabidagi "hidden" headerlarni ochsangiz, ${C('Content-Type: application/json')} avtomatik qo'shilganini ko'rasiz.</p>
<div class="tip">💡 Boshqa body turlari: <b>form-data</b> (fayl yuklash), <b>x-www-form-urlencoded</b> (oddiy HTML forma), <b>binary</b> (bitta fayl), <b>GraphQL</b>.</div>`,
    tries: [try1('POST so\'rovni ochish', () => { const t = openNewRequest({ name: 'Create post', method: 'POST', url: 'https://jsonplaceholder.typicode.com/posts', body: { mode: 'raw', rawType: 'json', raw: '{\n    "title": "Salom",\n    "body": "Birinchi post",\n    "userId": 1\n}', urlencoded: [], formdata: [] } }); t.sub = 'body'; render(); })],
    steps: ['Body → raw → JSON tanlang', 'JSON ichida xato qilib "Beautify" bosing — xato xabarini ko\'ring', '201 Created javobini oling'],
  },
  {
    id: 'crud', title: 'CRUD: PUT, PATCH, DELETE',
    html: `<table class="res-table"><tr><th>Method</th><th>Ma'nosi</th><th>Odatiy status</th></tr>
<tr><td>GET</td><td>O'qish</td><td>200</td></tr><tr><td>POST</td><td>Yaratish</td><td>201</td></tr>
<tr><td>PUT</td><td>To'liq almashtirish</td><td>200</td></tr><tr><td>PATCH</td><td>Qisman yangilash</td><td>200</td></tr>
<tr><td>DELETE</td><td>O'chirish</td><td>200 / 204</td></tr></table>
<p>Namunaviy kolleksiyadagi <b>Posts</b> papkasida hamma turdagi misollar bor.</p>
<p><b>Status kodlar:</b> 2xx — muvaffaqiyat, 3xx — yo'naltirish, 4xx — mijoz xatosi (400 noto'g'ri so'rov, 401 avtorizatsiya yo'q, 403 ruxsat yo'q, 404 topilmadi, 422 validatsiya), 5xx — server xatosi.</p>`,
    steps: ['Posts papkasidagi PUT, PATCH, DELETE so\'rovlarini yuboring', 'PUT va PATCH farqini tushuntirib bering'],
  },
  {
    id: 'collections', title: 'Kolleksiyalar, papkalar, Import/Export',
    html: `<p><b>Collection</b> — loyihaga tegishli so'rovlar to'plami. Ichida <b>folder</b>lar bo'ladi.</p>
<ul><li>Yaratish: sidebar → ${C('+')} yoki <b>New → Collection</b>.</li>
<li>So'rovni saqlash: ${C('Ctrl+S')} → kolleksiya/papkani tanlang.</li>
<li>Tartibni sichqoncha bilan sudrab (drag & drop) o'zgartirish mumkin.</li>
<li><b>•••</b> menyusi: Rename (${C('Ctrl+E')}), Duplicate (${C('Ctrl+D')}), Export, Delete, Run.</li>
<li><b>Export</b> — Postman v2.1 formatida. Bu faylni haqiqiy Postman'ga import qilsa bo'ladi va aksincha.</li></ul>
<div class="tip">💡 Ishda jamoa kolleksiyalarni Postman workspace orqali ulashadi. Bu yerda esa .json fayl orqali almashasiz.</div>`,
    steps: ['O\'zingizning kolleksiyangizni yarating', 'Ichiga "Users" papkasini qo\'shing', 'Kolleksiyani Export qilib, qayta Import qiling'],
  },
  {
    id: 'env', title: 'Environments va o\'zgaruvchilar',
    html: `<p>Bir xil API'ni turli serverlarda ishlatish uchun manzilni o'zgaruvchiga chiqaramiz:</p>
<pre>{{baseUrl}}/api/users</pre>
<ul><li><b>Local</b> muhitida: ${C('baseUrl = http://127.0.0.1:8000')}</li><li><b>Production</b>da: ${C('baseUrl = https://api.example.com')}</li></ul>
<p>Yuqori o'ngdagi ro'yxatdan muhitni tanlaysiz — hamma so'rovlar yangi manzilga ketadi.</p>
<p><b>Rang:</b> to'q sariq — o'zgaruvchi topildi, qizil — topilmadi. Ustiga borsangiz qiymati va scope ko'rinadi. ${C('{{')} yozsangiz ro'yxat chiqadi.</p>
<p><b>Scope tartibi</b> (kuchsizdan kuchliga): Global → Collection → Environment → Data → Local.</p>
<p><b>Initial value</b> — ulashiladigan qiymat. <b>Current value</b> — hozir ishlatiladigan (skriptlar shuni o'zgartiradi).</p>`,
    tries: [try1('Environments panelini ochish', () => { S.ui.panel = 'environments'; persist(); render(); })],
    steps: ['"Development" muhitini faol qiling', 'URL dagi {{baseUrl}} ustiga sichqonchani olib boring', 'Yangi "Local" muhitida baseUrl ni o\'zgartirib ko\'ring'],
  },
  {
    id: 'auth', title: 'Authorization: Bearer token va meros',
    html: `<p>Ko'pchilik API login qilingandan keyin <b>token</b> beradi. Keyingi so'rovlarda u headerda yuboriladi:</p>
<pre>Authorization: Bearer eyJhbGciOi...</pre>
<p><b>Authorization</b> tabi → <b>Bearer Token</b> → tokenni yozing (yaxshisi ${C('{{token}}')}).</p>
<p><b>Inherit auth from parent</b> — so'rov kolleksiyaning auth sozlamasini oladi. Kolleksiyani ochib, Authorization tabida bir marta Bearer token qo'ysangiz — barcha so'rovlarga tegadi.</p>
<p>Login javobidan tokenni avtomatik saqlash (Scripts → Post-response):</p>
<pre>const data = pm.response.json();
pm.environment.set("token", data.access);</pre>`,
    tries: [try1('Basic Auth misoli (httpbin)', () => { const c = ws().collections[0]; if (c) openPage('collection', c.id); })],
    steps: ['Auth examples papkasidagi Basic Auth so\'rovini yuboring', 'Parolni noto\'g\'ri yozib 401 xatosini ko\'ring', 'Kolleksiyaga Bearer token qo\'yib, so\'rovda "Inherit" ni tanlang'],
  },
  {
    id: 'tests', title: 'Testlar: pm.test va pm.expect',
    html: `<p>Test — javob to'g'riligini avtomatik tekshirish. <b>Scripts → Post-response</b> ga yoziladi:</p>
<pre>pm.test("Status code is 200", function () {
    pm.response.to.have.status(200);
});

pm.test("Javobda id bor", function () {
    const data = pm.response.json();
    pm.expect(data).to.have.property("id");
    pm.expect(data.id).to.be.a("number");
});

pm.test("Tez javob", function () {
    pm.expect(pm.response.responseTime).to.be.below(500);
});</pre>
<p>Natijalar javobdagi <b>Test Results</b> tabida: PASS / FAIL. O'ngdagi <b>Snippets</b> ro'yxati tayyor shablonlar beradi.</p>
<p>Ko'p ishlatiladiganlar: ${C('to.equal()')}, ${C('to.eql()')} (obyekt), ${C('to.include()')}, ${C('to.have.lengthOf()')}, ${C('to.be.above()')}, ${C('to.be.oneOf([...])')}, ${C('pm.response.to.have.header()')}, ${C('pm.response.to.have.jsonSchema()')}.</p>`,
    steps: ['"Get all posts" so\'rovini oching va Scripts tabini ko\'ring', 'Send qilib Test Results ni tekshiring', 'Ataylab xato test yozib FAIL holatini ko\'ring'],
  },
  {
    id: 'prereq', title: 'Pre-request skriptlar va dinamik o\'zgaruvchilar',
    html: `<p><b>Pre-request</b> skript so'rov yuborilishidan <b>oldin</b> ishlaydi:</p>
<pre>pm.environment.set("now", new Date().toISOString());
pm.variables.set("email", "user" + Date.now() + "@test.uz");</pre>
<p>Dinamik o'zgaruvchilar har safar yangi qiymat beradi: ${C('{{$guid}}')}, ${C('{{$timestamp}}')}, ${C('{{$randomInt}}')}, ${C('{{$randomEmail}}')}, ${C('{{$randomFirstName}}')}.</p>
<p><b>Bajarilish tartibi:</b> Collection pre → Folder pre → Request pre → <b>HTTP</b> → Collection test → Folder test → Request test.</p>
<p>${C('console.log()')} natijasi pastdagi <b>Console</b>da chiqadi.</p>`,
    steps: ['Body ichida {{$randomEmail}} ishlatib bir necha marta yuboring', 'Pre-request skriptda console.log yozib Console\'ni oching'],
  },
  {
    id: 'runner', title: 'Collection Runner',
    html: `<p><b>Runner</b> kolleksiyadagi barcha so'rovlarni ketma-ket yuboradi va testlar natijasini jamlaydi. QA (tester) ishida eng ko'p ishlatiladigan vosita.</p>
<ul><li>Kolleksiya ustida <b>▷</b> yoki <b>••• → Run collection</b>.</li>
<li><b>Iterations</b> — necha marta takrorlash. <b>Delay</b> — so'rovlar orasidagi kutish.</li>
<li><b>Data</b> — CSV/JSON fayl. Har bir qator bitta iteratsiya, qiymatlar ${C('{{ustun_nomi}}')} bilan olinadi.</li>
<li>${C('pm.execution.setNextRequest("nom")')} — keyingi so'rovni tanlash.</li></ul>
<pre>CSV namuna (users.csv):
name,email
Ali,ali@test.uz
Vali,vali@test.uz</pre>`,
    tries: [try1('Namunaviy kolleksiyani Run qilish', () => { const c = ws().collections[0]; if (c) openPage('runner', c.id, { preview: false }); })],
    steps: ['Namunaviy kolleksiyani Runner\'da ishga tushiring', 'Passed / Failed filtrlarini sinang'],
  },
  {
    id: 'debug', title: 'Console va xatolarni tuzatish',
    html: `<p>So'rov ishlamasa, birinchi qadam — <b>Console</b> (${C('Ctrl+Alt+C')}). U yerda haqiqatda yuborilgan URL, headerlar, body va javob ko'rinadi.</p>
<ul><li><b>Could not send request / ECONNREFUSED</b> — server yoqilmagan yoki port xato.</li>
<li><b>401</b> — token yo'q/eskirgan. <b>403</b> — ruxsat yo'q.</li>
<li><b>404</b> — URL xato (oxiridagi ${C('/')} ham muhim bo'lishi mumkin, masalan Django'da).</li>
<li><b>415 / 400</b> — Content-Type yoki JSON formati noto'g'ri.</li>
<li><b>500</b> — server kodida xato: backend logini qarang.</li>
<li>Qizil ${C('{{o\'zgaruvchi}}')} — environment tanlanmagan.</li></ul>`,
    steps: ['http://127.0.0.1:9999 ga so\'rov yuborib xato xabarini o\'qing', 'Console\'da so\'rov qatorini ochib headerlarni ko\'ring'],
  },
  {
    id: 'code', title: 'cURL va kod generatsiya',
    html: `<p>Frontend dasturchi yoki hujjat sizga ${C('curl')} buyrug'ini beradi. Uni <b>URL maydoniga joylang</b> yoki <b>Import</b> qiling — avtomatik so'rovga aylanadi.</p>
<pre>curl -X POST https://httpbin.org/post -H "Content-Type: application/json" -d '{"a":1}'</pre>
<p>Teskari yo'nalish: o'ngdagi <b>&lt;/&gt;</b> (Code) paneli so'rovni cURL, JavaScript fetch, Axios, Python requests, PHP, C#, Go kodiga aylantiradi.</p>`,
    steps: ['Yuqoridagi cURL\'ni nusxalab URL maydoniga joylang', 'Code panelida Python - Requests kodini ko\'ring'],
  },
  {
    id: 'job', title: 'Ishda Postman: nimalarga tayyor bo\'lish kerak',
    html: `<p>NeoPost'da o'rgangan hamma asosiy ishlar Postman'da aynan shunday: so'rovlar, kolleksiyalar, muhitlar, auth, skriptlar, testlar, runner, console, import/eksport.</p>
<p>Postman'da qo'shimcha <b>jamoaviy va bulutli</b> imkoniyatlar bor (akkaunt bilan):</p>
<ul><li><b>Team workspace</b> — kolleksiyalarni jamoa bilan real vaqtda ulashish, <b>Fork</b> va <b>Pull request</b>.</li>
<li><b>Mock servers</b> — backend tayyor bo'lmasa soxta javob beruvchi server.</li>
<li><b>Monitors</b> — kolleksiyani jadval bo'yicha bulutda avtomatik ishga tushirish.</li>
<li><b>API Documentation</b> — kolleksiyadan hujjat sahifasi yaratish.</li>
<li><b>Newman / Postman CLI</b> — kolleksiyani terminal va CI/CD'da ishga tushirish.</li>
<li><b>Vault</b> — maxfiy qiymatlarni saqlash. <b>Flows</b>, <b>Postbot</b> (AI).</li></ul>
<div class="tip">💡 Ishga kirganda: jamoa workspace'iga qo'shilasiz, kerakli kolleksiyani <b>Fork</b> qilasiz, environment'ni tanlaysiz — keyin hammasi siz bilgandek.</div>`,
    steps: ['Barcha darslarni tugatdim!'],
  },
];

export function renderLessons(t, root) {
  const done = S.lessons;
  t.lesson = t.lesson || (LESSONS.find((l) => !done[l.id + ':all']) || LESSONS[0]).id;
  const cur = LESSONS.find((l) => l.id === t.lesson) || LESSONS[0];
  const list = h('div', { class: 'lesson-list' },
    h('div', { style: { padding: '0 10px 10px' } }, h('b', { style: { fontSize: '14px' } }, '🎓 Bootcamp'),
      h('div', { class: 'muted' }, `${LESSONS.filter((l) => done[l.id + ':all']).length} / ${LESSONS.length} dars tugatildi`)),
    LESSONS.map((l, i) => h('div', { class: 'li' + (l.id === cur.id ? ' active' : '') + (done[l.id + ':all'] ? ' done' : ''), onclick: () => { t.lesson = l.id; render(); } },
      h('span', { class: 'num' }, done[l.id + ':all'] ? '✓' : i + 1), h('span', null, l.title))));
  const body = h('div', { class: 'lesson-body' });
  const idx = LESSONS.indexOf(cur);
  body.append(h('div', { class: 'dim' }, `Dars ${idx + 1} / ${LESSONS.length}`), h('h2', null, cur.title), h('div', { html: cur.html }));
  if (cur.tries) body.append(h('div', { style: { display: 'flex', gap: '8px', margin: '12px 0' } }, cur.tries.map((x) => h('button', { class: 'btn orange sm', onclick: x.fn }, '▶ ' + x.label))));
  body.append(h('h3', { style: { fontSize: '13px', marginTop: '20px' } }, 'Amaliy topshiriq'));
  cur.steps.forEach((s, i) => {
    const key = cur.id + ':' + i;
    body.append(h('label', { class: 'step' }, h('input', { type: 'checkbox', checked: !!done[key], onchange: (e) => {
      done[key] = e.target.checked;
      done[cur.id + ':all'] = cur.steps.every((_, j) => done[cur.id + ':' + j]);
      persist(); render();
    } }), h('span', null, s)));
  });
  body.append(h('div', { style: { display: 'flex', gap: '8px', marginTop: '24px' } },
    idx > 0 ? h('button', { class: 'btn secondary', onclick: () => { t.lesson = LESSONS[idx - 1].id; render(); } }, '← Oldingi') : null,
    h('span', { class: 'spacer' }),
    idx < LESSONS.length - 1 ? h('button', { class: 'btn primary', onclick: () => { t.lesson = LESSONS[idx + 1].id; render(); } }, 'Keyingi →') : null));
  root.append(h('div', { class: 'lessons' }, list, body));
}
export { findNode };
