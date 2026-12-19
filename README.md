# NeoPost — yengil API klient

Kuchsiz kompyuterlar uchun Postman'ga o'xshash API klient. Postman o'z ichiga butun Chromium
brauzerini olib keladi (o'rnatuvchi ~150 MB, RAM 600 MB – 1 GB+). NeoPost esa Windows'ning o'zidagi
WebView2 dvigatelidan foydalanadi: **exe 4 MB, o'rnatuvchi 1.5 MB, RAM ~200 MB**,
ro'yxatdan o'tish va akkaunt talab qilinmaydi.

## Yuklab olish

[**Releases**](../../releases/latest) bo'limidan:

| Fayl | Izoh |
|---|---|
| `NeoPost_portable.exe` | O'rnatish shart emas — yuklab olib, ikki marta bosing |
| `NeoPost_x.y.z_x64-setup.exe` | O'rnatuvchi (Start menyuga yorliq qo'shadi) |
| `.AppImage` / `.deb` | Linux |
| `.dmg` | macOS |

**Talab:** Windows 10 yoki 11 (WebView2 ularda bor). Windows 7/8 qo'llab-quvvatlanmaydi.

> Windows SmartScreen "Noma'lum nashriyotchi" desa: **Подробнее / More info → Run anyway**.

## Nega aynan Postman'ga o'xshash?

