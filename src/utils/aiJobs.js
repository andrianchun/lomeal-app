// Background Job Queue untuk LoMeal (tahan minimize & app di-close + Inbox Pemindaian).
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import { uploadImageToFirebase } from './storageLogym';
import { dataUrlToBlob } from './foodLog';
import {
  buildFoodPhotoPrompt,
  buildFoodTextPrompt,
  compressImageForAI,
} from './aiFood';

const COLLECTION = 'lomeal_ai_jobs';

function makeJobId(prefix = 'lm') {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

export async function enqueueFoodPhotoJob({
  uid,
  file,
  targetSession = 'lunch',
  ymd = '',
  photoId = '',
  userApiKey = '',
}) {
  if (!uid || !file) throw new Error('Data foto tidak lengkap.');
  const { dataUrl, mimeType } = await compressImageForAI(file);
  const blob = dataUrlToBlob(dataUrl);
  const jobId = makeJobId('lm_photo');
  const ext = (mimeType || 'image/jpeg').includes('png') ? 'png' : 'jpg';
  const storagePath = `lomeal_users/${uid}/ai_jobs/${jobId}.${ext}`;
  const downloadUrl = await uploadImageToFirebase(
    new File([blob], `${jobId}.${ext}`, { type: mimeType || 'image/jpeg' }),
    storagePath,
  );

  const now = new Date().toISOString();
  await setDoc(doc(db, COLLECTION, jobId), {
    uid,
    app: 'lomeal',
    kind: 'food_photo',
    status: 'queued',
    storagePaths: [storagePath],
    photoUrls: [downloadUrl],
    mimeTypes: [mimeType || 'image/jpeg'],
    prompt: buildFoodPhotoPrompt(),
    meta: { targetSession, ymd, photoId: photoId || jobId },
    retryCount: 0,
    createdAt: now,
    updatedAt: now,
    ...(typeof userApiKey === 'string' && userApiKey.trim() ? { userApiKey: userApiKey.trim() } : {}),
  });

  return { jobId, photoUrl: downloadUrl, dataUrl, mimeType };
}

export async function enqueueFoodTextJob({
  uid,
  text,
  targetSession = 'lunch',
  ymd = '',
  customFoods = [],
  initialStatus = 'queued',
  failCode = null,
  failMessage = null,
  userApiKey = '',
}) {
  if (!uid || !text?.trim()) throw new Error('Teks catatan kosong.');
  const jobId = makeJobId('lm_text');
  const now = new Date().toISOString();
  await setDoc(doc(db, COLLECTION, jobId), {
    uid,
    app: 'lomeal',
    kind: 'food_text',
    status: initialStatus,
    text: text.trim(),
    prompt: buildFoodTextPrompt(text.trim(), customFoods),
    meta: { targetSession, ymd },
    retryCount: initialStatus === 'needs_retry' ? 1 : 0,
    ...(failCode ? { failCode } : {}),
    ...(failMessage ? { failMessage } : {}),
    createdAt: now,
    updatedAt: now,
    ...(typeof userApiKey === 'string' && userApiKey.trim() ? { userApiKey: userApiKey.trim() } : {}),
  });
  return { jobId };
}

export function subscribeLomealAiJobs(uid, cb) {
  if (!uid) return () => {};
  const q = query(collection(db, COLLECTION), where('uid', '==', uid), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((j) => ['queued', 'processing', 'ready', 'needs_retry'].includes(j.status))
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      cb(items);
    },
    (err) => {
      console.warn('[lomeal aiJobs] subscribe error:', err?.message || err);
    },
  );
}

export async function retryLomealAiJob(jobId) {
  if (!jobId) return;
  await updateDoc(doc(db, COLLECTION, jobId), {
    status: 'queued',
    failCode: null,
    failMessage: null,
    updatedAt: new Date().toISOString(),
  });
}

export async function markLomealAiJobApplied(jobId) {
  if (!jobId) return;
  await updateDoc(doc(db, COLLECTION, jobId), {
    status: 'applied',
    updatedAt: new Date().toISOString(),
  }).catch(() => {});
}

export async function dismissLomealAiJob(jobId) {
  if (!jobId) return;
  await updateDoc(doc(db, COLLECTION, jobId), {
    status: 'dismissed',
    updatedAt: new Date().toISOString(),
  }).catch(() => {});
}
