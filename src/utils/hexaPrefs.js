// @generated from E:\CODING\_shared\hexaPrefs.js — JANGAN edit di repo ini!
// Edit master di E:\CODING\_shared\ lalu jalankan: node E:\CODING\_shared\sync.mjs
// Normalisasi & resolver preferensi tema/bahasa lintas-app (hexa_profiles/{uid}.prefs).
// Pure JS tanpa dependensi Firebase/React.

const VALID_THEMES = new Set(['dark', 'light', 'system']);

/**
 * Normalisasi kode tema menjadi 'dark' | 'light' | 'system', atau null jika tidak valid.
 * @param {unknown} raw
 * @returns {'dark' | 'light' | 'system' | null}
 */
export function normalizeHexaTheme(raw) {
  if (typeof raw !== 'string') return null;
  const val = raw.trim().toLowerCase();
  return VALID_THEMES.has(val) ? val : null;
}

/**
 * Normalisasi kode bahasa menjadi huruf kapital (mis. 'ID', 'EN', 'ZH-CN'), atau null jika tidak valid.
 * @param {unknown} raw
 * @returns {string | null}
 */
export function normalizeHexaLang(raw) {
  if (typeof raw !== 'string') return null;
  const val = raw.trim().toUpperCase();
  return /^[A-Z]{2,3}(?:-[A-Z]{2})?$/.test(val) ? val : null;
}

/**
 * Resolve tema dari hexa_profiles agar aman untuk app yang belum mendukung mode 'system'.
 * @param {unknown} raw
 * @param {{ supportsSystem?: boolean, prefersDark?: boolean }} [options]
 * @returns {'dark' | 'light' | 'system' | null}
 */
export function resolveThemeForApp(raw, { supportsSystem = false, prefersDark = true } = {}) {
  const norm = normalizeHexaTheme(raw);
  if (!norm) return null;
  if (norm === 'system' && !supportsSystem) {
    return prefersDark ? 'dark' : 'light';
  }
  return norm;
}

/**
 * Resolve bahasa dari hexa_profiles agar hanya memakai kode yang didukung oleh app tujuan.
 * @param {unknown} raw
 * @param {string[] | null} [supportedCodes]
 * @returns {string | null}
 */
export function resolveLangForApp(raw, supportedCodes = null) {
  const norm = normalizeHexaLang(raw);
  if (!norm) return null;
  if (Array.isArray(supportedCodes) && !supportedCodes.includes(norm)) {
    return null;
  }
  return norm;
}

/**
 * Mencegah sync pingpong: snapshot remote hanya diterapkan bila timestamp-nya lebih baru
 * dari pembaruan terakhir yang sudah diterapkan atau dikirim oleh sesi ini.
 * @param {unknown} remoteUpdatedAt
 * @param {number} [lastAppliedAt]
 * @returns {boolean}
 */
export function shouldApplyRemotePref(remoteUpdatedAt, lastAppliedAt = 0) {
  return (
    typeof remoteUpdatedAt === 'number' &&
    Number.isFinite(remoteUpdatedAt) &&
    remoteUpdatedAt > (lastAppliedAt || 0)
  );
}

/**
 * Bangun patch parsial `{ prefs: { ... } }` untuk ditulis dengan `{ merge: true }` ke hexa_profiles/{uid}.
 * Mengembalikan null jika tidak ada field yang valid.
 * @param {{ theme?: unknown, lang?: unknown, now?: number }} [input]
 * @returns {{ prefs: Record<string, string | number> } | null}
 */
export function buildHexaPrefsPatch({ theme, lang, now = Date.now() } = {}) {
  const prefs = {};
  const ts = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
  const normTheme = normalizeHexaTheme(theme);
  if (normTheme) {
    prefs.theme = normTheme;
    prefs.themeUpdatedAt = ts;
  }
  const normLang = normalizeHexaLang(lang);
  if (normLang) {
    prefs.lang = normLang;
    prefs.langUpdatedAt = ts;
  }
  return Object.keys(prefs).length > 0 ? { prefs } : null;
}
