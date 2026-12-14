# LOMEAL — Panduan Agen & Teknis (`AGENTS.md`)

Mengacu penuh pada konstitusi global [`E:\CODING\AGENTS.md`](file:///e:/CODING/AGENTS.md) dan [`E:\CODING\DESIGN.md`](file:///e:/CODING/DESIGN.md).

## 1. Gerbang Eksekusi Wajib (MUTLAK — Berlaku di Semua Chat)
- **Baca Kontrak Sebelum Edit:** Wajib baca [`E:\CODING\AGENTS.md`](file:///e:/CODING/AGENTS.md), [`PROGRESS.md`](./PROGRESS.md), [`SCHEMA.md`](./SCHEMA.md), dan [`design.md`](./design.md) sebelum mengubah kode. Lakukan *Surgical Edit* berbasis *root-cause* (dilarang *band-aid fix* `try/catch` kosong).
- **Localhost-First & Stop Sebelum ACC:** Setelah selesai koding, jalankan unit test/build, lalu nyalakan `npm run dev` dan serahkan URL `localhost` ke user. Audit penuh hanya saat user mengetik **`"audit"`**. **DILARANG KERAS** menaikkan versi, `git push`, atau `firebase deploy` ke `live` sebelum user meninjau di `localhost` dan mengetik **`"release"`** / **`"rilis"`** *(pakai Preview Channel jika butuh tes perangkat lain)*.
- **Trigger Perintah:** `"audit"` → [`pre-flight-audit`](file:///e:/CODING/.agent/skills/pre-flight-audit/SKILL.md); `"release"`/`"rilis"` → [`release-protocol`](file:///e:/CODING/.agent/skills/release-protocol/SKILL.md) + update [`PROGRESS.md`](./PROGRESS.md) & [`hexaverse-app/public/index.html`](file:///e:/CODING/hexaverse-app/public/index.html); `"new app [nama]"` → [`new-app-scaffolder`](file:///e:/CODING/.agent/skills/new-app-scaffolder/SKILL.md).
- **Standar UI & Blaze Guard:** Lantai tipografi mutlak **16px (`1rem`, dilarang `text-[8px]`..`text-[13px]`)**, dilarang *nested cards* / ikon dekoratif / label dwibahasa, toast tengah layar tanpa ikon, query `getDocs`/`onSnapshot` memakai `limit()` + `unsubscribe()`, Cloud Functions memakai `maxInstances`.

## 2. Arsitektur, Integritas Data, & Domain Teknis
- **Ringkasan & Stack:** Pelacak nutrisi, kalori, makro/mikro, resep AI, dan sinkronisasi metabolik (`React 18 + Vite + Tailwind v3 + Capacitor + Firebase hexa-life`, hosting target `lomeal`, Cloud Functions v1 `lomealAiChat`/`lomealAiVision`/`lomealTrendCatcher` `codebase: "lomeal"`).
- **Rules & Indexes Terpusat:** Master `firestore.rules`, `firestore.indexes.json`, dan `storage.rules` untuk `hexa-life` dikelola **eksklusif dari [`E:\CODING\hexa-life\`](file:///e:/CODING/hexa-life)** — dilarang menambah `"firestore"`/`"storage"` ke `firebase.json` lokal.
- **Integritas Data & Sinkronisasi Lintas-App:**
  - Log makanan harian berbasis `YYYY-MM-DD` & sesi (`breakfast`, `lunch`, `dinner`, `snack`) wajib append-safe (anti-timpa).
  - Kalori/makro wajib melewati `reconcileKcal` dan clamp `MAX_PLAUSIBLE`.
  - Kontrak `domusSync.js`: membaca/menulis `domus_items` memakai `runTransaction` dengan menjaga `quantity`, `qtyValue`, dan `status` identik dengan `domus-app`. Item `darka_shared_items` dengan `previousStatus === 'claimed'` memberi peringatan tanpa memodifikasi food log masa lalu.
- **Jembatan OTA Wajib (`update_0118.zip`):** **DILARANG** menghapus pembuatan `update_0118.zip` di `scripts/build-ota.js` selama APK lama masih aktif; `notifyAppReady()` pakai timer 7s + `RootErrorBoundary` rollback protection.
- **AI Domain Lock (Coach Lomy & Vision):** Terkunci khusus pada makanan, bahan pangan, kalori, nutrisi, dan resep sehat. Tolak topik non-nutrisi (diagnosis medis/obat), dilarang mengarang makanan tak terlihat (`lowConfidence: true`), output parser JSON ketat.
- **Perintah Baku:** `npm run dev`, `npm run build`, `npm run build:ota`, `npm run sync:android`.
- **Dokumen Terkait:** [`design.md`](./design.md), [`SCHEMA.md`](./SCHEMA.md), [`PROGRESS.md`](./PROGRESS.md), [`releaseprotocol.md`](./releaseprotocol.md), [`OTA-TEMPLATE.md`](./OTA-TEMPLATE.md).
