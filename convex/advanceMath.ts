// Aturan Uang Muka Penjualan (dari pelanggan) dan Uang Muka Pembelian (kepada pemasok) — murni TypeScript, dapat diuji unit.
//
// Siklus satu uang muka:  Diterima/Dibayar  →  (Dipakai ke faktur)*  →  (Dikembalikan)?   Sisa = total − (dipakai + dikembalikan).
// Jurnal:
//   Penjualan  : terima   Dr Kas/Bank,        Cr Uang Muka Pelanggan (liabilitas)
//                pakai    Dr Uang Muka Pelanggan, Cr Piutang Usaha
//                kembali  Dr Uang Muka Pelanggan, Cr Kas/Bank
//   Pembelian  : bayar    Dr Uang Muka Pemasok (aset), Cr Kas/Bank
//                pakai    Dr Utang Usaha,       Cr Uang Muka Pemasok
//                kembali  Dr Kas/Bank,          Cr Uang Muka Pemasok
import { JournalLine } from './salesMath';
import { Allocation, validateAllocations } from './arApMath';

export class AdvanceError extends Error {}
export type Side = 'sales' | 'purchase';

const rp = (n: number) => 'Rp ' + n.toLocaleString('id-ID');

/** Jumlah uang muka: bilangan bulat rupiah > 0. */
export function validateAmount(amountMinor: number): number {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new AdvanceError('Jumlah harus bilangan bulat rupiah lebih dari 0.');
  return amountMinor;
}

/** Sisa uang muka; menolak data yang tidak konsisten (terpakai melebihi total). */
export function remainingOf(totalMinor: number, consumedMinor: number): number {
  const r = totalMinor - consumedMinor;
  if (!Number.isSafeInteger(r) || r < 0 || consumedMinor < 0) throw new AdvanceError('Saldo uang muka tidak konsisten.');
  return r;
}

/** Pemakaian ke beberapa faktur: tiap alokasi sah terhadap sisa tagihan faktur, dan totalnya tidak melebihi sisa uang muka. */
export function validateUse(allocs: Allocation[], outstanding: Map<string, number>, remainingMinor: number): number {
  const total = validateAllocations(allocs, outstanding);
  if (total > remainingMinor) throw new AdvanceError(`Jumlah pemakaian ${rp(total)} melebihi sisa uang muka ${rp(remainingMinor)}.`);
  return total;
}

/** Pengembalian sisa uang muka. */
export function validateRefund(amountMinor: number, remainingMinor: number): number {
  validateAmount(amountMinor);
  if (amountMinor > remainingMinor) throw new AdvanceError(`Jumlah pengembalian ${rp(amountMinor)} melebihi sisa uang muka ${rp(remainingMinor)}.`);
  return amountMinor;
}

const two = (side: 'debit' | 'credit', a: string, b: string, amount: number, memo: string): JournalLine[] => {
  if (a === b) throw new AdvanceError('Akun jurnal tidak boleh sama.');
  validateAmount(amount);
  return side === 'debit'
    ? [{ accountId: a, debitMinor: amount, creditMinor: 0, memo }, { accountId: b, debitMinor: 0, creditMinor: amount, memo }]
    : [{ accountId: b, debitMinor: amount, creditMinor: 0, memo }, { accountId: a, debitMinor: 0, creditMinor: amount, memo }];
};

/** Uang muka diterima (penjualan) / dibayar (pembelian). */
export function receiptJournal(side: Side, p: { bankAccountId: string; advanceAccountId: string; amountMinor: number; memo: string }): JournalLine[] {
  return side === 'sales'
    ? two('debit', p.bankAccountId, p.advanceAccountId, p.amountMinor, p.memo)      // Dr Bank, Cr Uang Muka Pelanggan
    : two('debit', p.advanceAccountId, p.bankAccountId, p.amountMinor, p.memo);     // Dr Uang Muka Pemasok, Cr Bank
}

/** Pemakaian ke faktur: uang muka menggantikan pelunasan. */
export function useJournal(side: Side, p: { advanceAccountId: string; controlAccountId: string; amountMinor: number; memo: string }): JournalLine[] {
  return side === 'sales'
    ? two('debit', p.advanceAccountId, p.controlAccountId, p.amountMinor, p.memo)   // Dr Uang Muka Pelanggan, Cr Piutang
    : two('debit', p.controlAccountId, p.advanceAccountId, p.amountMinor, p.memo);  // Dr Utang, Cr Uang Muka Pemasok
}

/** Pengembalian sisa: kas keluar ke pelanggan / kas masuk dari pemasok. */
export function refundJournal(side: Side, p: { bankAccountId: string; advanceAccountId: string; amountMinor: number; memo: string }): JournalLine[] {
  return side === 'sales'
    ? two('debit', p.advanceAccountId, p.bankAccountId, p.amountMinor, p.memo)      // Dr Uang Muka Pelanggan, Cr Bank
    : two('debit', p.bankAccountId, p.advanceAccountId, p.amountMinor, p.memo);     // Dr Bank, Cr Uang Muka Pemasok
}

export const ADVANCE_STATUS_LABEL: Record<string, string> = { posted: 'Diposting', void: 'Dibatalkan (jurnal dibalik)' };
export const ADVANCE_KIND_LABEL: Record<string, string> = { advance: 'Uang muka', use: 'Pemakaian ke faktur', refund: 'Pengembalian' };
