// Perhitungan & aturan dokumen penjualan — murni TypeScript, tanpa Convex, agar dapat diuji unit.
// Semua uang = bilangan bulat rupiah; jumlah = milli (1 unit = 1000). Perkalian memakai BigInt
// supaya tidak melewati batas bilangan bulat aman, dengan pembulatan setengah ke atas.

export class SalesMathError extends Error {}

export function mulDivRound(a: number, b: number, d: number): number {
  if (![a, b, d].every(Number.isSafeInteger) || a < 0 || b < 0 || d <= 0) throw new SalesMathError('Nilai perhitungan tidak valid.');
  const num = BigInt(a) * BigInt(b), den = BigInt(d);
  const two = BigInt(2);
  const r = (num * two + den) / (den * two);
  if (r > BigInt(Number.MAX_SAFE_INTEGER)) throw new SalesMathError('Nilai melebihi batas yang dapat diproses.');
  return Number(r);
}

export type LineInput = { quantityMilli: number; unitPriceMinor: number; discountMinor: number; taxRateBp: number };
export type LineResult = { grossMinor: number; netMinor: number; taxMinor: number };

export function computeLine(l: LineInput): LineResult {
  if (!Number.isSafeInteger(l.quantityMilli) || l.quantityMilli <= 0) throw new SalesMathError('Jumlah harus lebih dari 0.');
  if (!Number.isSafeInteger(l.unitPriceMinor) || l.unitPriceMinor < 0) throw new SalesMathError('Harga harus bilangan bulat rupiah ≥ 0.');
  if (!Number.isSafeInteger(l.discountMinor) || l.discountMinor < 0) throw new SalesMathError('Diskon harus bilangan bulat rupiah ≥ 0.');
  if (!Number.isSafeInteger(l.taxRateBp) || l.taxRateBp < 0 || l.taxRateBp > 10000) throw new SalesMathError('Tarif pajak tidak valid.');
  const grossMinor = mulDivRound(l.quantityMilli, l.unitPriceMinor, 1000);
  if (l.discountMinor > grossMinor) throw new SalesMathError('Diskon melebihi nilai baris.');
  const netMinor = grossMinor - l.discountMinor;
  const taxMinor = mulDivRound(netMinor, l.taxRateBp, 10000);
  return { grossMinor, netMinor, taxMinor };
}

export type Totals = { subtotalMinor: number; discountMinor: number; taxMinor: number; totalMinor: number };
export function computeTotals(lines: (LineInput & Partial<LineResult>)[]): Totals {
  let subtotal = 0, discount = 0, tax = 0;
  for (const l of lines) {
    const r = computeLine(l);
    subtotal += r.grossMinor; discount += l.discountMinor; tax += r.taxMinor;
  }
  const total = subtotal - discount + tax;
  if (![subtotal, discount, tax, total].every(Number.isSafeInteger)) throw new SalesMathError('Total melebihi batas yang dapat diproses.');
  return { subtotalMinor: subtotal, discountMinor: discount, taxMinor: tax, totalMinor: total };
}

export type JournalLine = { accountId: string; debitMinor: number; creditMinor: number; memo?: string };

/** Jurnal faktur: Dr Piutang = total; Cr Pendapatan per akun (neto); Cr Utang Pajak = PPN. Seimbang menurut konstruksi. */
export function buildInvoiceJournal(p: {
  totalMinor: number; taxMinor: number; revenueByAccount: Map<string, number>;
  receivableAccountId: string; taxAccountId: string; memo: string;
}): JournalLine[] {
  const lines: JournalLine[] = [{ accountId: p.receivableAccountId, debitMinor: p.totalMinor, creditMinor: 0, memo: p.memo }];
  let credit = 0;
  for (const [accountId, amount] of p.revenueByAccount) {
    if (amount > 0) { lines.push({ accountId, debitMinor: 0, creditMinor: amount, memo: p.memo }); credit += amount; }
  }
  if (p.taxMinor > 0) { lines.push({ accountId: p.taxAccountId, debitMinor: 0, creditMinor: p.taxMinor, memo: p.memo }); credit += p.taxMinor; }
  if (credit !== p.totalMinor) throw new SalesMathError('Jurnal faktur tidak seimbang.');
  return lines;
}

export const reverseJournal = (lines: JournalLine[]): JournalLine[] =>
  lines.map(l => ({ ...l, debitMinor: l.creditMinor, creditMinor: l.debitMinor }));

export type DocType = 'quotation' | 'order' | 'invoice';
export const DOC_STATUS_LABEL: Record<string, string> = {
  draft: 'Draf', sent: 'Terkirim', accepted: 'Disetujui', confirmed: 'Dikonfirmasi',
  converted: 'Sudah dikonversi', invoiced: 'Sudah difakturkan', cancelled: 'Dibatalkan', posted: 'Diposting', void: 'Dibatalkan (jurnal dibalik)',
};
/** Perpindahan status manual yang diizinkan (faktur: posting/void punya fungsi sendiri). */
export const MANUAL_TRANSITIONS: Record<'quotation' | 'order', Record<string, string[]>> = {
  quotation: { draft: ['sent', 'cancelled'], sent: ['accepted', 'cancelled'], accepted: ['cancelled'] },
  order: { draft: ['confirmed', 'cancelled'], confirmed: ['cancelled'] },
};
export const canTransition = (t: 'quotation' | 'order', from: string, to: string) =>
  (MANUAL_TRANSITIONS[t][from] ?? []).includes(to);

/** Tanggal jatuh tempo = tanggal + hari (UTC, tanpa pergeseran zona waktu). */
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}
