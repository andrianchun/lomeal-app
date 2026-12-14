# LOMEAL — Progress Log (`PROGRESS.md`)

- **Versi Berjalan:** `0.3.86`
- **Status Repo GitHub:** Terhubung ke `https://github.com/andrianchun/lomeal-app.git`

## Fitur Aktif
- Pencatatan makanan harian (`breakfast`, `lunch`, `dinner`, `snack`) via NLP teks & AI Vision
- Target makro/mikro dinamis terhubung aktivitas Logym (`lyfitSync.js`) & stok dapur Domus (`domusSync.js`)
- Komunitas social post, resep AI Coach Lomy, kamus TKPI & `globalPatternCache`
- OTA Capgo + jembatan `update_0118.zip`, `RootErrorBoundary` & `TabErrorBoundary`

## Rilis v0.3.86 (2026-12-14)
- Upgrade model AI ke `gemini-3.8-flash` / `gemini-3.6-flash` / `gemini-3.5-flash-lite` / `gemini-2.5-flash-lite`, rotasi shared keys, perbaikan ekstraksi `parts`/JSON & retry otomatis (`functions/index.js`, `aiFood.js`)
- Kalibrasi prompt Vision porsi Indonesia & berat bersih tanpa tulang/tusuk (`aiFood.js`)
- Perbaikan crash OCR Hasil Laboratorium + kompresi `1600px` & dukungan penanda kustom (`LabResultsCard.jsx`, `aiFood.js`)
- Penonaktifan OpenFoodFacts Tier 3.5 & pembersihan otomatis cache racun `Pain de mie` (`LogTab.jsx`, `nlpParser.js`)
- Pembersihan UI: hapus tombol hijau kosong (`FoodPickerModal.jsx`), rapikan modal `Menganalisis Makanan` (`LogTab.jsx`), dan pindahkan status scan AI ke ikon tab `Catat` di `BottomNav` (`App.jsx`, `BottomNav.jsx`)

## Audit & Pembaruan Terakhir (2026-11-24)
- Menghapus blok `"storage"` dari `lomeal-app/firebase.json`, membersihkan duplikat APK/rules lama, menambah `maxInstances` di Cloud Functions v1, dan menyeragamkan token & fondasi `<Button>`/`<Dialog>`

## Next / Pending
- Melanjutkan perluasan `src/i18n.js` ke seluruh tab utama (`Dashboard`, `Catat`, `Histori`, `Resep`, `Database`, `Social`)
- Audit kontras tema gelap/terang & layout mobile/PC secara berkala
