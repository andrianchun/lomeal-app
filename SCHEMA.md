# LOMEAL — Schema Contract (`SCHEMA.md`)

Kontrak resmi koleksi Firestore pada project **`hexa-life`** (dideklarasikan di [`E:\CODING\hexa-life\firestore.rules`](file:///e:/CODING/hexa-life/firestore.rules)).

## Koleksi LoMeal
- `lomeal_users/{uid}` — Profil fisik, `dietProfile`, `pace`, `targets`, konsen onboarding
  - `/food_logs/{docId}` — Log makanan harian per bulan (`log_YYYY-MM`), daftar sesi makan, resep, & custom foods
  - `/ai_sessions/{sessionId}` — Riwayat percakapan AI Coach Lomy
- `lomeal_globalPatternCache/{id}` — Cache hasil parse teks makanan lintas-user
- `lomeal_food_popularity/{foodId}` — Counter popularitas makanan (`{ count }`, hanya boleh `+1` per write)
- `lomeal_settings/{id}` — Pengaturan baca-saja sisi klien
- `lomeal_pending_foods/{id}` — Antrean tinjauan makanan dari trend catcher (hanya admin `logym_admins`)
- `lomeal_verified_foods/{id}` — Daftar makanan terverifikasi admin (baca terotentikasi, tulis hanya admin)
- `lomeal_correction_signals/{id}` — Laporan koreksi kalori / bendera database (`count` +1 oleh user, baca/hapus hanya admin)
- `lomeal_search_misses/{id}` — Catatan pencarian yang meleset untuk riset nutrisi (`count` +1 oleh user, baca/hapus hanya admin)
- `lomeal_ai_jobs/{jobId}` — Antrean pemindaian latar belakang (`uid`, `app`, `kind`: `'food_photo'|'food_text'`, `status`: `'queued'|'processing'|'ready'|'needs_retry'|'applied'|'dismissed'`, `storagePaths`, `photoUrls`, `mimeTypes`, `prompt`, `text`, `meta`, `result`, `failCode`, `failMessage`, `retryCount`, `createdAt`, `updatedAt`)
- `logym_admins/{uid}` — Gerbang verifikasi admin (`allow get` milik sendiri, tanpa daftar/tulis klien)

## Koleksi Terhubung Lintas-App (`hexa-life`)
- `hexa_profiles/{uid}` — Profil bersama (`displayName`, `photoURL`, `username`, `prefs: { theme, themeUpdatedAt, lang, langUpdatedAt }`)
- `hexa_device_tokens/{uid}` — Token push FCM per aplikasi (`tokens: { lomeal, darka, domus }`, `updatedAt`)
- `domus_items/{id}` — Pengurangan stok kulkas via `runTransaction` (`domusSync.js`)
- `darka_shared_items/{id}` — Inbox belanja bahan makanan dari Darka (`subscribeInbox`)

## Storage
- `lomeal_users/{uid}/{allPaths=**}` — Foto sesi makan & resep (< 10 MB)
