// ============================================================
// LAPISAN DATA LOMEAL — akses Firestore project hexa-life (dimigrasi dari lomeal-id)
// SEMUA operasi tulis (.set/.update) di seluruh aplikasi Lomeal WAJIB
// melewati file ini, dan file ini HANYA menulis ke sub-koleksi:
//     /lomeal_users/{uid}/food_logs/*
// Prefix `lomeal_` biar gak tabrakan sama collection Darka/Domus/Logym di project bareng ini.
// ============================================================
import { db } from '../firebase';
import { doc, setDoc, updateDoc, onSnapshot, getDoc, collection, getDocs, writeBatch, deleteField, increment, query, where, limit } from 'firebase/firestore';
import { getMonthKey } from '../data/constants';
import { uploadImageToFirebase } from './storageLogym';

const flDoc = (uid, docId) => doc(db, 'lomeal_users', uid, 'food_logs', docId);

// ---------- PROFIL LOMEAL (konsen, kuesioner, target, pengaturan) ----------
export const subscribeLomealProfile = (uid, cb) =>
  onSnapshot(flDoc(uid, 'profile'), (snap) => {
    // Kalau snapshot dari cache lokal dan dokumen tidak ada, JANGAN langsung return null —
    // ini bisa berarti cache baru saja dihapus (clear cache) dan data server belum sampai.
    // Biarkan loading state di App.jsx tetap aktif (profile === undefined) sampai server membalas.
    if (!snap.exists() && snap.metadata.fromCache) return;
    cb(snap.exists() ? snap.data() : null);
  });


export const saveLomealProfile = (uid, data) =>
  setDoc(flDoc(uid, 'profile'), data, { merge: true });

// ---------- LOG HARIAN (1 dokumen per bulan: log_YYYY-MM) ----------
// days: { 'YYYY-MM-DD': { meals: { sessionId: [entry,...] }, water: ml } }
export const subscribeMonth = (uid, monthKey, cb) =>
  onSnapshot(flDoc(uid, `log_${monthKey}`), (snap) => {
    if (!snap.exists() && snap.metadata.fromCache) return;
    const days = snap.exists() ? (snap.data().days || {}) : {};
    migrateInlinePhotos(uid, monthKey, days);
    cb(days);
  });

export const getMonth = async (uid, monthKey) => {
  const snap = await getDoc(flDoc(uid, `log_${monthKey}`));
  return snap.exists() ? (snap.data().days || {}) : {};
};

// `photos` sengaja dibuang di sini — foto disimpan di dokumennya sendiri (lihat di bawah).
// eslint-disable-next-line no-unused-vars
export const saveDay = async (uid, ymd, { photos, ...dayData }) => {
  const docRef = flDoc(uid, `log_${getMonthKey(ymd)}`);
  try {
    await updateDoc(docRef, { [`days.${ymd}`]: dayData });
  } catch (e) {
    await setDoc(docRef, { days: { [ymd]: dayData } }, { merge: true });
  }
};

