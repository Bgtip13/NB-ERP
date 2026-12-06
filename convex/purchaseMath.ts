// Aturan dokumen pembelian dan jurnal persediaan — murni TypeScript, dapat diuji unit.
import { JournalLine, SalesMathError } from './salesMath';

export type PurchaseDocType = 'purchase_order' | 'purchase_invoice';

export const PURCHASE_STATUS_LABEL: Record<string, string> = {
  draft: 'Draf', confirmed: 'Dikonfirmasi', invoiced: 'Sudah difakturkan', cancelled: 'Dibatalkan',
  posted: 'Diposting', void: 'Dibatalkan (jurnal dibalik)',
};

/** Pesanan pembelian: Draf → Dikonfirmasi → (Konversi: Sudah difakturkan). Faktur memakai Posting/Batalkan. */
const ORDER_TRANSITIONS: Record<string, string[]> = { draft: ['confirmed', 'cancelled'], confirmed: ['cancelled'] };
export const canOrderTransition = (from: string, to: string) => (ORDER_TRANSITIONS[from] ?? []).includes(to);

/** Jurnal faktur pembelian: Dr Persediaan/Beban per akun (neto), Dr Pajak Masukan, Cr Utang Usaha = total. */
export function buildPurchaseJournal(p: {
  totalMinor: number; taxMinor: number; debitByAccount: Map<string, number>;
  payableAccountId: string; taxAccountId: string; memo: string;
}): JournalLine[] {
  const lines: JournalLine[] = [];
  let debit = 0;
  for (const [accountId, amount] of p.debitByAccount) {
    if (amount > 0) { lines.push({ accountId, debitMinor: amount, creditMinor: 0, memo: p.memo }); debit += amount; }
  }
  if (p.taxMinor > 0) { lines.push({ accountId: p.taxAccountId, debitMinor: p.taxMinor, creditMinor: 0, memo: p.memo }); debit += p.taxMinor; }
  if (debit !== p.totalMinor) throw new SalesMathError('Jurnal faktur pembelian tidak seimbang.');
  lines.push({ accountId: p.payableAccountId, debitMinor: 0, creditMinor: p.totalMinor, memo: p.memo });
  return lines;
}

export type CogsEntry = { cogsAccountId: string; inventoryAccountId: string; valueMinor: number };

/** Jurnal HPP saat faktur penjualan diposting: Dr HPP, Cr Persediaan (diringkas per akun). Kosong bila nilai 0. */
export function buildCogsJournal(entries: CogsEntry[], memo: string): JournalLine[] {
  const dr = new Map<string, number>(), cr = new Map<string, number>();
  for (const e of entries) {
    if (e.valueMinor <= 0) continue;
    dr.set(e.cogsAccountId, (dr.get(e.cogsAccountId) ?? 0) + e.valueMinor);
    cr.set(e.inventoryAccountId, (cr.get(e.inventoryAccountId) ?? 0) + e.valueMinor);
  }
  return [
    ...[...dr].map(([accountId, debitMinor]): JournalLine => ({ accountId, debitMinor, creditMinor: 0, memo })),
    ...[...cr].map(([accountId, creditMinor]): JournalLine => ({ accountId, debitMinor: 0, creditMinor, memo })),
  ];
}
