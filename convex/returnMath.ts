// Aturan Retur Penjualan / Retur Pembelian — murni TypeScript, tanpa Convex, agar dapat diuji unit.
// Retur mengacu pada satu faktur Diposting. Nilai retur dihitung proporsional dari baris faktur asal;
// retur yang menghabiskan sisa jumlah mengambil seluruh sisa nilai sehingga tidak ada selisih pembulatan.
import { mulDivRound, JournalLine } from './salesMath';

export class ReturnError extends Error {}

export type Portion = { quantityMilli: number; valueMinor: number };

/**
 * Bagian nilai untuk `qr` dari sebuah baris/kelompok asal (jumlah `orig.quantityMilli`, nilai `orig.valueMinor`)
 * yang sebagian sudah diretur (`done`). Dipakai untuk neto, pajak, dan biaya persediaan.
 */
export function returnPortion(orig: Portion, done: Portion, qr: number): number {
  if (!Number.isSafeInteger(qr) || qr <= 0) throw new ReturnError('Jumlah retur harus lebih dari 0.');
  const remainingQty = orig.quantityMilli - done.quantityMilli;
  const remainingVal = orig.valueMinor - done.valueMinor;
  if (remainingQty < 0 || remainingVal < 0) throw new ReturnError('Data retur sebelumnya tidak konsisten.');
  if (qr > remainingQty) throw new ReturnError('Jumlah retur melebihi sisa yang dapat diretur.');
  if (qr === remainingQty) return remainingVal;
  return Math.min(mulDivRound(orig.valueMinor, qr, orig.quantityMilli), remainingVal);
}

/** Pembagian nilai retur: dipakai mengurangi tagihan faktur (maks. sisa tagihan); kelebihannya dikembalikan lewat kas/bank. */
export function splitReturn(totalMinor: number, outstandingMinor: number): { appliedMinor: number; refundMinor: number } {
  if (!Number.isSafeInteger(totalMinor) || totalMinor < 0 || !Number.isSafeInteger(outstandingMinor) || outstandingMinor < 0) throw new ReturnError('Nilai retur tidak valid.');
  const appliedMinor = Math.min(totalMinor, outstandingMinor);
  return { appliedMinor, refundMinor: totalMinor - appliedMinor };
}

const merge = (xs: [string, number][]) => { const m = new Map<string, number>(); for (const [a, n] of xs) if (n > 0) m.set(a, (m.get(a) ?? 0) + n); return m; };
const toLines = (d: Map<string, number>, c: Map<string, number>, memo: string): JournalLine[] => {
  const sum = (m: Map<string, number>) => [...m.values()].reduce((s, n) => s + n, 0);
  if (sum(d) !== sum(c)) throw new ReturnError('Jurnal retur tidak seimbang.');
  if (sum(d) === 0) throw new ReturnError('Nilai retur tidak boleh 0.');
  return [...[...d].map(([accountId, debitMinor]): JournalLine => ({ accountId, debitMinor, creditMinor: 0, memo })),
          ...[...c].map(([accountId, creditMinor]): JournalLine => ({ accountId, debitMinor: 0, creditMinor, memo }))];
};

export type CostBack = { cogsAccountId: string; inventoryAccountId: string; valueMinor: number };

/**
 * Retur penjualan: Dr Pendapatan (neto) + Dr PPN Keluaran; Cr Piutang (bagian yang mengurangi tagihan) dan/atau Cr Kas/Bank (pengembalian uang).
 * Barang persediaan kembali ke stok pada biaya asal: Dr Persediaan, Cr HPP.
 */
export function salesReturnJournal(p: {
  revenueByAccount: Map<string, number>; taxMinor: number; taxAccountId: string | null;
  receivableAccountId: string; appliedMinor: number; refundAccountId: string | null; refundMinor: number;
  costBack: CostBack[]; memo: string;
}): JournalLine[] {
  const d: [string, number][] = [...p.revenueByAccount];
  if (p.taxMinor > 0) { if (!p.taxAccountId) throw new ReturnError('Akun pajak keluaran tidak tersedia.'); d.push([p.taxAccountId, p.taxMinor]); }
  const c: [string, number][] = [[p.receivableAccountId, p.appliedMinor]];
  if (p.refundMinor > 0) { if (!p.refundAccountId) throw new ReturnError('Pilih akun kas/bank untuk pengembalian uang.'); c.push([p.refundAccountId, p.refundMinor]); }
  for (const x of p.costBack) { d.push([x.inventoryAccountId, x.valueMinor]); c.push([x.cogsAccountId, x.valueMinor]); }
  return toLines(merge(d), merge(c), p.memo);
}

/**
 * Retur pembelian: Dr Utang Usaha (bagian yang mengurangi utang) dan/atau Dr Kas/Bank (uang kembali dari pemasok);
 * Cr Persediaan/Beban (neto) + Cr PPN Masukan.
 */
export function purchaseReturnJournal(p: {
  creditByAccount: Map<string, number>; taxMinor: number; taxAccountId: string | null;
  payableAccountId: string; appliedMinor: number; refundAccountId: string | null; refundMinor: number; memo: string;
}): JournalLine[] {
  const c: [string, number][] = [...p.creditByAccount];
  if (p.taxMinor > 0) { if (!p.taxAccountId) throw new ReturnError('Akun pajak masukan tidak tersedia.'); c.push([p.taxAccountId, p.taxMinor]); }
  const d: [string, number][] = [[p.payableAccountId, p.appliedMinor]];
  if (p.refundMinor > 0) { if (!p.refundAccountId) throw new ReturnError('Pilih akun kas/bank untuk uang yang dikembalikan pemasok.'); d.push([p.refundAccountId, p.refundMinor]); }
  return toLines(merge(d), merge(c), p.memo);
}

export const RETURN_LABEL: Record<string, string> = { sales_return: 'Retur Penjualan', purchase_return: 'Retur Pembelian' };