export const dataUrlToBlob = (dataUrl) => {
  if (!dataUrl) return null;
  if (dataUrl instanceof Blob) return dataUrl;
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
    throw new Error('Format gambar tidak valid.');
  }
  const parts = dataUrl.split(',');
  if (parts.length < 2) {
    throw new Error('Data gambar tidak lengkap.');
  }
  const mime = parts[0].match(/:(.*?);/)?.[1] || 'image/webp';
  const bstr = atob(parts[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new Blob([u8arr], { type: mime });
};

export const humanizePhotoError = (err, fallback = 'Foto belum berhasil disimpan. Coba lagi beberapa saat lagi.') => {
  const code = String(err?.code || '').toLowerCase();
  const rawMsg = typeof err === 'string' ? err : String(err?.message || '');
  const msg = rawMsg.trim();
  const lower = `${code} ${msg}`.toLowerCase();

  if (
    code.includes('retry-limit-exceeded') ||
    lower.includes('network') ||
    lower.includes('offline') ||
    lower.includes('failed to fetch') ||
    lower.includes('fetch failed') ||
    lower.includes('timeout')
  ) {
    return 'Koneksi sedang tidak stabil. Foto belum tersimpan, coba lagi saat sinyal lancar.';
  }
  if (
    code.includes('unauthorized') ||
    code.includes('unauthenticated') ||
    lower.includes('permission') ||
    lower.includes('izin penyimpanan')
  ) {
    return 'Sesi login perlu disegarkan. Muat ulang aplikasi lalu coba lagi.';
  }
  if (lower.includes('too large') || lower.includes('terlalu besar')) {
    return 'Ukuran foto terlalu besar. Coba pilih foto lain yang lebih ringan.';
  }
  if (
    lower.includes('tidak bisa dibaca') ||
    lower.includes('tidak valid') ||
    lower.includes('tidak lengkap') ||
    lower.includes('memuat gambar') ||
    lower.includes('mengonversi')
  ) {
    return 'Foto tidak bisa dibaca. Coba pilih ulang atau ambil foto baru.';
  }
  if (!msg || msg === 'undefined' || msg.startsWith('[object ')) {
    return fallback;
  }
  return fallback;
};

// ---------- FOTO SESI (file di Firebase Storage, URL-nya di photos_YYYY-MM-DD) ----------
// Dulu foto disimpan base64 (~100KB/biji) langsung di dokumen log bulanan. 8 foto sebulan aja
// udah nembus limit 1 MiB/dokumen Firestore, dan begitu lewat SEMUA penyimpanan bulan itu gagal
// — termasuk sekadar ngetik nama makanan. Sekarang: file naik ke Storage, Firestore cuma nyimpen
// URL-nya (~100 byte), dipisah per hari biar dokumen bulanan gak kesenggol sama sekali.
export const uploadMealPhoto = async (uid, ymd, sessionId, dataUrl) => {
  const blob = dataUrlToBlob(dataUrl);
  return uploadImageToFirebase(blob, `lomeal_users/${uid}/meal_photos/${ymd}_${sessionId}_${Date.now()}.webp`);
};

// Foto resep (hero + tiap langkah) — sama alasannya seperti foto sesi: dokumen `recipes`
// isinya satu array untuk SEMUA resep, jadi base64 di sana pasti nembus limit 1 MiB.
export const uploadRecipePhoto = async (uid, recipeId, dataUrl) => {
  const blob = dataUrlToBlob(dataUrl);
  return uploadImageToFirebase(blob, `lomeal_users/${uid}/recipe_photos/${recipeId}_${Date.now()}.webp`);
};

export const subscribeDayPhotos = (uid, ymd, cb) =>
  onSnapshot(flDoc(uid, `photos_${ymd}`), (snap) => cb(snap.exists() ? snap.data() : {}));

export const getDayPhotos = async (uid, ymd) => {
  const snap = await getDoc(flDoc(uid, `photos_${ymd}`));
  return snap.exists() ? snap.data() : {};
};

export const saveDayPhotos = (uid, ymd, photos) =>
  setDoc(flDoc(uid, `photos_${ymd}`), photos, { merge: false });

// Sekali jalan per bulan: foto base64 lama yang masih nyangkut di dokumen bulanan diangkat ke
// Storage, dokumen bulanannya nyusut di bawah 1 MiB dan bisa ditulis lagi.
const migratedMonths = new Set();
const migrateInlinePhotos = async (uid, monthKey, days) => {
  const ymds = Object.keys(days).filter((ymd) => Object.keys(days[ymd]?.photos || {}).length > 0);
  if (!ymds.length || migratedMonths.has(monthKey)) return;
  migratedMonths.add(monthKey);
  try {
    const batch = writeBatch(db);
    for (const ymd of ymds) {
      const urls = {};
      for (const [sessionId, val] of Object.entries(days[ymd].photos)) {
        urls[sessionId] = (typeof val === 'string' && val.startsWith('data:'))
          ? await uploadMealPhoto(uid, ymd, sessionId, val)
          : val;
      }
      batch.set(flDoc(uid, `photos_${ymd}`), urls, { merge: true });
      batch.update(flDoc(uid, `log_${monthKey}`), { [`days.${ymd}.photos`]: deleteField() });
    }
    await batch.commit();
  } catch (e) {
    migratedMonths.delete(monthKey); // gagal (offline / rules Storage?) — coba lagi di snapshot berikutnya
    console.error('Migrasi foto gagal:', e);
  }
};

// Entry makanan: { id, name, grams, unit, nutrition, foodId?, photoUrl?, time, source, baseNutrition?, baseGrams? }
// Hitungan pemakaian dicatat DI SINI, bukan di tiap pemanggil. Dulu cuma FoodPickerModal yang
// memanggilnya, jadi makanan yang dicatat lewat parser teks, foto, resep, atau inbox tidak
// pernah terhitung — dan "Terpopuler" praktis kosong. Satu titik lewat = tidak ada yang lolos.
let usageRecorder = null;
export const setUsageRecorder = (fn) => { usageRecorder = fn; };

export const makeEntry = (data) => {
  if (data.foodId) usageRecorder?.(data.foodId);
  return {
    id: `e_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    time: new Date().toTimeString().slice(0, 5),
    source: 'db',
    baseNutrition: data.baseNutrition || data.nutrition,
    baseGrams: data.baseGrams || (data.grams > 0 ? data.grams : 1),
    ...data,
  };
};

// ---------- RESEP & CUSTOM FOODS (dokumen tunggal berisi array) ----------
export const subscribeRecipes = (uid, cb) =>
  onSnapshot(flDoc(uid, 'recipes'), (snap) => {
    if (!snap.exists() && snap.metadata.fromCache) return;
    cb(snap.exists() ? (snap.data().items || []) : []);
  });

export const saveRecipes = (uid, items) =>
  setDoc(flDoc(uid, 'recipes'), { items }, { merge: false });

export const subscribeMealPreps = (uid, cb) =>
  onSnapshot(flDoc(uid, 'meal_preps'), (snap) => {
    if (!snap.exists() && snap.metadata.fromCache) return;
    cb(snap.exists() ? (snap.data().items || []) : []);
  });

export const saveMealPreps = (uid, items) =>
  setDoc(flDoc(uid, 'meal_preps'), { items }, { merge: false });

export const subscribeCustomFoods = (uid, cb) =>
  onSnapshot(flDoc(uid, 'custom_foods'), (snap) => {
    if (!snap.exists() && snap.metadata.fromCache) return;
    cb(snap.exists() ? (snap.data().items || []) : []);
  });

export const saveCustomFoods = (uid, items) =>
  setDoc(flDoc(uid, 'custom_foods'), { items }, { merge: false });

// Hasil lab ikut menumpang koleksi food_logs (satu dokumen berisi array, pola sama seperti
// recipes/custom_foods) supaya tidak perlu rules Firestore baru. Volumenya beberapa entri
// per tahun, jauh dari limit 1 MiB per dokumen.
export const subscribeLabResults = (uid, cb) =>
  onSnapshot(flDoc(uid, 'lab_results'), (snap) => {
    if (!snap.exists() && snap.metadata.fromCache) return;
    cb(snap.exists() ? (snap.data().items || []) : []);
  });

export const saveLabResults = (uid, items) =>
  setDoc(flDoc(uid, 'lab_results'), { items }, { merge: false });

export const subscribeInbox = (uid, cb) => {
  const q = query(
    collection(db, 'darka_shared_items'),
    where('uid', '==', uid),
    where('destinationApp', '==', 'lomeal'),
    where('status', '==', 'pending'),
    limit(100)
  );
  return onSnapshot(q, (snap) => {
    const items = snap.docs.map(doc => {
      const data = doc.data();
      const qty = Number(data.quantity) || 1;
      return {
        id: doc.id,
        text: data.itemName || 'Tanpa nama',
        quantity: qty,
        createdAt: data.purchasedAt?.toDate?.()?.toISOString() || new Date().toISOString(),
        source: 'darka',
        nutrition: data.nutrition || null,
        autoParseFailed: data.autoParseFailed || false,
        imageUrl: data.imageUrl || data.image || null,
        // Item ini pernah diproses, lalu notanya disunting di Darka dan dikirim ulang. Entri food
        // log yang terlanjur tercatat TIDAK ikut berubah — angka gizi hari lampau gak boleh gerak
        // sendiri. Jadi user yang diberitahu, biar gak nyatet dobel.
        isRevision: data.previousStatus === 'claimed',
      };
    });
    cb(items);
  });
};

export const markInboxClaimed = (id) => {
  return updateDoc(doc(db, 'darka_shared_items', id), { status: 'claimed' });
};

/**
 * Save parsed nutrition data back to a darka_shared_items document.
 * Called by auto-parse and manual InboxProcessor parse.
 */
export const updateInboxNutrition = (id, nutrition, parseFailed = false) => {
  const payload = parseFailed
    ? { autoParseFailed: true }
    : { nutrition, autoParseFailed: false };
  return updateDoc(doc(db, 'darka_shared_items', id), payload);
};

// ---------- HAPUS AKUN: bersihkan seluruh sub-koleksi food_logs milik user ----------
// Dipanggil dari SettingsPage "Zona Berbahaya" sebelum deleteUser(auth.currentUser).
// Cuma menyentuh /users/{uid}/food_logs/* milik Lomeal — tidak pernah menyentuh Logym.
export const deleteAllUserData = async (uid) => {
  const snap = await getDocs(query(collection(db, 'lomeal_users', uid, 'food_logs'), limit(200)));
  const batch = writeBatch(db);
  snap.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
};

// ---------- SATPAM API: kuota Smart Input 10 request/hari ----------
export const checkAndCountAiUsage = async (uid, ymd, limit = 10) => {
  const ref = flDoc(uid, 'profile');
  const snap = await getDoc(ref);
  const usage = snap.exists() ? (snap.data().aiUsage || {}) : {};
  const count = usage.date === ymd ? (usage.count || 0) : 0;
  if (count >= limit) return { allowed: false, remaining: 0 };
  await setDoc(ref, { aiUsage: { date: ymd, count: count + 1 } }, { merge: true });
  return { allowed: true, remaining: limit - count - 1 };
};

// Kuota dipotong SEBELUM request (biar gak bisa di-spam paralel), jadi kalau user pencet X
// di tengah jalan jatahnya dibalikin — request yang dibatalin gak boleh ikut kehitung.
// ponytail: increment(-1) tanpa cek tanggal — kalau pas batalnya persis lewat tengah malam,
// user cuma dapat 1 jatah lebih di hari berikutnya. Gak worth satu read tambahan.
export const refundAiUsage = (uid) =>
  updateDoc(flDoc(uid, 'profile'), { 'aiUsage.count': increment(-1) }).catch(() => {});
