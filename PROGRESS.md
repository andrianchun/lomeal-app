# LOMEAL — Progress Log (`PROGRESS.md`)

- **Versi Berjalan:** `1.0.0`
- **Status Repo GitHub:** Terhubung ke `https://github.com/andrianchun/lomeal-app.git`

## Fitur Aktif
- Pencatatan makanan harian (`breakfast`, `lunch`, `dinner`, `snack`) via NLP teks & AI Vision
- Target makro/mikro dinamis terhubung aktivitas Logym (`lyfitSync.js`) & stok dapur Domus (`domusSync.js`)
- Komunitas social post, resep AI Coach Lomy, kamus TKPI & `globalPatternCache`
- OTA Capgo + jembatan `update_0118.zip`, `RootErrorBoundary` & `TabErrorBoundary`
- Sistem tema Dark/Light (`darkMode: 'class'`), lantai tipografi ≥16px, dan multi-bahasa penuh ID/EN (`useI18n` + `useDomPhraseTranslator`)

## Rilis v1.0.0 (2026-12-15)
- **Pencarian Resep & Domus (`FoodPickerModal`):** Penambahan kolom pencarian pada tab **Resep** (nama resep & bahan) dan **Domus** (nama item) lengkap dengan empty-search state dan terjemahan EN (`src/locales/core.js`).
- **Pencarian Online & Loading (`FoodPickerModal` & `LogTab`):** Perbaikan tombol `Cari "..." online` dan submit `Go`/`Enter` keyboard Android pada tab `Database` (`<form onSubmit>`, `enterKeyHint="search"`, `onMouseDown` anti-blur), penambahan strip loading pinned + tombol `Batal` di modal `Catat Makanan`, serta perbaikan kebocoran state `aiBusy` di `runMagicPrompt`.

## Audit & Pembaruan Terakhir (2026-12-14)
- **Pre-Flight Audit P0–P2:** Perbaikan bug crash runtime (`NutritionChart` pinch refs, `SharedDietSteps` Rules of Hooks & `logymConnected`, bug promise `db` di `LogTab`), penambalan CVE Critical dependensi (`@capacitor/android` & `proxy-addr`), pengetatan master `firestore.rules` & `storage.rules` di `hexa-life` + verifikasi admin berbasis `logym_admins`.
- **Anti-IDM, Blaze Guard, & Hygiene:** Penggantian seluruh `a.download` foto & JSON export menjadi Web Share API / Clipboard, penambahan `limit()` pada seluruh query Firestore tak berbatas, security headers hosting di `firebase.json`, fix leak `URL.createObjectURL` di `CreatePostModal`, hapus `DashboardTab.jsx.bak`, bersihkan alert native & warning build.
- **Unslop UI/UX & i18n Logym Parity:** Tema Dark/Light `html.dark`, kunci scroll `html`+`body`, `:focus-visible`, sistem i18n ID/EN (`core.js`, `i18n.js`, `LanguageFlag.jsx`).

## Next / Pending
- Pantau `https://lomeal.web.app/ota/version.json` dan uji OTA `v1.0.0` di APK/PWA.
