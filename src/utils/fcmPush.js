// @generated from E:\CODING\_shared\fcmPush.js — JANGAN edit di repo ini!
// Edit master di E:\CODING\_shared\ lalu jalankan: node E:\CODING\_shared\sync.mjs
// Helper pendaftaran & listener Push Notification FCM (Capacitor Native).
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { doc, setDoc } from 'firebase/firestore';

let registeredKey = null;
let regListenerHandle = null;
let regErrorListenerHandle = null;

export async function registerFcmToken(db, uid, appId) {
  if (!Capacitor.isNativePlatform() || !db || !uid || !appId) return null;

  const sessionKey = `${uid}:${appId}`;
  if (registeredKey === sessionKey) return null;

  try {
    let perm = await PushNotifications.checkPermissions();
    if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') {
      perm = await PushNotifications.requestPermissions();
    }
    if (perm.receive !== 'granted') return null;

    if (regListenerHandle) {
      await regListenerHandle.remove().catch(() => {});
      regListenerHandle = null;
    }
    if (regErrorListenerHandle) {
      await regErrorListenerHandle.remove().catch(() => {});
      regErrorListenerHandle = null;
    }

    regListenerHandle = await PushNotifications.addListener('registration', async (token) => {
      if (!token?.value) return;
      try {
        await setDoc(
          doc(db, 'hexa_device_tokens', uid),
          {
            tokens: { [appId]: token.value },
            updatedAt: new Date().toISOString(),
          },
          { merge: true },
        );
        registeredKey = sessionKey;
      } catch (err) {
        console.warn('[fcmPush] Gagal menyimpan token perangkat:', err?.message || err);
      }
    });

    regErrorListenerHandle = await PushNotifications.addListener('registrationError', (err) => {
      console.warn('[fcmPush] Registrasi push gagal:', err);
    });

    await PushNotifications.register();
    return true;
  } catch (err) {
    console.warn('[fcmPush] Gagal menginisialisasi push notification:', err?.message || err);
    return null;
  }
}

export function setupPushNotificationListener(onAction) {
  if (!Capacitor.isNativePlatform() || typeof onAction !== 'function') {
    return () => {};
  }

  let active = true;
  let handle = null;

  PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
    if (!active) return;
    const data = action?.notification?.data || {};
    onAction(data);
  })
    .then((h) => {
      if (active) handle = h;
      else h.remove().catch(() => {});
    })
    .catch((err) => {
      console.warn('[fcmPush] Gagal memasang action listener:', err?.message || err);
    });

  return () => {
    active = false;
    handle?.remove().catch(() => {});
  };
}
