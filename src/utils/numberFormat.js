// @generated from E:\CODING\_shared\numberFormat.js — JANGAN edit di repo ini!
// Edit master di E:\CODING\_shared\ lalu jalankan: node E:\CODING\_shared\sync.mjs
/** Buang titik ribuan, koma jadi titik desimal, sisanya dibuang.
 *  Titik/koma kedua dan seterusnya ikut digabung ke bagian desimal agar tidak menghasilkan NaN. */
export function parseTyped(text) {
  const cleaned = String(text ?? '')
    .replace(/\./g, '')
    .replace(/,/g, '.')
    .replace(/[^\d.]/g, '');
  const [head, ...rest] = cleaned.split('.');
  return rest.length ? `${head}.${rest.join('')}` : head;
}

/**
 * Angka polos -> teks yang dipajang di kolom isian (titik ribuan, koma desimal).
 * Koma di ujung dipertahankan ("1," tetap "1,") saat pengguna sedang mengetik desimal.
 */
export function formatTyped(value) {
  const raw = parseTyped(String(value ?? '').replace('.', ','));
  if (raw === '') return '';
  const [head, dec] = raw.split('.');
  const grouped = head ? new Intl.NumberFormat('id-ID').format(Number(head)) : '';
  return dec === undefined ? grouped : `${grouped},${dec}`;
}

/**
 * Format angka dengan pemisah ribuan dan tanda desimal sesuai bahasa ('ID' atau 'EN').
 * @param {number|string} value
 * @param {string} language
 * @param {number} maximumFractionDigits
 * @returns {string}
 */
export const formatNumber = (value, language = 'ID', maximumFractionDigits = 2) => {
  if (value === null || value === undefined || value === '') return '';

  const num = typeof value === 'string' ? parseFloat(value.replace(/,/g, '.')) : Number(value);
  if (isNaN(num)) return value;

  const locale = String(language || 'ID').trim().toUpperCase() === 'ID' ? 'id-ID' : 'en-US';
  return new Intl.NumberFormat(locale, { maximumFractionDigits }).format(num);
};

/**
 * Format string jam 24-jam ("HH:mm") ke tampilan '24h' atau '12h'.
 * @param {string} timeStr
 * @param {'24h'|'12h'} format
 * @returns {string}
 */
export const formatTimeDisplay = (timeStr, format = '24h') => {
  if (!timeStr || typeof timeStr !== 'string') return '--:--';
  const parts = timeStr.split(':');
  const h = parseInt(parts[0], 10);
  const m = (parts[1] || '00').slice(0, 2).padStart(2, '0');
  if (isNaN(h)) return timeStr;

  if (format === '12h') {
    const ampm = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    return `${String(h12).padStart(2, '0')}:${m} ${ampm}`;
  }
  return `${String(h).padStart(2, '0')}:${m}`;
};
