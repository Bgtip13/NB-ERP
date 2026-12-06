// Mesin stok biaya rata-rata bergerak (moving average) — murni TypeScript, tanpa Convex, agar dapat diuji unit.
// Status stok per (barang, gudang) = jumlah (milli) + nilai (rupiah bulat). Biaya rata-rata = nilai / jumlah.
// Barang keluar dinilai pada biaya rata-rata saat itu; bila seluruh sisa stok keluar, nilai sisa diambil
// seluruhnya sehingga tidak tertinggal selisih pembulatan.
import { mulDivRound } from './salesMath';

export class InventoryError extends Error {}

export type StockState = { quantityMilli: number; valueMinor: number };
export const EMPTY_STOCK: StockState = { quantityMilli: 0, valueMinor: 0 };

const fmt = (milli: number) => String(milli / 1000).replace('.', ',');

/** Biaya rata-rata per 1 unit (rupiah, dibulatkan). 0 bila stok kosong. */
export function avgCostMinor(s: StockState): number {
  return s.quantityMilli > 0 ? mulDivRound(s.valueMinor, 1000, s.quantityMilli) : 0;
}

/** Perubahan stok bertanda (masuk +, keluar −). Menolak stok/nilai negatif dan sisa nilai tanpa jumlah. */
export function applyDelta(s: StockState, dQtyMilli: number, dValueMinor: number): StockState {
  if (!Number.isSafeInteger(dQtyMilli) || !Number.isSafeInteger(dValueMinor)) throw new InventoryError('jumlah/nilai tidak valid.');
  const quantityMilli = s.quantityMilli + dQtyMilli, valueMinor = s.valueMinor + dValueMinor;
  if (!Number.isSafeInteger(quantityMilli) || !Number.isSafeInteger(valueMinor)) throw new InventoryError('nilai melebihi batas yang dapat diproses.');
  if (quantityMilli < 0) throw new InventoryError(`stok tidak cukup (tersedia ${fmt(s.quantityMilli)}, dibutuhkan ${fmt(-dQtyMilli)}).`);
  if (valueMinor < 0) throw new InventoryError('nilai persediaan menjadi negatif; pembatalan ditolak.');
  if (quantityMilli === 0 && valueMinor !== 0) throw new InventoryError('sisa nilai tanpa jumlah stok; pembatalan ditolak.');
  return { quantityMilli, valueMinor };
}

/** Barang masuk dengan total nilai tertentu (nilai boleh 0 untuk barang gratis). */
export function receive(s: StockState, quantityMilli: number, valueMinor: number): StockState {
  if (!Number.isSafeInteger(quantityMilli) || quantityMilli <= 0) throw new InventoryError('jumlah masuk harus lebih dari 0.');
  if (!Number.isSafeInteger(valueMinor) || valueMinor < 0) throw new InventoryError('nilai masuk tidak valid.');
  return applyDelta(s, quantityMilli, valueMinor);
}

/** Nilai barang keluar pada biaya rata-rata. Seluruh stok keluar → seluruh nilai sisa. */
export function issueValue(s: StockState, quantityMilli: number): number {
  if (!Number.isSafeInteger(quantityMilli) || quantityMilli <= 0) throw new InventoryError('jumlah keluar harus lebih dari 0.');
  if (quantityMilli > s.quantityMilli) throw new InventoryError(`stok tidak cukup (tersedia ${fmt(s.quantityMilli)}, dibutuhkan ${fmt(quantityMilli)}).`);
  if (quantityMilli === s.quantityMilli) return s.valueMinor;
  return mulDivRound(quantityMilli, s.valueMinor, s.quantityMilli);
}

export function issue(s: StockState, quantityMilli: number): { state: StockState; valueMinor: number } {
  const valueMinor = issueValue(s, quantityMilli);
  return { state: applyDelta(s, -quantityMilli, -valueMinor), valueMinor };
}

/** Saldo berjalan untuk kartu stok: pergerakan harus sudah terurut. */
export function runningBalance<T extends { quantityMilli: number; valueMinor: number }>(moves: T[]): (T & { balanceQtyMilli: number; balanceValueMinor: number })[] {
  let q = 0, val = 0;
  return moves.map(m => { q += m.quantityMilli; val += m.valueMinor; return { ...m, balanceQtyMilli: q, balanceValueMinor: val }; });
}
