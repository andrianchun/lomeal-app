# Katalog Fitur & Pipeline — LoMeal (`lomeal-app`)

- **Stack & Backend:** React 18 + Vite + Tailwind + Capacitor + Firebase `hexa-life` (`lomeal_*`, hosting `lomeal`, Cloud Functions v1 `lomealAiChat`, `lomealAiVision`, `lomealTrendCatcher`).
- **Catatan Hemat Token:** Dibaca *on-demand* hanya saat menjalankan `"fitur"` atau menyentuh pipeline terkait. Jaga tetap ringkas 1 baris per fitur.

## Modul Log Makanan & Nutrisi
| Fitur | Pipeline (UI → Logic → Data/Sync) | File Kunci | Titik Rawan |
|---|---|---|---|
| Log Harian Append-Safe | `LogTab` + `FoodPickerModal` → Append sesi (`breakfast`/`lunch`/`dinner`/`snack`) → `lomeal_users/{uid}/food_logs` | `src/pages/LogTab.jsx`, `src/components/FoodPickerModal.jsx`, `src/utils/foodLog.js`, `src/utils/foodUsage.js` | Race condition menimpa sesi makan di hari sama |
| Kalkulasi Kalori, Makro & Mikro | Input porsi/gram → `reconcileKcal` & clamp `MAX_PLAUSIBLE` → Total nutrisi harian | `src/data/nutrition.js`, `src/data/constants.js`, `src/utils/nutrientSources.js` | `NaN` atau ketidaksesuaian kalori vs jumlah makro |
| Pelacak Air & Kontrol Geser | `WaterSlider` / `SwipeInput` / `ScrollPicker` → Hitung delta asupan air → Simpan `food_logs` | `src/components/WaterSlider.jsx`, `src/components/SwipeInput.jsx`, `src/components/ScrollPicker.jsx`, `src/hooks/useSwipeStep.js` | Gesture geser bentrok dengan scroll vertikal HP |
| Dashboard Nutrisi & Riwayat | `DashboardTab` & `HistoryTab` → Agregasi target vs asupan → `RingChart`, `NutritionChart`, `PanoramicSlider` | `src/pages/DashboardTab.jsx`, `src/pages/HistoryTab.jsx`, `src/components/RingChart.jsx`, `src/components/NutritionChart.jsx`, `src/components/PanoramicSlider.jsx` | Tanggal lintas timezone atau bulan kosong |

## Modul Database Makanan, Resep & Masak
| Fitur | Pipeline (UI → Logic → Data/Sync) | File Kunci | Titik Rawan |
|---|---|---|---|
| Database TKPI & Cari API | `FoodDbTab` → Cari lokal (`foodDatabase`, `tkpi`) + `apiSearch` + konversi `urtMapping` → Pilih porsi | `src/pages/FoodDbTab.jsx`, `src/data/foodDatabase.js`, `src/data/tkpi.js`, `src/utils/apiSearch.js`, `src/utils/urtMapping.js` | Satuan URT tidak terpetakan ke gram valid |
| Builder Resep & Sesi Masak | `RecipeBuilder` & `RecipeDetail` → Jalankan `CookingSession` dengan timer, audio & wake lock → Log makan | `src/components/RecipeBuilder.jsx`, `src/components/RecipeDetail.jsx`, `src/components/RecipeBits.jsx`, `src/components/CookingSession.jsx`, `src/hooks/useCookTimers.js`, `src/hooks/useWakeLock.js`, `src/utils/audio.js` | Timer mati di background atau audio trigger IDM |
| Builder Suplemen & Obat | `SupplementBuilder` / `MedicineBuilder` → Jadwal dosis & mikronutrien → `food_logs` & notifikasi | `src/components/SupplementBuilder.jsx`, `src/components/MedicineBuilder.jsx` | Dosis harian terhitung ganda di nutrisi |

## Modul AI Coach Lomy & Vision
| Fitur | Pipeline (UI → Logic → Data/Sync) | File Kunci | Titik Rawan |
|---|---|---|---|
| Chat AI Coach Lomy & NLP | `CoachLomyFloat` / `LomyAIChat` → `nlpParser` / `lomealAiChat` → `ai_sessions` + saran aksi | `src/components/CoachLomyFloat.jsx`, `src/components/LomyAIChat.jsx`, `src/components/LomyChat.jsx`, `src/utils/aiFood.js`, `src/utils/nlpParser.js`, `src/utils/aiWakeLock.js`, `src/utils/renderMiniMarkdown.jsx` | Halusinasi kalori saat makanan tak dikenali (`lowConfidence`) |
| Vision Foto Makanan & Crop | `AttachmentMenu` + `nativeCamera` → Crop/edit gambar → `lomealAiVision` + upload Cloudinary/Storage | `src/components/AttachmentMenu.jsx`, `src/components/ImageCropperModal.jsx`, `src/components/ImageEditorModal.jsx`, `src/utils/nativeCamera.js`, `src/utils/cloudinary.js` | Foto besar gagal upload atau hasil JSON parse rusak |
| Cloud Functions AI & Tren | Callable `lomealAiChat`/`lomealAiVision` & cron `lomealTrendCatcher` → Vertex/Gemini → Respon JSON ketat | `functions/index.js` | Melebihi kuota atau guard domain nutrisi bocor |

