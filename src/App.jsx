import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { onAuthStateChanged, signOut, deleteUser } from 'firebase/auth';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import { buildTheme } from './theme';
import { buildHexaPrefsPatch, resolveLangForApp, resolveThemeForApp, shouldApplyRemotePref } from './utils/hexaPrefs';
import { getLocalYMD, getMonthKey, computeAge, MEAL_SESSIONS, DEFAULT_SESSION_TIMES, macroText } from './data/constants';
import {
  subscribeLomealProfile, saveLomealProfile,
  subscribeMonth, getMonth, saveDay as saveDayFs,
  subscribeRecipes, saveRecipes,
  subscribeMealPreps, saveMealPreps,
  subscribeCustomFoods, saveCustomFoods,
  subscribeInbox, markInboxClaimed,
  deleteAllUserData, setUsageRecorder,
} from './utils/foodLog';
import { recordFoodUsage } from './utils/foodUsage';
import { subscribeDomusItems, subscribeDomusLocations } from './utils/domusSync';
import { fetchLyfitProfile, extractLyfitDay, subscribeLyfitYear, subscribeLyfitProfile, fetchLyfitYear } from './utils/lyfitSync';
import {
  pushBiometricsToLogym, pushDailyTotalsToLogym, pushPreferencesToLogym, pushTargetsToLogym, pushNutritionBioToLogym,
  pushNutritionBatchToLogym, extractDayCaffeineLogs,
} from './utils/biometricSync';
import { hcAvailable, hcRequestPermissions, hcReadBurnedCalories, hcReadTodayActivity, hcWriteNutrition, hcWriteHydration, hcBackfillBurnedCalories, hcCheckStatus } from './utils/healthConnect';
import { computeDayTotals, calcTargets, calcBMR, calcTEF, calcDynamicTarget, calcDynamicTargets } from './data/nutrition';
import { generateDietRecipe, buildAiRecipe, buildRecipeProfileInput } from './utils/aiFood';
import { Capacitor, registerPlugin } from '@capacitor/core';

// Plugin lokal native Android: streaming byte APK langsung ke PackageInstaller.Session
const ApkInstaller = registerPlugin('ApkInstaller');
import { App as CapacitorApp } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import { COOK_NOTIF_ONGOING } from './hooks/useCookTimers';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import useDialog from './hooks/useDialog';
import useToast from './hooks/useToast';
import { clearAll as clearAllBackCloseables, closeTopModal } from './utils/backCloseStack';
import { initNotificationChannels, requestNotificationPermission, sendLocalNotification } from './utils/notifications';
import { registerFcmToken, setupPushNotificationListener } from './utils/fcmPush';
import { subscribeLomealAiJobs, retryLomealAiJob, dismissLomealAiJob } from './utils/aiJobs';

const MEAL_REMINDER_ID = 1001;
const TAB_ORDER = ['dashboard', 'log', 'history', 'program', 'fooddb'];

import Header from './components/Header';
import BottomNav from './components/BottomNav';
import PwaInstallPrompt from './components/PwaInstallPrompt';
import AuthPage from './pages/AuthPage';
import OnboardingFlow from './pages/OnboardingFlow';
import DashboardTab from './pages/DashboardTab';
import LogTab from './pages/LogTab';
import HistoryTab from './pages/HistoryTab';
import ProgramTab from './pages/ProgramTab';
import FoodDbTab from './pages/FoodDbTab';
import SocialHub from './pages/SocialHub';
import SettingsPage from './pages/SettingsPage';
import NotificationPanel from './components/NotificationPanel';
import UpdaterAlert from './components/UpdaterAlert';
import CoachLomyFloat from './components/CoachLomyFloat';
import LomyAIChat from './components/LomyAIChat';
import TabErrorBoundary from './components/TabErrorBoundary';
import { createCommunityPost } from './utils/communityApi';
import { useI18n, useDomPhraseTranslator } from './utils/i18n';

