# LOMEAL — Progress Log (`PROGRESS.md`)

- **Versi Berjalan:** `1.0.3`
- **Status Repo GitHub:** Terhubung ke `https://github.com/andrianchun/lomeal-app.git`

## Fitur Aktif
- Pencatatan makanan harian (`breakfast`, `lunch`, `dinner`, `snack`) via NLP teks & AI Vision
- Target makro/mikro dinamis terhubung aktivitas Logym (`lyfitSync.js`) & stok dapur Domus (`domusSync.js`)
- Komunitas social post, resep AI Coach Lomy, kamus TKPI & `globalPatternCache`
- OTA Capgo + jembatan `update_0118.zip`, `RootErrorBoundary` & `TabErrorBoundary`
- Sistem tema Dark/Light (`darkMode: 'class'`), lantai tipografi ≥16px, dan multi-bahasa penuh ID/EN (`useI18n` + `useDomPhraseTranslator`)

## Rilis v1.0.3 (2026-12-18)
- **Simpan Foto & Pesan Galat Manusiawi (`LogTab.jsx`, `foodLog.js`, `aiFood.js`, `MediaSavePlugin.java`, `MainActivity.java`):** Prioritas Blob/URL Storage di `confirmAiResult`, baca `ArrayBuffer` lebih awal di `runPhotoScan`, plugin native `MediaSave` ke `Pictures/LoMeal`, fallback Web Share JPEG & `showSaveFilePicker`, serta `humanizePhotoError` & fix `compressImage` `img.onerror`.
- **Ketahanan Pemindaian Foto (`_shared/aiCore.{js,cjs}`, `functions/index.js`, `aiFood.js`):** `extractJsonObject` tahan-cacat (repair JSON terpotong/salah kutip), `validateResponse` fallback ke model sehat, dan `maxOutputTokens: 4096`.
- **Tambah Makanan di Modal Catat & Edit Sesi (`LogTab.jsx`):** Prioritas `aiResult` pada `FoodPickerModal.onAdd` serta sinkronisasi `confirmAiResult` dengan `draftMeals` & `photoId` slide aktif.
- **Perombakan Desain Panel Notifikasi (`NotificationPanel.jsx`):** Layout pemindaian 2 baris yang lega, lantai tipografi ≥16px, fallback avatar inisial tanpa broken image, dan tanpa ikon dekoratif.

## Rilis v1.0.2 (2026-12-15)
- **Mesin Pemindaian Cepat (`_shared/aiCore`):** Prioritas model sehat (`gemini-3.5-flash-lite` → `3-flash-preview` → `3.1-flash-lite`), auto-strip `google_search` saat `429`, dan cooldown model 3 menit saat `503`/timeout.
- **Inbox Pemindaian di Lonceng Notifikasi (`Header.jsx`, `NotificationPanel.jsx`, `LogTab.jsx`, `App.jsx`):** Menyatukan antrean pemindaian latar belakang ke panel lonceng dengan lencana hitungan dan buka otomatis saat notifikasi push diketuk.
- **Pemasang Pembaruan In-App (`ApkInstallerPlugin.java`, `UpdaterAlert.jsx`, `scripts/release.js`):** Fallback `getActivity().startActivity`, pesan galat Bahasa Indonesia, `apk_size` untuk bar progres, dan kunci gulir modal.

## Rilis v1.0.1 (2026-12-15)
- **Mesin Pemindaian & Rolling Terpadu (`_shared/aiCore`):** Rantai cepat (`3.5-flash` → `3.6-flash` → `3.5-flash-lite` → `3.1-flash-lite`, bebas `3.8-flash` & `2.5-flash-lite`), `thinkingConfig` rendah, `skipModel`, cooldown 429, timeout tegas, dan pesan tanpa label "AI".
- **Antrean Latar Belakang & Notifikasi Push (`lomealProcessAiJob`):** Pemindaian foto & catatan tetap diproses di server walau app diminimize/ditutup, hasil & item tertunda masuk **Inbox Pemindaian** dengan tombol **Catat** / **Pindai Ulang**, serta push notifikasi FCM APK (`@capacitor/push-notifications`).

## Rilis v1.0.0 (2026-12-15)
- **Pencarian Resep & Domus (`FoodPickerModal`):** Penambahan kolom pencarian pada tab **Resep** (nama resep & bahan) dan **Domus** (nama item) lengkap dengan empty-search state dan terjemahan EN (`src/locales/core.js`).
- **Pencarian Online & Loading (`FoodPickerModal` & `LogTab`):** Perbaikan tombol `Cari "..." online` dan submit `Go`/`Enter` keyboard Android pada tab `Database` (`<form onSubmit>`, `enterKeyHint="search"`, `onMouseDown` anti-blur), penambahan strip loading pinned + tombol `Batal` di modal `Catat Makanan`, serta perbaikan kebocoran state `aiBusy` di `runMagicPrompt`.

## Audit & Pembaruan Terakhir (2026-12-14)
- **Pre-Flight Audit P0–P2:** Perbaikan bug crash runtime (`NutritionChart` pinch refs, `SharedDietSteps` Rules of Hooks & `logymConnected`, bug promise `db` di `LogTab`), penambalan CVE Critical dependensi (`@capacitor/android` & `proxy-addr`), pengetatan master `firestore.rules` & `storage.rules` di `hexa-life` + verifikasi admin berbasis `logym_admins`.
- **Anti-IDM, Blaze Guard, & Hygiene:** Penggantian seluruh `a.download` foto & JSON export menjadi Web Share API / Clipboard, penambahan `limit()` pada seluruh query Firestore tak berbatas, security headers hosting di `firebase.json`, fix leak `URL.createObjectURL` di `CreatePostModal`, hapus `DashboardTab.jsx.bak`, bersihkan alert native & warning build.
- **Unslop UI/UX & i18n Logym Parity:** Tema Dark/Light `html.dark`, kunci scroll `html`+`body`, `:focus-visible`, sistem i18n ID/EN (`core.js`, `i18n.js`, `LanguageFlag.jsx`).

## Next / Pending
- Uji pemasangan pembaruan in-app dan FCM push di perangkat Android nyata pada `v1.0.2`.
