import React, { useMemo, useRef, useState, useEffect, useReducer } from 'react';
import { Camera, Image, Mic, Send, Plus, GlassWater, Pencil, Loader2, X, RotateCw, ChevronRight, ChevronLeft, Check, Pill, Syringe, Tablets, Beaker, ShieldPlus, Coffee, CupSoda, Copy, Clock, Flame, Droplets, Target, Utensils, Search, Calendar, Edit2, Play, ChevronDown, Activity, AlignLeft, ChefHat, Box, Share2, Calculator, Trash2, ArrowRightLeft, Database, CornerUpLeft } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { db } from '../firebase';
import { doc, setDoc, increment } from 'firebase/firestore';
import RingChart from '../components/RingChart';
import { subscribeDomusItems, subscribeDomusLocations, deductDomusItemQuantity } from '../utils/domusSync';
import NutritionChart from '../components/NutritionChart';
import FoodPickerModal from '../components/FoodPickerModal';
import ImageCropperModal from '../components/ImageCropperModal';
import { MEAL_SESSIONS, WATER_STEP_ML, getLocalYMD, DAY_NAMES_ID, AI_DAILY_LIMIT, DEFAULT_SESSION_TIMES, DEFAULT_ACTIVE_SESSIONS, MONTH_NAMES_ID, getMonthKey } from '../data/constants';
import { computeDayTotals, addNutrition, EMPTY_NUTRITION, NUTRIENTS, MINIMUM_TARGETS, calcTEF, calcBMR, calcDynamicTarget, computeDaySummary } from '../data/nutrition';
import { extractLyfitDay } from '../utils/lyfitSync';
import { searchFoods, nutritionForAmount } from '../data/foodDatabase';
import { MACRO_COLORS, statusFor } from '../theme';
import { parseFoodText, analyzeSmartPhoto, compressImage, compressImageForAI, toDataUrl, PHOTO_KEEPSAKE, PHOTO_THUMB, humanizeAiError, sanitizeSmartPhotoResult, sanitizeFoodTextResult } from '../utils/aiFood';
import { enqueueFoodPhotoJob, enqueueFoodTextJob, markLomealAiJobApplied } from '../utils/aiJobs';
import { makeEntry, checkAndCountAiUsage, refundAiUsage, subscribeDayPhotos, saveDayPhotos, uploadMealPhoto, getDayPhotos, dataUrlToBlob, humanizePhotoError } from '../utils/foodLog';
import { getLocalPatternCache, saveLocalPatternCache, checkGlobalPatternCache, saveGlobalPatternCache, runLocalNlpParse, cacheKey } from '../utils/nlpParser';
import { deleteImageFromFirebase } from '../utils/storageLogym';
import { isNativeApp } from '../utils/nativeCamera';
import { zeroDomusItemStock, updateDomusItemQuantity, requestShoppingListDomus, matchDomusItem } from '../utils/domusSync';
import { deductStock, formatStock, itemStock } from '../utils/stockConverter';
import { nutrientSources } from '../utils/nutrientSources';
import AttachmentMenu from '../components/AttachmentMenu';
import WaterSlider from '../components/WaterSlider';
import SwipeInput from '../components/SwipeInput';
import { URT_DICTIONARY, normalizeUnit, entryUnit, UNIT_OPTIONS, getItemUnitWeight, parseQuickInput, calculateGramsFromURT } from '../utils/urtMapping';
import { formatTimeDisplay } from '../utils/numberFormat';
import useBackClose from '../hooks/useBackClose';
import { sendLocalNotification, requestNotificationPermission } from '../utils/notifications';
import { acquireAiWakeLock, releaseAiWakeLock } from '../utils/aiWakeLock';

// Simpan baseline (gram & gizi) tetap di tiap item hasil Lomy begitu muncul di preview —
// tanpa ini, edit gramasi dihitung sebagai rasio ke NILAI SEBELUMNYA (bukan ke baseline
// tetap): kalau user sempat ketik 0, rasio jadi 0/0 dan macet permanen di 0 kkal walau
// gramasi diisi ulang. Edit gramasi berikutnya selalu dihitung ulang dari baseline ini.
// Hasil OCR label datang sebagai nilai per sajian (sesuai prompt).
const labelToItem = (res) => {
  const grams = Number(res.servingGrams) > 0 ? Number(res.servingGrams) : 100;
  const nutrition = { ...EMPTY_NUTRITION, ...res.nutrition };
  const servingText = (res.servingSize || '').toLowerCase();
  const isDrink = servingText.includes('ml') || servingText.includes('liter') || servingText.includes(' l');
  return {
    name: res.name || 'Produk Kemasan',
    grams,
    unit: isDrink ? 'mL' : 'g',
    isDrink,
    nutrition,
    lowConfidence: res.lowConfidence,
  };
};

const withBase = (foods) => (foods || []).map(f => ({
  ...f,
  baseGrams: f.grams > 0 ? f.grams : 1,
  baseNutrition: { ...f.nutrition },
}));

const ICONS = { Beaker, Coffee, CupSoda, GlassWater, Pill, Syringe, Tablets, ShieldPlus };
const COLORS = [
  { id: 'sky', bg: 'bg-sky-500' }, { id: 'blue', bg: 'bg-blue-500' }, { id: 'indigo', bg: 'bg-indigo-500' },
  { id: 'purple', bg: 'bg-purple-500' }, { id: 'pink', bg: 'bg-pink-500' }, { id: 'rose', bg: 'bg-rose-500' },
  { id: 'orange', bg: 'bg-orange-500' }, { id: 'amber', bg: 'bg-amber-600' }, { id: 'emerald', bg: 'bg-emerald-500' },
  { id: 'zinc', bg: 'bg-zinc-600' },
];

/**
 * TAB 2: CATAT — Ruang Kerja Utama (Fase 5 blueprint).
 * Date strip → quick stats + water tracker → Meal Grid 2 kolom (piring + ring
 * makro) → Smart Input Bar (chat NL / kamera / voice / manual presisi).
 */