const AppContent = ({ user, profile, logymUser, onLogout }) => {
  const settings = profile?.settings || {};
  const theme = settings.theme || 'dark';
  const language = settings.language || 'ID';
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const langRef = useRef(language);
  langRef.current = language;
  const hexaPrefsAppliedRef = useRef({ themeAt: 0, langAt: 0 });
  const t = buildTheme(theme);
  const lang = useI18n(language);
  useDomPhraseTranslator(language, lang.phrases, lang.templates);
  const location = useLocation();
  const navigate = useNavigate();
  // Pindah tab lewat bottom-nav (bukan tombol back) HARUS nutup modal/sheet yang lagi
  // kebuka juga — kalau enggak, entri history dummy punya modal itu ketinggalan di
  // belakang navigasi tab, dan tombol back berikutnya bisa nyasar balik ke tab ini.
  useEffect(() => { clearAllBackCloseables(); }, [location.pathname]);

  // Tombol back hardware Android di-intercept native SEBELUM sampai ke DOM — gak ada
  // popstate yang kepicu sama sekali, jadi mekanisme pushState/popstate di backCloseStack.js
  // (yang udah beres buat PWA) gak pernah kesentuh di APK tanpa listener ini. Tanpa listener
  // terdaftar, default Capacitor begitu WebView-nya gak punya history buat di-goBack() adalah
  // langsung nutup Activity-nya — itu sebabnya APK selama ini kerasa "back = keluar app",
  // beda dari PWA yang emang jalan lewat browser back beneran.
  // Urutan standar Android: tutup modal yang lagi kebuka dulu → kalau gak ada, lompat ke
  // Dashboard (tab utama) dulu kalau lagi di tab lain → baru kalau udah di Dashboard dan gak
  // ada apa-apa lagi yang bisa ditutup, baru keluar app.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let listenerHandle;
    CapacitorApp.addListener('backButton', () => {
      if (closeTopModal()) return;
      if (location.pathname !== '/dashboard') { navigate('/dashboard'); return; }
      CapacitorApp.exitApp();
    }).then((handle) => { listenerHandle = handle; });
    return () => listenerHandle?.remove();
  }, [location.pathname, navigate]);
  const { dialog, showAlert, showConfirm, showPrompt } = useDialog(theme === 'dark');
  const { toastPortal, showToast } = useToast(theme === 'dark');
  const pathnameRef = useRef(location.pathname);
  pathnameRef.current = location.pathname;
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  const [socialOpen, setSocialOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [pendingApplyJob, setPendingApplyJob] = useState(null);
  const [otaState, setOtaState] = useState({ open: false, force: false, url: '', version: '', notes: '', is_apk: false, apkSize: 0 });
  // __APP_VERSION__ di-inject dari package.json oleh vite (lihat vite.config.js).
  const [currentVer, setCurrentVer] = useState(__APP_VERSION__);

  // Inisialisasi channel notifikasi prioritas tinggi, izin notifikasi, & listener push tap
  useEffect(() => {
    initNotificationChannels();
    requestNotificationPermission().catch(() => {});
    const unsubPush = setupPushNotificationListener((data) => {
      if (data?.targetTab) {
        navigate(data.targetTab);
      } else {
        navigate('/log');
      }
      if (data?.type === 'ai_job_ready' || data?.type === 'ai_job_failed') {
        setNotificationsOpen(true);
      }
    });
    return () => unsubPush?.();
  }, [navigate]);

  useEffect(() => {
    if (!user?.uid) return;
    registerFcmToken(db, user.uid, 'lomeal');
  }, [user?.uid]);

  useEffect(() => {
    const isNative = Capacitor.isNativePlatform();
    // notifyAppReady() sudah dipanggil di main.jsx (paling awal, sebelum nunggu
    // login/profil) — lihat komentar di sana kenapa itu gak boleh nunggu sampai sini.

    // SATU jalur cek untuk PWA dan APK: sama-sama baca /ota/version.json.
    // Di web dulu deteksinya nebeng service worker, jadi tidak pernah tahu nomor versi
    // dan tidak bisa dipaksa — sekarang dua-duanya pakai sumber yang sama.
    // Path relatif di web (dev tidak punya /ota -> 404, aman); native butuh URL absolut.
    const otaUrl = isNative ? 'https://lomeal.web.app/ota/version.json' : '/ota/version.json';

    const checkOta = async () => {
      try {
        // __APP_VERSION__ di-inject vite saat build, jadi nilainya ikut di dalam setiap bundle
        // dan SELALU menggambarkan kode yang benar-benar dieksekusi — termasuk kalau Capgo
        // rollback ke bundle bawaan. Sengaja TIDAK pakai CapacitorUpdater.current(): itu cuma
        // melaporkan label yang diberi saat download, yang bisa beda dari isi bundle-nya
        // (mis. jembatan update_0118.zip yang isinya build terbaru) dan bikin unduh ulang sia-sia.
        const installedVer = __APP_VERSION__;
        setCurrentVer(installedVer);

        const res = await fetch(`${otaUrl}?t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) {
          const contentType = res.headers.get('content-type');
          if (!contentType || !contentType.includes('application/json')) {
            setOtaState(prev => ({ ...prev, open: false }));
            return;
          }
          const data = await res.json();

          // Sengaja !== bukan >: mem-publish versi lama = rollback, dan itu harus ikut terkirim.
          // Jika rilis khusus APK tapi dibuka di Web/PWA, abaikan
          if (data.is_apk && !isNative) {
            setOtaState(prev => ({ ...prev, open: false }));
            return;
          }

          if (data.ota_version && data.ota_version !== installedVer) {
            const dismissed = localStorage.getItem('lomeal_dismissed_ota');
            if (dismissed === data.ota_version && !data.is_forced) {
              setOtaState(prev => ({ ...prev, open: false }));
              return;
            }
            console.log(`[OTA] Update available: ${installedVer} to ${data.ota_version} (is_apk=${!!data.is_apk})`);
            setOtaState({
              open: true,
              version: data.ota_version,
              url: data.ota_url,
              notes: data.release_notes || 'Pembaruan baru tersedia.',
              force: !!data.is_forced,
              is_apk: !!data.is_apk,
              apkSize: Number(data.apk_size) || 0,
            });
          } else {
            setOtaState(prev => ({ ...prev, open: false }));
          }
        }
      } catch (err) {
        // Silently ignore OTA errors in dev or offline
      }
    };

    checkOta();

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') checkOta();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', checkOta);
    const poll = setInterval(checkOta, 15 * 1000);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', checkOta);
      clearInterval(poll);
    };
  }, []);

  const [downloadProgress, setDownloadProgress] = useState(null);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let dlListener;
    CapacitorUpdater.addListener('download', (info) => {
      setDownloadProgress(Math.round(info.percent));
    }).then(l => dlListener = l);

    let apkListener;
    if (Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('ApkInstaller')) {
      ApkInstaller.addListener('apkInstall', (info) => {
        if (info?.state === 'downloading') {
          setDownloadProgress(Math.round(info.percent || 0));
        } else if (info?.state === 'installing' || info?.state === 'prompt') {
          setDownloadProgress(100);
        } else if (info?.state === 'success') {
          setDownloadProgress(null);
        } else if (info?.state === 'failed') {
          setDownloadProgress(null);
          showAlert(info?.message || 'Pemasangan pembaruan dibatalkan atau gagal.', { title: 'Update Gagal' });
        }
      }).then(l => { apkListener = l; }).catch(() => {});
    }

    return () => {
      if (dlListener) dlListener.remove();
      if (apkListener) apkListener.remove();
    };
  }, []);

  const handleUpdate = async () => {
    localStorage.removeItem('lomeal_dismissed_ota');

    const isApkRelease = otaState.is_apk || !otaState.url.toLowerCase().endsWith('.zip');

    // Jalur In-App Installer (seperti doctoid): Pasang langsung dari dalam aplikasi
    if (isApkRelease) {
      if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
        if (!Capacitor.isPluginAvailable('ApkInstaller')) {
          const ok = await showConfirm(
            'Versi terpasang adalah biner lama yang belum mendukung pemasangan langsung di dalam aplikasi. Lanjutkan mengunduh versi terbaru? Jika muncul "App not installed", hapus aplikasi lama dulu lalu pasang kembali (data akun tetap aman di cloud).',
            { title: 'Perlu Pemasangan Ulang', confirmText: 'Lanjutkan', cancelText: 'Nanti' }
          );
          if (ok) window.open(otaState.url, '_system');
          return;
        }
        setDownloadProgress(0);
        try {
          const res = await ApkInstaller.install({ url: otaState.url, expectedSize: otaState.apkSize || -1 });
          if (res?.needsPermission) {
            setDownloadProgress(null);
            await showAlert('Android memerlukan izin untuk memasang pembaruan langsung di dalam aplikasi. Aktifkan "Izinkan dari sumber ini" pada layar setelan yang terbuka, lalu tekan Update Sekarang lagi.', { title: 'Izin Diperlukan' });
            await ApkInstaller.openInstallSettings();
            return;
          }
          return;
        } catch (err) {
          console.error('[Updater] ApkInstaller gagal:', err);
          setDownloadProgress(null);
          showAlert('Gagal memulai pemasangan langsung. Periksa koneksi internetmu lalu coba lagi.', { title: 'Update Gagal' });
          return;
        }
      }

      window.open(otaState.url, '_blank');
      return;
    }

    // Web: index.html di-serve NetworkFirst, reload biasa
    if (!Capacitor.isNativePlatform()) {
      setDownloadProgress(0);
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg?.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      window.location.reload();
      return;
    }

    // OTA Bundle Zip via Capgo
    try {
      setDownloadProgress(0);
      const bundle = await CapacitorUpdater.download({
        url: otaState.url,
        version: otaState.version,
      });
      await CapacitorUpdater.set(bundle);
    } catch (err) {
      console.error('OTA Update failed:', err);
      setDownloadProgress(null);
      if (otaState.force) {
        showAlert('Gagal mengunduh pembaruan. Periksa koneksi internetmu lalu coba lagi.', { title: 'Update gagal' });
      } else {
        showToast('Gagal mengunduh pembaruan.', 'error');
      }
    }
  };



  // Draft Smart Input Lomy Lomeal (LogTab) diangkat ke sini (bukan state lokal LogTab) supaya
  // tetap ada kalau user pindah tab lain lalu balik lagi — react-router unmount komponen tab
  // yang tidak aktif, jadi state lokal bakal hilang kalau disimpan di LogTab.
  const [chatText, setChatText] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiAbortController, setAiAbortController] = useState(null);
  const [aiResult, setAiResult] = useState(null);
  const [aiTargetSession, setAiTargetSession] = useState('lunch');

  useEffect(() => {
    try { localStorage.removeItem('lomeal_pending_ai_result'); } catch {}
  }, []);

  // Munculkan toast notifikasi saat scan selesai saat user sedang di tab lain
  const prevAiScanningRef = useRef(false);
  useEffect(() => {
    const isNowReady = !aiBusy && !!aiResult && !aiResult.isScanning && (aiResult.foods?.length || 0) > 0;
    if (prevAiScanningRef.current && isNowReady && location.pathname !== '/log') {
      showToast('Analisis selesai, cek di tab Catat.', 'success');
    }
    prevAiScanningRef.current = aiBusy || !!aiResult?.isScanning;
  }, [aiBusy, aiResult, location.pathname, showToast]);

  // Coach Lomy Floating AI Chat states
  const [isLomyChatOpen, setIsLomyChatOpen] = useState(false);
  const [hasUnreadLomyChat, setHasUnreadLomyChat] = useState(false);
  const [lomyAvatarOrigin, setLomyAvatarOrigin] = useState(null);

  const todayYmd = getLocalYMD();
  const path = location.pathname.substring(1) || 'dashboard';
  const setActiveTab = (tabId, swipeDir = null) => navigate(`/${tabId}`, { state: { swipeDir } });

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.dir = lang.rtl ? 'rtl' : 'ltr';
    document.body.className = `${t.bgApp} ${t.textMain}`;

    const themeColor = isDark ? '#070a08' : '#f0f7f2';
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', themeColor);
  }, [theme, t, lang.rtl]);

  // (visualViewport listener dihapus karena kurang stabil saat mengetik di Android)

  // Sentral recompute target (kkal/makro) tiap ada patch profil — sebelumnya tiap
  // modal/halaman yang nulis field penentu target (weight/dob/dietGoal/pace/dietProfile/dst)
  // harus INGET manggil calcTargets sendiri-sendiri, dan yang lupa ninggalin dashboard
  // nunjukin angka basi (kejadian nyata di TargetSettingsModal, BiometricSettingsModal,
  // ProfilePage — 3 tempat beda, bug yang sama). Taro di sini sekali biar semua caller,
  // yang sekarang maupun yang nanti ditambah, otomatis kena tanpa perlu inget-inget lagi.
  // (Sinkron identitas fisik ke/dari Logym itu sendiri sudah ditangani effect terpisah di
  // bawah — subscribeLyfitProfile/pushBiometricsToLogym, lihat utils/lyfitSync.js &
  // utils/biometricSync.js — saveProfilePatch di sini gak perlu tahu soal Logym sama sekali.)
  const saveProfilePatch = useCallback((patch) => {
    const merged = {
      ...profile,
      ...patch,
      physical: { ...(profile?.physical || {}), ...(patch.physical || {}) },
      targets: { ...(profile?.targets || {}), ...(patch.targets || {}) },
    };
    const physical = merged.physical;
    const targets = calcTargets({
      ...physical,
      age: computeAge(physical.dob),
      fromLogym: !!(physical.fromLogym || logymUser),
      logymUser: !!logymUser,
      activityLevel: merged.activityLevel,
      dietGoal: merged.dietGoal,
      dietProfile: merged.dietProfile,
      pace: merged.pace,
      customDeltaKcal: merged.customDeltaKcal,
      customProteinPerKg: merged.customProteinPerKg,
      medicalHistory: merged.medicalHistory,
      waterGoal: merged.targets.waterGoal,
    });
    return saveLomealProfile(user.uid, { ...patch, targets });
  }, [user, profile, logymUser]);
  const updateSetting = useCallback((key, value) => {
    const res = saveProfilePatch({ settings: { [key]: value } });
    if (user?.uid && (key === 'theme' || key === 'language')) {
      const now = Date.now();
      const patch = buildHexaPrefsPatch(key === 'theme' ? { theme: value, now } : { lang: value, now });
      if (patch) {
        if (key === 'theme') hexaPrefsAppliedRef.current.themeAt = now;
        else hexaPrefsAppliedRef.current.langAt = now;
        setDoc(doc(db, 'hexa_profiles', user.uid), { uid: user.uid, ...patch }, { merge: true }).catch(() => {});
      }
    }
    return res;
  }, [saveProfilePatch, user?.uid]);

  useEffect(() => {
    if (!user?.uid) return undefined;
    return onSnapshot(doc(db, 'hexa_profiles', user.uid), (snap) => {
      if (!snap.exists()) return;
      const prefs = snap.data()?.prefs;
      if (!prefs) return;
      const nextSettings = {};
      if (shouldApplyRemotePref(prefs.themeUpdatedAt, hexaPrefsAppliedRef.current.themeAt)) {
        const prefersDark = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)')?.matches !== false;
        const nextTheme = resolveThemeForApp(prefs.theme, { supportsSystem: false, prefersDark });
        if (nextTheme) {
          hexaPrefsAppliedRef.current.themeAt = prefs.themeUpdatedAt;
          if (nextTheme !== themeRef.current) nextSettings.theme = nextTheme;
        }
      }
      if (shouldApplyRemotePref(prefs.langUpdatedAt, hexaPrefsAppliedRef.current.langAt)) {
        const nextLang = resolveLangForApp(prefs.lang, ['ID', 'EN']);
        if (nextLang) {
          hexaPrefsAppliedRef.current.langAt = prefs.langUpdatedAt;
          if (nextLang !== langRef.current) nextSettings.language = nextLang;
        }
      }
      if (Object.keys(nextSettings).length > 0) {
        saveProfilePatch({ settings: nextSettings });
      }
    }, () => {});
  }, [user?.uid, saveProfilePatch]);

  // Dipasang sekali; makeEntry memanggilnya dari SEMUA jalur pencatatan (picker, parser teks,
  // foto, resep, inbox) supaya hitungan "Terfavorit"/"Terpopuler" tidak bocor lagi.
  useEffect(() => {
    if (!user?.uid) return setUsageRecorder(null);
    setUsageRecorder((foodId) => {
      const prev = profile?.foodUsage?.[foodId] || { count: 0, lastUsed: 0 };
      const entry = { count: prev.count + 1, lastUsed: Date.now() };
      recordFoodUsage(foodId, { uid: user.uid });
      saveProfilePatch({ foodUsage: { ...(profile?.foodUsage || {}), [foodId]: entry } });
    });
    return () => setUsageRecorder(null);
  }, [user?.uid, profile?.foodUsage, saveProfilePatch]);

  // --- Log harian: subscribe per-bulan, digabung jadi satu daysMap ---
  const [monthsData, setMonthsData] = useState({});
  const unsubsRef = useRef({});
  // ponytail: cap listener bulan aktif ke 4 (LRU) — tanpa ini, user yg scroll histori
  // bertahun-tahun numpuk onSnapshot yang gak pernah dilepas, biaya read Firestore nambah terus.
  const MAX_MONTH_LISTENERS = 4;
  const monthOrderRef = useRef([]);
  const ensureMonth = useCallback((monthKey) => {
    if (!user) return;
    if (unsubsRef.current[monthKey]) {
      monthOrderRef.current = [...monthOrderRef.current.filter((k) => k !== monthKey), monthKey];
      return;
    }
    unsubsRef.current[monthKey] = subscribeMonth(user.uid, monthKey, (days) => {
      setMonthsData((prev) => ({ ...prev, [monthKey]: days }));
    });
    monthOrderRef.current = [...monthOrderRef.current, monthKey];

    const todayMonthKey = getMonthKey(todayYmd);
    while (monthOrderRef.current.length > MAX_MONTH_LISTENERS) {
      const evictIdx = monthOrderRef.current.findIndex((k) => k !== todayMonthKey);
      if (evictIdx === -1) break;
      const [evictKey] = monthOrderRef.current.splice(evictIdx, 1);
      unsubsRef.current[evictKey]?.();
      delete unsubsRef.current[evictKey];
      setMonthsData((prev) => { const next = { ...prev }; delete next[evictKey]; return next; });
    }
  }, [user, todayYmd]);

  useEffect(() => {
    ensureMonth(getMonthKey(todayYmd));
    return () => {
      Object.values(unsubsRef.current).forEach((unsub) => unsub());
      unsubsRef.current = {};
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const daysMap = useMemo(() => Object.assign({}, ...Object.values(monthsData)), [monthsData]);

  // Proactive Insight kalkulator harian Lomy
  const nutritionInsight = useMemo(() => {
    const todayData = daysMap?.[todayYmd];
    const targets = profile?.targets || {};
    if (!todayData || !targets.kcal) return null;

    let totalKcal = 0;
    let totalProtein = 0;
    let totalWater = Number(todayData.waterMl || 0);

    for (const items of Object.values(todayData.meals || {})) {
      for (const item of items || []) {
        totalKcal += Number(item.nutrition?.kcal || 0);
        totalProtein += Number(item.nutrition?.protein || 0);
      }
    }

    const proteinTarget = Number(targets.protein || 0);
    const kcalTarget = Number(targets.kcal || 0);

    if (proteinTarget > 0 && totalProtein < proteinTarget * 0.7) {
      const sisa = Math.round(proteinTarget - totalProtein);
      return {
        title: 'Target Protein',
        message: `Hari ini kamu masih butuh ~${sisa}g protein lagi untuk capai target optimalmu!`
      };
    }

    if (totalWater > 0 && totalWater < 1500) {
      return {
        title: 'Hidrasi Tubuh',
        message: `Air minummu hari ini baru ${(totalWater / 1000).toFixed(1)}L. Yuk cukupi hidrasi tubuhmu!`
      };
    }

    if (kcalTarget > 0 && totalKcal < kcalTarget * 0.6) {
      const sisaKcal = Math.round(kcalTarget - totalKcal);
      return {
        title: 'Energi Hari Ini',
        message: `Kalorimu masih sisa ~${sisaKcal} kkal hari ini. Mau rekomendasi camilan sehat?`
      };
    }

    return null;
  }, [daysMap, profile, todayYmd]);

  // Setelah tiap simpan hari, ikut tulis ke Health Connect (fire-and-forget) kalau tersambung.
  const dashboardLyfitTodayRef = useRef(null);
  const saveDay = useCallback(async (ymd, dayData) => {
    // Snapshot target LIVE hari ini nempel ke record hari itu — begitu tanggalnya lewat,
    // gak disentuh lagi efek manapun, otomatis jadi arsip (target beda di masa depan gak
    // mengubah riwayat). Cuma di-refresh selama hari itu masih todayYmd.
    const dataToSave = (ymd === todayYmd && profile?.targets)
      ? { ...dayData, targetSnapshot: profile.targets }
      : dayData;
    // Update lokal SEGERA (optimistic) — daysMap datang dari onSnapshot yang butuh round-trip
    // network untuk kembali. Tanpa ini, dua saveDay() beruntun (mis. tap tambah 2x cepat)
    // sama-sama baca `day` lama dari closure dan yang kedua menimpa balik yang pertama.
    const monthKey = getMonthKey(ymd);
    setMonthsData((prev) => ({ ...prev, [monthKey]: { ...(prev[monthKey] || {}), [ymd]: dataToSave } }));
    try {
      await saveDayFs(user.uid, ymd, dataToSave);
    } catch (e) {
      await showAlert(`Gagal menyimpan perubahan: ${e.message}. Coba lagi.`);
      return;
    }
    if (settings.healthConnectEnabled) {
      hcWriteNutrition(ymd, dayData?.meals || {}).catch(() => {});
      if (dayData?.water !== undefined) hcWriteHydration(ymd, dayData.water).catch(() => {});
    }
    // Kalori-dimakan dikirim ke Logym untuk SEMUA hari yang berubah — bukan cuma hari ini.
    // pushDailyTotalsToLogym → lomealSync.today (dashboard Lomeal ringkas di Logym)
    // pushNutritionBioToLogym → bioData.nutritionCalories (grafik bio Logym sinkron sama Lomeal)
    if (logymUser) {
      const mealsCount = Object.values(dayData?.meals || {}).reduce((sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0), 0);
      // Tanggal depan = rencana, belum dimakan — sama seperti yang ditampilkan tab Catat.
      // Tanpa argumen kedua ini, makanan yang dijadwalkan besok langsung dikirim ke Logym
      // seolah sudah masuk perut.
      const dayTotals = computeDayTotals(dayData, ymd <= todayYmd);
      const caffeineLogs = extractDayCaffeineLogs(dayData, ymd <= todayYmd);
      if (ymd === todayYmd) {
        const dynamicToday = calcDynamicTarget(profile?.targets, dashboardLyfitTodayRef.current?.burnedKcal, profile?.physical?.gender || profile?.gender);
        pushDailyTotalsToLogym(logymUser.uid, ymd, dayTotals, mealsCount, dynamicToday, caffeineLogs).catch(() => {});
      }
      pushNutritionBioToLogym(logymUser.uid, ymd, dayTotals, caffeineLogs).catch(() => {});
    }
  }, [user, settings.healthConnectEnabled, logymUser, todayYmd, profile?.targets, showAlert]);

  // TAMBAL LUBANG kalori-dimakan di Logym, 12 bulan ke belakang.
  //
  // Kenapa perlu: saveDay cuma mendorong hari yang BARU DIEDIT. Hari yang dicatat sebelum jalur
  // itu ada, atau yang push-nya gagal saat offline, tidak pernah terisi sendiri.
  //
  // Bulan diambil langsung dari Firestore, BUKAN dari daysMap. daysMap cuma berisi bulan yang
  // listener-nya sedang hidup — dibatasi 4 (LRU) dan saat boot cuma bulan berjalan. Versi lama
  // fungsi ini membaca daysMap, jadi tombol "sinkron semua" praktis cuma menyinkronkan bulan ini.
  //
  // Yang sudah benar di Logym dilewati: satu getDoc per tahun buat tahu hari mana yang bolong,
  // lalu SATU tulisan per tahun buat sisanya. Jadi jalan kedua (dan seterusnya) nulis nol byte.
  const syncAllNutritionToLogym = useCallback(async () => {
    if (!logymUser) return 0;
    // 1. Kumpulkan kalori Lomeal 12 bulan ke belakang.
    const lomealKcal = {};
    for (let i = 0; i < 12; i++) {
      const d = new Date(`${todayYmd}T12:00:00`);
      d.setDate(1);
      d.setMonth(d.getMonth() - i);
      const mk = getMonthKey(getLocalYMD(d));
      const days = monthsData[mk] || await getMonth(user.uid, mk);
      Object.entries(days || {}).forEach(([ymd, dayData]) => {
        // Argumen kedua WAJIB: tanpa itu makanan yang dijadwalkan besok ikut terkirim seolah
        // sudah masuk perut (lihat catatan di saveDay).
        const kcal = computeDayTotals(dayData, ymd <= todayYmd).kcal;
        if (kcal > 0) lomealKcal[ymd] = kcal;
      });
    }

    // 2. Buang yang di Logym sudah benar, lalu tulis sisanya satu kali per tahun.
    const tahun = [...new Set(Object.keys(lomealKcal).map((ymd) => ymd.slice(0, 4)))];
    let tertambal = 0;
    for (const year of tahun) {
      const logymYear = await fetchLyfitYear(logymUser.uid, year);
      const bolong = {};
      Object.entries(lomealKcal).forEach(([ymd, kcal]) => {
        if (!ymd.startsWith(year)) return;
        if (Number(logymYear?.[ymd]?.bioData?.nutritionCalories) === Math.round(kcal)) return;
        bolong[ymd] = kcal;
      });
      tertambal += await pushNutritionBatchToLogym(logymUser.uid, year, bolong);
    }
    return tertambal;
  }, [logymUser, user, monthsData, todayYmd]);

  // Jalan sendiri sekali sehari per perangkat. Saat sudah bersih ongkosnya cuma pembacaan
  // (12 getMonth + 1-2 getDoc) dan NOL tulisan — itulah yang bikin aman dijalankan otomatis.
  // Penanda dipasang baru SETELAH selesai (app ditutup di tengah jalan = diulang besok), jadi
  // butuh ref terpisah: `monthsData` ikut deps callback-nya, dan tiap listener bulan yang berbunyi
  // akan menjalankan effect ini lagi sebelum penandanya sempat terpasang.
  const healingNutrition = useRef(false);
  useEffect(() => {
    if (!logymUser || !user || healingNutrition.current) return;
    // Penjaga yang sama dengan tombol manual di SettingsPage: kalau akun Lomeal dan akun Logym
    // beda email, koneksinya sedang salah dan menulis berarti mencampur data dua orang. Di jalur
    // otomatis ini lebih penting lagi — tidak ada user yang membaca dialog konfirmasi.
    if (user.email && logymUser.email && user.email !== logymUser.email) {
      console.warn('[Heal Lomeal] dilewati — akun Lomeal & Logym beda email.');
      return;
    }
    const KEY = 'lomeal_heal_nutrition_last';
    if (localStorage.getItem(KEY) === todayYmd) return;
    healingNutrition.current = true;
    syncAllNutritionToLogym()
      .then((n) => {
        localStorage.setItem(KEY, todayYmd);
        if (n > 0) console.log(`[Heal Lomeal] ${n} hari kalori-dimakan ditambal ke Logym.`);
      })
      .catch((e) => console.warn('[Heal Lomeal] gagal, dicoba lagi nanti:', e))
      .finally(() => { healingNutrition.current = false; });
  }, [logymUser, user, todayYmd, syncAllNutritionToLogym]);

  // --- Resep & custom foods ---
  const [recipes, setRecipes] = useState([]);
  const [mealPreps, setMealPreps] = useState([]);
  const [customFoods, setCustomFoods] = useState([]);
  const [inboxItems, setInboxItems] = useState([]);
  const [aiJobs, setAiJobs] = useState([]);
  const prevJobStatusRef = useRef(new Map());
  const notifiedJobIdsRef = useRef(new Set());

  // --- Domus Inventory ---
  const [domusItems, setDomusItems] = useState([]);
  const [domusLocations, setDomusLocations] = useState([]);

  // Optimistic: update state lokal duluan (sama seperti saveDay) supaya dua aksi beruntun
  // (mis. tambah resep lalu langsung hapus meal-prep) gak saling menimpa lewat closure basi.
  const saveRecipesFn = useCallback(async (items) => {
    setRecipes(items);
    try { await saveRecipes(user.uid, items); } catch (e) { await showAlert(`Gagal menyimpan resep: ${e.message}`); }
  }, [user, showAlert]);
  const saveMealPrepsFn = useCallback(async (items) => {
    setMealPreps(items);
    try { await saveMealPreps(user.uid, items); } catch (e) { await showAlert(`Gagal menyimpan meal-prep: ${e.message}`); }
  }, [user, showAlert]);
  const saveCustomFoodsFn = useCallback(async (items) => {
    setCustomFoods(items);
    try { await saveCustomFoods(user.uid, items); } catch (e) { await showAlert(`Gagal menyimpan custom food: ${e.message}`); }
  }, [user, showAlert]);


  useEffect(() => {
    if (!user) return;
    const unsub1 = subscribeRecipes(user.uid, setRecipes);
    const unsub2 = subscribeCustomFoods(user.uid, setCustomFoods);
    const unsub3 = subscribeMealPreps(user.uid, setMealPreps);
    const unsub4 = subscribeDomusItems(user.uid, setDomusItems);
    const unsub5 = subscribeDomusLocations(user.uid, setDomusLocations);
    const unsub6 = subscribeInbox(user.uid, setInboxItems);
    const unsub7 = subscribeLomealAiJobs(user.uid, (jobs) => {
      setAiJobs(jobs);
      const prevMap = prevJobStatusRef.current;
      jobs.forEach((job) => {
        const prevStatus = prevMap.get(job.id);
        const wasActive = prevStatus === 'queued' || prevStatus === 'processing';
        if (wasActive && !notifiedJobIdsRef.current.has(job.id)) {
          if (job.status === 'ready') {
            notifiedJobIdsRef.current.add(job.id);
            if (pathnameRef.current !== '/log') {
              showToastRef.current('Pemindaian makanan selesai, cek di tab Catat.', 'success');
            }
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
              sendLocalNotification({
                title: 'Pemindaian Makanan Selesai',
                body: 'Ketuk untuk meninjau dan mencatat makananmu.',
                extra: { type: 'ai_job_ready', jobId: job.id, targetTab: '/log' },
              });
            }
          } else if (job.status === 'needs_retry') {
            notifiedJobIdsRef.current.add(job.id);
            if (pathnameRef.current !== '/log') {
              showToastRef.current(job.failMessage || 'Pemindaian tertunda, tersimpan di Inbox.', 'error');
            }
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
              sendLocalNotification({
                title: 'Pemindaian Tertunda',
                body: job.failMessage || 'Disimpan ke Inbox agar bisa dipindai ulang.',
                extra: { type: 'ai_job_failed', jobId: job.id, targetTab: '/log' },
              });
            }
          }
        }
        prevMap.set(job.id, job.status);
      });
    });
    unsubsRef.current.recipes = unsub1;
    unsubsRef.current.customFoods = unsub2;
    unsubsRef.current.mealPreps = unsub3;
    unsubsRef.current.domusItems = unsub4;
    unsubsRef.current.domusLocations = unsub5;
    unsubsRef.current.inboxItems = unsub6;
    unsubsRef.current.aiJobs = unsub7;
    return () => { unsub1(); unsub2(); unsub3(); unsub4(); unsub5(); unsub6(); unsub7(); };
  }, [user]);

  // Share resep ke Social Feed (post type:'recipe').
  const shareRecipe = useCallback(async (recipe) => {
    if (!logymUser) throw new Error('Login dengan Google untuk pakai Social Hub');
    const photos = recipe.photoUrls?.length ? recipe.photoUrls : (recipe.photoUrl ? [recipe.photoUrl] : []);
    const p = recipe.perPortion || {};
    const gizi = p.kcal
      ? `\n${Math.round(p.kcal)} kkal · ${macroText(p)} per porsi`
      : '';
    await createCommunityPost(logymUser.uid, logymUser.displayName, logymUser.photoURL, {
      type: 'recipe',
      text: `${recipe.name}${gizi}`,
      imageUrls: photos,
      recipeName: recipe.name,
      recipeData: recipe,
    });
  }, [logymUser]);

  // --- Sinkronisasi ekosistem Logym: API key cadangan + kartu aktivitas Dashboard ---
  const [logymApiKeys, setLogymApiKeys] = useState([]);
  const [lyfitToday, setLyfitToday] = useState(null);
  const [lyfitYearData, setLyfitYearData] = useState(null);
  useEffect(() => {
    if (!logymUser) { setLogymApiKeys([]); setLyfitToday(null); setLyfitYearData(null); return undefined; }
    fetchLyfitProfile(logymUser.uid).then((p) => setLogymApiKeys(p?.userApiKeys || []));
    const year = new Date().getFullYear();
    const unsub = subscribeLyfitYear(logymUser.uid, year, (yearData) => {
      setLyfitToday(extractLyfitDay(yearData, todayYmd));
      setLyfitYearData(yearData);
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logymUser, todayYmd]);

  useEffect(() => {
    if (lyfitYearData) {
      setLyfitToday(extractLyfitDay(lyfitYearData, todayYmd));
    }
  }, [lyfitYearData, todayYmd]);

  // Sinkronisasi berat/tinggi terbaru dari histori harian Logym (karena Logym 
  // menyimpan data timbangan/progress ke riwayat harian, bukan profil statisnya).
  useEffect(() => {
    if (!lyfitYearData || !profile?.physical) return;
    let latestWeight = null;
    let latestHeight = null;
    
    // Sort tanggal dari awal tahun ke hari ini
    Object.keys(lyfitYearData).sort().forEach(ymd => {
      const bio = lyfitYearData[ymd]?.bioData;
      if (bio?.weight) latestWeight = Number(bio.weight);
      if (bio?.height) latestHeight = Number(bio.height);
    });
    
    const patch = {};
    if (latestWeight && latestWeight !== profile.physical.weight) patch.weight = latestWeight;
    if (latestHeight && latestHeight !== profile.physical.height) patch.height = latestHeight;
    
    if (Object.keys(patch).length > 0) {
      saveProfilePatch({ physical: { ...profile.physical, ...patch } });
    }
  }, [lyfitYearData, profile?.physical, saveProfilePatch]);

  // --- Sinkron biometrik 2-arah dengan Logym (gender/dob/height/weight) ---
  // Lomeal TIDAK PERNAH sentuh kode Logym — 2 arah dicapai lewat listener
  // terus-menerus (Logym→Lomeal, baca logym_users) + tulis langsung ke
  // logym_users (Lomeal→Logym), lihat utils/biometricSync.js.
  // lastSyncedPhysicalRef mencegah ping-pong: kalau nilai baru == yang barusan
  // disinkron (dari arah mana pun), jangan tulis ulang.
  const lastSyncedPhysicalRef = useRef(null);
  const physicalRef = useRef(profile?.physical);
  physicalRef.current = profile?.physical;

  // Mirror biometrik dari Logym (gender/dob/height/weight/activityLevel) — ARAH DATA doang, delta
  // bulking/cutting (nutritionGoal) sekarang murni milik Lomeal (lihat efek pushTargetsToLogym
  // di bawah) jadi gak perlu lagi dibaca balik/dicek kontradiksinya di sini.
  const [logymFastSync, setLogymFastSync] = useState(() => {
    try {
      const cached = localStorage.getItem('__CACHED_LOGYM_FAST_SYNC');
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (!logymUser) {
      setLogymFastSync(null);
      return undefined;
    }
    return subscribeLyfitProfile(logymUser.uid, (p) => {
      if (!p) return;
      if (p.logymSync?.today) {
        setLogymFastSync(p.logymSync.today);
        try {
          localStorage.setItem('__CACHED_LOGYM_FAST_SYNC', JSON.stringify(p.logymSync.today));
        } catch {}
      }
      const incoming = {};
      ['gender', 'dob', 'height', 'weight', 'activityLevel'].forEach((k) => { if (p[k]) incoming[k] = p[k]; });
      if (Object.keys(incoming).length === 0) return;
      const current = physicalRef.current || {};
      const changed = Object.keys(incoming).some((k) => incoming[k] !== current[k]);
      if (!changed) return;
      const merged = { ...current, ...incoming };
      const key = JSON.stringify(merged);
      if (key === lastSyncedPhysicalRef.current) return;
      lastSyncedPhysicalRef.current = key;
      const patch = { physical: merged };
      if (incoming.activityLevel && incoming.activityLevel !== profile?.activityLevel) {
        patch.activityLevel = incoming.activityLevel;
      }
      saveProfilePatch(patch);
    });
  }, [logymUser, profile?.activityLevel, saveProfilePatch]);

  useEffect(() => {
    if (!logymUser || !profile?.physical) return;
    const bioToPush = {
      ...profile.physical,
      activityLevel: profile?.activityLevel || profile?.physical?.activityLevel
    };
    const key = JSON.stringify(bioToPush);
    if (key === lastSyncedPhysicalRef.current) return;
    lastSyncedPhysicalRef.current = key;
    pushBiometricsToLogym(logymUser.uid, bioToPush);
  }, [logymUser, profile?.physical, profile?.activityLevel]);

  // Sync Preferences ke Logym (Diet Profile, Allergies, Activity Level)
  const lastSyncedPreferencesRef = useRef(null);
  useEffect(() => {
    if (!logymUser) return;
    const prefs = { 
      dietProfile: profile?.dietProfile, 
      allergies: profile?.allergies,
      activityLevel: profile?.activityLevel,
    };
    const key = JSON.stringify(prefs);
    if (key === lastSyncedPreferencesRef.current) return;
    lastSyncedPreferencesRef.current = key;
    pushPreferencesToLogym(logymUser.uid, prefs.dietProfile, prefs.allergies, prefs.activityLevel);
  }, [logymUser, profile?.dietProfile, profile?.allergies, profile?.activityLevel]);

  // Target hidup — dihitung ulang tiap fisik/dietGoal/dietProfile/pace berubah (dulu cuma
  // dihitung sekali di onboarding lalu dibekukan selamanya). Nutup celah "ganti Diet Profile
  // di Settings gak ngefek ke target kalori", dan ikut update kalau berat ke-sync dari Logym.
  useEffect(() => {
    const physical = profile?.physical;
    if (!physical?.weight || !physical?.height || !physical?.dob || !physical?.gender) return;
    const age = computeAge(physical.dob);
    const newTargets = calcTargets({ 
      ...physical, age, fromLogym: !!logymUser, logymUser: !!logymUser, 
      activityLevel: profile?.activityLevel || physical?.activityLevel || 'light',
      dietGoal: profile?.dietGoal, 
      dietProfile: profile?.dietProfile, 
      pace: profile?.pace, 
      waterGoal: profile?.targets?.waterGoal, 
      customDeltaKcal: profile?.customDeltaKcal,
      customProteinPerKg: profile?.customProteinPerKg,
      medicalHistory: profile?.medicalHistory 
    });
    if (JSON.stringify(newTargets) === JSON.stringify(profile?.targets)) return;
    saveProfilePatch({ targets: newTargets });
  }, [profile?.physical, profile?.activityLevel, profile?.dietGoal, profile?.dietProfile, profile?.pace, profile?.customDeltaKcal, profile?.customProteinPerKg, profile?.medicalHistory, profile?.targets?.waterGoal, logymUser]);

  // Target kalori/makro → Logym, biar kartu "Kalori Dimakan" Logym baca target dari sini
  // langsung (Logym gak lagi punya preset delta cutting/bulking sendiri).
  // Target kalori/makro disinkronkan ke Logym di bawah setelah dashboardLyfitToday dihitung
  useEffect(() => {
    return; // Sync target kalori dipindah ke bawah setelah dashboardLyfitToday




  }, []);

  // Kunci Lomy efektif: milik Lomeal sendiri (prioritas) + cadangan dari Logym.
  // Jangan pernah array kosong (truthy!) — pass null biar guard `!aiKey` di tab lain tetap benar.
  const effectiveAiKeys = useMemo(() => {
    const own = (settings.userApiKeys || []).filter((k) => k && k.trim());
    const combined = [...own, ...logymApiKeys];
    return combined.length > 0 ? combined : null;
  }, [settings.userApiKeys, logymApiKeys]);

  // --- Health Connect ---
  const [healthAvailable, setHealthAvailable] = useState(false);
  const [hcActivity, setHcActivity] = useState(null); // { steps, burnedKcal }
  useEffect(() => { hcAvailable().then(setHealthAvailable); }, []);

  const refreshHealth = useCallback(() => {
    if (!settings.healthConnectEnabled) {
      setHcActivity(null);
      return;
    }
    hcReadTodayActivity(todayYmd).then((act) => {
      if (act) setHcActivity(act);
    });
  }, [settings.healthConnectEnabled, todayYmd]);

  useEffect(() => {
    refreshHealth();
  }, [refreshHealth]);

  // Listener saat user kembali ke app (foreground/resume) atau tab aktif kembali:
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshHealth();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    let appStateSub = null;
    if (Capacitor.isNativePlatform()) {
      CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) refreshHealth();
      }).then((sub) => { appStateSub = sub; });
    }

    const poll = setInterval(refreshHealth, 10 * 60 * 1000);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (appStateSub) appStateSub.remove();
      clearInterval(poll);
    };
  }, [refreshHealth]);
  // Backfill kalori-terbakar historis — Lomeal sebelumnya gak punya slot per-hari buat ini
  // (cuma live utk hari ini via hcBurnedKcal di atas). `dayData` per-hari itu objek bebas
  // (lihat saveDay/saveDayFs), jadi field baru `burnedKcal` di situ gak butuh migrasi skema.
  const handleHcBackfill = async (days = 30) => {
    if (!settings.healthConnectEnabled) return;
    // ponytail: nunggu tetap (bukan Promise per-subscribe) — cukup buat kasus umum, kalau
    // koneksi lambat & bulan lama belum sempat ke-load, tinggal pencet tombol sekali lagi.
    const months = new Set();
    for (let i = 0; i <= days; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      months.add(getMonthKey(getLocalYMD(d)));
    }
    months.forEach((m) => ensureMonth(m));
    await new Promise((r) => setTimeout(r, 1500));
    // Idempoten: kalau semua izin udah ada, plugin resolve langsung tanpa munculin dialog.
    // Perlu di sini supaya tipe yang BARU ditambahkan (mis. totalCalories) tetap keminta
    // walau user udah "Terhubung" dari versi sebelumnya — tanpa ini dia diam-diam gak punya
    // izin buat tipe baru itu dan hasilnya selalu kosong.
    try { await hcRequestPermissions(); } catch (e) { console.warn('re-request izin gagal:', e); }
    const status = await hcCheckStatus();
    let filled = 0;
    await hcBackfillBurnedCalories(
      days,
      // Cuma skip kalau kalori-terbakarnya beneran udah ada (dari Lomeal sendiri atau dari
      // activityCalories Logym) — bukan kalau ada bioData apa pun. bioData Logym hampir selalu
      // ada tiap hari (berat/tidur/dll) padahal kalorinya kosong, dan itu sempat bikin SEMUA
      // hari ke-skip (backfill selalu "0/x hari terisi" walau Health Connect penuh data).
      (ymd) => !!daysMap[ymd]?.burnedKcal || !!Number(lyfitYearData?.[ymd]?.bioData?.activityCalories),
      (ymd, kcal) => { filled++; saveDay(ymd, { ...(daysMap[ymd] || {}), burnedKcal: kcal }); },
    );

    // Arah sebaliknya: dorong histori Lomeal (kalori makanan + air) ke Health Connect.
    // Health Connect menerima record bertanggal lampau — yang dibatasi cuma MEMBACA data
    // lama (butuh READ_HEALTH_DATA_HISTORY), menulis ke belakang tidak dibatasi.
    // Aman diulang: hcWriteNutrition/hcWriteHydration cuma nulis SELISIH dari yang sudah
    // pernah dikirim per tanggal, jadi tekan tombol ini berkali-kali tidak bikin dobel.
    let pushed = 0;
    for (let i = 0; i <= days; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const ymd = getLocalYMD(d);
      const dayData = daysMap[ymd];
      if (!dayData) continue;
      const totals = computeDayTotals(dayData, true);
      if ((dayData.meals || totals.kcal > 0) && (await hcWriteNutrition(ymd, dayData.meals || totals))) pushed++;
      if (dayData.water) await hcWriteHydration(ymd, dayData.water);
    }

    if (status) {
      const denied = [...(status.readDenied || []), ...(status.writeDenied || [])];
      // Sengaja gak di-await — tombol yang manggil ini harus langsung balik normal begitu
      // proses selesai, gak boleh nunggu user tekan OK di popup buat lepas loading state-nya.
      showAlert(
        `Izin Health Connect — baca: ${status.readAuthorized?.length || 0} tipe, tulis: ${status.writeAuthorized?.length || 0} tipe.` +
        (denied.length ? ` Ditolak: ${denied.join(', ')}.` : '') +
        // Tanpa pembagi: rentangnya inklusif dua ujung (hari ini + N hari ke belakang = N+1)
        // dan beda zona waktu bisa nambah satu lagi, jadi "32/30" bikin bingung.
        ` Histori masuk: ${filled} hari. Histori terkirim ke Health Connect: ${pushed} hari.`
      );
    }
  };

  const handleToggleHealthConnect = async () => {
    if (settings.healthConnectEnabled) { updateSetting('healthConnectEnabled', false); return; }
    try {
      await hcRequestPermissions();
      updateSetting('healthConnectEnabled', true);
      handleHcBackfill(30);
    } catch (e) {
      showAlert('Gagal menyambungkan Health Connect: ' + e.message);
    }
  };
  // Sinkronisasi cerdas aktivitas & kalori hari ini:
  // Menggabungkan 3 sumber secara instan dan tanpa jeda:
  // 1. logymFastSync (jalur kilat real-time via root doc `logym_users/{uid}`, < 1 detik)
  // 2. lyfitToday (arsip riwayat tahunan `history_years/{year}`)
  // 3. hcActivity (Google Health Connect lokal dari HP: langkah & kalori aktif langsung)
  const dashboardLyfitToday = useMemo(() => {
    const hist = lyfitToday;
    const fast = (logymFastSync?.ymd === todayYmd) ? logymFastSync : null;

    // Langkah kaki: ambil angka tertinggi yang terdeteksi
    const histSteps = Number(hist?.steps) || 0;
    const fastSteps = Number(fast?.steps) || 0;
    const hcSteps = Number(hcActivity?.steps) || 0;
    const maxSteps = Math.max(histSteps, fastSteps, hcSteps);
    const maxStepsKcal = Math.round(maxSteps * 0.04);

    // Olahraga (EAT dari Logym):
    const fastExercises = Number(fast?.exercisesCount) || Number(fast?.workoutsCount) || 0;
    const histWorkouts = Number(hist?.workoutCount) || 0;
    const finalWorkoutCount = Math.max(fastExercises, histWorkouts);
    const finalSessionCount = Math.max(
      Number(fast?.sessionsCount) || 0,
      Number(hist?.sessionCount) || 0,
      finalWorkoutCount > 0 ? 1 : 0
    );

    // BMR
    const bmrFloor = profile?.targets?.bmr || 0;
    const bmrBase = bmrFloor || (profile?.physical ? calcBMR(profile.physical) : (profile ? calcBMR(profile) : 0)) || 1600;
    const bmr = hist?.bmr || fast?.bmr || bmrBase;

    // TEF hari ini dari catatan makanan Lomeal
    const todayData = daysMap[todayYmd];
    const eatenTotals = computeDayTotals(todayData, true);
    const tef = Math.round(calcTEF({
      protein: eatenTotals.protein,
      carbs: eatenTotals.carbs,
      fat: eatenTotals.fat,
      kcal: eatenTotals.kcal,
      bmr,
    }).total);

    // Hitungan kalori terbakar:
    // 1. Jika Logym sudah menghitung kalori hari ini (fast sync atau history), jadikan basis utama Logym.
    //    Tambahkan HANYA selisih langkah baru dari Health Connect jika user berjalan lebih banyak sebelum Logym dibuka lagi.
    const logymSteps = Math.max(histSteps, fastSteps);
    const logymBurned = Math.max(Number(fast?.kcal) || 0, Number(hist?.burnedKcal) || 0);

    let finalBurnedKcal = 0;
    if (logymBurned > 0) {
      const extraSteps = Math.max(0, maxSteps - logymSteps);
      const extraStepsKcal = Math.round(extraSteps * 0.04);
      finalBurnedKcal = logymBurned + extraStepsKcal;
    } else if (maxSteps > 0 || logymUser) {
      // 2. Jika Logym belum dibuka hari ini sama sekali, gunakan rumus yang persis sama dengan Logym:
      //    TDEE = BMR + TEF + NEAT (langkah * 0.04) + aktif Health Connect (jika ada sesi eksternal)
      const hcActiveKcal = Math.max(maxStepsKcal, Number(hcActivity?.burnedKcal) || 0);
      finalBurnedKcal = Math.round(bmr + tef + hcActiveKcal);
    }

    // Jika tidak ada data aktivitas sama sekali dan bukan user Logym
    if (!hist && !fast && !hcActivity && !logymUser) return null;

    return {
      burnedKcal: finalBurnedKcal > 0 ? finalBurnedKcal : (hist?.burnedKcal || null),
      floorKcal: hist?.floorKcal || Math.round(bmr + maxStepsKcal),
      steps: maxSteps,
      stepsKcal: maxStepsKcal,
      bmr,
      weight: hist?.weight || profile?.physical?.weight || null,
      height: hist?.height || profile?.physical?.height || null,
      workoutCount: finalWorkoutCount,
      sessionCount: finalSessionCount,
      workoutNames: hist?.workoutNames || [],
      nutritionOverride: hist?.nutritionOverride || null,
      workouts: hist?.workouts || [],
    };
  }, [lyfitToday, logymFastSync, hcActivity, todayYmd, profile, daysMap, logymUser]);

  dashboardLyfitTodayRef.current = dashboardLyfitToday;

  // Target kalori/makro → Logym (sertakan todayTarget fleksibel sesuai pembakaran hari ini)
  const lastSyncedTargetsRef = useRef(null);
  useEffect(() => {
    if (!logymUser || !profile?.targets) return;
    const dynamicTargets = calcDynamicTargets(
      profile.targets,
      dashboardLyfitToday?.burnedKcal,
      profile
    );
    const key = `${JSON.stringify(profile.targets)}_${dynamicTargets.kcal}_${dynamicTargets.carbs}_${dynamicTargets.fat}`;
    if (key === lastSyncedTargetsRef.current) return;
    lastSyncedTargetsRef.current = key;
    pushTargetsToLogym(
      logymUser.uid,
      {
        ...profile.targets,
        protein: dynamicTargets.protein,
        carbs: dynamicTargets.carbs,
        fat: dynamicTargets.fat,
      },
      dynamicTargets.kcal
    );
  }, [logymUser, profile, dashboardLyfitToday?.burnedKcal]);

  // --- Pengingat Catat Makan (LocalNotifications, cuma aktif di APK Android/iOS) ---
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    
    let listener = null;
    // id ≥ 3000 = notifikasi sesi masak (timer/ongoing) — balikin user ke tab Program,
    // ProgramTab yang nyambung lagi ke sesi masak terakhir dari localStorage.
    LocalNotifications.addListener('localNotificationActionPerformed', (ev) => {
      const notif = ev?.notification;
      const extra = notif?.extra;
      if (extra?.type === 'ai_scan_done' || extra?.type === 'ai_scan_failed') {
        if (extra.targetSession) {
          try {
            localStorage.setItem('lomeal_open_session_on_launch', JSON.stringify({
              sessionId: extra.targetSession,
              ymd: extra.ymd || null
            }));
          } catch {}
        }
        navigate('/log');
        return;
      }
      navigate((notif?.id ?? 0) >= COOK_NOTIF_ONGOING ? '/program' : '/log');
    }).then(l => listener = l);

    (async () => {
      try {
        await LocalNotifications.requestPermissions();
        const pending = await LocalNotifications.getPending();
        const reminderNotifs = pending.notifications.filter(n => n.id >= 2000 && n.id < 3000);
        if (reminderNotifs.length > 0) {
            await LocalNotifications.cancel({ notifications: reminderNotifs });
        }
        
        const notifs = [];
        let notifId = 2000;
        
        for (let i = 0; i < 7; i++) {
          const d = new Date();
          d.setDate(d.getDate() + i);
          const ymd = getLocalYMD(d);
          const dayData = daysMap[ymd] || {};
          
          MEAL_SESSIONS.forEach(s => {
            if (s.id === 'drink') return;
            const reminderEnabled = dayData.reminders?.[s.id] ?? (settings.reminderEnabled ?? false);
            if (!reminderEnabled) return;
            
            const timeStr = dayData.sessionTimes?.[s.id] || settings.defaultSessionTimes?.[s.id] || DEFAULT_SESSION_TIMES[s.id] || '12:00';
            const [hour, minute] = timeStr.split(':').map(Number);
            const targetTime = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, minute);
            
            if (targetTime.getTime() > Date.now()) {
              notifs.push({
                id: notifId++,
                title: 'Lomeal',
                body: `Waktunya ${s.label.toLowerCase()}! Jangan lupa dicatat ya 🍽️`,
                schedule: { at: targetTime, allowWhileIdle: true },
                smallIcon: 'ic_stat_lomeal',
                iconColor: '#10B981',
              });
            }
          });
        }
        
        if (notifs.length > 0) {
          await LocalNotifications.schedule({ notifications: notifs.slice(0, 60) });
        }
      } catch (e) { console.warn('Gagal atur pengingat:', e); }
    })();
    
    return () => {
      if (listener) listener.remove();
    }
  }, [settings.reminderEnabled, settings.defaultSessionTimes, daysMap, navigate]);

  // --- Backup & Restore (Anti-IDM: Web Share API / Clipboard JSON) ---
  const exportData = async () => {
    const payload = { exportedAt: new Date().toISOString(), profile, daysMap, recipes, customFoods, mealPreps };
    const jsonStr = JSON.stringify(payload, null, 2);
    try {
      if (typeof navigator !== 'undefined' && typeof File !== 'undefined' && navigator.share) {
        const file = new File([jsonStr], `lomeal-backup-${todayYmd}.json`, { type: 'application/json' });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file], title: 'Backup LoMeal' });
          showToast('Backup siap dibagikan');
          return;
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(jsonStr);
      showToast('Backup JSON disalin ke clipboard');
    } catch {
      await showAlert('Gagal menyalin backup ke clipboard. Pastikan izin clipboard aktif.');
    }
  };
  const handleImportFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!(await showConfirm('Ini akan menimpa profil, resep, dan bahan custom saat ini dengan isi file backup. Lanjutkan?', { danger: true }))) return;
      if (data.profile) await saveProfilePatch(data.profile);
      if (data.recipes) await saveRecipes(user.uid, data.recipes);
      if (data.mealPreps) await saveMealPreps(user.uid, data.mealPreps);
      if (data.customFoods) await saveCustomFoods(user.uid, data.customFoods);
      if (data.daysMap) {
        for (const [ymd, dayData] of Object.entries(data.daysMap)) {
          await saveDayFs(user.uid, ymd, dayData);
        }
      }
      await showAlert('Backup berhasil dipulihkan.');
    } catch (err) {
      await showAlert('Gagal membaca file backup: ' + err.message);
    }
  };

  const handleDeleteAccount = async () => {
    try {
      await deleteAllUserData(user.uid);
      await deleteUser(auth.currentUser);
      localStorage.clear();
      window.location.reload();
    } catch (err) {
      if (err.code === 'auth/requires-recent-login') {
        // Data Firestore di atas sudah kehapus duluan (gak butuh recent-login), tapi akun
        // Auth-nya masih hidup karena langkah ini gagal — jadi login ulang pakai akun yang
        // "sama" bakal masuk ke akun lama yang datanya sudah kosong, BUKAN akun baru.
        await showAlert('Demi keamanan, Firebase mewajibkan sesi login yang baru untuk menghapus akun. Data profil sudah terhapus — silakan logout, login ulang, lalu tekan Hapus Akun sekali lagi untuk menyelesaikan penghapusan akun.');
      } else {
        await showAlert('Gagal menghapus akun: ' + err.message);
      }
    }
  };



  // Lokasi Domus yang disinkronkan ke Lomeal — diatur langsung dari Domus (`lomealSync: boolean`).
  // Lokasi lama yang belum pernah di-set eksplisit jatuh balik ke `kind === 'dapur'` atau tebakan nama.
  const KITCHEN_HINTS = ['kulkas', 'freezer', 'pantry', 'dapur', 'kabinet dapur', 'rak bumbu', 'chiller', 'rak snack'];
  const isDapurLoc = (loc) => {
    if (loc.lomealSync !== undefined) return !!loc.lomealSync;
    const kind = loc.kind || (KITCHEN_HINTS.some(h => (loc.name || '').toLowerCase().includes(h)) ? 'dapur' : 'lain');
    return kind === 'dapur';
  };
  const dapurLocIds = new Set(domusLocations.filter(isDapurLoc).map(l => l.id));

  const commonProps = {
    t, theme, lang, language, user, logymUser, profile, daysMap, todayYmd,
    saveDay, ensureMonth, saveProfilePatch,
    recipes, saveRecipesFn,
    mealPreps, saveMealPrepsFn,
    inboxItems,
    aiJobs,
    pendingApplyJob,
    onClearPendingApplyJob: () => setPendingApplyJob(null),
    customFoods, saveCustomFoodsFn,
    domusItems: domusItems.filter(i => dapurLocIds.has(i.locationId)),
    domusLocations: domusLocations.filter(isDapurLoc),
    shareRecipe,
    aiKey: effectiveAiKeys,
    waterGoal: profile?.targets?.waterGoal,
    lyfitToday: dashboardLyfitToday,
    lyfitYearData,
    showAlert, showConfirm, showPrompt, showToast,
    chatText, setChatText, aiBusy, setAiBusy, aiAbortController, setAiAbortController, aiResult, setAiResult, aiTargetSession, setAiTargetSession,
  };

  return (
    <div className={`min-h-screen ${t.bgApp} ${t.textMain}`} >
      <Header
        t={t}
        theme={theme}
        lang={lang}
        isOffline={false}
        user={user}
        logymUser={logymUser}
        aiJobsCount={aiJobs.length}
        onOpenSocial={() => setSocialOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenNotifications={() => setNotificationsOpen(true)}
      />

      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<TabErrorBoundary tabName="Dashboard"><DashboardTab {...commonProps} /></TabErrorBoundary>} />
        <Route path="/log" element={<TabErrorBoundary tabName="Catat Makanan"><LogTab {...commonProps} /></TabErrorBoundary>} />
        <Route path="/history" element={<TabErrorBoundary tabName="Riwayat"><HistoryTab {...commonProps} /></TabErrorBoundary>} />
        <Route path="/program" element={<TabErrorBoundary tabName="Program"><ProgramTab {...commonProps} /></TabErrorBoundary>} />
        <Route path="/fooddb" element={<TabErrorBoundary tabName="Database Makanan"><FoodDbTab {...commonProps} /></TabErrorBoundary>} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>

      <BottomNav
        t={t}
        lang={lang}
        activeTab={path}
        setActiveTab={setActiveTab}
        aiBusy={aiBusy || aiJobs.some((j) => j.status === 'queued' || j.status === 'processing')}
        hasPendingAiResult={!!aiResult && !aiResult.isScanning && (aiResult.foods?.length || 0) > 0}
      />

      <CoachLomyFloat
        t={t}
        theme={theme}
        onOpenChat={() => setIsLomyChatOpen(true)}
        nutritionInsight={nutritionInsight}
        hasUnreadChat={hasUnreadLomyChat}
        onPositionChange={setLomyAvatarOrigin}
      />

      <LomyAIChat
        t={t}
        theme={theme}
        isOpen={isLomyChatOpen}
        onClose={() => setIsLomyChatOpen(false)}
        user={user}
        logymUser={logymUser}
        profile={profile}
        daysMap={daysMap}
        ensureMonth={ensureMonth}
        todayYmd={todayYmd}
        lyfitToday={dashboardLyfitToday}
        lyfitYearData={lyfitYearData}
        domusItems={domusItems}
        aiKey={effectiveAiKeys}
        onUnreadChange={setHasUnreadLomyChat}
        avatarOrigin={lomyAvatarOrigin}
        recipes={recipes}
        saveRecipesFn={saveRecipesFn}
        saveDay={saveDay}
        showToast={showToast}
      />

      {/* Overlays / Modals */}
      <UpdaterAlert
        open={otaState.open}
        force={otaState.force}
        releaseNotes={otaState.notes}
        theme={t}
        currentVersion={currentVer}
        newVersion={otaState.version}
        progress={downloadProgress}
        isApk={otaState.is_apk}
        onUpdate={handleUpdate}
        onClose={() => {
          localStorage.setItem('lomeal_dismissed_ota', otaState.version);
          setOtaState(prev => ({ ...prev, open: false }));
        }}
      />

      {socialOpen && (
        <SocialHub
          t={t}
          theme={theme}
          logymUser={logymUser}
          profile={profile}
          daysMap={daysMap}
          saveProfilePatch={saveProfilePatch}
          onClose={() => setSocialOpen(false)}
          onLogout={onLogout}
          showAlert={showAlert}
          showToast={showToast}
          showConfirm={showConfirm}
        />
      )}

      {notificationsOpen && (logymUser || user) && (
        <NotificationPanel
          t={t}
          isDark={theme === 'dark'}
          user={logymUser}
          aiJobs={aiJobs}
          onApplyJob={(job) => {
            setNotificationsOpen(false);
            setPendingApplyJob(job);
            navigate('/log');
          }}
          onRetryJob={(jobId) => retryLomealAiJob(jobId)}
          onDismissJob={(jobId) => dismissLomealAiJob(jobId)}
          onClose={() => setNotificationsOpen(false)}
          onNotifClick={() => setNotificationsOpen(false)}
        />
      )}

      {settingsOpen && (
        <SettingsPage
          t={t}
          theme={theme}
          lang={lang}
          settings={settings}
          updateSetting={updateSetting}
          logymUser={logymUser}
          logymApiKeys={logymApiKeys}
          onClose={() => setSettingsOpen(false)}
          onLogout={onLogout}
          showAlert={showAlert}
          showToast={showToast}
          showConfirm={showConfirm}
          otaAvailable={!!otaState.version && otaState.version !== currentVer}
          otaState={otaState}
          currentVer={currentVer}
          onUpdateApp={handleUpdate}
          downloadProgress={downloadProgress}
          exportData={exportData}
          handleImportFile={handleImportFile}
          onToggleHealthConnect={handleToggleHealthConnect}
          healthConnected={!!settings.healthConnectEnabled}
          healthAvailable={healthAvailable}
          onHcBackfill={handleHcBackfill}
          onDeleteAccount={handleDeleteAccount}
          syncAllNutritionToLogym={syncAllNutritionToLogym}
          lomealUser={user}
        />
      )}

      {dialog}
      {toastPortal}
    </div>
  );
};

function App() {
  const [authState, setAuthState] = useState({ loading: true, user: null });
  const [profile, setProfile] = useState(undefined); // undefined = belum dicek, null = belum ada profil
  // Lomeal & Logym sekarang 1 project Firebase (hexa-life) = 1 identitas Auth yang sama —
  // gak ada lagi "logymUser" terpisah yang perlu dijembatani (dulu authLogym + bridgeToLogym,
  // 2 project beda). Kode yang butuh identitas Social Hub tinggal pakai authState.user langsung.

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthState({ loading: false, user });
      if (!user) setProfile(undefined);
    });
    return unsub;
  }, []);

  // Nama/foto profil (displayName/photoURL) dibaca dari Firebase Auth, sama persis
  // dengan Logym (satu akun, satu identitas). Tapi Auth SDK di sesi yang SEDANG
  // TERBUKA gak otomatis tahu kalau field itu diubah dari sesi/device lain (mis. ganti
  // nama di Logym di HP) — perubahannya baru kelihatan kalau reload() dipanggil ulang.
  // Refresh tiap app balik ke foreground, sama pola dengan cek OTA di AppContent.
  useEffect(() => {
    const handleVisibilityChange = async () => {
      if (document.visibilityState !== 'visible' || !auth.currentUser) return;
      try {
        await auth.currentUser.reload();
        // Reference objek BARU — reload() memutasi objek yang sama, dan React gak akan
        // re-render kalau state-nya masih nunjuk ke reference lama yang sama persis.
        setAuthState((prev) => ({ ...prev, user: auth.currentUser }));
      } catch (e) { /* offline/gagal — biarkan, coba lagi next foreground */ }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  useEffect(() => {
    if (!authState.user) return undefined;
    return subscribeLomealProfile(authState.user.uid, setProfile);
  }, [authState.user]);

  // Kalau snapshot server nggak kunjung datang (jaringan putus abis login), jangan
  // nyangkut di "Memuat…" selamanya — kasih tombol coba lagi setelah 10 detik.
  const [profileStuck, setProfileStuck] = useState(false);
  useEffect(() => {
    setProfileStuck(false);
    if (!authState.user || profile !== undefined) return undefined;
    const timer = setTimeout(() => setProfileStuck(true), 10000);
    return () => clearTimeout(timer);
  }, [authState.user, profile]);

  const handleOnboardingComplete = async (profileData) => {
    await saveLomealProfile(authState.user.uid, profileData);

    // Kasih menu pertama otomatis pakai jawaban kuesioner yang baru diisi — sebelumnya
    // user kelar onboarding tapi tab Program kosong sampai mereka nemu & isi ULANG
    // kuesioner terpisah "Ubah Program". Best-effort & senyap: kalau gagal (limit Lomy
    // harian, dsb), user masih bisa generate manual dari Program tab kayak biasa.
    // aiKey null = pakai fallback server (lomealAiChat) — user baru belum sempat
    // set API key pribadi di Settings pas titik ini, jadi effectiveAiKeys bakal null juga.
    try {
      const input = buildRecipeProfileInput(profileData);
      const generated = await generateDietRecipe(null, input);
      await saveRecipes(authState.user.uid, [buildAiRecipe(generated, input.dietName)]);
    } catch (e) {
      console.error('Gagal bikin menu pertama otomatis:', e);
    }
  };

  const isCheckingProfile = !!authState.user && profile === undefined;
  if (authState.loading || isCheckingProfile) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center gap-3 text-sm px-6 text-center"
        style={{ background: '#070a08', color: '#fff' }}
      >
        {profileStuck ? (
          <>
            <p>Gagal memuat data. Periksa koneksi internet kamu.</p>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-emerald-500 font-bold active:scale-95 transition-all"
            >
              Coba Lagi
            </button>
          </>
        ) : (
          <img src="/logo-dark.webp" alt="LOMEAL Logo" className="w-40 h-40 object-contain drop-shadow-2xl" />
        )}
      </div>
    );
  }

  const darkTheme = buildTheme('dark');
  if (authState.user === null || !profile?.onboardingCompleted) {
    document.documentElement.classList.add('dark');
  }

  return (
    <BrowserRouter>
      <>
        {authState.user === null ? (
          <AuthPage t={darkTheme} theme="dark" soundEnabled={false} onLogin={() => {}} />
        ) : !profile?.onboardingCompleted ? (
          <OnboardingFlow
            t={darkTheme}
            theme="dark"
            logymUser={authState.user}
            onComplete={handleOnboardingComplete}
          />
        ) : (
          <AppContent user={authState.user} profile={profile} logymUser={authState.user} onLogout={() => signOut(auth)} />
        )}

        {/* PWA INSTALL PROMPT (Rendered at top-level) */}
        <PwaInstallPrompt />
      </>
    </BrowserRouter>
  );
}

export default App;