Kurs tugagach o'quvchilar ishda **Postman**'ni ko'radi. Shuning uchun NeoPost'ning joylashuvi, yozuvlari
(inglizcha, Postman'dagidek), tez tugmalari, skript API'si (`pm.*`) va fayl formati Postman bilan bir xil:
bu yerda o'rganilgan narsa Postman'da xuddi shunday ishlaydi. Kolleksiyalarni ikki tomonga import/eksport qilsa bo'ladi.

## Imkoniyatlar

**So'rovlar**
- GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS; tablar (preview tab ham), Save / Save As
- **Params**: Query Params (URL bilan sinxron) va **Path Variables** (`/users/:id`), Bulk Edit
- **Authorization**: Inherit auth from parent, No Auth, API Key, Bearer Token, Basic Auth, OAuth 2.0 (tayyor token)
- **Headers**: avtomatik (hidden) headerlarni ko'rish va o'chirish
- **Body**: none, form-data (fayl bilan), x-www-form-urlencoded, raw (JSON/Text/XML/HTML/JS), binary, GraphQL
- **Scripts**: Pre-request va Post-response, o'ngda tayyor Snippets
- **Settings**: SSL tekshiruvi, redirect, timeout

**Javob**
- Pretty (rangli, qator raqamlari) / Raw / Preview, qidirish, qatorni o'rash, nusxa, faylga saqlash
- Status, vaqt (TTFB/Download), hajm; ustiga borganda tafsilotlar va status kodning o'zbekcha izohi
- Body, Cookies, Headers, **Test Results** (All / Passed / Skipped / Failed)

**Skriptlar va testlar (Postman bilan mos)**
- `pm.test`, `pm.expect` (chai: `equal`, `eql`, `include`, `property`, `lengthOf`, `above`, `oneOf`, `keys`, `jsonSchema`...)
- `pm.response.to.have.status/header/body/jsonBody/jsonSchema`, `pm.response.json()`, `.text()`, `.responseTime`
- `pm.environment`, `pm.collectionVariables`, `pm.globals`, `pm.variables`, `pm.iterationData`
- `pm.request`, `pm.sendRequest`, `pm.execution.setNextRequest`, `console.log`
- Bajarilish tartibi: Collection → Folder → Request

**Tashkillashtirish**
- Workspaces, Collections, Folders (drag & drop), kolleksiya darajasida Auth, Scripts, Variables
- Environments (Initial / Current value, secret turi), Globals, faol muhit tanlovi va "quick look"
- `{{o'zgaruvchi}}` rangli ko'rsatiladi, ustiga borganda qiymati, `{{` yozilganda avtokomplit
- Dinamik o'zgaruvchilar: `{{$guid}}`, `{{$timestamp}}`, `{{$randomInt}}`, `{{$randomEmail}}` ...
- History, qidiruv (Ctrl+K)

**Vositalar**
- **Collection Runner**: iteratsiyalar, kechikish, CSV/JSON data fayl, natijalar va testlar hisoboti
- **Console**: har bir so'rovning haqiqiy headerlari, body'si va `console.log`
- **Cookies** menejeri (ko'rish, qo'shish, o'chirish)
- **Code snippet**: cURL, HTTP, JavaScript Fetch, NodeJs Axios, Python Requests, PHP cURL, C# HttpClient, Go
- **Import**: Postman Collection v2.0/v2.1, Postman Environment, cURL (URL maydoniga joylash ham mumkin)
- **Export**: Postman Collection v2.1, Postman Environment, to'liq zaxira

**O'qitish uchun**
- **Bootcamp**: 14 ta o'zbekcha dars, amaliy topshiriqlar va progress
- **💡 UZ izoh** rejimi: tugmalar ustiga borganda o'zbekcha tushuntirish (pastki panelda yoqib/o'chiriladi)
- Xatolarga o'zbekcha maslahat (server ishlamayapti, 401, 404...)
- Namunaviy kolleksiya (JSONPlaceholder + httpbin) testlari bilan

Postman'dagi faqat bulut/jamoa bilan bog'liq qismlar yo'q: akkaunt, jamoaviy workspace'lar, Fork,
Mock server, Monitor, Flows, Postbot. Ular haqida Bootcamp'ning oxirgi darsida tushuntirilgan.

## Tez tugmalar (Postman bilan bir xil)

| Tugma | Amal |
|---|---|
| `Ctrl+Enter` | So'rovni yuborish |
| `Ctrl+S` / `Ctrl+Shift+S` | Saqlash / Save As |
| `Ctrl+T` / `Ctrl+N` | Yangi tab / New... |
| `Ctrl+W` | Tabni yopish |
| `Ctrl+Tab` | Keyingi tab |
| `Ctrl+L` | URL maydoniga o'tish |
| `Ctrl+O` | Import |
| `Ctrl+K` | Qidiruv |
| `Ctrl+B` | JSON'ni formatlash (Beautify) |
| `Ctrl+Alt+C` | Console |
| `Ctrl+,` | Settings |
| `Ctrl+\` | Sidebar'ni yashirish |

## Manba koddan yig'ish

Kerak: [Node.js](https://nodejs.org) 18+, [Rust](https://rustup.rs), Windows'da Visual Studio C++ Build Tools.

```bash
npm install
npm run dev      # ishlab chiqish rejimi
npm run build    # src-tauri/target/release/ ichida exe va o'rnatuvchi
```

Yangi reliz chiqarish: `package.json`, `src-tauri/tauri.conf.json` va `src-tauri/Cargo.toml` dagi
versiyani oshiring, so'ng tag push qiling — GitHub Actions hammasini o'zi yig'adi:

```bash
git tag v1.0.1
git push origin v1.0.1
```

## Tuzilishi

```
src/            interfeys: HTML, CSS va JavaScript modullar (kutubxonasiz)
  js/sandbox.js   pm.* skript API va chai-uslubidagi expect
  js/postman.js   Postman Collection v2.1 import/eksport
src-tauri/      Rust qismi: HTTP so'rovlar (reqwest), cookie'lar, bekor qilish, fayl dialoglari
```

Ma'lumotlar (kolleksiyalar, muhitlar, tarix) kompyuterning o'zida saqlanadi.

## Muallif

Xudoyberdi Egamberdiyev (Xudayberdi Egamberdiyev, [xudikk](https://github.com/xudikk)), Toshkent. Batafsil: [neocoder.uz/about.html](https://neocoder.uz/about.html).