const LogTab = ({ t, theme, user, logymUser, lyfitToday, lyfitYearData, profile, saveProfilePatch, daysMap, saveDay, customFoods, saveCustomFoodsFn, recipes, mealPreps, saveMealPrepsFn, domusItems, domusLocations, aiKey, aiJobs = [], pendingApplyJob, onClearPendingApplyJob, showAlert, showConfirm, showToast, waterGoal,
  chatText, setChatText, aiBusy, setAiBusy, aiAbortController, setAiAbortController, aiResult, setAiResult, aiTargetSession, setAiTargetSession, ensureMonth }) => {

  const todayYmd = getLocalYMD();
  const routeState = useLocation().state;
  const [selectedYmd, setSelectedYmd] = useState(() => routeState?.selectedDate || routeState?.targetDate || todayYmd);
  const timeFormat = profile?.settings?.timeFormat || localStorage.getItem('lomeal_time_format') || '24h';

  // === Pastikan bulan dari tanggal yang dipilih dimuat ===
  useEffect(() => {
    if (ensureMonth && selectedYmd) {
      ensureMonth(getMonthKey(selectedYmd));
    }
  }, [selectedYmd, ensureMonth]);

  // === Buka sesi otomatis jika datang dari klik notifikasi ===
  useEffect(() => {
    try {
      const raw = localStorage.getItem('lomeal_open_session_on_launch');
      if (raw) {
        localStorage.removeItem('lomeal_open_session_on_launch');
        const parsed = JSON.parse(raw);
        if (parsed?.ymd) setSelectedYmd(parsed.ymd);
        if (parsed?.sessionId) setDetailSession(parsed.sessionId);
      }
    } catch {}
  }, []);

  const [pickerOpen, setPickerOpen] = useState(false); // FoodPicker terbuka? (nambah ke batch aiResult yang sama)
  const [pickerSearchTerm, setPickerSearchTerm] = useState('');
  const [detailSession, setDetailSession] = useState(null); // sessionId sheet detail
  const [detailSlide, setDetailSlide] = useState(0);
  const carouselRef = useRef(null);
  const [sessionTitleInput, setSessionTitleInput] = useState('');
  const sessionTitleRef = useRef('');
  sessionTitleRef.current = sessionTitleInput;
  const chatInputRef = useRef(null);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [dismissSuggestions, setDismissSuggestions] = useState(false);
  const [debouncedChatText, setDebouncedChatText] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedChatText(chatText);
    }, 80);
    return () => clearTimeout(timer);
  }, [chatText]);

  const quickSearchParsed = useMemo(() => {
    return parseQuickInput(debouncedChatText);
  }, [debouncedChatText]);

  const foodSuggestions = useMemo(() => {
    if (dismissSuggestions || !quickSearchParsed.term || quickSearchParsed.term.length < 2) {
      return [];
    }
    const list = searchFoods(quickSearchParsed.term, customFoods);
    const favSet = new Set(profile?.favoriteFoods || []);
    if (favSet.size > 0) {
      list.sort((a, b) => (favSet.has(b.id) ? 1 : 0) - (favSet.has(a.id) ? 1 : 0));
    }
    return list.slice(0, 15);
  }, [quickSearchParsed.term, dismissSuggestions, customFoods, profile?.favoriteFoods]);

  const handleSelectFoodSuggestion = (food) => {
    const parsed = parseQuickInput(chatText);
    let grams = food.portion?.grams || 100;
    let unit = food.unit || (detailSession === 'drink' ? 'ml' : 'g');

    if (parsed.explicitGrams) {
      grams = parsed.explicitGrams;
      unit = parsed.unit || 'g';
    } else if (parsed.qty && parsed.qty > 0) {
      if (parsed.unit) {
        unit = parsed.unit;
        const uGrams = calculateGramsFromURT(parsed.qty, parsed.unit);
        if (uGrams && uGrams > 0) {
          grams = uGrams;
        } else {
          grams = (food.portion?.grams || 100) * parsed.qty;
        }
      } else {
        grams = (food.portion?.grams || 100) * parsed.qty;
      }
    }

    const entry = makeEntry({
      name: food.name,
      foodId: food.id,
      grams: Math.round(grams * 10) / 10,
      unit,
      portion: food.portion,
      nutrition: nutritionForAmount(food, grams),
      source: 'db',
      baseNutrition: food.nutrition,
      baseGrams: 100,
    });

    if (!aiResult) {
      setAiTargetSession(detailSession || getNearestSessionId());
    }

    if (detailSession) {
      const currentDay = daysMap[selectedYmd] || day || {};
      const meals = { ...(currentDay.meals || {}) };
      const sessionMeals = [...(meals[detailSession] || [])];
      meals[detailSession] = [...sessionMeals, entry];
      persistDay({ ...currentDay, meals });
      if (isEditingItems && draftMeals !== null) {
        setDraftMeals([...draftMeals, entry]);
      }
      showToast(`${entry.name} ditambahkan ke ${activeSessions.find(s => s.id === detailSession)?.label || 'sesi'}.`);
    } else {
      appendAiResult([entry], { source: 'quick_db' });
      showToast(`${entry.name} ditambahkan!`);
    }

    setChatText('');
    setDismissSuggestions(true);
    if (chatInputRef.current) {
      chatInputRef.current.style.height = '38px';
    }
  };

  // Datang dari tombol "Makan" di stok Meal Prep / Calendar: langsung buka tanggal & sheet sesi tujuannya.
  useEffect(() => {
    if (routeState?.selectedDate) setSelectedYmd(routeState.selectedDate);
    if (routeState?.openSession) setDetailSession(routeState.openSession);
  }, [routeState?.selectedDate, routeState?.openSession]);

  useEffect(() => {
    setDetailSlide(0);
    carouselRef.current?.scrollTo?.({ left: 0 });
    setIsEditingItems(false);
    if (detailSession) {
      const current = day?.sessionLabels?.[detailSession] || profile?.settings?.sessionLabels?.[detailSession] || MEAL_SESSIONS.find(s => s.id === detailSession)?.label || (detailSession.startsWith('snack') ? `Camilan ${detailSession.replace('snack', '')}` : 'Sesi Baru');
      setSessionTitleInput(current);
    }
  }, [detailSession]);

  const [copySourceSession, setCopySourceSession] = useState(null);
  const [copyActionType, setCopyActionType] = useState('both'); // 'move' | 'copy' | 'both'
  const [isEditingItems, setIsEditingItems] = useState(false);
  const [draftMeals, setDraftMeals] = useState(null);
  const [draftSlideTimes, setDraftSlideTimes] = useState({});
  const [draftTitle, setDraftTitle] = useState('');
  const [copyTargetSessions, setCopyTargetSessions] = useState([]);
  const [copyTargetDate, setCopyTargetDate] = useState(todayYmd);
  const [copySelectedItems, setCopySelectedItems] = useState([]);
  const [copySourcePhoto, setCopySourcePhoto] = useState(null);
  const [showDayStatsModal, setShowDayStatsModal] = useState(false);
  const [expandedNutrient, setExpandedNutrient] = useState(null);
  const [showAddSessionModal, setShowAddSessionModal] = useState(false);
  const [editingPhotoObj, setEditingPhotoObj] = useState(null);
  const [waterEdit, setWaterEdit] = useState(false);
  const [listening, setListening] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraLoadingText, setCameraLoadingText] = useState('Membuka Kamera...');
  const [rackExpanded, setRackExpanded] = useState(false);
  const [saveToDb, setSaveToDb] = useState(false); // Default jangan simpan ke custom DB agar tidak menumpuk
  const [fullscreenPhotos, setFullscreenPhotos] = useState(null);
  const [fullscreenIndex, setFullscreenIndex] = useState(0);
  const fullscreenViewerRef = useRef(null);
  const scanSessionContextRef = useRef({ photoId: null, targetSession: null, previewUrl: null });
  const cameraPendingRef = useRef(false);
  
  useEffect(() => {
    if (fullscreenPhotos && fullscreenViewerRef.current) {
      fullscreenViewerRef.current.scrollLeft = fullscreenIndex * fullscreenViewerRef.current.clientWidth;
    }
  }, [fullscreenPhotos]); // Intentionally omitting fullscreenIndex so it only aligns on open


  // Tombol back (hardware Android/gesture/browser) nutup sheet yang lagi kebuka dulu,
  // bukan lompat ke tab lain. `detailSession` bisa nyalain `deleteConfirm` di atasnya
  // (dan copySourceSession/pickerOpen menggantikannya) — urutan push otomatis LIFO yang
  // bener karena yang belakangan dibuka memang belakangan di-push.
  useBackClose(!!aiResult, () => {
    if (aiResult?.isScanning && aiAbortController) {
      aiAbortController.abort();
    }
    setAiResult(null);
    scanSessionContextRef.current = { photoId: null, targetSession: null, previewUrl: null };
  });
  useBackClose(!!detailSession, () => closeDetailSession());
  useBackClose(!!copySourceSession, () => { setCopySourceSession(null); setCopyTargetSessions([]); });
  useBackClose(showDayStatsModal, () => setShowDayStatsModal(false));
  useBackClose(showAddSessionModal, () => setShowAddSessionModal(false));
  useBackClose(!!fullscreenPhotos, () => setFullscreenPhotos(null));
  // pickerOpen (FoodPickerModal) sudah dihandle di dalam komponennya sendiri lewat prop `open`.
  
  // Safe dismiss for smart-input-bar & sync keyboard state via Visual Viewport
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    const checkKeyboard = () => {
      if (!vv) return;
      const isKeyboardVisible = (window.innerHeight - vv.height) > 120;
      if (isKeyboardVisible) {
        document.body.classList.add('keyboard-open');
      } else if (document.activeElement !== chatInputRef.current) {
        document.body.classList.remove('keyboard-open');
        setIsInputFocused(false);
      }
    };

    if (vv) {
      vv.addEventListener('resize', checkKeyboard);
      vv.addEventListener('scroll', checkKeyboard);
    }

    const handlePointerDown = (e) => {
      const bar = document.getElementById('smart-input-bar');
      const sheet = document.getElementById('ai-result-sheet');
      // If clicking outside both the input bar AND the Lomy result sheet (if open)
      if (bar && !bar.contains(e.target) && (!sheet || !sheet.contains(e.target))) {
        if (chatInputRef.current && document.activeElement === chatInputRef.current) {
          chatInputRef.current.blur();
        }
        setDismissSuggestions(true);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);

    return () => {
      if (vv) {
        vv.removeEventListener('resize', checkKeyboard);
        vv.removeEventListener('scroll', checkKeyboard);
      }
      document.removeEventListener('pointerdown', handlePointerDown);
      document.body.classList.remove('keyboard-open');
    };
  }, []);

  const cameraRef = useRef(null);
  const galleryRef = useRef(null);
  const detailPhotoRef = useRef(null);
  const detailCameraRef = useRef(null);
  const recogRef = useRef(null);

  const drinkTemplates = profile?.drinkTemplates || [];
  const medicines = profile?.medicines || [];

  // Rak suplemen & obat bisa sinkron dengan Domus (atau punya stok lokal sendiri).
  // `delta` negatif = terpakai.
  const consumeShelfStock = (field, entry, delta) => {
    // 1. Sync with Domus items if matched
    const domusMatch = domusItems ? matchDomusItem(domusItems, entry.name) : null;
    if (domusMatch && delta !== 0) {
      const cur = itemStock(domusMatch);
      if (cur && typeof cur.value === 'number') {
        const nextDomusQty = Math.max(0, cur.value + delta);
        if (nextDomusQty <= 0) {
          zeroDomusItemStock(domusMatch.id).catch(console.error);
        } else {
          updateDomusItemQuantity(domusMatch.id, nextDomusQty, cur.unit).catch(console.error);
        }
      }
    }

    // 2. Update local profile shelf stock
    if (typeof entry.stock === 'number') {
      const next = Math.max(0, entry.stock + delta);
      saveProfilePatch({ [field]: (profile?.[field] || []).map(x => (x.id === entry.id ? { ...x, stock: next } : x)) });
      if (next === 0 && delta < 0) {
        requestShoppingListDomus(user.uid, entry.name, { qtyValue: entry.stock || 1, qtyUnit: 'butir', itemId: domusMatch?.id }).catch(console.error);
        showToast(`${entry.name} habis — sudah masuk list belanja Domus`);
      }
    }
  };

  const day = daysMap[selectedYmd] || { meals: {}, water: 0 };
  // Foto sesi hidup di dokumen terpisah (photos_YYYY-MM-DD) supaya dokumen log bulanan
  // gak kena limit 1 MiB Firestore — lihat komentar di utils/foodLog.js.
  // Upload makan waktu ~1 detik. Kalau daftarnya ditaruh di state biasa, nambah 2 foto beruntun
  // bikin yang kedua nulis pakai daftar lama dari closure → foto pertama ilang. Jadi ref yang
  // jadi sumber kebenaran, state cuma buat micu render ulang.
  const photosRef = useRef({});
  const [pendingPhotos, setPendingPhotos] = useState({}); // preview lokal selama upload jalan
  const [, forceRender] = useReducer((n) => n + 1, 0);
  const applyPhotos = (next) => { photosRef.current = next; forceRender(); };
  useEffect(() => {
    applyPhotos({});
    if (!user) return;
    return subscribeDayPhotos(user.uid, selectedYmd, applyPhotos);
  }, [user, selectedYmd]);

  // Satu sesi bisa punya banyak foto. Tiap foto nyimpen `originalUrl` (file asli hasil upload)
  // di samping `url` (versi yang dipajang). Editor crop SELALU buka originalUrl, jadi crop
  // berulang gak numpuk-numpuk bikin makin kecil & burik, dan bisa dibalikin ke asli.
  // Format lama (1 URL string per sesi) tetap kebaca.
  const storedPhotos = (sessionId) => {
    const v = photosRef.current?.[sessionId];
    if (!v) return [];
    return Array.isArray(v) ? v : [{ id: 'legacy', url: v, originalUrl: v }];
  };

  // Yang dipajang = yang udah tersimpan + yang lagi diproses (preview lokal).
  const photosOf = (sessionId) => [...storedPhotos(sessionId), ...(pendingPhotos[sessionId] || [])];

  const writePhotos = async (sessionId, list) => {
    // Deduplikasi otomatis berdasar ID dan URL agar tidak pernah ada foto kembar di sesi
    const seenIds = new Set();
    const seenUrls = new Set();
    const uniqueList = (list || []).filter((p) => {
      if (!p) return false;
      if (p.id && seenIds.has(p.id)) return false;
      const urlKey = p.originalUrl || p.url;
      if (urlKey && seenUrls.has(urlKey)) return false;
      if (p.id) seenIds.add(p.id);
      if (urlKey) seenUrls.add(urlKey);
      return true;
    });

    const next = { ...photosRef.current };
    if (uniqueList.length) next[sessionId] = uniqueList; else delete next[sessionId];
    applyPhotos(next); // optimistic, sama polanya kayak saveDay di App.jsx
    await saveDayPhotos(user.uid, selectedYmd, next);
  };

  // Sekali unggah menghasilkan DUA berkas: arsip (dipakai saat foto dibuka/diedit/diunduh)
  // dan thumbnail ~30KB (dipakai kartu sesi & strip). Tanpa thumb, tiap kartu menarik berkas
  // arsip penuh dan sehari dengan 5 foto habis ~2MB kuota tiap dibuka.
  const uploadPhotoPair = async (sessionId, source) => {
    let blob;
    if (typeof source === 'string') {
      if (source.startsWith('data:')) {
        blob = dataUrlToBlob(source);
      } else {
        const res = await fetch(source);
        if (!res.ok) throw new Error(`Gagal memuat gambar (HTTP ${res.status})`);
        blob = await res.blob();
      }
    } else {
      blob = source;
    }
    if (!(blob instanceof Blob)) {
      throw new Error('Berkas foto tidak valid.');
    }
    const [full, thumb] = await Promise.all([
      compressImage(blob, PHOTO_KEEPSAKE),
      compressImage(blob, PHOTO_THUMB),
    ]);
    const [url, thumbUrl] = await Promise.all([
      uploadMealPhoto(user.uid, selectedYmd, sessionId, full.dataUrl),
      uploadMealPhoto(user.uid, selectedYmd, `${sessionId}_thumb`, thumb.dataUrl),
    ]);
    return { url, thumbUrl };
  };

  // Berkas yang sudah tidak dirujuk lagi dibuang biar tidak menumpuk jadi tagihan Storage.
  const dropFiles = (...urls) => [...new Set(urls.filter(Boolean))].forEach(deleteImageFromFirebase);

  const pendingPhotoUploadsRef = useRef(new Set());
  const pendingDetailItemIdsRef = useRef(null);

  // Foto langsung kelihatan detik itu juga lewat object URL lokal — kompresi (~1 detik untuk
  // foto belasan MP) dan upload jalan di belakang. Preview disimpan terpisah dari daftar
  // tersimpan supaya gak ketiban snapshot Firestore yang datang di tengah proses.
  const addPhoto = async (sessionId, fileOrDataUrl, forcedId = null) => {
    if (!sessionId || !fileOrDataUrl) return;

    // Cegah upload dobel jika ada tap cepat berulang kali untuk berkas yang sama
    const uploadKey = `${sessionId}_${typeof fileOrDataUrl === 'string' ? fileOrDataUrl.slice(0, 80) : `${fileOrDataUrl.name || ''}_${fileOrDataUrl.size || 0}`}`;
    if (pendingPhotoUploadsRef.current.has(uploadKey)) {
      console.warn('Duplicate photo upload prevented:', uploadKey);
      return;
    }
    pendingPhotoUploadsRef.current.add(uploadKey);

    const isString = typeof fileOrDataUrl === 'string';
    const tempId = forcedId || `p_${Date.now()}`;
    let sourceToUpload = fileOrDataUrl;
    let localUrl = fileOrDataUrl;

    if (!isString && fileOrDataUrl) {
      try {
        // Segera baca ke ArrayBuffer/Blob murni agar tidak terpengaruh siklus hidup input/file handle Android
        const buf = await fileOrDataUrl.arrayBuffer();
        sourceToUpload = new Blob([buf], { type: fileOrDataUrl.type || 'image/jpeg' });
        localUrl = URL.createObjectURL(sourceToUpload);
      } catch {
        try {
          localUrl = URL.createObjectURL(fileOrDataUrl);
        } catch {
          localUrl = '';
        }
      }
    }

    setPendingPhotos((prev) => ({ ...prev, [sessionId]: [...(prev[sessionId] || []), { id: tempId, url: localUrl, pending: true, time: new Date().toTimeString().slice(0, 5) }] }));
    await new Promise(r => setTimeout(r, 50)); // Jeda 50ms agar UI merender preview SEBELUM thread diblokir kompresi!
    try {
      const { url, thumbUrl } = await uploadPhotoPair(sessionId, sourceToUpload);
      await writePhotos(sessionId, [
        ...storedPhotos(sessionId).filter((p) => p.id !== tempId),
        { id: tempId, url, originalUrl: url, thumbUrl, originalThumbUrl: thumbUrl, time: new Date().toTimeString().slice(0, 5) },
      ]);
    } catch (e) {
      showAlert(humanizePhotoError(e));
    } finally {
      pendingPhotoUploadsRef.current.delete(uploadKey);
      setPendingPhotos((prev) => ({ ...prev, [sessionId]: (prev[sessionId] || []).filter((p) => p.id !== tempId) }));
      if (!isString && localUrl && localUrl.startsWith('blob:')) URL.revokeObjectURL(localUrl);
    }
  };
  // Kamera & Galeri bawaan HP murni (HTML5 input capture & file picker)
  // Membuka kamera/galeri bawaan sistem OS langsung tanpa layer perantara / re-kompresi Capacitor,
  // menghasilkan tangkapan real-time sensor penuh (full resolution) dan preview 0ms.
  const openCamera = (onFile, inputRef) => {
    inputRef?.current?.click();
  };

  const openGallery = (onFile, inputRef) => {
    inputRef?.current?.click();
  };

  // Simpan ke galeri / bagikan via native MediaSave, File System Access API, Web Share API, atau clipboard (Anti-IDM).
  const shareOrCopyPhoto = async (sessionId, photo) => {
    try {
      const targetUrl = photo?.originalUrl || photo?.url;
      if (!targetUrl) throw new Error('URL foto tidak ditemukan');

      let blob;
      if (targetUrl.startsWith('data:') || targetUrl.startsWith('blob:')) {
        const res = await fetch(targetUrl);
        blob = await res.blob();
      } else {
        try {
          const res = await fetch(targetUrl, { mode: 'cors' });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          blob = await res.blob();
        } catch {
          // Fallback via Image -> canvas jika fetch kena restriksi CORS
          blob = await new Promise((resolve, reject) => {
            const img = new window.Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
              try {
                const canvas = document.createElement('canvas');
                canvas.width = img.naturalWidth || img.width;
                canvas.height = img.naturalHeight || img.height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0);
                canvas.toBlob((b) => {
                  if (b) resolve(b);
                  else reject(new Error('Gagal mengonversi gambar'));
                }, 'image/webp', 1.0);
              } catch (canvasErr) {
                reject(canvasErr);
              }
            };
            img.onerror = () => reject(new Error('Gagal memuat gambar'));
            img.src = targetUrl;
          });
        }
      }

      const safeMime = blob.type && blob.type.startsWith('image/') ? blob.type : 'image/webp';
      const convertBlobTo = (srcBlob, targetMime, quality = 0.95) =>
        new Promise((resolve, reject) => {
          const objUrl = URL.createObjectURL(srcBlob);
          const img = new window.Image();
          img.onload = () => {
            try {
              const canvas = document.createElement('canvas');
              canvas.width = img.naturalWidth || img.width;
              canvas.height = img.naturalHeight || img.height;
              canvas.getContext('2d').drawImage(img, 0, 0);
              canvas.toBlob((b) => {
                URL.revokeObjectURL(objUrl);
                if (b) resolve(b);
                else reject(new Error(`Gagal mengonversi gambar ke ${targetMime}`));
              }, targetMime, quality);
            } catch (err) {
              URL.revokeObjectURL(objUrl);
              reject(err);
            }
          };
          img.onerror = () => {
            URL.revokeObjectURL(objUrl);
            reject(new Error('Gagal memuat gambar untuk dikonversi'));
          };
          img.src = objUrl;
        });

      const stamp = Date.now().toString().slice(-4);
      const baseName = `lomeal-${selectedYmd || 'foto'}-${sessionId || 'makanan'}-${stamp}`;
      const extFromMime = (m) => (m === 'image/png' ? 'png' : m === 'image/jpeg' ? 'jpg' : 'webp');

      // 1. Native Android APK: simpan langsung ke Galeri (Pictures/LoMeal) via MediaSavePlugin
      const nativeMediaSave = typeof window !== 'undefined' && isNativeApp() ? window.Capacitor?.Plugins?.MediaSave : null;
      if (nativeMediaSave && typeof nativeMediaSave.saveImage === 'function') {
        try {
          const jpgBlob = safeMime === 'image/jpeg' || safeMime === 'image/png'
            ? blob
            : await convertBlobTo(blob, 'image/jpeg', 0.95);
          const outMime = jpgBlob.type || 'image/jpeg';
          const base64Data = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
            reader.onerror = () => reject(new Error('Gagal membaca berkas foto'));
            reader.readAsDataURL(jpgBlob);
          });
          await nativeMediaSave.saveImage({
            base64: base64Data,
            mimeType: outMime,
            fileName: `${baseName}.${extFromMime(outMime)}`,
          });
          showToast?.('Foto disimpan ke galeri');
          return;
        } catch (nativeErr) {
          console.warn('Native MediaSave failed, falling back:', nativeErr);
        }
      }

      // 2. Web Share API (coba mime asli, lalu fallback JPEG/PNG karena banyak Android sheet menolak WebP)
      if (typeof navigator !== 'undefined' && typeof File !== 'undefined' && navigator.share) {
        const candidates = [new File([blob], `${baseName}.${extFromMime(safeMime)}`, { type: safeMime })];
        if (safeMime === 'image/webp') {
          try {
            const jpgBlob = await convertBlobTo(blob, 'image/jpeg', 0.95);
            candidates.push(new File([jpgBlob], `${baseName}.jpg`, { type: 'image/jpeg' }));
          } catch (_) {}
        }
        for (const file of candidates) {
          if (!navigator.canShare || navigator.canShare({ files: [file] })) {
            try {
              await navigator.share({ files: [file], title: 'Foto Makanan LoMeal' });
              showToast?.('Foto siap dibagikan atau disimpan');
              return;
            } catch (shareErr) {
              if (shareErr?.name === 'AbortError') return;
            }
          }
        }
      }

      // 3. Desktop File System Access API (simpan langsung tanpa memicu IDM / <a download>)
      if (typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function') {
        try {
          const jpgBlob = safeMime === 'image/png' || safeMime === 'image/jpeg'
            ? blob
            : await convertBlobTo(blob, 'image/jpeg', 0.95);
          const outMime = jpgBlob.type || 'image/jpeg';
          const ext = extFromMime(outMime);
          const handle = await window.showSaveFilePicker({
            suggestedName: `${baseName}.${ext}`,
            types: [{ description: 'Gambar', accept: { [outMime]: [`.${ext}`] } }],
          });
          const writable = await handle.createWritable();
          await writable.write(jpgBlob);
          await writable.close();
          showToast?.('Foto berhasil disimpan');
          return;
        } catch (pickerErr) {
          if (pickerErr?.name === 'AbortError') return;
          console.warn('showSaveFilePicker failed, falling back to clipboard:', pickerErr);
        }
      }

      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
          const pngBlob = safeMime === 'image/png' ? blob : await convertBlobTo(blob, 'image/png');
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
          showToast?.('Foto disalin ke clipboard');
          return;
        }
      } catch (clipErr) {
        console.warn('ClipboardItem image failed, falling back to URL:', clipErr);
      }

      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(targetUrl);
        showToast?.('Tautan foto disalin ke clipboard');
        return;
      }
      throw new Error('Perangkat tidak mendukung simpan atau bagikan foto langsung');
    } catch (e) {
      showAlert(humanizePhotoError(e, 'Foto belum bisa disimpan atau dibagikan di perangkat ini. Coba lagi beberapa saat lagi.'));
    }
  };

  const removePhoto = async (sessionId, photo) => {
    if (!(await showConfirm('Hapus foto ini? Foto yang dihapus tidak bisa dikembalikan.', { title: 'Hapus Foto', confirmText: 'Hapus', danger: true }))) return;
    await writePhotos(sessionId, storedPhotos(sessionId).filter((p) => p.id !== photo.id));
    dropFiles(photo.url, photo.originalUrl, photo.thumbUrl, photo.originalThumbUrl);
  };

  // dataUrl null = balik ke foto asli. Thumbnail ikut diperbarui, kalau tidak strip masih
  // memajang versi sebelum di-crop. Versi asli & thumb aslinya sengaja disimpan terus supaya
  // "Foto Asli" tidak perlu mengunduh ulang apa pun.
  const replacePhoto = async (sessionId, photo, dataUrl, isNewOriginal = false) => {
    try {
      if (isNewOriginal && dataUrl) {
        const next = await uploadPhotoPair(sessionId, dataUrl);
        await writePhotos(sessionId, storedPhotos(sessionId).map((p) => (p.id === photo.id ? { ...p, ...next, originalUrl: next.url, originalThumbUrl: next.thumbUrl } : p)));
        if (photo.url) dropFiles(photo.url);
        if (photo.originalUrl && photo.originalUrl !== photo.url) dropFiles(photo.originalUrl);
        if (photo.thumbUrl) dropFiles(photo.thumbUrl);
        if (photo.originalThumbUrl && photo.originalThumbUrl !== photo.thumbUrl) dropFiles(photo.originalThumbUrl);
      } else {
        const next = dataUrl
          ? await uploadPhotoPair(sessionId, dataUrl)
          : { url: photo.originalUrl, thumbUrl: photo.originalThumbUrl || photo.originalUrl };
        await writePhotos(sessionId, storedPhotos(sessionId).map((p) => (p.id === photo.id ? { ...p, ...next } : p)));
        // Buang hasil crop yang barusan digantikan — tapi jangan sentuh berkas aslinya.
        if (photo.url !== photo.originalUrl) dropFiles(photo.url);
        if (photo.thumbUrl && photo.thumbUrl !== photo.originalThumbUrl) dropFiles(photo.thumbUrl);
      }
    } catch (e) {
      showAlert(humanizePhotoError(e));
    }
  };

  const isToday = selectedYmd === todayYmd;
  const isFuture = selectedYmd > todayYmd;
  
  // Base targets: Untuk hari ini (live) & tanggal depan, selalu pakai profile.targets terbaru.
  // Untuk tanggal lampau, pakai day.targetSnapshot (arsip target hari itu).
  const targets = (isToday || isFuture ? profile?.targets : (day.targetSnapshot || profile?.targets)) || {};
  const selectedLyfitDay = isToday ? (lyfitToday || extractLyfitDay(lyfitYearData, selectedYmd)) : extractLyfitDay(lyfitYearData, selectedYmd);

  const summary = useMemo(() => computeDaySummary({
    day,
    targets,
    lyfitDay: selectedLyfitDay,
    profile,
    logymUser: !!logymUser,
    isFuture,
  }), [day, targets, selectedLyfitDay, profile, logymUser, isFuture]);

  const totals = summary.totals;
  const effectiveTargets = summary.targets || targets;
  const dietGoal = targets.dietGoal || profile?.dietGoal || 'maintenance';
  const baseTdee = summary.baseTdee;
  const kcalDiff = summary.programDelta;
  const burnedTotal = summary.burnedTotal;
  const targetKcal = summary.targetKcal;

  // ---------- Date Strip horizontal (±30 hari) ----------
  const dates = useMemo(() => {
    const out = [];
    for (let i = -30; i <= 30; i++) {
      const d = new Date();
      d.setDate(d.getDate() + i);
      out.push({ ymd: getLocalYMD(d), day: d.getDate(), dow: DAY_NAMES_ID[d.getDay()] });
    }
    return out;
  }, []);

  const stripRef = useRef(null);
  const mountRef = useRef(true);

  // Auto-scroll tombol sesi aktif ke tengah di sheet hasil Lomy, biar kelihatan walau
  // daftar sesi kepanjangan dan sesi terpilih ada di ujung yang ke-scroll keluar layar.
  const sessionStripRef = useRef(null);
  useEffect(() => {
    if (!aiResult || !sessionStripRef.current) return;
    const container = sessionStripRef.current;
    const activeBtn = container.querySelector(`button[data-session="${aiTargetSession}"]`);
    if (activeBtn) {
      container.scrollTo({ left: activeBtn.offsetLeft - container.offsetWidth / 2 + activeBtn.offsetWidth / 2, behavior: 'smooth' });
    }
  }, [aiResult, aiTargetSession]);

  // Kunci scroll halaman di belakang selama sheet hasil Lomy kebuka.
  useEffect(() => {
    if (!aiResult) return;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, [!!aiResult]);

  useEffect(() => {
    if (!stripRef.current) return;
    const activeBtn = stripRef.current.querySelector(`button[data-ymd="${selectedYmd}"]`);
    if (activeBtn) {
      const container = stripRef.current;
      const scrollLeft = activeBtn.offsetLeft - container.offsetWidth / 2 + activeBtn.offsetWidth / 2;
      container.scrollTo({ left: scrollLeft, behavior: mountRef.current ? 'instant' : 'smooth' });
    }
    mountRef.current = false;
  }, [selectedYmd]);

  const persistDay = (newDay) => saveDay(selectedYmd, newDay);

  const startEditing = () => {
    const currentDay = daysMap[selectedYmd] || day || {};
    const currentMeals = currentDay.meals?.[detailSession] || [];
    setDraftMeals(structuredClone(currentMeals));
    setDraftSlideTimes({});
    setDraftTitle(sessionTitleInput);
    setIsEditingItems(true);
  };

  const handleCancelEdit = () => {
    setDraftMeals(null);
    setDraftSlideTimes({});
    const currentDay = daysMap[selectedYmd] || day || {};
    const orig = currentDay?.sessionLabels?.[detailSession] || profile?.settings?.sessionLabels?.[detailSession] || MEAL_SESSIONS.find(s => s.id === detailSession)?.label || (detailSession?.startsWith('snack') ? `Camilan ${detailSession.replace('snack', '')}` : 'Sesi Baru');
    setSessionTitleInput(orig);
    setIsEditingItems(false);
  };

  const handleSaveEdit = (slides = []) => {
    const currentDay = daysMap[selectedYmd] || day || {};
    const meals = { ...(currentDay.meals || {}) };
    if (draftMeals !== null) {
      if (saveMealPrepsFn && mealPreps) {
        const originalItems = currentDay.meals?.[detailSession] || [];
        const draftIds = new Set(draftMeals.map(x => x.id));
        const deletedMealPrepItems = originalItems.filter(x => !draftIds.has(x.id) && (x.batchId || x.isMealPrep));
        if (deletedMealPrepItems.length > 0) {
          saveMealPrepsFn(mealPreps.map(b => {
            const returnedCount = deletedMealPrepItems.filter(item => item.batchId === b.id || (b.name && item.name && item.name.includes(b.name))).length;
            if (returnedCount > 0) {
              const maxP = b.initialPortions || b.totalPortions || 99;
              return { ...b, remainingPortions: Math.min(maxP, (b.remainingPortions || 0) + returnedCount) };
            }
            return b;
          }));
        }
      }
      const sessionPhotos = photosOf(detailSession);
      let finalizedDraftMeals = draftMeals;
      if (sessionPhotos.length > 0) {
        const validPhotoIds = new Set(sessionPhotos.map(p => p.id));
        finalizedDraftMeals = finalizedDraftMeals.map(item => {
          if (item.photoId && !validPhotoIds.has(item.photoId)) {
            return { ...item, photoId: null };
          }
          return item;
        });
      }
      meals[detailSession] = finalizedDraftMeals;
    }

    const newDay = { ...currentDay, meals };

    const trimmedTitle = sessionTitleInput.trim();
    const currentLabel = currentDay?.sessionLabels?.[detailSession] || profile?.settings?.sessionLabels?.[detailSession] || MEAL_SESSIONS.find(s => s.id === detailSession)?.label || '';
    if (trimmedTitle && trimmedTitle !== currentLabel) {
      newDay.sessionLabels = { ...(currentDay.sessionLabels || {}), [detailSession]: trimmedTitle };
      if (saveProfilePatch) {
        saveProfilePatch({
          settings: {
            ...(profile?.settings || {}),
            sessionLabels: {
              ...(profile?.settings?.sessionLabels || {}),
              [detailSession]: trimmedTitle,
            },
          },
        });
      }
    }

    if (Object.keys(draftSlideTimes).length > 0) {
      const sessionTimes = { ...(currentDay.sessionTimes || {}) };
      Object.entries(draftSlideTimes).forEach(([idxStr, newTime]) => {
        const idx = parseInt(idxStr, 10);
        if (idx === 0 || !sessionTimes[detailSession]) {
          sessionTimes[detailSession] = newTime;
        }
        const targetSlide = slides[idx];
        if (targetSlide?.photo) {
          const updatedPhotos = storedPhotos(detailSession).map(p => p.id === targetSlide.photo.id ? { ...p, time: newTime } : p);
          writePhotos(detailSession, updatedPhotos);
        }
      });
      newDay.sessionTimes = sessionTimes;
    }

    persistDay(newDay);
    setDraftMeals(null);
    setDraftSlideTimes({});
    setIsEditingItems(false);
    showToast('Perubahan berhasil disimpan');
  };

  const closeDetailSession = () => {
    setDraftMeals(null);
    setDraftSlideTimes({});
    const currentDay = daysMap[selectedYmd] || day || {};
    const orig = currentDay?.sessionLabels?.[detailSession] || profile?.settings?.sessionLabels?.[detailSession] || MEAL_SESSIONS.find(s => s.id === detailSession)?.label || '';
    setSessionTitleInput(orig);
    setIsEditingItems(false);
    setDetailSession(null);
  };

  const handleRemoveSession = async (sessionId) => {
    const sessionLabel = activeSessions.find(s => s.id === sessionId)?.label || '';
    if (!(await showConfirm(`Yakin ingin menghapus sesi ${sessionLabel} beserta isinya dari hari ini?`, { title: 'Hapus Sesi?', confirmText: 'Hapus', danger: true }))) return;
    
    const currentDay = daysMap[selectedYmd] || day || {};
    const meals = { ...(currentDay.meals || {}) };
    delete meals[sessionId];
    const hidden = [...(currentDay.hiddenSessions || []), sessionId];
    storedPhotos(sessionId).forEach((p) => dropFiles(p.url, p.originalUrl, p.thumbUrl, p.originalThumbUrl));
    writePhotos(sessionId, []);
    persistDay({ ...currentDay, meals, hiddenSessions: hidden });
    setDraftMeals(null);
    setDraftSlideTimes({});
    setIsEditingItems(false);
    setDetailSession(null);
  };

  const removeEntry = async (sessionId, entryId) => {
    if (isEditingItems && draftMeals !== null) {
      const targetEntry = draftMeals.find(e => e.id === entryId);
      if (!targetEntry) return;
      if (!(await showConfirm('Hapus menu ini dari catatan?', { title: 'Hapus Menu', confirmText: 'Hapus', danger: true }))) return;
      setDraftMeals(draftMeals.filter(e => e.id !== entryId));
      return;
    }

    const currentDay = daysMap[selectedYmd] || day || {};
    const targetEntry = (currentDay.meals?.[sessionId] || []).find(e => e.id === entryId);
    if (!targetEntry) return;

    if (!(await showConfirm('Hapus menu ini dari catatan?', { title: 'Hapus Menu', confirmText: 'Hapus', danger: true }))) return;

    // Jika berasal dari Meal Prep, kembalikan 1 porsi ke wadah/stok matang di Tab Program
    if ((targetEntry.batchId || targetEntry.isMealPrep) && saveMealPrepsFn && mealPreps) {
      saveMealPrepsFn(mealPreps.map(b => {
        if (b.id === targetEntry.batchId || (b.name && targetEntry.name && targetEntry.name.includes(b.name))) {
          const maxP = b.initialPortions || b.totalPortions || 99;
          return { ...b, remainingPortions: Math.min(maxP, (b.remainingPortions || 0) + 1) };
        }
        return b;
      }));
    }

    const meals = { ...(currentDay.meals || {}) };
    meals[sessionId] = (meals[sessionId] || []).filter(e => e.id !== entryId);
    persistDay({ ...currentDay, meals });
    showToast('Menu dihapus & stok dikembalikan ke Program.', { type: 'info' });
  };

  const toggleEatenStatus = (sessionId, e, checked) => {
    // 1. Update log entry
    const meals = { ...(day.meals || {}) };
    meals[sessionId] = meals[sessionId].map(x => x.id === e.id ? { ...x, isEaten: checked, planned: !checked } : x);
    persistDay({ ...day, meals });
    if (showToast) {
      showToast(checked ? 'Menu ditandai telah dikonsumsi' : 'Menu dikembalikan ke status rencana');
    }

    // 2. Deduct Domus stock
    if (e.domusItemId && domusItems) {
      const domusItem = domusItems.find(i => i.id === e.domusItemId);
      if (domusItem && checked) {
        const res = deductStock(domusItem, e.grams || 100);
        if (res.ok && res.depleted) {
          zeroDomusItemStock(e.domusItemId).catch(console.error);
          showToast(`Stok ${domusItem.name} di kulkas (Domus) habis.`);
        } else if (res.ok) {
          updateDomusItemQuantity(e.domusItemId, res.value, res.unit).catch(console.error);
          showToast(`Sisa ${domusItem.name} di kulkas: ${formatStock(res)}`);
        }
      }
    }
  };

  const setSessionTime = (sessionId, timeStr) => {
    const sessionTimes = { ...(day.sessionTimes || {}) };
    sessionTimes[sessionId] = timeStr;
    persistDay({ ...day, sessionTimes });
  };

  const executeCopyOrMove = async (isMove) => {
    if (!copySourceSession || copyTargetSessions.length === 0 || copySelectedItems.length === 0) return;
    const allSourceMeals = day.meals?.[copySourceSession] || [];
    const sourceMeals = allSourceMeals.filter(e => copySelectedItems.includes(e.id));
    if (sourceMeals.length === 0) return;
    
    const isSameDate = copyTargetDate === selectedYmd;
    const targetDay = isSameDate ? { ...day } : { meals: {}, water: 0, ...(daysMap[copyTargetDate] || {}) };
    const targetMeals = { ...(targetDay.meals || {}) };
    const sessionTimes = targetDay.sessionTimes || profile?.settings?.defaultSessionTimes || DEFAULT_SESSION_TIMES;
    
    let targetDayPhotos = isSameDate ? { ...photosRef.current } : { ...(await getDayPhotos(user.uid, copyTargetDate)) };
    
    copyTargetSessions.forEach(targetId => {
      const targetTime = sessionTimes[targetId] || '12:00';
      const cloned = sourceMeals.map(e => ({ 
        ...e, 
        id: Math.random().toString(36).substr(2, 9),
        time: targetTime
      }));
      
      if (copySourcePhoto) {
         const clonedPhoto = { ...copySourcePhoto, id: `p_${Date.now()}_${Math.random().toString(36).substr(2, 5)}` };
         cloned.forEach(c => c.photoId = clonedPhoto.id);
         targetDayPhotos[targetId] = [...(targetDayPhotos[targetId] || []), clonedPhoto];
      }
      
      targetMeals[targetId] = [...(targetMeals[targetId] || []), ...cloned];
    });
    targetDay.meals = targetMeals;
    
    if (isMove) {
      const sourceDayMeals = isSameDate ? targetMeals : { ...(day.meals || {}) };
      sourceDayMeals[copySourceSession] = allSourceMeals.filter(e => !copySelectedItems.includes(e.id));
      if (sourceDayMeals[copySourceSession].length === 0) delete sourceDayMeals[copySourceSession];
      
      let sourceDayPhotos = isSameDate ? targetDayPhotos : { ...photosRef.current };
      if (copySourcePhoto) {
         const remainingItemsForPhoto = sourceDayMeals[copySourceSession]?.filter(e => e.photoId === copySourcePhoto.id) || [];
         if (remainingItemsForPhoto.length === 0) {
             sourceDayPhotos[copySourceSession] = (sourceDayPhotos[copySourceSession] || []).filter(p => p.id !== copySourcePhoto.id);
             if (!isSameDate) {
                 await saveDayPhotos(user.uid, selectedYmd, sourceDayPhotos);
                 applyPhotos(sourceDayPhotos);
             } else {
                 targetDayPhotos = sourceDayPhotos;
             }
         }
      }
      
      if (!isSameDate) {
        saveDay(selectedYmd, { ...day, meals: sourceDayMeals });
      }
    }
    
    if (isSameDate) {
      persistDay(targetDay);
      applyPhotos(targetDayPhotos);
      await saveDayPhotos(user.uid, selectedYmd, targetDayPhotos);
    } else {
      saveDay(copyTargetDate, targetDay);
      await saveDayPhotos(user.uid, copyTargetDate, targetDayPhotos);
    }
    
    if (isMove && draftMeals !== null && copySourceSession === detailSession) {
      setDraftMeals(prev => (prev || []).filter(e => !copySelectedItems.includes(e.id)));
    }
    setCopySourceSession(null);
    setCopyTargetSessions([]);
    setCopySelectedItems([]);
    setCopySourcePhoto(null);
    showToast(isMove ? 'Menu berhasil dipindah!' : 'Menu berhasil disalin!');
  };

  // ---------- Water Tracker ----------
  const addWater = (ml) => {
    const meals = { ...(day.meals || {}) };
    meals['drink'] = [...(meals['drink'] || []), makeEntry({ name: 'Air Putih', grams: ml, unit: 'ml', nutrition: { ...EMPTY_NUTRITION }, source: 'manual' })];
    persistDay({ ...day, meals, water: Math.max(0, (day.water || 0) + ml) });
  };

  // ---------- Lomy: Satpam + Magic Prompt ----------
  const guardAi = async () => {
    const quota = await checkAndCountAiUsage(user.uid, todayYmd, AI_DAILY_LIMIT);
    if (!quota.allowed) {
      await showAlert(`Kuota Lomy harian habis (${AI_DAILY_LIMIT} request/hari). Gunakan input manual — besok kuota reset. 🙏`);
      return false;
    }
    return true;
  };

  // Batch: kalau sheet hasil Lomy sudah kebuka (aiResult ada isinya), item baru NAMBAH ke
  // list yang sama alih-alih ganti/nutup sheet — jadi user bisa kirim beberapa kali sebelum
  // pencet "Catat". Sesi target cuma di-auto-pilih untuk item PERTAMA di batch; abis itu
  // ikut pilihan user biar gak ke-reset tiap nambah item baru.
  const appendAiResult = (newFoods, meta = {}) => {
    setAiResult(prev => prev ? { ...prev, ...meta, foods: [...prev.foods, ...withBase(newFoods)] } : { foods: withBase(newFoods), time: new Date().toTimeString().slice(0, 5), ...meta });
  };

  const runMagicPrompt = async (forcedText = null) => {
    const text = typeof forcedText === 'string' ? forcedText.trim() : chatText.trim();
    if (!text || aiBusy) return;

    chatInputRef.current?.blur();

    if (!aiResult) setAiTargetSession(detailSession || getNearestSessionId());

    const controller = new AbortController();
    setAiAbortController(controller);

    // 1. CEK CACHE LOKAL (0 Detik)
    const normalizedText = cacheKey(text); // kunci yang sama persis dipakai waktu nyimpan
    const localCache = getLocalPatternCache();
    if (localCache[normalizedText]) {
       appendAiResult(localCache[normalizedText], { isOffline: true });
       setChatText('');
       setAiAbortController(null);
       return;
    }

    // 2. PARSER LOKAL (0 detik, offline) — dijalanin SEBELUM cache global, karena cache global
    // itu getDoc ke Firestore alias round-trip jaringan. Kalau makanannya sebenernya ada di
    // database (bawaan atau custom milik user), gak ada alasan nunggu jaringan duluan.
    try {
      // customFoods datang dari prop (dokumen custom_foods). Dulu di sini dibaca dari
      // profile.customFoods yang GAK PERNAH ADA isinya → parser lokal gak pernah lihat
      // makanan custom user, jadi selalu jatuh ke Lomy dan kerasa lemot.
      const localResult = runLocalNlpParse(text, customFoods);

      if (localResult && localResult.foods?.length > 0) {
          saveLocalPatternCache(text, localResult.foods);
          appendAiResult(localResult.foods, { isOffline: true, source: 'text_ai' }); // Tanda diproses lokal
          setChatText('');
          setAiAbortController(null);
          return;
      }
    } catch (e) {
      console.warn("Offline NLP parsing failed, fallback ke Lomy:", e);
    }

    // 3. CEK FIREBASE GLOBAL CACHE (hasil parse user lain untuk teks yang sama persis)
    setAiBusy(true); // Tampilkan indikator proses untuk network request
    let quotaDeducted = false;
    try {
      const globalFoods = await checkGlobalPatternCache(normalizedText);
      if (controller.signal.aborted) return;
      if (globalFoods && globalFoods.length > 0) {
         saveLocalPatternCache(text, globalFoods);
         appendAiResult(globalFoods, { isOffline: true, source: 'text_ai' });
         setChatText('');
         return;
      }

      // OpenFoodFacts v2 mengabaikan parameter search_terms sehingga mengembalikan produk Prancis acak; langsung teruskan ke Lomy AI.

      // 4. FALLBACK KE Lomy (Jika teks kompleks/nama makanan aneh)
      if (!(await guardAi())) {
         return;
      }
      quotaDeducted = true;
      if (controller.signal.aborted) {
        refundAiUsage(user.uid);
        return;
      }

      // LOG SEARCH MISS ANONIMOUSLY (untuk trend catcher / kurasi)
      const safeText = text.trim().toLowerCase().substring(0, 100);
      if (safeText.length > 2) {
         setDoc(doc(db, 'lomeal_search_misses', safeText.replace(/\//g, '_')), {
            query: safeText,
            count: increment(1),
            lastSearched: new Date().toISOString()
         }, { merge: true }).catch(() => {});
      }

      const res = await parseFoodText(aiKey, text, controller.signal, customFoods);
      if (res.foods?.length) {
         saveLocalPatternCache(text, res.foods);
         saveGlobalPatternCache(text, res.foods);
         appendAiResult(res.foods, { isOffline: false, source: 'text_ai' });
         setChatText('');
      } else {
         await showAlert('Lomy tidak menemukan makanan pada teks itu. Coba lebih spesifik, mis. "nasi 1 centong, ayam goreng 1 potong".');
      }
    } catch (e) {
      if (e.name === 'AbortError') {
        if (quotaDeducted) refundAiUsage(user.uid); // dibatalin user — kuota dibalikin
        return;
      }
      const isOutOfScope = e.code === 'OUT_OF_SCOPE' || e.message === 'OUT_OF_SCOPE';
      let savedToInbox = false;
      if (!isOutOfScope && user?.uid) {
        try {
          await enqueueFoodTextJob({
            uid: user.uid,
            text,
            targetSession: aiTargetSession || detailSession || getNearestSessionId(),
            ymd: selectedYmd,
            customFoods,
            initialStatus: 'needs_retry',
            failCode: e.code || 'UNKNOWN',
            failMessage: humanizeAiError(e, 'text', { savedToInbox: true }),
            userApiKey: Array.isArray(aiKey) ? aiKey[0] : (aiKey || ''),
          });
          savedToInbox = true;
          setChatText('');
        } catch (saveErr) {
          console.warn('Gagal simpan teks ke Inbox Pemindaian:', saveErr);
        }
      }
      await showAlert(humanizeAiError(e, 'text', { savedToInbox }));
    } finally {
      setAiBusy(false);
      setAiAbortController(null);
    }
  };

  const cancelAiRequest = () => {
    if (aiAbortController) {
      aiAbortController.abort();
      setAiAbortController(null);
      setAiBusy(false);
    }
  };

  const handleChatSubmit = (forcedText = null) => {
    const text = typeof forcedText === 'string' ? forcedText.trim() : chatText.trim();
    if (!text || aiBusy) return;

    // Deteksi jika user mengetik kata kunci pencarian umum (misal "pepes", "ayam", "soto")
    // tanpa kuantitas / satuan / pemisah multi-item
    const hasQuantity = /\d|\b(setengah|seperempat|sebuah|sebutir|sepotong|sepiring|segelas|secangkir|semangkok|semangkuk|selembar|sebungkus|sebatang|seekor|sesendok|secentong|setongkol|sebotol|sekaleng|sekeping|seporsi|secuil)\b/i.test(text);
    const hasMultiple = /[,;\n+]|\bdan\b|\bsama\b|\btambah\b|\bterus\b/i.test(text);

    if (!hasQuantity && !hasMultiple) {
      const clean = text.toLowerCase();
      const list = searchFoods(clean, customFoods);
      const hasExact = list.some(f => f.name.toLowerCase() === clean || (f.aliases || []).some(a => a.toLowerCase() === clean));

      // Jika ada beberapa makanan di database lokal tapi TIDAK ADA match persis:
      // Buka modal pencarian FoodPickerModal dengan kata kunci ini supaya user bisa memilih
      // (bukan di-autolog ke salah satu makanan secara sepihak)
      if (list.length > 0 && !hasExact) {
        chatInputRef.current?.blur();
        setDismissSuggestions(true);
        if (!aiResult) setAiTargetSession(detailSession || getNearestSessionId());
        setPickerSearchTerm(text);
        setPickerOpen(true);
        return;
      }
    }

    setDismissSuggestions(true);
    runMagicPrompt(text);
  };

  const handleDetailPhotoUpload = (eOrFile, sessionId, targetItemIds = null) => {
    const isEvent = eOrFile && eOrFile.target;
    const file = isEvent ? eOrFile.target.files?.[0] : eOrFile;
    if (isEvent) eOrFile.target.value = ''; // reset agar file yang sama bisa dipilih lagi tanpa macet
    const resolvedItemIds = targetItemIds || pendingDetailItemIdsRef.current;
    pendingDetailItemIdsRef.current = null;
    if (!file) return;
    const newPhotoId = `p_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    addPhoto(sessionId, file, newPhotoId);

    // Linkkan item di slide ini (jika ada targetItemIds) ke foto yang baru diunggah
    if (resolvedItemIds && resolvedItemIds.size > 0) {
      if (isEditingItems && draftMeals !== null) {
        setDraftMeals(prev => (prev || []).map(item => (resolvedItemIds.has(item.id) && !item.photoId ? { ...item, photoId: newPhotoId } : item)));
      } else {
        const currentDay = daysMap[selectedYmd] || day || {};
        const meals = { ...(currentDay.meals || {}) };
        const currentItems = meals[sessionId] || [];
        const updatedItems = currentItems.map(item => (resolvedItemIds.has(item.id) && !item.photoId ? { ...item, photoId: newPhotoId } : item));
        persistDay({ ...currentDay, meals: { ...meals, [sessionId]: updatedItems } });
      }
    }
  };

  const handleReanalyzeSessionPhoto = async (sessionId, photo) => {
    if (!photo || !photo.url) return;

    const ok = await showConfirm(
      'Foto akan dianalisis ulang memakai kuota AI. Lanjutkan?',
      {
        title: 'Hitung Ulang?',
        confirmText: 'Hitung Ulang',
        cancelText: 'Batal',
      }
    );
    if (!ok) return;

    if (!(await guardAi())) return;
    requestNotificationPermission().catch(() => {});

    const controller = new AbortController();
    setAiAbortController(controller);
    setAiBusy(true);
    await acquireAiWakeLock();

    try {
      const photoBase64 = await toDataUrl(photo.url);
      const mimeType = photoBase64.substring(photoBase64.indexOf(":") + 1, photoBase64.indexOf(";"));
      const rawBase64 = photoBase64.split(",")[1];
      const res = await analyzeSmartPhoto(aiKey, rawBase64, mimeType, controller.signal);
      
      let items = [];
      if (res.type === 'label') {
         items = [labelToItem(res)];
      } else {
         items = res.foods || [];
      }
      if (!items.length) throw new Error('Lomy tidak menemukan makanan.');
      
      const newEntries = items.map(f => makeEntry({
        name: f.name,
        grams: f.grams,
        unit: 'g',
        nutrition: { ...EMPTY_NUTRITION, ...f.nutrition },
        source: 'ai',
        photoId: photo.id,
        time: photo.time || new Date().toTimeString().slice(0, 5)
      }));
      const existingItems = day.meals?.[sessionId] || [];
      
      const stringSimilarity = (a, b) => {
        const aa = (a||'').toLowerCase();
        const bb = (b||'').toLowerCase();
        if (aa === bb) return 1;
        if (aa.includes(bb) || bb.includes(aa)) return 0.8;
        const wordsA = aa.split(' ');
        const wordsB = bb.split(' ');
        const common = wordsA.filter(w => wordsB.includes(w)).length;
        return common / Math.max(wordsA.length, wordsB.length);
      };

      let combined = [...existingItems, ...newEntries];
      let sorted = [];
      let processed = new Set();
      
      for (let i = 0; i < combined.length; i++) {
        if (processed.has(combined[i].id)) continue;
        sorted.push(combined[i]);
        processed.add(combined[i].id);
        
        let matches = [];
        for (let j = i + 1; j < combined.length; j++) {
          if (processed.has(combined[j].id)) continue;
          if (stringSimilarity(combined[i].name, combined[j].name) > 0.4) {
            matches.push(combined[j]);
          }
        }
        for (const match of matches) {
          sorted.push(match);
          processed.add(match.id);
        }
      }
      
      if (isEditingItems && draftMeals !== null) {
        setDraftMeals(prev => [...(prev || []), ...newEntries]);
      }
      persistDay({ ...day, meals: { ...(day.meals || {}), [sessionId]: sorted } });

      sendLocalNotification({
        title: 'Analisis Gizi Berhasil',
        body: 'Ketuk untuk melihat detailnya',
        extra: { type: 'ai_scan_done', targetSession: sessionId, ymd: selectedYmd, targetTab: '/log' }
      });

      showToast?.('Berhasil dianalisis! 🍽️');
    } catch (err) {
      if (err.name === 'AbortError') return refundAiUsage(user.uid);
      console.error(err);
      showAlert(humanizeAiError(err, 'photo'));
    } finally {
      releaseAiWakeLock();
      setAiBusy(false);
      setAiAbortController(null);
    }
  };

  // 1. PREVIEW 0 DETIK: Begitu kamera jepret / galeri dipilih, panggil ini SEKETIKA!
  const startPhotoScanPreview = (previewUrl) => {
    if (aiBusy) return;
    const photoId = scanSessionContextRef.current?.photoId || `p_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    const targetSession = scanSessionContextRef.current?.targetSession || detailSession || getNearestSessionId();
    setAiTargetSession(targetSession);

    scanSessionContextRef.current = { photoId, targetSession, previewUrl: previewUrl || scanSessionContextRef.current?.previewUrl };

    // TAMPILKAN MODAL CATAT MAKANAN SEKETIKA (0 MILIDETIK)!
    setAiResult(prev => ({
      foods: prev?.foods || [],
      photoDataUrl: previewUrl || prev?.photoDataUrl || null,
      photoFile: prev?.photoFile || null,
      photoId,
      time: prev?.time || new Date().toTimeString().slice(0, 5),
      isScanning: true,
    }));
  };

  const applyReadyJobToModal = async (job) => {
    if (!job) return;
    const sanitized = job.kind === 'food_text'
      ? sanitizeFoodTextResult(job.result, customFoods)
      : sanitizeSmartPhotoResult(job.result);
    const items = sanitized.type === 'label' ? [labelToItem(sanitized)] : (sanitized.foods || []);
    const targetSession = job.meta?.targetSession || detailSession || getNearestSessionId();

    if (items.length > 0) {
      setAiTargetSession(targetSession);
      setAiResult({
        foods: withBase(items),
        photoDataUrl: job.photoUrls?.[0] || aiResult?.photoDataUrl || null,
        photoFile: aiResult?.jobId === job.id ? aiResult.photoFile : null,
        isOcr: sanitized.type === 'label',
        photoId: job.meta?.photoId || aiResult?.photoId || job.id,
        time: new Date().toTimeString().slice(0, 5),
        isScanning: false,
        jobId: job.id,
      });
    } else {
      setAiResult(null);
      scanSessionContextRef.current = { photoId: null, targetSession: null, previewUrl: null };
      await markLomealAiJobApplied(job.id);
      await showAlert('Lomy belum mengenali makanan pada pemindaian ini. Silakan catat manual atau kirim ulang foto yang lebih jelas.');
    }
  };

  useEffect(() => {
    if (!aiResult?.isScanning || !aiResult?.jobId) return;
    const job = aiJobs.find((j) => j.id === aiResult.jobId);
    if (!job) return;
    if (job.status === 'ready') {
      applyReadyJobToModal(job);
    } else if (job.status === 'needs_retry') {
      setAiResult(null);
      scanSessionContextRef.current = { photoId: null, targetSession: null, previewUrl: null };
      showAlert(job.failMessage || humanizeAiError(job.failCode || 'UNKNOWN', 'photo', { savedToInbox: true }));
    }
  }, [aiJobs, aiResult?.isScanning, aiResult?.jobId]);

  useEffect(() => {
    if (!pendingApplyJob) return;
    applyReadyJobToModal(pendingApplyJob);
    onClearPendingApplyJob?.();
  }, [pendingApplyJob]);

  const runPhotoScan = (file) => {
    if (!file || aiBusy) return;

    // Baca byte file secepat mungkin sebelum input file di-reset / izin content:// Android habis
    const safeFilePromise = file instanceof Blob
      ? file.arrayBuffer()
        .then((buf) => new File([buf], file.name || `lomeal-${Date.now()}.jpg`, { type: file.type || 'image/jpeg' }))
        .catch(() => file)
      : Promise.resolve(file);

    let localPreviewUrl = null;
    try {
      localPreviewUrl = file.webPath || (file instanceof Blob ? URL.createObjectURL(file) : null);
    } catch (_) {}

    const photoId = `p_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    const targetSession = detailSession || getNearestSessionId();
    setAiTargetSession(targetSession);
    scanSessionContextRef.current = { photoId, targetSession, previewUrl: localPreviewUrl };

    // PREVIEW 0 DETIK: Langsung buka modal catat makanan seketika dengan foto asli dari memori!
    setAiResult({
      foods: [],
      photoDataUrl: localPreviewUrl,
      photoFile: file,
      photoId,
      time: new Date().toTimeString().slice(0, 5),
      isScanning: true,
      jobId: null,
    });

    // Unggah foto & antrekan job ke server agar tetap jalan meski app diminimize / ditutup
    setTimeout(() => {
      (async () => {
        const safeFile = await safeFilePromise;
        setAiResult((prev) =>
          prev && prev.photoId === photoId ? { ...prev, photoFile: safeFile } : prev,
        );
        if (!(await guardAi())) {
          setAiResult(null);
          scanSessionContextRef.current = { photoId: null, targetSession: null, previewUrl: null };
          return;
        }
        requestNotificationPermission().catch(() => {});

        const controller = new AbortController();
        setAiAbortController(controller);
        setAiBusy(true);
        await acquireAiWakeLock();

        try {
          const { jobId, dataUrl } = await enqueueFoodPhotoJob({
            uid: user.uid,
            file: safeFile,
            targetSession,
            ymd: selectedYmd,
            photoId,
            userApiKey: Array.isArray(aiKey) ? aiKey[0] : (aiKey || ''),
          });
          if (controller.signal.aborted) return;
          setAiResult((prev) =>
            prev && prev.isScanning && prev.photoId === photoId
              ? { ...prev, jobId, photoFile: safeFile, photoDataUrl: dataUrl || prev.photoDataUrl }
              : prev,
          );
        } catch (e) {
          setAiResult(null);
          scanSessionContextRef.current = { photoId: null, targetSession: null, previewUrl: null };

          if (e.name === 'AbortError') {
            return refundAiUsage(user.uid);
          }
          console.error('[runPhotoScan enqueue error]', e);

          // Fallback simpan foto ke sesi agar tidak hilang
          addPhoto(targetSession, safeFile, photoId).then(() => {
            setDetailSession(targetSession);
          }).catch((saveErr) => {
            console.warn('Gagal menyimpan foto ke sesi:', saveErr);
          });

          const sessionName = activeSessions.find((s) => s.id === targetSession)?.label || 'sesi';
          sendLocalNotification({
            title: 'Pemindaian Foto Tertunda',
            body: `Foto telah disimpan ke ${sessionName}. Ketuk untuk analisis ulang saat sinyal stabil.`,
            extra: { type: 'ai_scan_failed', targetSession, ymd: selectedYmd, targetTab: '/log' },
          });

          showAlert(humanizeAiError(e, 'photo'));
        } finally {
          releaseAiWakeLock();
          setAiBusy(false);
          setAiAbortController(null);
          scanSessionContextRef.current = { photoId: null, targetSession: null, previewUrl: null };
        }
      })();
    }, 150);
  };

  const isConfirmingAiRef = useRef(false);
  const [isConfirmingAi, setIsConfirmingAi] = useState(false);

  const confirmAiResult = async () => {
    if (isConfirmingAiRef.current || !aiResult) return;
    isConfirmingAiRef.current = true;
    setIsConfirmingAi(true);

    try {
      const { foods, photoDataUrl, photoFile } = aiResult;
    const meals = { ...(day.meals || {}) };
    const isFirstEntry = (meals[aiTargetSession] || []).length === 0;
    // 1. Lacak sinyal koreksi manual (jika kalori akhir diedit jauh dari prediksi awal Lomy)
    foods.forEach(f => {
       if (f.baseNutrition && f.nutrition) {
          const expectedKcal = Math.round(f.baseNutrition.kcal * (f.grams / (f.baseGrams || 100)));
          const actualKcal = Math.round(f.nutrition.kcal);
          if (Math.abs(expectedKcal - actualKcal) > 20) {
             const safeName = f.name.trim().toLowerCase().replace(/\//g, '_').substring(0, 100);
             setDoc(doc(db, 'lomeal_correction_signals', safeName), {
                foodName: f.name,
                oldKcal: expectedKcal,
                newKcal: actualKcal,
                count: increment(1),
                reportedAt: new Date().toISOString(),
                type: 'correction'
             }, { merge: true }).catch(() => {});
          }
       }
    });

    const photoId = (photoFile || photoDataUrl) ? `p_${Date.now()}_${Math.random().toString(36).substr(2, 5)}` : null;
    let resolvedPhotoId = photoId;
    let resolvedTime = aiResult.time || new Date().toTimeString().slice(0, 5);
    if (!photoId && detailSession && detailSession === aiTargetSession) {
      const currentSlides = computeSessionSlides(detailSession);
      const activeSlideIndex = Math.min(detailSlide, Math.max(0, currentSlides.length - 1));
      const curSlide = currentSlides[activeSlideIndex] || currentSlides[0];
      if (curSlide?.type === 'photo' && curSlide?.photo?.id) {
        resolvedPhotoId = curSlide.photo.id;
      }
      if (curSlide?.time) {
        resolvedTime = curSlide.time;
      }
    }
    const newEntries = foods.map(f => makeEntry({ name: f.name, grams: f.grams, unit: f.unit || (f.isDrink ? 'ml' : 'g'), nutrition: { ...EMPTY_NUTRITION, ...f.nutrition }, source: f.source || aiResult.source || 'ai', time: resolvedTime, photoId: resolvedPhotoId }));
    
    meals[aiTargetSession] = [
      ...(meals[aiTargetSession] || []),
      ...newEntries,
    ];
    
    let newDay = { ...day, meals };

    // Minuman ikut nambah hitungan cairan harian — sebelumnya "matcha latte 1 gelas" masuk
    // sebagai makanan doang dan tracker air tetap 0 mL.
    const drinkMl = newEntries.reduce((sum, e) => sum + (e.unit === 'ml' ? (Number(e.grams) || 0) : 0), 0);
    if (drinkMl > 0) newDay.water = (day.water || 0) + drinkMl;

    if (selectedYmd === todayYmd && isFirstEntry && newEntries.length > 0) {
      const sessionTimes = { ...(day.sessionTimes || {}) };
      sessionTimes[aiTargetSession] = newEntries[0].time;
      newDay.sessionTimes = sessionTimes;
    }
    // Foto ikut disimpan (nambah, gak nimpa). Utamakan Blob asli (photoFile) untuk kualitas arsip + thumb,
    // atau tautkan langsung URL Storage dari job latar jika photoFile tidak tersedia.
    if (photoId) {
      if (photoFile instanceof Blob) {
        addPhoto(aiTargetSession, photoFile, photoId);
      } else if (typeof photoDataUrl === 'string' && photoDataUrl.startsWith('http')) {
        writePhotos(aiTargetSession, [
          ...storedPhotos(aiTargetSession).filter((p) => p.id !== photoId),
          {
            id: photoId,
            url: photoDataUrl,
            originalUrl: photoDataUrl,
            thumbUrl: photoDataUrl,
            originalThumbUrl: photoDataUrl,
            time: aiResult.time || new Date().toTimeString().slice(0, 5),
          },
        ]).catch((saveErr) => {
          showAlert(humanizePhotoError(saveErr));
        });
      } else if (photoDataUrl) {
        addPhoto(aiTargetSession, photoDataUrl, photoId);
      }
    }
    if (aiResult.jobId) {
      markLomealAiJobApplied(aiResult.jobId);
    }
    
    // Simpan ke DB Custom jika dicentang — LEWATI yang namanya sudah ada (di database bawaan
    // maupun custom). Dulu tiap catatan selalu bikin entri baru, jadi "matcha latte" numpuk
    // puluhan kali dan bikin database custom membengkak.
    if (saveToDb && foods.length > 0) {
      const updatedCustomFoods = [...customFoods];
      const known = new Set(updatedCustomFoods.map((c) => c.name?.trim().toLowerCase()));
      foods.forEach(f => {
        const name = (f.name || 'Bahan Custom').trim();
        const key = name.toLowerCase();
        if (f.foodId || known.has(key) || searchFoods(name, []).some((d) => d.name.toLowerCase() === key)) return;
        known.add(key);
        const factor = f.grams > 0 ? (100 / f.grams) : 1;
        const per100 = {};
        Object.keys(f.nutrition || {}).forEach(k => { per100[k] = Math.round((f.nutrition[k] || 0) * factor * 1000) / 1000; });

        const isDrink = entryUnit(f.unit, f.isDrink) === 'ml';
        updatedCustomFoods.push({
          id: `custom_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          name,
          category: isDrink ? 'drink' : 'packaged',
          unit: isDrink ? 'ml' : 'g',
          isDrink,
          portion: { label: isDrink ? '100ml' : '100g', grams: 100 },
          nutrition: per100,
          source: 'Custom',
          isCustom: true,
        });
      });
      if (updatedCustomFoods.length > customFoods.length) saveCustomFoodsFn(updatedCustomFoods);
    }
    
    if (isEditingItems && draftMeals !== null && detailSession === aiTargetSession && !photoId) {
      setDraftMeals(prev => [...(prev || []), ...newEntries]);
      setAiResult(null);
      showToast(`${foods.length} menu ditambahkan ke draft.`);
    } else {
      persistDay(newDay);
      setAiResult(null);
      setDetailSession(aiTargetSession);
      showToast(`${foods.length} catatan makanan berhasil disimpan!`);
    }
    } finally {
      isConfirmingAiRef.current = false;
      setIsConfirmingAi(false);
    }
  };

  const baseVoiceTextRef = useRef('');
  const voiceTimerRef = useRef(null);
  const voiceListenersRef = useRef([]);

  const stopVoice = async () => {
    if (voiceTimerRef.current) {
      clearTimeout(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (isNativeApp()) {
      try {
        const { SpeechRecognition } = await import('@capacitor-community/speech-recognition');
        // Jangan di-await karena plugin native bisa hang jika dipanggil saat sudah mati (silence)
        SpeechRecognition.stop().catch(() => {});
        for (const listener of voiceListenersRef.current) {
          if (listener && listener.remove) {
            listener.remove().catch(() => {});
          }
        }
        voiceListenersRef.current = [];
      } catch (e) {}
    } else {
      if (recogRef.current) {
        try { recogRef.current.stop(); } catch (e) {}
        recogRef.current = null;
      }
    }
    setListening(false);
  };

  // ---------- Voice (Web Speech API & Capacitor Native) ----------
  const toggleVoice = async () => {
    if (listening) {
      await stopVoice();
      return;
    }

    if (voiceTimerRef.current) {
      clearTimeout(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }

    if (isNativeApp()) {
      try {
        const { SpeechRecognition } = await import('@capacitor-community/speech-recognition');

        for (const listener of voiceListenersRef.current) {
          if (listener && listener.remove) {
            listener.remove().catch(() => {});
          }
        }
        voiceListenersRef.current = [];

        const { available } = await SpeechRecognition.available();
        if (!available) {
          showAlert('Input suara tidak didukung perangkat ini. Ketik saja ya 🙂');
          return;
        }

        const perm = await SpeechRecognition.checkPermissions();
        if (perm.speechRecognition !== 'granted') {
          const req = await SpeechRecognition.requestPermissions();
          if (req.speechRecognition !== 'granted') {
            showAlert('Izin mikrofon ditolak.');
            return;
          }
        }

        baseVoiceTextRef.current = chatText;

        const l1 = await SpeechRecognition.addListener('partialResults', (data) => {
          if (data.matches && data.matches.length > 0) {
            const text = data.matches[0];
            setChatText((baseVoiceTextRef.current ? baseVoiceTextRef.current + ' ' : '') + text);
          }
        });

        const l2 = await SpeechRecognition.addListener('listeningState', (data) => {
          if (data.status === 'stopped') {
            stopVoice();
          }
        });

        voiceListenersRef.current = [l1, l2];

        setListening(true);

        voiceTimerRef.current = setTimeout(() => {
          stopVoice();
        }, 30000);

        const result = await SpeechRecognition.start({
          language: 'id-ID',
          maxResults: 1,
          popup: true
        });
        
        if (result && result.matches && result.matches.length > 0) {
          const text = result.matches[0];
          setChatText((baseVoiceTextRef.current ? baseVoiceTextRef.current + ' ' : '') + text);
        }
      } catch (e) {
        console.error("Native Speech Error:", e);
        showAlert(`Gagal merekam suara: ${e.message || 'Error tidak diketahui'}`);
        stopVoice();
      }
      return;
    }

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { showAlert('Input suara tidak didukung perangkat ini. Ketik saja ya 🙂'); return; }

    baseVoiceTextRef.current = chatText;
    const r = new SR();
    r.lang = 'id-ID';
    r.interimResults = true;
    r.continuous = true;

    const resetSilenceTimer = () => {
      if (voiceTimerRef.current) clearTimeout(voiceTimerRef.current);
      voiceTimerRef.current = setTimeout(() => {
        stopVoice();
      }, 2500); // 2.5s silence auto-stop
    };

    r.onerror = (e) => {
      console.error("Web Speech Error:", e.error);
      if (e.error !== 'aborted' && e.error !== 'no-speech') showAlert(`Error mic: ${e.error}`);
      stopVoice();
    };

    r.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; ++i) {
        interim += e.results[i][0].transcript;
      }
      if (interim) {
        setChatText((baseVoiceTextRef.current ? baseVoiceTextRef.current + ' ' : '') + interim);
        resetSilenceTimer();
      }
    };

    r.onend = () => {
      stopVoice();
    };

    recogRef.current = r;
    setListening(true);
    resetSilenceTimer(); // Start initial 2.5s timer

    r.start();
  };

  // ---------- Meal Grid: sesi aktif + dinamis ----------
  const activeSessions = useMemo(() => {
    const userDefaults = profile?.settings?.activeSessions || DEFAULT_ACTIVE_SESSIONS;
    // "Hapus sesi" cuma menyembunyikan slot KOSONG (isinya memang ikut dihapus). Begitu ada
    // makanan masuk lagi ke sesi itu, dia harus nongol sendiri — dulu tetap kesembunyi sampai
    // user nambah sesinya manual, dan makanannya jadi seolah hilang.
    const hidden = (day.hiddenSessions || []).filter((id) => !(day.meals?.[id] || []).length);

    let activeIds = new Set();
    userDefaults.forEach(id => { if (!hidden.includes(id)) activeIds.add(id); });
    Object.keys(day.meals || {}).forEach(id => { if (!hidden.includes(id)) activeIds.add(id); });
    Object.keys(day.sessionLabels || {}).forEach(id => { if (!hidden.includes(id)) activeIds.add(id); });
    Object.keys(profile?.settings?.sessionLabels || {}).forEach(id => { if (!hidden.includes(id)) activeIds.add(id); });
    
    let allSessions = Array.from(activeIds).map(id => {
      const base = MEAL_SESSIONS.find(s => s.id === id);
      const customLabel = day.sessionLabels?.[id] || profile?.settings?.sessionLabels?.[id] || base?.label || `Camilan ${id.replace('snack', '')}`;
      return base ? { ...base, label: customLabel } : { id, label: customLabel, emoji: '🍽️' };
    });
    
    // Sort by time
    const userTimes = profile?.settings?.defaultSessionTimes || {};
    const times = day.sessionTimes || {};
    allSessions.forEach(s => {
      s.time = times[s.id] || userTimes[s.id] || DEFAULT_SESSION_TIMES[s.id] || '12:00';
    });
    
    allSessions.sort((a, b) => a.time.localeCompare(b.time));
    return allSessions;
  }, [day.meals, day.sessionTimes, day.hiddenSessions, day.sessionLabels, profile?.settings]);

  const getNearestSessionId = () => {
    const nowMins = new Date().getHours() * 60 + new Date().getMinutes();
    let nearest = activeSessions.find(s => s.id !== 'drink') || activeSessions[0];
    let minDiff = Infinity;
    activeSessions.forEach(s => {
      if (s.id === 'drink') return;
      const [h, m] = s.time.split(':').map(Number);
      const diff = Math.abs((h * 60 + m) - nowMins);
      if (diff < minDiff) { minDiff = diff; nearest = s; }
    });
    return nearest?.id || 'lunch';
  };

  const computeSessionSlides = (sessionId, targetDay = day, isEditing = isEditingItems, draftList = draftMeals) => {
    if (!sessionId) return [];
    const sessionPhotos = photosOf(sessionId);
    let sessionItems = (isEditing && draftList !== null) ? draftList : (targetDay.meals?.[sessionId] || []);
    const validPhotoIds = new Set(sessionPhotos.map(p => p.id));
    const itemsByPhoto = {};
    const unlinkedItems = [];

    sessionItems.forEach(item => {
      if (item.photoId && validPhotoIds.has(item.photoId)) {
        if (!itemsByPhoto[item.photoId]) itemsByPhoto[item.photoId] = [];
        itemsByPhoto[item.photoId].push(item);
      } else {
        unlinkedItems.push(item);
      }
    });

    const sessionDefaultTime = activeSessions.find(s => s.id === sessionId)?.time || '12:00';
    const toMins = (t) => {
      if (!t) return 720;
      const [h, m] = String(t).split(':').map(Number);
      return (h || 0) * 60 + (m || 0);
    };

    // 1. Slide foto
    const photoSlides = sessionPhotos.map((p, idx) => {
      const items = itemsByPhoto[p.id] || [];
      const slideTime = items.find(i => i.time)?.time || p.time || (idx === 0 ? sessionDefaultTime : '12:00');
      return { type: 'photo', photo: p, items, time: slideTime };
    });

    // 2. Slide manual (tanpa foto) — kelompokkan jika jamnya terpisah (> 45 menit)
    const manualSlides = [];
    if (unlinkedItems.length > 0) {
      const sorted = unlinkedItems.toSorted((a, b) => toMins(a.time || sessionDefaultTime) - toMins(b.time || sessionDefaultTime));
      const groups = [];
      let curGroup = [];
      let curGroupTime = null;

      sorted.forEach(item => {
        const itemMins = toMins(item.time || sessionDefaultTime);
        if (!curGroup.length) {
          curGroup = [item];
          curGroupTime = itemMins;
        } else if (itemMins - curGroupTime <= 45) {
          curGroup.push(item);
        } else {
          groups.push(curGroup);
          curGroup = [item];
          curGroupTime = itemMins;
        }
      });
      if (curGroup.length) groups.push(curGroup);

      groups.forEach(grp => {
        const slideTime = grp[0]?.time || sessionDefaultTime;
        manualSlides.push({ type: 'manual', items: grp, time: slideTime });
      });
    }

    let slides = [...photoSlides, ...manualSlides];

    // Urutkan slide secara kronologis: camilan pagi di kiri, camilan sore di sebelah kanannya
    slides.sort((a, b) => toMins(a.time) - toMins(b.time));

    if (slides.length === 0) {
      slides.push({ type: 'manual', items: [], time: sessionDefaultTime });
    }

    return slides;
  };

  const MacroBar = ({ mkey, showSources = false }) => {
    const rawTarget = mkey === 'kcal' ? (targetKcal || effectiveTargets.kcal || 1) : (effectiveTargets[mkey] || 1);
    const target = Math.round(rawTarget);
    const value = Math.round(totals[mkey] || 0);
    const actualPct = (value / target) * 100;
    const barWidth = Math.min(100, Math.max(0, actualPct));
    const mc = mkey === 'kcal' ? { label: 'Kalori', hex: value > (target || Infinity) ? '#cd4a4a' : '#3daa5c' } : MACRO_COLORS[mkey];
    const sources = showSources && expandedNutrient === mkey ? nutrientSources(day, mkey) : null;
    const isCut = dietGoal === 'cutting' || dietGoal === 'cut' || kcalDiff < 0;
    const isBulk = dietGoal === 'bulk' || dietGoal === 'bulking' || kcalDiff > 0;
    const roundedDiff = Math.round(kcalDiff || 0);

    return (
        <div>
          <div onClick={() => showSources && setExpandedNutrient(expandedNutrient === mkey ? null : mkey)}
            className={`flex justify-between items-baseline mb-1 ${showSources ? 'cursor-pointer' : ''}`}>
            {mkey === 'kcal' ? (
              <div className="flex items-center gap-2">
                <span className={`caption ${t.textMuted}`}>Kalori</span>
                {dietGoal && (
                  <span className={`caption font-bold px-2.5 py-0.5 rounded-full ${isCut ? 'bg-amber-500/20 text-amber-500' : isBulk ? 'bg-emerald-500/20 text-emerald-500' : 'bg-sky-500/20 text-sky-500'}`}>
                    {isCut ? `Cutting (${roundedDiff > 0 ? '+' : ''}${roundedDiff} kkal)` : isBulk ? `Bulking (${roundedDiff > 0 ? '+' : ''}${roundedDiff} kkal)` : 'Maintenance'}
                  </span>
                )}
              </div>
            ) : (
              <span className={`caption ${t.textMuted}`}>{mc.label}</span>
            )}
            <div className="flex items-center gap-2">
              {mkey !== 'kcal' && <span className="caption font-black bg-black/10 dark:bg-white/10 px-1.5 py-0.5 rounded" style={{ color: mc.hex }}>{Math.round(actualPct)}%</span>}
              <span className={`caption ${t.textMain}`}>{value}<span className={t.textMuted}>/{target}{mkey==='kcal'?'':'g'}</span></span>
            </div>
          </div>
          <div className={`h-2 rounded-full overflow-hidden ${t.bgSunken}`}>
            <div className="h-full rounded-full transition-all duration-500" style={{ width: `${barWidth}%`, backgroundColor: mc.hex }} />
          </div>
          {sources && (
            <div className={`rounded-xl ${t.bgSunken} p-2.5 mt-1 space-y-1`}>
              {sources.length === 0 && <p className={`caption ${t.textMuted}`}>Tidak ada sumber tercatat.</p>}
              {sources.map((c) => (
                <div key={c.name} className="flex justify-between gap-2">
                  <span className={`caption ${t.textMuted} truncate`}>{c.name}</span>
                  <span className={`caption font-bold ${t.textMain} tabular-nums shrink-0`}>
                    {Math.round(c.amount)}{mkey === 'kcal' ? ' kkal' : ' g'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
    );
  };

  const SessionCard = ({ session }) => {
    const entries = day.meals?.[session.id] || [];
    const eatenEntries = entries.filter(e => {
      const isMealPrep = e.isMealPrep || e.source === 'recipe';
      return e.isEaten !== undefined ? e.isEaten : (isMealPrep ? false : !isFuture);
    });
    const sTotals = eatenEntries.reduce((acc, e) => addNutrition(acc, e.nutrition), { ...EMPTY_NUTRITION });
    const sessionPhotos = photosOf(session.id);
    // Kartu cuma 78px — pakai thumbnail. Foto lama tanpa thumb jatuh balik ke berkas penuh.
    const photo = sessionPhotos[0] && (sessionPhotos[0].thumbUrl || sessionPhotos[0].url);
    const hasFood = entries.length > 0;
    const allPlanned = hasFood && eatenEntries.length === 0;
    const segments = eatenEntries.length > 0 ? [
      { value: sTotals.protein * 4, color: MACRO_COLORS.protein.hex },
      { value: sTotals.carbs * 4, color: MACRO_COLORS.carbs.hex },
      { value: sTotals.fat * 9, color: MACRO_COLORS.fat.hex },
    ] : null;

    const drinkEntriesMl = entries.reduce((sum, e) => {
      const u = (e.unit || '').toLowerCase();
      if (u === 'ml') return sum + (Number(e.grams) || 0);
      if (e.volumeMl) return sum + (Number(e.volumeMl) * (Number(e.grams) || 1));
      return sum;
    }, 0);
    const displayWaterMl = Math.max(Math.round(day.water || 0), Math.round(drinkEntriesMl));

    return (
      <button onClick={() => setDetailSession(session.id)}
        className={`rounded-3xl border p-3.5 flex flex-col items-center ${t.border} ${t.bgCard} transition-transform active:scale-[0.98]`}>
        {/* Piring lingkaran dililit Ring Chart makro sesi */}
        <div className="relative">
          <RingChart size={104} stroke={7} segments={segments} progress={hasFood && allPlanned ? 0 : (hasFood ? null : 0)}>
            <div className={`w-[78px] h-[78px] rounded-full overflow-hidden flex items-center justify-center transition-opacity duration-300 ${allPlanned ? 'opacity-30' : ''}`}>
              {photo
                ? <img src={photo} alt={session.label} className="w-full h-full object-cover" />
                : <span className="text-3xl">{session.emoji}</span>}
            </div>
          </RingChart>
          {sessionPhotos.length > 1 && (
            <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-full bg-black/70 text-white caption font-bold backdrop-blur-md">{sessionPhotos.length}</span>
          )}
        </div>
        <p className={`body-md mt-2 ${t.textMain}`}>{session.label}</p>
        <p className={`caption font-medium ${t.textMuted} flex items-center justify-center gap-1`}>
          {session.id === 'drink' ? (
            <>{displayWaterMl} mL {sTotals.kcal > 0 ? `· ${Math.round(sTotals.kcal)} kkal` : ''}</>
          ) : (
            <>{formatTimeDisplay(session.time, timeFormat)} {eatenEntries.length > 0 ? `· ${Math.round(sTotals.kcal)} kkal` : (allPlanned ? '· Direncanakan' : '')}</>
          )}
        </p>
      </button>
    );
  };

  const water = day.water || 0;

  return (
    <div className="max-w-2xl mx-auto px-4 pt-0 pb-72">
      {/* ===== HORIZONTAL DATE STRIP (dikunci, gak ikut scroll vertikal) =====
          t.bgApp sama persis dengan background body (background-attachment: fixed, posisi
          dihitung dari viewport) jadi nyambung mulus walau strip-nya sticky di atas konten
          yang lewat di baliknya. */}
      <div className={`sticky z-30 -mx-4 px-4 pt-3 pb-3 ${t.bgApp}`} style={{ top: 'calc(64px + env(safe-area-inset-top, 0px))' }}>
      <div className="flex gap-1.5 overflow-x-auto hide-scrollbar no-swipe"
        ref={stripRef}>
        {dates.map(d => {
          const active = d.ymd === selectedYmd;
          const future = d.ymd > todayYmd;
          const isTodayBtn = d.ymd === todayYmd;
          return (
            <button key={d.ymd} data-ymd={d.ymd} onClick={() => setSelectedYmd(d.ymd)}
              className={`shrink-0 w-11 flex flex-col items-center justify-center rounded-2xl transition-all py-2 ${active ? `${t.bgAccent} shadow-glow` : isTodayBtn ? `${t.bgAccentSoft}` : `${t.bgCardSoft}`} ${future ? 'opacity-50' : ''}`}>
              <span className={`caption ${active ? 'text-white/80' : isTodayBtn ? 'text-emerald-500' : t.textMuted}`}>{d.dow}</span>
              <span className={`text-sm font-black ${active ? 'text-white' : isTodayBtn ? 'text-emerald-500' : t.textMain}`}>{d.day}</span>
            </button>
          );
        })}
      </div>
      </div>

      {/* ===== QUICK STATS ===== */}
      <button onClick={() => setShowDayStatsModal(true)} className={`mt-3 w-full rounded-3xl border ${t.border} ${t.bgCard} p-4 flex flex-col gap-3 text-left transition-transform active:scale-[0.98]`}>
        <div className="w-full">
           <MacroBar mkey="kcal" />
        </div>
        <div className="w-full">
           <MacroBar mkey="protein" />
        </div>
        <div className="w-full">
           <MacroBar mkey="carbs" />
        </div>
        <div className="w-full">
           <MacroBar mkey="fat" />
        </div>
      </button>

      {/* ===== WATER TRACKER DIPINDAH KE BAWAH ===== */}

      {/* ===== THE MEAL GRID (2 kolom dinamis) ===== */}
      <div className="grid grid-cols-2 gap-3 mt-4">
        {activeSessions.map(s => <SessionCard key={s.id} session={s} />)}
        <button onClick={() => setShowAddSessionModal(true)}
          className={`rounded-3xl border-2 border-dashed ${t.borderDashed} min-h-[120px] flex flex-col items-center justify-center gap-1 ${t.textMuted}`}>
          <Plus size={20} /> <span className="caption">Tambah Sesi</span>
        </button>
      </div>

      {!isToday && selectedYmd > todayYmd && (
        <p className={`caption font-medium text-center mt-3 ${t.textMuted}`}>Mode Meal Prep — kamu sedang merencanakan makanan untuk tanggal ini.</p>
      )}

      {/* ===== WATER TRACKER (Mengambang di atas input bar) ===== */}
      <div id="floating-rack" className="fixed left-0 right-0 z-30 pointer-events-none px-3 transition-opacity duration-200" style={{ bottom: 'calc(180px + env(safe-area-inset-bottom, 20px))' }}>
         <div className="max-w-2xl mx-auto flex justify-end pointer-events-none">
             <div
                 // p-2 & border SELALU ada (cuma warnanya yang transisi transparent↔terlihat) —
                 // sebelumnya border/padding cuma nempel pas rackExpanded, jadi border "muncul
                 // mendadak" (keliatan kayak outline) dan tinggi kontainer berubah pas toggle,
                 // bikin rak-nya geser ke atas/bawah gak perlu (posisi bottom fixed).
                 className={`pointer-events-auto flex items-end justify-end gap-2 rounded-[32px] p-2 border transition-all duration-500 ${
                   rackExpanded
                     ? `backdrop-blur-xl shadow-2xl ${theme === 'dark' ? 'bg-black/20 border-white/10' : 'bg-white/40 border-black/5'}`
                     : 'backdrop-blur-none shadow-none bg-transparent border-transparent'
                 }`}
                 style={{ width: rackExpanded ? '100%' : '90px', transitionTimingFunction: 'cubic-bezier(0.23,1,0.32,1)' }}
             >
                 
                 {(medicines.length > 0 || drinkTemplates.length > 0) && (
                     <div 
                         className="flex items-center gap-2 overflow-x-auto hide-scrollbar pl-2 no-swipe flex-1 transition-all duration-500"
                         style={{ 
                             opacity: rackExpanded ? 1 : 0, 
                             pointerEvents: rackExpanded ? 'auto' : 'none',
                             transform: rackExpanded ? 'translateX(0)' : 'translateX(20px)'
                         }}
                     >
                         <div className="flex-1 min-w-0 shrink"></div>
                         
                         {medicines.map(med => {
                            const IconComp = ICONS[med.icon] || Pill;
                            const textClass = COLORS.find(c => c.id === med.color)?.bg.replace('bg-', 'text-') || 'text-zinc-500';
                            const isChecked = (day.medChecks || {})[med.id];
                            const domusMatch = domusItems ? matchDomusItem(domusItems, med.name) : null;
                            const curStock = domusMatch ? itemStock(domusMatch) : null;
                            const stockText = curStock ? formatStock(curStock) : (typeof med.stock === 'number' ? `${med.stock}` : null);

                            return (
                              <button key={med.id} onClick={() => {
                                const medChecks = { ...(day.medChecks || {}), [med.id]: !isChecked };
                                persistDay({ ...day, medChecks });
                                consumeShelfStock('medicines', med, isChecked ? 1 : -1);
                              }} className={`shrink-0 flex flex-col items-center justify-center min-w-[72px] max-w-[110px] h-14 px-2.5 rounded-2xl border shadow-md transition-colors ${isChecked ? `${t.bgAccent} border-transparent text-white` : `${t.bgCard} ${t.border} ${t.textMuted}`}`}>
                                {isChecked ? <Check size={16} className="mb-0.5" /> : <IconComp size={16} className={`mb-0.5 ${textClass}`} />}
                                <span className="caption font-bold text-center truncate w-full">{med.name}</span>
                              </button>
                            );
                          })}
                         
                         {drinkTemplates.map(drink => {
                            const IconComp = ICONS[drink.icon] || CupSoda;
                            const bgClass = COLORS.find(c => c.id === drink.color)?.bg || 'bg-zinc-500';
                            const domusMatch = domusItems ? matchDomusItem(domusItems, drink.name) : null;
                            const curStock = domusMatch ? itemStock(domusMatch) : null;
                            const stockText = curStock ? formatStock(curStock) : (typeof drink.stock === 'number' ? `${drink.stock}` : null);
                            const drinkVol = drink.volumeMl !== undefined && drink.volumeMl !== null
                              ? Number(drink.volumeMl)
                              : (drink.unit === 'ml' ? (Number(drink.grams) || 250) : 250);
                            return (
                              <button key={drink.id} onClick={() => {
                                const meals = { ...(day.meals || {}) };
                                const currentTime = new Date().toTimeString().slice(0, 5);
                                meals['drink'] = [
                                  ...(meals['drink'] || []),
                                  makeEntry({
                                    name: drink.name,
                                    grams: drinkVol,
                                    unit: 'ml',
                                    volumeMl: drinkVol,
                                    nutrition: drink.nutrition,
                                    source: 'manual',
                                    time: currentTime
                                  })
                                ];
                                const newWater = (day.water || 0) + (drinkVol || 0);
                                persistDay({ ...day, meals, water: newWater });
                                consumeShelfStock('drinkTemplates', drink, -1);
                                showAlert(`${drink.name} (${drinkVol} mL) ditambahkan ke sesi Minuman!`);
                              }} className={`shrink-0 flex flex-col items-center justify-center min-w-[72px] max-w-[110px] h-14 px-2.5 rounded-2xl border border-transparent shadow-md text-white active:scale-95 transition-transform ${bgClass}`}>
                                <IconComp size={16} className="mb-0.5" />
                                <span className="caption font-bold text-center truncate w-full">{drink.name}</span>
                              </button>
                            );
                          })}
                     </div>
                 )}
                 
                 {(drinkTemplates.length > 0 || medicines.length > 0) && (
                   <button onClick={() => setRackExpanded(!rackExpanded)} className={`relative z-10 shrink-0 flex items-center justify-center w-6 h-12 rounded-xl bg-black/10 dark:bg-white/10 active:scale-95 transition-all backdrop-blur-md mb-1`}>
                      {rackExpanded ? <ChevronRight size={14} className={t.textMuted}/> : <ChevronLeft size={14} className={t.textMuted}/>}
                   </button>
                 )}
                 
                 <WaterSlider 
                    currentWater={water} 
                    maxWater={waterGoal || 4000}
                    onAdd={addWater} 
                    onSet={(val) => persistDay({ ...day, water: val })} 
                    theme={theme} 
                 />
             </div>
         </div>
      </div>

      {/* ===== SMART INPUT BAR (menempel di atas BottomNav, besar ala Logym) ===== */}
      <div id="smart-input-bar" className="fixed left-0 right-0 z-30 px-3 pb-2 pointer-events-none transition-all duration-300 ease-out" style={{ bottom: 'calc(82px + env(safe-area-inset-bottom, 20px))' }}>
        <div className={`no-swipe pointer-events-auto relative max-w-2xl mx-auto flex items-end gap-1.5 px-2.5 py-2 rounded-[28px] border ${t.border} ${t.navBg} shadow-2xl transition-all duration-300 ease-out`}>
          {/* DATABASE AUTOCOMPLETE POPUP (Cepat & Offline) */}
          {(foodSuggestions.length > 0 || (isInputFocused && chatText.trim().length >= 2 && !dismissSuggestions)) && (
            <div
              className={`absolute bottom-full mb-2 left-0 right-0 z-40 max-h-64 flex flex-col rounded-2xl border ${theme === 'dark' ? 'bg-[#0a1510]/95 border-white/10' : 'bg-white/95 border-black/10'} backdrop-blur-2xl shadow-2xl overflow-hidden anim-rise`}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div className="overflow-y-auto divide-y divide-black/5 dark:divide-white/5 hide-scrollbar">
                {foodSuggestions.map((food) => (
                  <div
                    key={food.id}
                    onClick={() => handleSelectFoodSuggestion(food)}
                    className="flex items-center justify-between px-3.5 py-2.5 hover:bg-emerald-500/10 active:bg-emerald-500/20 transition-colors cursor-pointer group"
                  >
                    <div className="min-w-0 flex-1">
                      <p className={`body-md font-bold text-sm ${t.textMain} truncate group-hover:text-emerald-500 transition-colors`}>
                        {food.name}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5 caption">
                        <span className="font-bold text-emerald-500">
                          {Math.round(food.nutrition?.kcal || 0)} kkal
                        </span>
                        <span className={t.textMuted}>
                          {food.portion?.label ? food.portion.label : `per 100 ${food.unit || 'g'}`}
                        </span>
                        {food.isCustom && (
                          <span className="text-xs px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-500 font-bold">
                            Custom
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
                {chatText.trim().length >= 2 && (
                  <div
                    onClick={() => {
                      setDismissSuggestions(true);
                      runMagicPrompt();
                    }}
                    className={`px-3.5 py-2.5 ${foodSuggestions.length === 0 ? 'hover:bg-emerald-500/10 active:bg-emerald-500/20' : 'bg-emerald-500/10 hover:bg-emerald-500/20 active:bg-emerald-500/30 border-t border-emerald-500/20'} transition-colors cursor-pointer group`}
                  >
                    <div className="min-w-0">
                      <p className={`body-md font-bold ${t.textMain} truncate group-hover:text-emerald-400 transition-colors`}>
                        Cari "{chatText.trim()}" online
                      </p>
                      {foodSuggestions.length === 0 && (
                        <p className={`caption ${t.textMuted} truncate mt-0.5`}>
                          Tidak ada di database lokal
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
          {aiBusy ? (
            <div className="absolute inset-0 rounded-[28px] overflow-hidden pointer-events-none">
              <div className="absolute inset-0 bg-green-500/20 dark:bg-green-400/20 w-full origin-left" style={{ animation: 'progressFill 10s cubic-bezier(0.1, 0.8, 0.2, 1) forwards' }} />
            </div>
          ) : null}
          <div className="relative shrink-0 z-20">
             <AttachmentMenu 
               mainColorClass={t.bgAccent}
               disabled={aiBusy}
               isListening={listening}
               onSelectCamera={() => openCamera(runPhotoScan, cameraRef)}
               onSelectGallery={() => openGallery(runPhotoScan, galleryRef)}
               onSelectMic={toggleVoice}
             />
          </div>
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden"
            onChange={(e) => { 
              runPhotoScan(e.target.files?.[0]);
              e.target.value = ''; 
            }} />
          <input ref={galleryRef} type="file" accept="image/*" className="hidden"
            onChange={(e) => { 
              runPhotoScan(e.target.files?.[0]);
              e.target.value = ''; 
            }} />
          
          {aiBusy ? (
            <div className="relative z-10 flex-1 px-2 body-lg font-bold text-green-600 dark:text-green-400 animate-pulse flex items-center gap-2 min-w-0 h-[46px]">
              <Loader2 size={18} className="animate-spin shrink-0" /> <span className="truncate">Memproses...</span>
            </div>
          ) : (
            <textarea
              ref={chatInputRef}
              value={chatText} 
              onChange={(e) => {
                setChatText(e.target.value);
                setDismissSuggestions(false);
                if (chatInputRef.current && !CSS.supports('field-sizing', 'content')) {
                  chatInputRef.current.style.height = 'auto';
                  const baseH = (isInputFocused || e.target.value) ? 46 : 38;
                  chatInputRef.current.style.height = Math.max(baseH, Math.min(chatInputRef.current.scrollHeight, 120)) + 'px';
                }
              }}
              onFocus={() => {
                setIsInputFocused(true);
                document.body.classList.add('keyboard-open');
                if (chatInputRef.current && !CSS.supports('field-sizing', 'content')) {
                  chatInputRef.current.style.height = 'auto';
                  chatInputRef.current.style.height = Math.max(46, Math.min(chatInputRef.current.scrollHeight, 120)) + 'px';
                }
              }}
              onBlur={() => {
                setIsInputFocused(false);
                setTimeout(() => {
                  if (window.visualViewport) {
                    const isKeyboardUp = (window.innerHeight - window.visualViewport.height) > 120;
                    if (!isKeyboardUp && document.activeElement !== chatInputRef.current) {
                      document.body.classList.remove('keyboard-open');
                    }
                  } else if (document.activeElement !== chatInputRef.current) {
                    document.body.classList.remove('keyboard-open');
                  }
                  if (chatInputRef.current && !chatText) {
                    chatInputRef.current.style.height = '38px';
                  }
                }, 150);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setDismissSuggestions(true);
                  return;
                }
                if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
                  e.preventDefault();
                  if (chatText.trim() && !aiBusy) {
                    handleChatSubmit();
                  }
                }
              }}
              placeholder="Ketik makananmu..."
              className={`relative z-10 flex-1 min-w-0 bg-transparent outline-none text-sm md:text-base px-2 py-1.5 font-medium leading-snug ${t.textMain} placeholder:${t.textMuted} placeholder:opacity-50 hide-scrollbar resize-none overflow-y-auto`}
              rows={isInputFocused || chatText ? 2 : 1}
              style={{
                height: (isInputFocused || chatText) ? '46px' : '38px',
                minHeight: (isInputFocused || chatText) ? '46px' : '38px',
                maxHeight: '120px'
              }} />
          )}
          
          {aiBusy ? (
            <button onClick={cancelAiRequest} className={`relative z-10 shrink-0 w-[46px] h-[46px] flex items-center justify-center rounded-full bg-red-500 text-white shadow-lg transition-transform active:scale-95`} aria-label="Batal">
              <X size={20} />
            </button>
          ) : chatText.trim() ? (
            <button onClick={() => handleChatSubmit()} className={`relative z-10 shrink-0 w-[46px] h-[46px] flex items-center justify-center rounded-full bg-green-500 text-white shadow-lg transition-transform active:scale-95`} aria-label="Kirim">
              <Send size={20} />
            </button>
          ) : (
            <button onClick={() => { if (!aiResult) setAiTargetSession(detailSession || getNearestSessionId()); setPickerSearchTerm(''); setPickerOpen(true); }} className={`relative z-10 shrink-0 w-[46px] h-[46px] flex items-center justify-center rounded-full ${t.bgAccent} shadow-lg transition-transform active:scale-95`} aria-label="Input manual presisi">
              <Plus size={20} />
            </button>
          )}
        </div>
      </div>

      {/* ===== MODAL KONFIRMASI CATAT MAKANAN (Lomy / Batch) =====
          Full-screen backdrop menutup layar rapi tanpa celah gantung di bawah. */}
      {aiResult && (
        <div id="ai-result-sheet" className="fixed inset-0 z-50 flex items-center justify-center p-4 no-swipe bg-black/60 backdrop-blur-sm"
          onClick={() => {
            if (aiResult.isScanning && !aiResult.jobId && aiAbortController) {
              aiAbortController.abort();
            }
            setAiResult(null);
            scanSessionContextRef.current = { photoId: null, targetSession: null, previewUrl: null };
          }}>
          <div onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm max-h-[85vh] flex flex-col rounded-3xl border ${theme === 'dark' ? 'bg-[#0a1510]/95 border-white/10' : 'bg-white/95 border-black/10'} backdrop-blur-3xl shadow-2xl overflow-hidden`}>
            {/* PINNED HEADER */}
            <div className={`p-4 pb-3 border-b ${theme === 'dark' ? 'border-white/10' : 'border-black/10'} flex items-center justify-between gap-2 shrink-0 bg-black/5`}>
              <h2 className={`h2 ${t.textMain} whitespace-nowrap truncate`}>{aiResult.isScanning ? 'Menganalisis Makanan' : 'Catat Makanan'}</h2>
              {!aiResult.isScanning && (
                <label className={`relative inline-flex items-center justify-center shrink-0 min-h-[42px] px-3 rounded-xl border ${t.border} ${t.textMain} body-md font-bold tabular-nums cursor-pointer`}>
                  <span>{aiResult.time || '--:--'}</span>
                  <input
                    type="time"
                    aria-label="Waktu makan"
                    value={aiResult.time || ''}
                    onChange={(e) => setAiResult(r => ({ ...r, time: e.target.value }))}
                    onClick={(e) => { try { e.target.showPicker?.(); } catch {} }}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                </label>
              )}
            </div>

            {/* SCROLLABLE BODY */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3.5 hide-scrollbar min-h-0">
              {aiResult.isScanning ? (
                /* === TAMPILAN SCANNING BERSIH: FOTO FULL + PROGRESS BAR (Tanpa Kotak Bersarang & Tanpa Redundansi) === */
                <div className="space-y-4 py-1">
                  {/* Foto Full Hero Preview */}
                  <div className="relative w-full aspect-[4/3] max-h-72 rounded-2xl overflow-hidden border border-emerald-500/30 shadow-xl bg-black/10 dark:bg-white/10 flex items-center justify-center">
                    {aiResult.photoDataUrl ? (
                      <>
                        <img
                          src={aiResult.photoDataUrl}
                          alt="Foto makanan"
                          className="w-full h-full object-cover"
                          loading="eager"
                        />
                        {/* Laser Scan Beam (Gemini / Lens 0ms scanning aesthetic) */}
                        <div className="absolute inset-0 pointer-events-none bg-gradient-to-b from-transparent via-emerald-500/10 to-transparent" />
                        <div className="absolute inset-x-0 h-1 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_15px_#10b981] animate-laser-scan pointer-events-none" />
                      </>
                    ) : (
                      <div className="flex flex-col items-center justify-center gap-2 text-emerald-400">
                        <Loader2 size={28} className="animate-spin text-emerald-500" />
                        <span className="caption font-semibold text-emerald-500">Memuat foto...</span>
                      </div>
                    )}
                  </div>

                  {/* Progress Bar datar langsung di atas modal */}
                  <div className="space-y-2.5 pt-1">
                    <div className="w-full h-1.5 rounded-full bg-emerald-500/15 overflow-hidden">
                      <div className="h-full w-full bg-gradient-to-r from-emerald-500/30 via-emerald-400 to-emerald-500/30 animate-pulse rounded-full" />
                    </div>
                    <p className={`caption ${t.textMuted} text-center`}>
                      Mengenali bahan, porsi, dan estimasi gizi…
                    </p>
                    <p className={`text-base ${t.textMuted} text-center`}>
                      Diproses di server — aman jika aplikasi ditutup.
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  {aiResult.photoDataUrl && (
                    <div className="relative w-36 h-36 rounded-2xl overflow-hidden mx-auto border-2 border-emerald-500/60 shadow-xl shrink-0 bg-black/10 dark:bg-white/10 flex items-center justify-center">
                      <img
                        src={aiResult.photoDataUrl}
                        alt="foto makanan"
                        className="w-full h-full object-cover"
                        decoding="async"
                      />
                    </div>
                  )}

            {/* TOTAL KALORI & PKL (Desain identik dengan rincian sesi) */}
            {(() => {
              const aiTotals = aiResult.foods.reduce((acc, f) => addNutrition(acc, f.nutrition), { ...EMPTY_NUTRITION });
              const aiKcal = Math.round(aiTotals.kcal || 0);
              const aiP = Math.round((aiTotals.protein || 0) * 10) / 10;
              const aiC = Math.round((aiTotals.carbs || 0) * 10) / 10;
              const aiF = Math.round((aiTotals.fat || 0) * 10) / 10;
              const totalAiMacroKcal = (aiP * 4) + (aiC * 4) + (aiF * 9);
              const aiPPct = totalAiMacroKcal > 0 ? ((aiP * 4) / totalAiMacroKcal) * 100 : 0;
              const aiCPct = totalAiMacroKcal > 0 ? ((aiC * 4) / totalAiMacroKcal) * 100 : 0;
              const aiFPct = totalAiMacroKcal > 0 ? ((aiF * 9) / totalAiMacroKcal) * 100 : 0;

              if (aiResult.foods.length === 0) return null;

              return (
                <div className={`mb-4 p-4 rounded-2xl border ${t.border} ${t.bgSunken} space-y-2`}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-baseline gap-1">
                      <span className={`text-2xl font-black tabular-nums ${t.textMain}`}>{aiKcal}</span>
                      <span className={`text-xs font-semibold ${t.textMuted}`}>kkal</span>
                    </div>
                    <div className="flex items-center gap-3 text-xs font-bold tabular-nums">
                      <span className="flex items-center gap-1 text-green-500">
                        <span className="caption uppercase font-semibold text-green-500/70">P</span> {aiP}g
                      </span>
                      <span className="flex items-center gap-1 text-amber-500">
                        <span className="caption uppercase font-semibold text-amber-500/70">K</span> {aiC}g
                      </span>
                      <span className="flex items-center gap-1 text-red-400">
                        <span className="caption uppercase font-semibold text-red-400/70">L</span> {aiF}g
                      </span>
                    </div>
                  </div>

                  {/* Horizontal Macro Bar */}
                  <div className={`h-2 rounded-full overflow-hidden flex w-full ${t.bgCard}`}>
                    {totalAiMacroKcal > 0 ? (
                      <>
                        <div
                          style={{ width: `${aiPPct}%` }}
                          className="h-full bg-green-500 transition-all duration-300 first:rounded-l-full last:rounded-r-full"
                        />
                        <div
                          style={{ width: `${aiCPct}%` }}
                          className="h-full bg-amber-500 transition-all duration-300 first:rounded-l-full last:rounded-r-full"
                        />
                        <div
                          style={{ width: `${aiFPct}%` }}
                          className="h-full bg-red-400 transition-all duration-300 first:rounded-l-full last:rounded-r-full"
                        />
                      </>
                    ) : (
                      <div className="h-full w-full bg-white/5" />
                    )}
                  </div>
                </div>
              );
            })()}

            <div className="space-y-1.5 mb-3">
              {aiResult.foods.map((f, i) => {
                const rawUnit = f.unit || 'g';
                const unit = normalizeUnit(rawUnit) || (rawUnit === 'ml' ? 'ml' : 'g');
                const isGram = unit === 'g' || unit === 'ml';
                return (
                <div key={i} className={`flex items-start gap-2 p-3 rounded-2xl border ${t.border} ${t.bgCard}`}>
                <div className="flex-1 min-w-0">
                  {aiResult.isOcr ? (
                    <div className="space-y-3 pt-1">
                       <input type="text" className={`w-11/12 bg-transparent border-b border-dashed ${t.border} outline-none body-md font-bold ${t.textMain}`} value={f.name} onChange={e => {
                          setAiResult(r => ({ ...r, foods: r.foods.map((x, j) => j === i ? { ...x, name: e.target.value } : x) }));
                       }} placeholder="Nama Produk" />
                       {(() => {
                         const coreKeys = ['kcal', 'protein', 'carbs', 'fat'];
                         const detectedExtraKeys = NUTRIENTS.filter(n => !coreKeys.includes(n.key) && (f.nutrition[n.key] > 0 || ['sugar', 'sodium'].includes(n.key) && f.nutrition[n.key] === 0));
                         const emptyExtraKeys = NUTRIENTS.filter(n => !coreKeys.includes(n.key) && !detectedExtraKeys.includes(n));
                         return (
                           <>
                             <div className="grid grid-cols-2 gap-3 mt-2">
                               <div className={`p-2 rounded-xl border ${t.border} ${t.bgSunken} col-span-2 sm:col-span-1`}>
                                 <label className={`caption ${t.textMuted} flex items-center gap-1`}><Activity size={12}/> Takaran Saji (g/mL)</label>
                                 <SwipeInput className={`w-full bg-transparent font-bold outline-none body-md mt-1 ${t.textMain}`} value={f.grams} min={1} onChange={(v) => {
                                   setAiResult(r => ({ ...r, foods: r.foods.map((x, j) => j === i ? { ...x, grams: v } : x) }));
                                 }} />
                               </div>
                               
                               {coreKeys.map(k => {
                                 const n = NUTRIENTS.find(x => x.key === k);
                                 return (
                                   <div key={k} className={`p-2 rounded-xl border ${t.border} ${t.bgSunken}`}>
                                     <label className={`caption ${t.textMuted} flex items-center gap-1 truncate`} title={n.label}><Activity size={12}/> {n.label} ({n.unit})</label>
                                     <SwipeInput className={`w-full bg-transparent font-bold outline-none body-md mt-1 ${t.textMain}`} value={f.nutrition[k] || 0} min={0} onChange={(v) => {
                                       setAiResult(r => ({ ...r, foods: r.foods.map((x, j) => j === i ? { ...x, nutrition: { ...x.nutrition, [k]: v } } : x) }));
                                     }} />
                                   </div>
                                 );
                               })}

                               {detectedExtraKeys.map(n => (
                                 <div key={n.key} className={`p-2 rounded-xl border border-primary-500/30 bg-primary-500/5`}>
                                   <label className={`caption text-primary-500 flex items-center gap-1 truncate`} title={n.label}>{n.label} ({n.unit})</label>
                                   <SwipeInput className={`w-full bg-transparent font-bold outline-none body-md mt-1 ${t.textMain}`} value={f.nutrition[n.key] || 0} min={0} onChange={(v) => {
                                     setAiResult(r => ({ ...r, foods: r.foods.map((x, j) => j === i ? { ...x, nutrition: { ...x.nutrition, [n.key]: v } } : x) }));
                                   }} />
                                 </div>
                               ))}
                             </div>
                             
                             <details className={`mt-3 rounded-xl border ${t.border} p-3 ${t.bgSunken}`}>
                               <summary className={`caption font-bold ${t.textMain} cursor-pointer outline-none select-none`}>+ Isi Manual Nutrisi Lainnya</summary>
                               <div className="grid grid-cols-2 gap-3 mt-3">
                                 {emptyExtraKeys.map(n => (
                                   <div key={n.key} className={`p-2 rounded-xl border ${t.border} ${t.bgSunken}`}>
                                     <label className={`caption ${t.textMuted} flex items-center gap-1 truncate`} title={n.label}>{n.label} ({n.unit})</label>
                                     <SwipeInput className={`w-full bg-transparent font-bold outline-none body-md mt-1 ${t.textMain}`} value={f.nutrition[n.key] || 0} min={0} onChange={(v) => {
                                       setAiResult(r => ({ ...r, foods: r.foods.map((x, j) => j === i ? { ...x, nutrition: { ...x.nutrition, [n.key]: v } } : x) }));
                                     }} />
                                   </div>
                                 ))}
                               </div>
                             </details>
                           </>
                         );
                       })()}
                    </div>
                  ) : (() => {
                    const unitWeight = getItemUnitWeight(f, unit);
                    const qty = Math.round(((f.grams || 0) / unitWeight) * 10) / 10;
                    const applyGrams = (grams, nextUnit = unit) => {
                      const baseGrams = f.baseGrams || f.grams || 1;
                      const baseNutrition = f.baseNutrition || f.nutrition || EMPTY_NUTRITION;
                      const factor = baseGrams > 0 ? (grams || 0) / baseGrams : 1;
                      setAiResult(r => ({
                        ...r,
                        foods: r.foods.map((x, j) => j === i ? {
                          ...x,
                          grams,
                          unit: nextUnit,
                          baseGrams,
                          baseNutrition,
                          nutrition: Object.fromEntries(Object.entries(baseNutrition).map(([k, v]) => [k, Math.round(v * factor * 1000) / 1000])),
                        } : x),
                      }));
                    };
                    return (
                      <div className="flex items-center justify-between w-full gap-3">
                        <div className="flex-1 min-w-0">
                          <p className={`body-md ${t.textMain} truncate`}>{f.name}</p>
                          <p className={`caption font-medium ${t.textMuted}`}>
                            {Math.round(f.nutrition?.kcal || 0)} kkal · P {Math.round(f.nutrition?.protein || 0)}g · K {Math.round(f.nutrition?.carbs || 0)}g · L {Math.round(f.nutrition?.fat || 0)}g
                          </p>

                        </div>
                        <div className="shrink-0 flex flex-col items-center gap-0.5">
                          <div className={`px-3 py-1.5 rounded-xl ${t.bgSunken}`}>
                            <SwipeInput value={qty} min={0} step={isGram ? 10 : 0.5} onChange={(newQty) => applyGrams(Math.round(newQty * unitWeight), unit)}
                              className={`w-10 bg-transparent body-lg outline-none no-spinners font-bold text-center ${t.textMain}`} />
                          </div>
                          <select value={unit} onChange={(e) => {
                            applyGrams(f.grams, e.target.value);
                          }} className={`bg-transparent caption font-bold outline-none text-center cursor-pointer ${t.textMuted}`}>
                            {UNIT_OPTIONS.map(u => <option key={u} value={u} className={theme === 'dark' ? 'bg-[#0a1510]' : 'bg-white'}>{u}</option>)}
                          </select>
                        </div>
                      </div>
                    );
                  })()}
                </div>
                <div className="shrink-0 flex flex-col items-center gap-1">
                  <button onClick={() => setAiResult(r => ({ ...r, foods: r.foods.filter((_, j) => j !== i) }))}
                    aria-label="Hapus"
                    className={`min-w-[42px] min-h-[42px] inline-flex items-center justify-center rounded-xl text-rose-500 ${t.bgSunken}`}><X size={18} /></button>
                  {!aiResult.isOcr && !isGram && <span className={`caption ${t.textMuted}`}>≈{Math.round(f.grams)} g</span>}
                </div>
                </div>
              );})}
            </div>

            <button
              type="button"
              disabled={aiBusy}
              onClick={() => setPickerOpen(true)}
              className={`w-full py-2.5 px-3 rounded-2xl border border-dashed ${t.border} ${t.bgSunken} hover:${t.textMain} ${t.textMuted} caption font-bold flex items-center justify-center gap-1.5 active:scale-95 transition-all disabled:opacity-50`}
            >
              <Plus size={15} className={t.textAccent} />
              <span>Tambah Makanan Lain</span>
            </button>

            <div>
              <p className={`caption font-medium mb-2 ${t.textMuted}`}>Masukkan ke sesi:</p>
              <div ref={sessionStripRef} className="flex gap-2 overflow-x-auto hide-scrollbar -mx-1 px-1">
                {activeSessions.map(s => (
                  <button key={s.id} data-session={s.id} onClick={() => setAiTargetSession(s.id)}
                    className={`shrink-0 flex items-center gap-1.5 px-4 py-2.5 rounded-2xl body-md font-bold transition-all active:scale-95 ${aiTargetSession === s.id ? `${t.bgAccent} text-white shadow-glow` : `${t.bgCardSoft} ${t.textMuted}`}`}>
                    <span className="text-base">{s.emoji}</span> {s.label}
                  </button>
                ))}
              </div>
            </div>
            </>
            )}
          </div>

          {!aiResult.isScanning && aiBusy && (
            <div className={`px-4 py-2.5 border-t ${theme === 'dark' ? 'border-white/10' : 'border-black/10'} bg-emerald-500/10 flex items-center justify-between gap-2 shrink-0`}>
              <div className="flex items-center gap-2 min-w-0">
                <Loader2 size={18} className="animate-spin text-emerald-500 shrink-0" />
                <span className="body-md font-bold text-emerald-600 dark:text-emerald-400 truncate">
                  {chatText.trim() ? `Mencari "${chatText.trim()}"…` : 'Mencari online…'}
                </span>
              </div>
              <button
                type="button"
                onClick={cancelAiRequest}
                className={`min-h-[42px] px-3 rounded-xl body-md font-bold text-rose-500 ${t.btnBg} shrink-0`}
              >
                Batal
              </button>
            </div>
          )}

          {/* PINNED FOOTER: TOMBOL BATAL & SIMPAN */}
          <div className={`p-3.5 border-t ${theme === 'dark' ? 'border-white/10' : 'border-black/10'} bg-black/5 dark:bg-white/5 shrink-0`}>
            {aiResult.isScanning ? (
              /* Saat scanning: Jika sudah masuk antrean server, menutup modal membiarkan proses tetap berjalan */
              <button
                type="button"
                onClick={() => {
                  if (!aiResult.jobId && aiAbortController) {
                    aiAbortController.abort();
                  }
                  setAiResult(null);
                  scanSessionContextRef.current = { photoId: null, targetSession: null, previewUrl: null };
                }}
                className={`w-full py-3 rounded-2xl ${t.bgSunken} ${t.textMuted} hover:${t.textMain} font-bold body-md active:scale-95 transition-all text-center cursor-pointer`}
              >
                {aiResult.jobId ? 'Lanjutkan di Latar' : 'Batal'}
              </button>
            ) : (
              /* Saat hasil siap: Grid Batal & Simpan */
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAiResult(null);
                    scanSessionContextRef.current = { photoId: null, targetSession: null, previewUrl: null };
                  }}
                  className={`w-full py-3 rounded-2xl ${t.bgSunken} ${t.textMuted} hover:${t.textMain} font-bold body-md active:scale-95 transition-all text-center cursor-pointer`}
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={!aiResult.foods.length || isConfirmingAi || aiBusy}
                  onClick={confirmAiResult}
                  className="w-full py-3 rounded-2xl bg-emerald-500 text-white font-bold body-md shadow-md shadow-emerald-500/20 disabled:opacity-40 active:scale-95 transition-all text-center flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isConfirmingAi ? <Loader2 size={18} className="animate-spin" /> : null}
                  <span>{isConfirmingAi ? 'Menyimpan...' : 'Simpan'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
      )}

      {/* ===== SHEET DETAIL SESI (edit/hapus entri) ===== */}
      {detailSession && (() => {
        const slides = computeSessionSlides(detailSession);
        const sessionDefaultTime = activeSessions.find(s => s.id === detailSession)?.time || '12:00';
        const sessionItems = (isEditingItems && draftMeals !== null) ? draftMeals : (day.meals?.[detailSession] || []);
        const activeSlideIndex = Math.min(detailSlide, Math.max(0, slides.length - 1));
        const activeSlide = slides[activeSlideIndex] || slides[0] || {};
        const activeSlideTime = (isEditingItems && draftSlideTimes[activeSlideIndex] !== undefined)
          ? draftSlideTimes[activeSlideIndex]
          : (activeSlide.time || sessionDefaultTime);

        const handleUpdateSlideTime = (newTime) => {
          if (isEditingItems && draftMeals !== null) {
            const currentItemIds = new Set((activeSlide.items || []).map(i => i.id));
            const updated = draftMeals.map(item => {
              if (currentItemIds.has(item.id)) {
                return { ...item, time: newTime };
              }
              return item;
            });
            setDraftMeals(updated);
            setDraftSlideTimes(prev => ({ ...prev, [activeSlideIndex]: newTime }));
          } else {
            const currentDay = daysMap[selectedYmd] || day || {};
            const meals = { ...(currentDay.meals || {}) };
            if (meals[detailSession]) {
              const currentItemIds = new Set((activeSlide.items || []).map(i => i.id));
              meals[detailSession] = meals[detailSession].map(item => {
                if (currentItemIds.has(item.id)) {
                  return { ...item, time: newTime };
                }
                return item;
              });
            }
            const sessionTimes = { ...(currentDay.sessionTimes || {}) };
            if (activeSlideIndex === 0 || !sessionTimes[detailSession]) {
              sessionTimes[detailSession] = newTime;
            }
            if (activeSlide.photo) {
              const updatedPhotos = storedPhotos(detailSession).map(p => p.id === activeSlide.photo.id ? { ...p, time: newTime } : p);
              writePhotos(detailSession, updatedPhotos);
            }
            persistDay({ ...currentDay, meals, sessionTimes });
          }
        };

        return (
          <div className={`fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm no-swipe ${pickerOpen || copySourceSession || editingPhotoObj || !!aiResult || aiBusy ? 'hidden' : ''}`} onClick={closeDetailSession}>
            <div onClick={(e) => e.stopPropagation()}
              className={`w-full max-w-sm max-h-[90vh] flex flex-col overflow-hidden rounded-3xl border ${theme === 'dark' ? 'bg-[#0a1510]/80 border-white/10' : 'bg-white/80 border-black/10'} backdrop-blur-3xl shadow-2xl anim-rise`}>
              
              {/* FIXED HEADER */}
              <div className={`p-4 border-b ${theme === 'dark' ? 'border-white/10' : 'border-black/10'} shrink-0`}>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <input
                      type="text"
                      value={sessionTitleInput}
                      onChange={(e) => setSessionTitleInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
                          e.preventDefault();
                          e.currentTarget.blur();
                        }
                      }}
                      placeholder="Nama Sesi..."
                      readOnly={!isEditingItems}
                      className={`bg-transparent outline-none h2 font-heading font-bold ${t.textMain} w-full rounded-lg transition-colors ${isEditingItems ? 'border-b border-emerald-500 pb-0.5' : 'border-b border-transparent'} truncate ${!isEditingItems ? 'cursor-default select-none' : ''}`}
                    />
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {detailSession !== 'drink' && (
                      isEditingItems ? (
                        <label className={`relative inline-flex items-center px-2.5 py-1 rounded-xl border border-dashed border-emerald-500/50 bg-emerald-500/10 cursor-pointer active:scale-95 transition-all`} title="Ubah jam sesi">
                          <span className={`text-sm font-bold ${t.textMain} tabular-nums`}>
                            {formatTimeDisplay(activeSlideTime, timeFormat)}
                          </span>
                          <input
                            type="time" 
                            value={activeSlideTime}
                            onChange={(e) => handleUpdateSlideTime(e.target.value)}
                            onClick={(e) => { try { e.target.showPicker?.(); } catch {} }}
                            className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                          />
                        </label>
                      ) : (
                        <span className={`text-sm font-semibold ${t.textMuted} tabular-nums`}>
                          {formatTimeDisplay(activeSlideTime, timeFormat)}
                        </span>
                      )
                    )}

                    {!isEditingItems && (
                      <button
                        onClick={startEditing}
                        className={`p-1.5 rounded-xl ${t.bgSunken} ${t.textMuted} hover:${t.textMain} active:scale-95 transition-all`}
                        title="Edit sesi dan menu"
                        aria-label="Edit sesi"
                      >
                        <Pencil size={15} className={t.textAccent} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Page Indicator Bar (Fixed & Consistent across all slides) */}
                {slides.length > 1 && (
                  <div className="flex items-center justify-center gap-1.5 pt-2.5">
                    {slides.map((_, sIdx) => (
                      <button
                        key={sIdx}
                        type="button"
                        onClick={() => {
                          setDetailSlide(sIdx);
                          if (carouselRef.current) {
                            carouselRef.current.scrollTo({
                              left: sIdx * carouselRef.current.clientWidth,
                              behavior: 'smooth'
                            });
                          }
                        }}
                        aria-label={`Halaman ${sIdx + 1}`}
                        className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                          sIdx === detailSlide
                            ? 'w-7 bg-emerald-500 shadow-sm shadow-emerald-500/30'
                            : 'w-2 bg-black/20 dark:bg-white/20 hover:bg-black/30 dark:hover:bg-white/30'
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* CAROUSEL */}
              <div className="flex-1 flex flex-col min-h-0">
                <div ref={carouselRef} className="flex-1 flex w-full overflow-x-auto snap-x snap-mandatory hide-scrollbar"
                     onScroll={(e) => {
                       const idx = Math.round(e.target.scrollLeft / e.target.clientWidth);
                       if (idx !== detailSlide && idx >= 0 && idx < slides.length) setDetailSlide(idx);
                     }}>
                  {slides.map((slide, slideIdx) => (
                    <div key={slide.photo?.id || `manual_${slideIdx}`} className="w-full h-full flex flex-col shrink-0 snap-center relative">
                      {/* Sub-Session Header */}
                      {slide.type === 'photo' ? (
                        <div className={`relative h-48 w-full shrink-0 ${theme === 'dark' ? 'bg-black/40' : 'bg-black/5'} overflow-hidden`}>
                           <img src={slide.photo.thumbUrl || slide.photo.url} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover cursor-pointer"
                                onClick={() => {
                                  setFullscreenPhotos(slides.filter(s => s.type === 'photo').map(s => s.photo));
                                  setFullscreenIndex(slideIdx);
                                }} />
                           {isEditingItems && <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-black/80 pointer-events-none" />}
                           {slide.photo.pending ? (
                             <div className="absolute top-3 left-3 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/50 text-white caption font-bold backdrop-blur-md">
                               <Loader2 size={12} className="animate-spin" /> Menyimpan
                             </div>
                           ) : (
                             <div className="absolute top-3 right-3 flex items-center gap-2">
                               <button onClick={() => shareOrCopyPhoto(detailSession, slide.photo)} className="p-2 rounded-full bg-black/40 text-white backdrop-blur-md active:scale-95" aria-label="Bagikan atau salin foto" title="Bagikan atau salin foto"><Share2 size={16} /></button>
                               {isEditingItems && (
                                 <button onClick={() => setEditingPhotoObj({ sessionId: detailSession, photo: slide.photo })} className="p-2 rounded-full bg-black/40 text-white backdrop-blur-md active:scale-95" title="Potong / Edit foto" aria-label="Potong foto"><Edit2 size={16} /></button>
                               )}
                               {(isEditingItems || slide.items.length === 0) && (
                                 <button onClick={() => removePhoto(detailSession, slide.photo)} className="p-2 rounded-full bg-red-500/80 hover:bg-red-500 text-white backdrop-blur-md active:scale-95" aria-label="Hapus foto" title="Hapus foto"><X size={16} /></button>
                               )}
                             </div>
                           )}
                        </div>
                      ) : isEditingItems ? (
                        <div className={`relative h-24 w-full shrink-0 flex items-center justify-center ${theme === 'dark' ? 'bg-black/40' : 'bg-black/5'} overflow-hidden`}>
                           <div className="flex items-center gap-3">
                             <button onClick={() => {
                               pendingDetailItemIdsRef.current = new Set((slide.items || []).map(i => i.id));
                               openCamera((file) => handleDetailPhotoUpload(file, detailSession, pendingDetailItemIdsRef.current), detailCameraRef);
                             }}
                               className={`p-3 rounded-full ${t.btnBg} ${t.textAccent} active:scale-95 transition-transform border ${t.border}`} aria-label="Jepret foto">
                               <Camera size={20} />
                             </button>
                             <button onClick={() => {
                               pendingDetailItemIdsRef.current = new Set((slide.items || []).map(i => i.id));
                               openGallery((file) => handleDetailPhotoUpload(file, detailSession, pendingDetailItemIdsRef.current), detailPhotoRef);
                             }}
                               className={`p-3 rounded-full ${t.btnBg} ${t.textAccent} active:scale-95 transition-transform border ${t.border}`} aria-label="Pilih dari galeri">
                               <Image size={20} />
                             </button>
                           </div>
                        </div>
                      ) : null}

                      {/* Items List for this Sub-Session */}
                      <div className="flex-1 overflow-y-auto p-5 pb-8">
                         {(() => {
                           const slideTotals = slide.items.reduce((acc, e) => {
                             const isMealPrep = e.isMealPrep || e.source === 'recipe';
                             const isEaten = e.isEaten !== undefined ? e.isEaten : !isMealPrep;
                             return isEaten !== false ? addNutrition(acc, e.nutrition) : acc;
                           }, { ...EMPTY_NUTRITION });

                           const displayTotals = (slideTotals.kcal > 0 || slide.items.length === 0)
                             ? slideTotals
                             : slide.items.reduce((acc, e) => addNutrition(acc, e.nutrition), { ...EMPTY_NUTRITION });

                           const kcal = Math.round(displayTotals.kcal || 0);
                           const p = Math.round(displayTotals.protein || 0);
                           const c = Math.round(displayTotals.carbs || 0);
                           const f = Math.round(displayTotals.fat || 0);

                           const totalMacroKcal = (p * 4) + (c * 4) + (f * 9);
                           const pPct = totalMacroKcal > 0 ? ((p * 4) / totalMacroKcal) * 100 : 0;
                           const cPct = totalMacroKcal > 0 ? ((c * 4) / totalMacroKcal) * 100 : 0;
                           const fPct = totalMacroKcal > 0 ? ((f * 9) / totalMacroKcal) * 100 : 0;

                           if (slide.items.length === 0) return null;

                           return (
                              <div className="mb-4 space-y-2">
                                <div className="flex items-center justify-between">
                                  <div className="flex items-baseline gap-1">
                                    <span className={`text-2xl font-black tabular-nums ${t.textMain}`}>{kcal}</span>
                                    <span className={`text-xs font-semibold ${t.textMuted}`}>kkal</span>
                                  </div>
                                  <div className="flex items-center gap-3 text-sm font-bold tabular-nums">
                                    <span className="flex items-center gap-1 text-green-500">
                                      <span className="caption font-semibold text-green-500/70">P</span> {p}g
                                    </span>
                                    <span className="flex items-center gap-1 text-amber-500">
                                      <span className="caption font-semibold text-amber-500/70">K</span> {c}g
                                    </span>
                                    <span className="flex items-center gap-1 text-red-400">
                                      <span className="caption font-semibold text-red-400/70">L</span> {f}g
                                    </span>
                                  </div>
                                </div>

                                {/* Horizontal Macro Bar */}
                                <div className={`h-2 rounded-full overflow-hidden flex w-full ${t.bgSunken}`}>
                                  {totalMacroKcal > 0 ? (
                                    <>
                                      <div
                                        style={{ width: `${pPct}%` }}
                                        className="h-full bg-green-500 transition-all duration-300 first:rounded-l-full last:rounded-r-full"
                                      />
                                      <div
                                        style={{ width: `${cPct}%` }}
                                        className="h-full bg-amber-500 transition-all duration-300 first:rounded-l-full last:rounded-r-full"
                                      />
                                      <div
                                        style={{ width: `${fPct}%` }}
                                        className="h-full bg-red-400 transition-all duration-300 first:rounded-l-full last:rounded-r-full"
                                      />
                                    </>
                                  ) : (
                                    <div className="h-full w-full bg-white/5" />
                                  )}
                                </div>
                              </div>
                           );
                         })()}

                         
                          <div className="divide-y divide-black/5 dark:divide-white/5">
                           {slide.items.map((e) => {
                             const isMealPrep = e.isMealPrep || e.source === 'recipe';
                             const isEaten = e.isEaten !== undefined ? e.isEaten : !isMealPrep;
                             const rawUnit = e.unit || (detailSession === 'drink' ? 'ml' : 'g');
                             const unit = normalizeUnit(rawUnit) || (rawUnit === 'ml' ? 'ml' : 'g');
                             const isGram = unit === 'g' || unit === 'ml';
                             const unitWeight = getItemUnitWeight(e, unit);
                             const rawQty = (e.grams || 0) / unitWeight;
                             const qty = Math.round(rawQty * 100) / 100;

                             const updateItemGrams = (grams, nextUnit = unit) => {
                               if (isEditingItems && draftMeals !== null) {
                                 const updated = draftMeals.map(x => {
                                   if (x.id !== e.id) return x;
                                   const baseGrams = x.baseGrams || x.grams || 1;
                                   const baseNutrition = x.baseNutrition || x.nutrition || EMPTY_NUTRITION;
                                   const factor = baseGrams > 0 ? grams / baseGrams : 1;
                                   return {
                                     ...x,
                                     grams,
                                     unit: nextUnit,
                                     baseGrams,
                                     baseNutrition,
                                     nutrition: Object.fromEntries(Object.entries(baseNutrition).map(([k, v]) => [k, Math.round(v * factor * 1000) / 1000]))
                                   };
                                 });
                                 setDraftMeals(updated);
                               } else {
                                 const currentDay = daysMap[selectedYmd] || day || {};
                                 const meals = { ...(currentDay.meals || {}) };
                                 meals[detailSession] = (meals[detailSession] || []).map(x => {
                                   if (x.id !== e.id) return x;
                                   const baseGrams = x.baseGrams || x.grams || 1;
                                   const baseNutrition = x.baseNutrition || x.nutrition || EMPTY_NUTRITION;
                                   const factor = baseGrams > 0 ? grams / baseGrams : 1;
                                   return {
                                     ...x,
                                     grams,
                                     unit: nextUnit,
                                     baseGrams,
                                     baseNutrition,
                                     nutrition: Object.fromEntries(Object.entries(baseNutrition).map(([k, v]) => [k, Math.round(v * factor * 1000) / 1000]))
                                   };
                                 });
                                 persistDay({ ...currentDay, meals });
                               }
                             };

                             const changeItemUnit = (newUnit) => {
                               if (isEditingItems && draftMeals !== null) {
                                 const updated = draftMeals.map(x => {
                                   if (x.id !== e.id) return x;
                                   return {
                                     ...x,
                                     unit: newUnit
                                   };
                                 });
                                 setDraftMeals(updated);
                               } else {
                                 const currentDay = daysMap[selectedYmd] || day || {};
                                 const meals = { ...(currentDay.meals || {}) };
                                 meals[detailSession] = (meals[detailSession] || []).map(x => {
                                   if (x.id !== e.id) return x;
                                   return {
                                     ...x,
                                     unit: newUnit
                                   };
                                 });
                                 persistDay({ ...currentDay, meals });
                               }
                             };

                             const displayName = (() => {
                                if (e.name && e.name !== 'Meal Prep' && e.name !== 'Meal Prep (1 porsi)') return e.name;
                                if (e.batchId) {
                                  const b = mealPreps?.find(x => x.id === e.batchId);
                                  if (b?.name) return `${b.name} (1 porsi)`;
                                }
                                if (e.recipeId) {
                                  const r = recipes?.find(x => x.id === e.recipeId);
                                  if (r?.name) return `${r.name} (1 porsi)`;
                                }
                                return e.name || 'Makanan';
                              })();

                              return (
                                <div key={e.id} className={`py-3 first:pt-1 last:pb-1 ${!isEaten ? 'opacity-70' : ''} transition-all`}>
                                  {isEditingItems ? (
                                    <div className="flex flex-col gap-1">
                                      {/* Baris 1: Nama Menu (kiri) & Input Angka + Hapus (kanan) */}
                                      <div className="flex items-start justify-between gap-3">
                                        <p className={`body-md font-bold ${t.textMain} leading-snug break-words min-w-0 flex-1`} title={displayName}>
                                          {displayName}
                                        </p>
                                        <div className="shrink-0 flex flex-col items-end gap-1 pt-0.5 w-[88px]">
                                          {/* Baris 1: Kotak Angka + Tombol Hapus */}
                                          <div className="flex items-center gap-1.5 w-full">
                                            <div className={`flex-1 min-w-0 px-1.5 py-0.5 rounded-lg border ${t.border} ${theme === 'dark' ? 'bg-white/5' : 'bg-black/5'} flex items-center justify-center`}>
                                              <SwipeInput
                                                value={qty}
                                                min={0}
                                                step={isGram ? 10 : 0.5}
                                                onChange={(newQty) => {
                                                  const targetUnitWeight = getItemUnitWeight(e, unit);
                                                  const newGrams = Math.round(newQty * targetUnitWeight * 10) / 10;
                                                  updateItemGrams(newGrams, unit);
                                                }}
                                                className={`w-full bg-transparent text-sm outline-none no-spinners font-bold text-center ${t.textMain}`}
                                              />
                                            </div>
                                            <button 
                                              onClick={() => removeEntry(detailSession, e.id)} 
                                              className="p-1 rounded-lg text-red-400 hover:text-red-500 hover:bg-red-500/10 active:scale-95 transition-all shrink-0"
                                              title="Hapus menu"
                                              aria-label="Hapus menu"
                                            >
                                              <X size={15} />
                                            </button>
                                          </div>

                                          {/* Baris 2: Kotak Satuan (rata kiri dengan kotak angka, chevron sejajar dengan X) */}
                                          <div className={`w-full px-1.5 py-0.5 rounded-lg border ${t.border} ${theme === 'dark' ? 'bg-white/5' : 'bg-black/5'} flex items-center justify-center`}>
                                            <select
                                              value={unit}
                                              onChange={(ev) => changeItemUnit(ev.target.value)}
                                              className={`w-full bg-transparent text-xs font-bold outline-none cursor-pointer text-center ${t.textMuted}`}
                                            >
                                              {UNIT_OPTIONS.map(u => <option key={u} value={u} className={theme === 'dark' ? 'bg-[#0a1510]' : 'bg-white'}>{u}</option>)}
                                            </select>
                                          </div>
                                        </div>
                                      </div>

                                      {/* Baris 3: Kalori (kiri) & Makro P K L (kanan) */}
                                      <div className="flex items-center justify-between gap-2 caption">
                                        <div className="flex items-center gap-2 flex-wrap min-w-0">
                                          <div className="flex items-baseline gap-1 tabular-nums">
                                            <span className={`text-sm font-extrabold ${t.textMain}`}>
                                              {Math.round(e.nutrition?.kcal || 0)}
                                            </span>
                                            <span className={`text-xs font-semibold ${t.textMuted}`}>
                                              kkal
                                            </span>
                                          </div>
                                          {!isGram && <span className={`text-xs ${t.textMuted}`}>≈ {Math.round(e.grams)} g</span>}
                                          {(e.source === 'recipe' || e.isMealPrep) && (
                                            <span className="inline-flex items-center gap-1 ml-0.5 text-emerald-500" title="Meal Prep"><ChefHat size={13} strokeWidth={2.5} /></span>
                                          )}
                                          {e.source === 'domus' && (
                                            <span className="inline-flex items-center gap-1 ml-0.5 text-blue-500" title="Domus"><Box size={13} strokeWidth={2.5} /></span>
                                          )}
                                          {detailSession === 'drink' && (
                                            <div className={`px-1.5 py-0.5 rounded border ${t.border} ${theme === 'dark' ? 'bg-white/5' : 'bg-black/5'} shrink-0 ml-1`}>
                                              <input
                                                type="time"
                                                value={e.time || '12:00'}
                                                onChange={(ev) => {
                                                  if (draftMeals !== null) {
                                                    setDraftMeals(draftMeals.map(x => x.id === e.id ? { ...x, time: ev.target.value } : x));
                                                  }
                                                }}
                                                onClick={(ev) => { try { ev.target.showPicker?.(); } catch {} }}
                                                className={`bg-transparent outline-none text-xs font-bold ${t.textMain} [&::-webkit-calendar-picker-indicator]:hidden cursor-pointer`}
                                              />
                                            </div>
                                          )}
                                        </div>

                                        <div className="flex items-center gap-2.5 caption font-semibold tabular-nums shrink-0 text-right">
                                          <span className="text-xs text-green-500">P {Math.round(e.nutrition?.protein || 0)}g</span>
                                          <span className="text-xs text-amber-500">K {Math.round(e.nutrition?.carbs || 0)}g</span>
                                          <span className="text-xs text-red-400">L {Math.round(e.nutrition?.fat || 0)}g</span>
                                        </div>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="flex flex-col gap-1">
                                      {/* Baris 1: Nama Menu (kiri) & Porsi Bersih (kanan) */}
                                      <div className="flex items-start justify-between gap-3">
                                        <p className={`body-md font-bold ${t.textMain} leading-snug break-words min-w-0 flex-1`} title={displayName}>
                                          {displayName}
                                        </p>
                                        <div className="shrink-0 text-right pt-0.5">
                                          <span className={`text-base font-black tabular-nums ${t.textMain}`}>{qty}</span>
                                          <span className={`ml-1 text-xs font-bold ${t.textMuted}`}>{unit}</span>
                                        </div>
                                      </div>

                                      {/* Baris 2: Kalori (kiri) & Makro P K L (kanan) */}
                                      <div className="flex items-center justify-between gap-2 caption">
                                        <div className="flex items-center gap-2 flex-wrap min-w-0">
                                          <div className="flex items-baseline gap-1 tabular-nums">
                                            <span className={`text-sm font-extrabold ${t.textMain}`}>
                                              {Math.round(e.nutrition?.kcal || 0)}
                                            </span>
                                            <span className={`text-xs font-semibold ${t.textMuted}`}>
                                              kkal
                                            </span>
                                          </div>
                                          {!isGram && <span className={`text-xs ${t.textMuted}`}>≈ {Math.round(e.grams)} g</span>}
                                          {(e.source === 'recipe' || e.isMealPrep) && (
                                            <span className="inline-flex items-center gap-1 ml-0.5 text-emerald-500" title="Meal Prep"><ChefHat size={13} strokeWidth={2.5} /></span>
                                          )}
                                          {e.source === 'domus' && (
                                            <span className="inline-flex items-center gap-1 ml-0.5 text-blue-500" title="Domus"><Box size={13} strokeWidth={2.5} /></span>
                                          )}
                                          {detailSession === 'drink' && (
                                            <span className={`text-xs font-medium ${t.textMuted} ml-1`}>{formatTimeDisplay(e.time || '12:00', timeFormat)}</span>
                                          )}
                                        </div>

                                        <div className="flex items-center gap-2.5 caption font-semibold tabular-nums shrink-0 text-right">
                                          <span className="text-xs text-green-500">P {Math.round(e.nutrition?.protein || 0)}g</span>
                                          <span className="text-xs text-amber-500">K {Math.round(e.nutrition?.carbs || 0)}g</span>
                                          <span className="text-xs text-red-400">L {Math.round(e.nutrition?.fat || 0)}g</span>
                                        </div>
                                      </div>
                                    </div>
                                  )}

                                  {/* Tombol Makan untuk Meal Prep */}
                                  {isMealPrep && (
                                    <div className="mt-2 flex items-center">
                                      <button
                                        onClick={() => toggleEatenStatus(detailSession, e, !isEaten)}
                                        className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95 ${
                                          isEaten
                                            ? 'bg-emerald-500/15 text-emerald-500 hover:bg-emerald-500/25'
                                            : `${t.bgAccent} text-white shadow-sm hover:opacity-95`
                                        }`}
                                        title={isEaten ? 'Klik untuk membatalkan (retract)' : 'Klik untuk menandai sudah dimakan'}
                                      >
                                        {isEaten ? <Check size={12} strokeWidth={3} /> : <Utensils size={12} />}
                                        <span>{isEaten ? 'Dimakan' : 'Makan'}</span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                           })}
                         </div>
                         {slide.items.length === 0 && (
                           slide.type === 'photo' ? (
                             <div className={`mt-2 p-4 text-center rounded-2xl border border-dashed ${t.border} flex flex-col items-center gap-2.5 ${t.bgCard}`}>
                               <p className={`body-md font-medium ${t.textMuted}`}>Foto belum berhasil dianalisis</p>
                               <button
                                 type="button"
                                 onClick={() => handleReanalyzeSessionPhoto(detailSession, slide.photo)}
                                 disabled={aiBusy}
                                 className={`w-full py-2.5 px-4 rounded-xl ${t.bgAccent} text-white font-bold body-md flex items-center justify-center gap-2 shadow-md shadow-emerald-500/20 active:scale-95 transition-all ${aiBusy ? 'opacity-50' : ''}`}
                               >
                                 {aiBusy ? <Loader2 size={16} className="animate-spin" /> : <RotateCw size={16} />}
                                 <span>{aiBusy ? 'Menganalisis...' : 'Analisis Ulang'}</span>
                               </button>
                             </div>
                           ) : (
                             <div className={`p-4 text-center rounded-2xl border border-dashed ${t.border}`}>
                               <p className={`caption ${t.textMuted}`}>Tidak ada menu di grup ini.</p>
                             </div>
                           )
                         )}
                       </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Tombol Aksi Bawah (Hanya di mode edit) */}
              {isEditingItems && (() => {
                const targetSlideItems = (activeSlide.items && activeSlide.items.length > 0) ? activeSlide.items : (sessionItems || []);
                return (
                  <div className={`p-4 border-t ${theme === 'dark' ? 'border-white/10' : 'border-black/10'} shrink-0 flex flex-col gap-2`}>
                     {/* 1 Baris Aksi Menu & Sesi: Tambah, Pindah, Salin, Hapus */}
                     <div className="grid grid-cols-4 gap-2">
                       <button
                         type="button"
                         onClick={() => { setAiTargetSession(detailSession); setPickerOpen(true); }}
                         className="py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-500 active:scale-95 transition-all flex items-center justify-center"
                         title="Tambah menu"
                         aria-label="Tambah menu"
                       >
                         <Plus size={19} strokeWidth={2.5} />
                       </button>
                       <button
                         type="button"
                         onClick={() => {
                           setCopySourceSession(detailSession);
                           setCopySourcePhoto(activeSlide.photo || null);
                           setCopySelectedItems(targetSlideItems.map(i => i.id));
                           setCopyActionType('move');
                         }}
                         disabled={targetSlideItems.length === 0}
                         className={`py-2.5 rounded-xl ${t.bgSunken} ${t.textMuted} hover:${t.textMain} active:scale-95 transition-all disabled:opacity-40 flex items-center justify-center`}
                         title="Pindahkan menu ke sesi lain"
                         aria-label="Pindahkan menu ke sesi lain"
                       >
                         <ArrowRightLeft size={18} strokeWidth={2.2} />
                       </button>
                       <button
                         type="button"
                         onClick={() => {
                           setCopySourceSession(detailSession);
                           setCopySourcePhoto(activeSlide.photo || null);
                           setCopySelectedItems(targetSlideItems.map(i => i.id));
                           setCopyActionType('copy');
                         }}
                         disabled={targetSlideItems.length === 0}
                         className={`py-2.5 rounded-xl ${t.bgSunken} ${t.textMuted} hover:${t.textMain} active:scale-95 transition-all disabled:opacity-40 flex items-center justify-center`}
                         title="Salin menu ke sesi lain"
                         aria-label="Salin menu ke sesi lain"
                       >
                         <Copy size={18} strokeWidth={2.2} />
                       </button>
                       <button
                         type="button"
                         onClick={() => handleRemoveSession(detailSession)}
                         className="py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 hover:text-red-500 active:scale-95 transition-all flex items-center justify-center"
                         title="Hapus sesi hari ini"
                         aria-label="Hapus sesi hari ini"
                       >
                         <Trash2 size={18} strokeWidth={2.2} />
                       </button>
                     </div>
                     <div className="grid grid-cols-2 gap-2 pt-1 border-t border-black/5 dark:border-white/5">
                       <button
                         type="button"
                         onClick={handleCancelEdit}
                         className={`w-full py-2.5 rounded-xl ${t.bgSunken} ${t.textMuted} hover:${t.textMain} text-sm font-bold active:scale-98 transition-all`}
                         title="Batal edit"
                       >
                         Batal
                       </button>
                       <button
                         type="button"
                         onClick={() => handleSaveEdit(slides)}
                         className="w-full py-2.5 rounded-xl bg-emerald-500 text-white hover:bg-emerald-600 active:scale-98 transition-all text-sm font-bold shadow-md shadow-emerald-500/20"
                         title="Simpan perubahan"
                       >
                         Simpan
                       </button>
                     </div>
                  </div>
                );
              })()}

              <input ref={detailPhotoRef} type="file" accept="image/*" onChange={(e) => handleDetailPhotoUpload(e, detailSession)} className="hidden" />
              <input ref={detailCameraRef} type="file" accept="image/*" capture="environment" onChange={(e) => handleDetailPhotoUpload(e, detailSession)} className="hidden" />
            </div>
          </div>
        );
      })()}

      {/* ===== SHEET COPY SESI ===== */}
      {copySourceSession && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm no-swipe" onClick={() => { setCopySourceSession(null); setCopyTargetSessions([]); }}>
          <div onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm max-h-[85vh] flex flex-col rounded-3xl border ${theme === 'dark' ? 'bg-[#0a1510]/90 border-white/10' : 'bg-white/90 border-black/10'} backdrop-blur-3xl shadow-2xl p-5 anim-rise`}>
            <h2 className={`h2 ${t.textMain} mb-4`}>
              {copyActionType === 'move' ? 'Pindahkan Menu' : copyActionType === 'copy' ? 'Salin Menu' : 'Pindahkan / Salin Menu'}
            </h2>
            
            <div className="flex-1 overflow-y-auto">
              <div className="flex items-center justify-between mb-2">
                <p className={`caption font-bold ${t.textMain}`}>Pilih Menu (Sesi {activeSessions.find(s => s.id === copySourceSession)?.label}):</p>
                {copySelectedItems.length === (day.meals?.[copySourceSession]?.length || 0) ? (
                  <button onClick={() => setCopySelectedItems([])} className={`caption font-bold ${t.textMuted}`}>Hapus Semua</button>
                ) : (
                  <button onClick={() => setCopySelectedItems(day.meals?.[copySourceSession]?.map(e => e.id) || [])} className={`caption font-bold ${t.textAccent}`}>Pilih Semua</button>
                )}
              </div>
              <div className={`space-y-1 p-2 rounded-2xl border ${t.border} ${t.bgSunken} max-h-[25vh] overflow-y-auto`}>
                {(day.meals?.[copySourceSession] || []).map(item => (
                  <label key={item.id} className="flex items-start gap-2 p-2 rounded-xl active:bg-black/5 dark:active:bg-white/5 transition-colors cursor-pointer">
                    <input type="checkbox" 
                      checked={copySelectedItems.includes(item.id)} 
                      onChange={(e) => {
                        if (e.target.checked) setCopySelectedItems(prev => [...prev, item.id]);
                        else setCopySelectedItems(prev => prev.filter(id => id !== item.id));
                      }}
                      className="w-4 h-4 mt-0.5 rounded accent-emerald-500 shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className={`body-md font-medium ${t.textMain} truncate`}>{item.name}</p>
                      <p className={`caption ${t.textMuted}`}>{item.grams}{item.unit || 'g'} · {Math.round(item.nutrition?.kcal || 0)} kkal</p>
                    </div>
                  </label>
                ))}
                {(day.meals?.[copySourceSession] || []).length === 0 && (
                  <p className={`caption text-center p-3 ${t.textMuted}`}>Sesi kosong.</p>
                )}
              </div>

              {/* Pemilihan Tujuan */}
              <div className="mt-4">
                <p className={`caption font-bold ${t.textMain} mb-2`}>Tanggal & Sesi Tujuan:</p>
                <input type="date" value={copyTargetDate} onChange={(e) => setCopyTargetDate(e.target.value)} 
                  className={`w-full p-3 rounded-xl border ${t.border} ${t.inputBg} ${t.textMain} body-md mb-2 outline-none`} />
                <div className="space-y-2">
                  {activeSessions.filter(s => (copyTargetDate === selectedYmd ? s.id !== copySourceSession : true)).map(s => (
                    <label key={s.id} className={`flex items-center gap-3 p-3 rounded-xl border ${t.border} ${t.bgCard}`}>
                      <input type="checkbox" 
                        checked={copyTargetSessions.includes(s.id)} 
                        onChange={(e) => {
                          if (e.target.checked) setCopyTargetSessions(prev => [...prev, s.id]);
                          else setCopyTargetSessions(prev => prev.filter(id => id !== s.id));
                        }}
                        className="w-5 h-5 rounded accent-emerald-500" />
                      <span className={`body-md ${t.textMain}`}>{s.emoji} {s.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex gap-2 mt-4 pt-4 border-t border-black/10 dark:border-white/10 shrink-0">
              <button onClick={() => { setCopySourceSession(null); setCopyTargetSessions([]); }} className={`flex-1 py-3 rounded-2xl ${t.btnBg} ${t.textMain} body-md font-bold`}>Batal</button>
              {copyActionType === 'move' ? (
                <button onClick={() => executeCopyOrMove(true)} disabled={copyTargetSessions.length === 0 || copySelectedItems.length === 0} className={`flex-1 py-3 rounded-2xl bg-orange-500 text-white body-md font-bold shadow-sm disabled:opacity-50 active:scale-95 transition-transform`}>Pindah</button>
              ) : copyActionType === 'copy' ? (
                <button onClick={() => executeCopyOrMove(false)} disabled={copyTargetSessions.length === 0 || copySelectedItems.length === 0} className={`flex-1 py-3 rounded-2xl ${t.bgAccent} text-white body-md font-bold shadow-sm disabled:opacity-50 active:scale-95 transition-transform`}>Salin</button>
              ) : (
                <>
                  <button onClick={() => executeCopyOrMove(true)} disabled={copyTargetSessions.length === 0 || copySelectedItems.length === 0} className={`flex-1 py-3 rounded-2xl bg-orange-500 text-white body-md font-bold shadow-sm disabled:opacity-50 active:scale-95 transition-transform`}>Pindah</button>
                  <button onClick={() => executeCopyOrMove(false)} disabled={copyTargetSessions.length === 0 || copySelectedItems.length === 0} className={`flex-1 py-3 rounded-2xl ${t.bgAccent} text-white body-md font-bold shadow-sm disabled:opacity-50 active:scale-95 transition-transform`}>Salin</button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===== DAY STATS MODAL (Rincian Makro & Mikro) ===== */}
      {showDayStatsModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm no-swipe overscroll-none" onClick={() => setShowDayStatsModal(false)}>
          <div onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm max-h-[85vh] overflow-y-auto overscroll-contain hide-scrollbar rounded-3xl border ${theme === 'dark' ? 'bg-[#0a1510] border-white/10' : 'bg-white border-black/10'} shadow-2xl p-6 anim-rise`}>
            
            <div className="space-y-4 mb-6 mt-1">
               <h3 className={`caption ${t.textMuted} uppercase tracking-wider`}>Makro <span className="normal-case font-normal opacity-60">— ketuk untuk lihat detail</span></h3>
               <MacroBar mkey="kcal" showSources />
               <MacroBar mkey="protein" showSources />
               <MacroBar mkey="carbs" showSources />
               <MacroBar mkey="fat" showSources />
            </div>

            <div className="space-y-4 mb-4">
               <h3 className={`caption ${t.textMuted} uppercase tracking-wider`}>Mikro & Lainnya</h3>
               {(() => {
                 const dietProfile = profile?.dietProfile || profile?.settings?.dietProfile || 'standard';
                 const microChips = NUTRIENTS.filter(n => !n.macro && (!n.conditional || dietProfile === 'low_purine'));
                 const activeMicros = microChips.filter(n => effectiveTargets[n.key] && (totals[n.key] || 0) > 0);
                 
                 if (activeMicros.length === 0) {
                   return <p className={`caption ${t.textMuted} py-2`}>Belum ada data nutrisi mikro yang tercatat hari ini.</p>;
                 }

                 return activeMicros.map(n => {
                   const target = effectiveTargets[n.key];
                   const ratio = (totals[n.key] || 0) / target;
                   const s = statusFor(ratio, { invert: MINIMUM_TARGETS.has(n.key) });
                   const actualPct = ratio * 100;
                   const barWidth = Math.min(100, Math.max(0, actualPct));
                   const sources = expandedNutrient === n.key ? nutrientSources(day, n.key) : null;
                   return (
                     <div key={n.key} className="flex flex-col gap-1">
                       <button onClick={() => setExpandedNutrient(expandedNutrient === n.key ? null : n.key)} className="flex justify-between items-baseline text-left">
                         <span className={`caption ${t.textMuted}`}>{n.label}</span>
                         <div className="flex items-center gap-2">
                            <span className={`caption font-black ${s.text} bg-black/10 dark:bg-white/10 px-1.5 py-0.5 rounded`}>{Math.round(actualPct)}%</span>
                            <span className={`caption ${t.textMain} tabular-nums`}>{(totals[n.key] || 0) < 10 ? Number((totals[n.key] || 0).toFixed(2)) : Math.round(totals[n.key] || 0)}<span className={t.textMuted}>/{target}{n.unit || 'mg'}</span></span>
                         </div>
                       </button>
                       <div className={`h-2 rounded-full overflow-hidden ${t.bgSunken}`}>
                         <div className={`h-full rounded-full transition-all duration-500 ${s.bg}`} style={{ width: `${barWidth}%` }} />
                       </div>
                       {/* Dari mana angkanya datang — pertanyaan pertama tiap kali ada nutrisi berlebih. */}
                       {sources && (
                         <div className={`rounded-xl ${t.bgSunken} p-2.5 mt-1 space-y-1`}>
                           {sources.length === 0 && <p className={`caption ${t.textMuted}`}>Tidak ada sumber tercatat.</p>}
                           {sources.map((c) => (
                             <div key={c.name} className="flex justify-between gap-2">
                               <span className={`caption ${t.textMuted} truncate`}>{c.name}</span>
                               <span className={`caption font-bold ${t.textMain} tabular-nums shrink-0`}>
                                 {c.amount < 10 ? Number(c.amount.toFixed(2)) : Math.round(c.amount)} {n.unit || 'mg'}
                               </span>
                             </div>
                           ))}
                         </div>
                       )}
                     </div>
                   );
                 });
               })()}
            </div>

            {/* Zat ergogenik & nutrien non-standar: tidak punya target harian, jadi cuma
                ditampilkan jumlahnya — bukan bar persentase yang menyesatkan. */}
            {(() => {
              const supplements = NUTRIENTS.filter(n => n.supplement && (totals[n.key] || 0) > 0)
                .map(n => [n.label, `${Math.round(totals[n.key])} ${n.unit}`]);
              const extras = Object.values(totals.extraNutrients || {})
                .map(e => [e.label, `${Math.round(e.value * 100) / 100} ${e.unit}`]);
              const rows = [...supplements, ...extras];
              if (rows.length === 0) return null;
              return (
                <div className="space-y-2 mb-2">
                  <h3 className={`caption ${t.textMuted} uppercase tracking-wider`}>Suplemen &amp; Zat Lain</h3>
                  {rows.map(([label, value]) => (
                    <div key={label} className="flex justify-between items-baseline">
                      <span className={`caption ${t.textMuted}`}>{label}</span>
                      <span className={`caption font-bold ${t.textMain} tabular-nums`}>{value}</span>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ===== SHEET ADD SESSION ===== */}
      {showAddSessionModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm no-swipe" onClick={() => setShowAddSessionModal(false)}>
          <div onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm max-h-[85vh] overflow-y-auto hide-scrollbar rounded-3xl border ${theme === 'dark' ? 'bg-[#0a1510]/80 border-white/10' : 'bg-white/80 border-black/10'} backdrop-blur-3xl shadow-2xl p-5 anim-rise`}>
            <div className="flex items-center justify-between mb-2">
              <h2 className={`h2 ${t.textMain}`}>Tambah Sesi</h2>
              <button onClick={() => setShowAddSessionModal(false)} className={`p-2 rounded-xl ${t.btnBg}`}><X size={15} className={t.textMuted} /></button>
            </div>
            <p className={`caption ${t.textMuted} mb-4`}>Pilih sesi standar yang disembunyikan atau buat sesi kustom.</p>
            
            <div className="space-y-2 mb-4 max-h-[50vh] overflow-y-auto">
              {MEAL_SESSIONS.filter(s => !activeSessions.find(a => a.id === s.id)).map(s => (
                <button key={s.id} onClick={() => {
                  const hidden = (day.hiddenSessions || []).filter(id => id !== s.id);
                  persistDay({ ...day, hiddenSessions: hidden, sessionLabels: { ...(day.sessionLabels || {}), [s.id]: s.label } });
                  setShowAddSessionModal(false);
                }} className={`w-full flex items-center gap-3 p-3 rounded-xl border ${t.border} ${t.bgCard}`}>
                  <span className={`body-md ${t.textMain}`}>{s.emoji} {s.label}</span>
                  <Plus size={16} className={`ml-auto ${t.textAccent}`} />
                </button>
              ))}
              <button onClick={() => {
                const n = activeSessions.filter(s => s.id.startsWith('snack')).length + 1;
                const newId = `snack${n}`;
                const newLabel = `Camilan ${n}`;
                persistDay({ ...day, sessionLabels: { ...(day.sessionLabels || {}), [newId]: newLabel } });
                if (saveProfilePatch) {
                  saveProfilePatch({
                    settings: {
                      ...(profile?.settings || {}),
                      sessionLabels: {
                        ...(profile?.settings?.sessionLabels || {}),
                        [newId]: newLabel,
                      },
                    },
                  });
                }
                setShowAddSessionModal(false);
                setDetailSession(newId);
              }} className={`w-full flex items-center justify-center gap-2 p-3 rounded-xl border-2 border-dashed ${t.borderDashed} ${t.textMuted} font-medium`}>
                <Plus size={16} /> Buat Sesi Kustom
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== FOOD PICKER — nambah ke batch aiResult yang sama kayak hasil Lomy, biar gak ada
          dua cara beda buat "tambah makanan" (satu sheet review buat semua sumber) ===== */}
      {pickerOpen && (
        <FoodPickerModal initialTerm={pickerSearchTerm} aiBusy={aiBusy}
          t={t} theme={theme} open={pickerOpen}
          onClose={() => { setPickerOpen(false); setPickerSearchTerm(''); }}
          customFoods={customFoods} recipes={recipes} domusItems={domusItems}
          favoriteFoods={profile?.favoriteFoods || []}
          onAdd={(entry) => {
            // Potong stok gudang (Domus) secara atomik jika barang ini terhubung.
            // `domusItemId` — bukan `domus_item_id`. Sampai dibetulin, potongan stok dari
            // Food Picker gak pernah kepanggil sama sekali (makeEntry nyalin apa adanya).
            if (entry.domusItemId && entry.grams) {
              deductDomusItemQuantity(entry.domusItemId, entry.grams).catch(e => console.error("Gagal potong stok Domus:", e));
            }
            
            if (detailSession && !aiResult) {
               const currentSlides = computeSessionSlides(detailSession);
               const activeSlideIndex = Math.min(detailSlide, Math.max(0, currentSlides.length - 1));
               const curSlide = currentSlides[activeSlideIndex] || currentSlides[0];
               const targetPhotoId = (curSlide?.type === 'photo' && curSlide?.photo?.id) ? curSlide.photo.id : null;
               const targetTime = curSlide?.time || activeSessions.find(s => s.id === detailSession)?.time || new Date().toTimeString().slice(0, 5);
               const newEntry = makeEntry({
                 name: entry.name,
                 grams: entry.grams,
                 unit: entry.unit || (detailSession === 'drink' ? 'ml' : 'g'),
                 portion: entry.portion,
                 nutrition: { ...EMPTY_NUTRITION, ...entry.nutrition },
                 source: 'picker',
                 photoId: targetPhotoId,
                 time: targetTime
               });

               if (isEditingItems && draftMeals !== null) {
                 setDraftMeals(prev => [...(prev || []), newEntry]);
                 setPickerOpen(false);
                  setPickerSearchTerm('');
                  setChatText('');
                 showToast(`${entry.name} ditambahkan ke draft.`);
               } else {
                 const currentDay = daysMap[selectedYmd] || day || {};
                 const meals = { ...(currentDay.meals || {}) };
                 meals[detailSession] = [...(meals[detailSession] || []), newEntry];
                 persistDay({ ...currentDay, meals });
                 setPickerOpen(false);
                  setPickerSearchTerm('');
                  setChatText('');
                 showToast(`${entry.name} langsung ditambahkan ke ${activeSessions.find(s => s.id === detailSession)?.label || 'sesi'}.`);
               }
            } else {
               appendAiResult([entry], { source: 'picker' });
               setPickerOpen(false);
                setPickerSearchTerm('');
                setChatText('');
               showToast(`${entry.name} ditambahkan ke catatan makan, silakan cek sebelum disimpan.`);
            }
          }}
          onSearchAi={(term) => {
            setPickerOpen(false);
            setPickerSearchTerm('');
            setChatText(term);
            runMagicPrompt(term);
          }}
        />
      )}
      
      {/* ===== IMAGE CROPPER MODAL ===== */}
      {/* Selalu buka FOTO ASLI, bukan hasil crop sebelumnya — biar crop berulang gak makin burik. */}
      <ImageCropperModal
        open={!!editingPhotoObj}
        imageSrc={editingPhotoObj?.photo?.originalUrl}
        onClose={() => setEditingPhotoObj(null)}
        onComplete={(croppedBase64, isNewOriginal) => {
          replacePhoto(editingPhotoObj.sessionId, editingPhotoObj.photo, croppedBase64, isNewOriginal);
          setEditingPhotoObj(null);
        }}
        onReset={editingPhotoObj?.photo?.url !== editingPhotoObj?.photo?.originalUrl ? () => {
          replacePhoto(editingPhotoObj.sessionId, editingPhotoObj.photo, null);
          setEditingPhotoObj(null);
        } : undefined}
      />

      {/* ===== FULLSCREEN PHOTO VIEWER ===== */}
      {fullscreenPhotos && fullscreenPhotos.length > 0 && (
        <div 
          className="fixed inset-0 z-[100] bg-black/95 flex flex-col no-swipe select-none cursor-pointer"
          onClick={() => setFullscreenPhotos(null)}
        >
          {/* Area Foto (geser untuk lihat foto lain, ketuk area luar untuk tutup) */}
          <div className="flex-1 w-full flex overflow-x-auto snap-x snap-mandatory hide-scrollbar"
               ref={fullscreenViewerRef}
               onScroll={(e) => {
                 const idx = Math.round(e.target.scrollLeft / e.target.clientWidth);
                 if (idx !== fullscreenIndex && idx >= 0 && idx < fullscreenPhotos.length) setFullscreenIndex(idx);
               }}>
            {fullscreenPhotos.map((photo, i) => (
              <div key={photo.id} className="w-full h-full shrink-0 snap-center flex items-center justify-center p-4">
                <div 
                  className="relative inline-flex max-w-full max-h-full items-center justify-center cursor-default"
                  onClick={(e) => e.stopPropagation()}
                >
                  <img 
                    src={photo.originalUrl || photo.url} 
                    alt="" 
                    className="max-w-full max-h-[85vh] object-contain rounded-2xl shadow-2xl" 
                  />

                  {/* Indikator halaman menempel di sudut foto */}
                  {fullscreenPhotos.length > 1 && (
                    <div className="absolute top-3 left-3 px-3 py-1.5 rounded-full bg-black/60 backdrop-blur-md text-white font-bold text-xs shadow-lg tracking-wider pointer-events-none">
                      {i + 1} / {fullscreenPhotos.length}
                    </div>
                  )}

                  {/* Tombol Hapus & Unduh menempel langsung di sudut foto */}
                  <div className="absolute top-3 right-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        const targetPhoto = photo;
                        const remaining = fullscreenPhotos.filter(p => p.id !== targetPhoto.id);
                        await removePhoto(detailSession, targetPhoto);
                        if (remaining.length > 0) {
                          setFullscreenPhotos(remaining);
                        } else {
                          setFullscreenPhotos(null);
                        }
                      }}
                      className="p-2.5 rounded-full bg-red-600/80 hover:bg-red-600 backdrop-blur-md text-white active:scale-95 transition-all shadow-lg cursor-pointer"
                      title="Hapus foto ini"
                      aria-label="Hapus foto"
                    >
                      <Trash2 size={18} />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        shareOrCopyPhoto(detailSession, photo);
                      }}
                      className="p-2.5 rounded-full bg-black/60 hover:bg-black/80 backdrop-blur-md text-white active:scale-95 transition-colors shadow-lg cursor-pointer"
                      title="Bagikan atau salin foto"
                      aria-label="Bagikan atau salin foto"
                    >
                      <Share2 size={18} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ===== GLOBAL CAMERA / GALLERY LOADING OVERLAY ===== */}
      {cameraLoading && (
        <div className="fixed inset-0 z-[9999] bg-black/60 backdrop-blur-sm flex flex-col items-center justify-center pointer-events-none transition-opacity duration-300">
          <Loader2 size={48} className="text-white animate-spin mb-4" />
          <p className="text-white font-medium body-md tracking-wide">{cameraLoadingText}</p>
        </div>
      )}

    </div>
  );
};

export default LogTab;
