// @generated from E:\CODING\_shared\stockConverter.js — JANGAN edit di repo ini!
// Edit master di E:\CODING\_shared\ lalu jalankan: node E:\CODING\_shared\sync.mjs
// Ekstensi `.js` ditulis eksplisit supaya modul murni ini bisa dijalankan Node langsung buat tes.
import { normalizeUnit, URT_DICTIONARY } from './urtMapping.js';

// Parsing string jumlah gaya lama: "1 kg", "500g", "2.5 liter", "1/2 panci", "5 buah".
// Dipakai buat item Domus yang dibuat sebelum ada `qtyValue`/`qtyUnit`, DAN buat string jumlah
// mentah yang dikirim Darka — parser struk menyalin apa adanya, termasuk bentuk "x 1" / "2x".
export function parseQuantityString(str) {
  if (!str) return null;

  let cleanStr = str.trim().toLowerCase();
  cleanStr = cleanStr.replace(/(\d+)\/(\d+)/g, (m, n, d) => (Number(n) / Number(d)).toString());
  // "x 1" / "×1" (kolom "Banyaknya" di struk) -> "1"; "2x" -> "2".
  cleanStr = cleanStr.replace(/^[x×]\s*/, '').replace(/^([\d.]+)\s*[x×](?=\s|$)/, '$1');

  const match = cleanStr.match(/^([\d.]+)\s*(.*)$/);
  if (!match) return null;

  const val = Number(match[1]);
  if (isNaN(val)) return null;

  // Satuannya dinormalin di sini agar "2 ltr" -> 'l' dan cocok antara Domus dan LoMeal.
  return { value: val, unit: normalizeUnit(match[2]), originalStr: str };
}

/**
 * Berat 1 satuan dalam gram/ml. null = satuan gak bisa dikonversi ("pack", "secukupnya").
 * Satu-satunya tempat tabel konversi dibaca supaya Domus dan LoMeal menghitung angka yang sama.
 */
export function unitToGrams(unit, item = null) {
  const u = normalizeUnit(unit);
  if (item?.unitGrams > 0 && u === normalizeUnit(item.qtyUnit)) {
    if (item.conversionUnit) {
      const targetUnit = normalizeUnit(item.conversionUnit);
      if (['g', 'ml'].includes(targetUnit)) return item.unitGrams;
      if (['kg', 'l', 'liter'].includes(targetUnit)) return item.unitGrams * 1000;
      if (URT_DICTIONARY[targetUnit] > 0) return item.unitGrams * URT_DICTIONARY[targetUnit];
    }
    return item.unitGrams;
  }
  if (['g', 'ml'].includes(u)) return 1;
  if (['kg', 'l', 'liter'].includes(u)) return 1000;
  return URT_DICTIONARY[u] > 0 ? URT_DICTIONARY[u] : null;
}

/** Ubah `value` dari satuan `from` ke satuan `to`. null kalau salah satunya gak bisa dikonversi. */
export function convertUnit(value, from, to, item = null) {
  if (normalizeUnit(from) === normalizeUnit(to)) return value;
  const a = unitToGrams(from, item);
  const b = unitToGrams(to, item);
  if (a == null || b == null) return null;
  return Number(Math.round((value * a) / b + 'e4') + 'e-4');
}

/** Stok sebuah item Domus sebagai angka. `qtyValue` menang; string lama cuma cadangan. */
export function itemStock(item) {
  if (!item) return null;
  if (typeof item.qtyValue === 'number' && Number.isFinite(item.qtyValue)) {
    return { value: item.qtyValue, unit: item.qtyUnit || '' };
  }
  const parsed = parseQuantityString(item.quantity);
  return parsed ? { value: parsed.value, unit: parsed.unit } : null;
}

export const formatStock = (stock) =>
  stock ? `${Number(Math.round(stock.value + 'e2') + 'e-2')} ${stock.unit || ''}`.trim() : '';

/**
 * Kurangi stok sebuah item Domus sebanyak `deductedGrams` gram/ml.
 * Mengembalikan `ok: false` kalau jumlahnya tidak bisa dihitung (kosong / satuan tak dikenal).
 */
export function deductStock(item, deductedGrams) {
  const stock = itemStock(item);
  if (!stock) return { ok: false };
  if (deductedGrams <= 0) return { ok: true, ...stock, depleted: false };

  const unitWeight = unitToGrams(stock.unit, item);
  if (unitWeight == null) return { ok: false };
  const value = stock.value - deductedGrams / unitWeight;

  if (value <= 0) return { ok: true, value: 0, unit: stock.unit, depleted: true };
  return { ok: true, value: Number(Math.round(value + 'e2') + 'e-2'), unit: stock.unit, depleted: false };
}

/** Berapa gram/ml stok yang tersedia — null kalau satuannya tak bisa dikonversi. */
export function stockInGrams(item) {
  const stock = itemStock(item);
  if (!stock) return null;
  const unitWeight = unitToGrams(stock.unit, item);
  return unitWeight == null ? null : stock.value * unitWeight;
}
