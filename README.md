# Kuryer — yengil API klient

Kuchsiz kompyuterlar uchun Postman'ga o'xshash API klient. Postman o'z ichiga butun Chromium
brauzerini olib keladi (o'rnatuvchi ~150 MB, RAM 600 MB – 1 GB+). Kuryer esa Windows'ning o'zidagi
WebView2 dvigatelidan foydalanadi: **exe 4 MB, o'rnatuvchi 1.5 MB, RAM ~200 MB**,
ro'yxatdan o'tish va akkaunt talab qilinmaydi.

## Yuklab olish

[**Releases**](../../releases/latest) bo'limidan:

| Fayl | Izoh |
|---|---|
| `Kuryer_portable.exe` | O'rnatish shart emas — yuklab olib, ikki marta bosing |
| `Kuryer_x.y.z_x64-setup.exe` | O'rnatuvchi (Start menyuga yorliq qo'shadi) |
| `.AppImage` / `.deb` | Linux |
| `.dmg` | macOS |

**Talab:** Windows 10 yoki 11 (WebView2 ularda bor). Windows 7/8 qo'llab-quvvatlanmaydi.

> Windows SmartScreen "Noma'lum nashriyotchi" desa: **Подробнее / More info → Run anyway**.

## Imkoniyatlar

- **Barcha HTTP metodlar:** GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS
- **Params** — URL bilan avtomatik sinxronlanadi
- **Authorization:** Bearer Token, Basic Auth, API Key
- **Headers** — yoqish/o'chirish, tavsif
- **Body:** raw (JSON, Text, XML, HTML, JS), form-data (fayl yuklash bilan), x-www-form-urlencoded, binary
- **Javob:** chiroyli JSON (rangli), Raw, Preview (HTML va rasmlar), qidirish, Headers, Cookies,
  status, vaqt, hajm, faylga saqlash
- **Kolleksiyalar va papkalar** — so'rovlarni saqlash, nomlash, nusxalash
- **Muhitlar (Environments) va Globals** — `{{baseUrl}}`, `{{token}}` kabi o'zgaruvchilar;
  dinamik: `{{$timestamp}}`, `{{$guid}}`, `{{$randomInt}}`
- **Tarix** — yuborilgan barcha so'rovlar
- **Import:** Postman Collection v2.0/v2.1, Postman Environment, **cURL** (URL maydoniga joylash ham kifoya)
- **Eksport:** Postman Collection v2.1 formatida — Postman'ga qaytarib import qilish mumkin
- **Kod generatsiya:** cURL, JavaScript fetch, Python requests
- **Cookie'lar** sessiya davomida saqlanadi (Django/Laravel session login uchun qulay)
- CORS cheklovi yo'q, self-signed SSL'ni o'chirish mumkin
- Yorug' / qorong'i mavzu, tablar, tez tugmalar

## Tez tugmalar

| Tugma | Amal |
|---|---|
| `Ctrl+Enter` | So'rovni yuborish |
| `Ctrl+S` | Saqlash |
| `Ctrl+T` | Yangi tab |
| `Ctrl+W` | Tabni yopish |
| `Ctrl+Tab` | Keyingi tab |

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
src/            interfeys (HTML, CSS, oddiy JavaScript — kutubxonasiz)
src-tauri/      Rust qismi: HTTP so'rovlar (reqwest), fayl dialoglari
```

Ma'lumotlar (kolleksiyalar, muhitlar, tarix) kompyuterning o'zida saqlanadi.