## Modul Program Diet, Biometrik & Medis
| Fitur | Pipeline (UI → Logic → Data/Sync) | File Kunci | Titik Rawan |
|---|---|---|---|
| Onboarding, Kuesioner & Target | `OnboardingFlow` + `DietQuestionnaireModal` → Hitung BMR/TDEE & target di `ProgramTab` → `lomeal_users` | `src/pages/OnboardingFlow.jsx`, `src/components/DietQuestionnaireModal.jsx`, `src/components/SharedDietSteps.jsx`, `src/pages/ProgramTab.jsx`, `src/components/TargetSettingsModal.jsx` | Target kalori ekstrem atau konsen medis terlewat |
| Hasil Lab & Kondisi Medis | `LabResultsCard` → Cocokkan panel lab & kondisi medis → Sesuaikan batas makro/mikro aman | `src/components/LabResultsCard.jsx`, `src/data/labPanels.js`, `src/data/medicalConditions.js` | Klaim diagnosis medis melanggar AI domain lock |
| Sync Biometrik, HC & LoGym | `BiometricSettingsModal` → Baca berat/aktivitas Health Connect & data LoGym → Kalibrasi TDEE | `src/components/BiometricSettingsModal.jsx`, `src/utils/biometricSync.js`, `src/utils/healthConnect.js`, `src/utils/lyfitSync.js`, `src/utils/storageLogym.js` | Pingpong berat badan atau kalori terbakar double-count |

## Modul Sinkronisasi Lintas-App (Domus & Darka)
| Fitur | Pipeline (UI → Logic → Data/Sync) | File Kunci | Titik Rawan |
|---|---|---|---|
| Potong Stok Kulkas `domus_items` | Selesai masak / catat bahan → `runTransaction` konversi satuan → Kurangi `qtyValue` & update `status` | `src/utils/domusSync.js`, `src/utils/recipeStock.js`, `src/utils/stockConverter.js` | Stok negatif atau `quantity` vs `qtyValue` tidak identik |
| Inbox Belanja dari Darka | `InboxProcessor` → Subscribe `darka_shared_items` → Klaim ke log/stok; cek `previousStatus === 'claimed'` | `src/components/InboxProcessor.jsx` | Revisi Darka mengubah food log masa lalu secara diam-diam |

## Modul Komunitas, Admin & Sistem
| Fitur | Pipeline (UI → Logic → Data/Sync) | File Kunci | Titik Rawan |
|---|---|---|---|
| Sosial, Follow, Notif & Admin | `SocialHub` + `CreatePostModal` + `NotificationPanel` → API komunitas/moderasi → `AdminDashboard` | `src/pages/SocialHub.jsx`, `src/components/SocialFeed.jsx`, `src/components/CreatePostModal.jsx`, `src/components/FollowListModal.jsx`, `src/components/NotificationPanel.jsx`, `src/utils/communityApi.js`, `src/utils/followApi.js`, `src/utils/moderationApi.js`, `src/pages/AdminDashboard.jsx`, `src/data/achievements.js` | Query feed tanpa `limit()` atau hapus post tak konfirmasi |
| Auth, Profil, Bahasa & Legal | `AuthPage` / `ProfilePage` / `SettingsPage` → Multi-bahasa, tema & legal → `lomeal_users` & `hexa_profiles` | `src/pages/AuthPage.jsx`, `src/components/ProfilePage.jsx`, `src/pages/SettingsPage.jsx`, `src/components/LegalModal.jsx`, `src/i18n.js`, `src/theme.js` | Key i18n hilang saat ganti bahasa |
| Notifikasi, Back-Stack & OTA | `notifications` + `useBackClose` + `RootErrorBoundary` + timer `notifyAppReady()` 7s → `update_0118.zip` | `src/utils/notifications.js`, `src/hooks/useBackClose.js`, `src/utils/backCloseStack.js`, `src/components/RootErrorBoundary.jsx`, `src/components/TabErrorBoundary.jsx`, `src/components/UpdaterAlert.jsx`, `src/components/PwaInstallPrompt.jsx`, `scripts/build-ota.js`, `scripts/release.js` | Hilang jembatan `update_0118.zip` bikin APK lama gagal OTA |
