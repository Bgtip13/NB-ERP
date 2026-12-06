// Aturan kas & bank — murni TypeScript tanpa Convex, agar dapat diuji unit.
// Semua uang = bilangan bulat rupiah. Jurnal dibangun seimbang menurut konstruksi.
import { JournalLine } from './salesMath';

export class CashError extends Error {}

/** Akun kendali yang tidak boleh dipakai langsung di transaksi kas: piutang, persediaan, dan utang usaha dijaga sub-buku. */
export const CONTROL_ACCOUNT_CODES = ['1200', '1300', '2100'] as const;
export const isControlCode = (code: string) => (CONTROL_ACCOUNT_CODES as readonly string[]).includes(code);

export type CashKind = 'cash_in' | 'cash_out';
export type CashLineInput = { accountId: string; description?: string; amountMinor: number };

/** Memvalidasi baris lawan transaksi kas. Mengembalikan total. */
export function validateCashLines(lines: CashLineInput[], bankAccountId: string, forbiddenAccountIds: Set<string> = new Set()): number {
  if (lines.length < 1) throw new CashError('Isi minimal satu baris akun.');
  if (lines.length > 200) throw new CashError('Maksimal 200 baris per dokumen.');
  let total = 0;
  for (const l of lines) {
    if (!Number.isSafeInteger(l.amountMinor) || l.amountMinor <= 0) throw new CashError('Jumlah tiap baris harus bilangan bulat rupiah lebih dari 0.');
    if (l.accountId === bankAccountId) throw new CashError('Akun lawan tidak boleh sama dengan akun kas/bank itu sendiri.');
    if (forbiddenAccountIds.has(l.accountId)) throw new CashError('Akun kas/bank lain tidak dapat dipakai di sini; gunakan Transfer Bank.');
    if ((l.description ?? '').length > 200) throw new CashError('Keterangan baris maksimal 200 karakter.');
    total += l.amountMinor;
    if (!Number.isSafeInteger(total)) throw new CashError('Total melebihi batas yang dapat diproses.');
  }
  return total;
}

/** Penerimaan: Dr Kas/Bank = total; Cr tiap akun lawan. Pembayaran: Dr tiap akun lawan; Cr Kas/Bank = total. */
export function buildCashJournal(kind: CashKind, bankAccountId: string, lines: CashLineInput[], memo: string): JournalLine[] {
  const total = lines.reduce((s, l) => s + l.amountMinor, 0);
  const out: JournalLine[] = [];
  if (kind === 'cash_in') {
    out.push({ accountId: bankAccountId, debitMinor: total, creditMinor: 0, memo });
    for (const l of lines) out.push({ accountId: l.accountId, debitMinor: 0, creditMinor: l.amountMinor, memo: l.description || memo });
  } else {
    for (const l of lines) out.push({ accountId: l.accountId, debitMinor: l.amountMinor, creditMinor: 0, memo: l.description || memo });
    out.push({ accountId: bankAccountId, debitMinor: 0, creditMinor: total, memo });
  }
  return out;
}

export function validateTransfer(fromId: string, toId: string, amountMinor: number): void {
  if (fromId === toId) throw new CashError('Akun asal dan akun tujuan tidak boleh sama.');
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new CashError('Jumlah transfer harus bilangan bulat rupiah lebih dari 0.');
}

/** Transfer: Dr akun tujuan; Cr akun asal. */
export function buildTransferJournal(fromId: string, toId: string, amountMinor: number, memo: string): JournalLine[] {
  return [
    { accountId: toId, debitMinor: amountMinor, creditMinor: 0, memo },
    { accountId: fromId, debitMinor: 0, creditMinor: amountMinor, memo },
  ];
}

export type LedgerLine = { id: string; date: string; number: string; debitMinor: number; creditMinor: number };

/** Mutasi bersih akun aset (debit − kredit). */
export const netOf = (l: { debitMinor: number; creditMinor: number }) => l.debitMinor - l.creditMinor;

/**
 * Rekonsiliasi: saldo ter-rekon = saldo ter-rekon sebelumnya + mutasi baris yang dicentang.
 * Selisih terhadap saldo rekening koran harus 0 agar rekonsiliasi dapat disimpan.
 */
export function reconciliationSummary(openingClearedMinor: number, selected: { debitMinor: number; creditMinor: number }[], statementBalanceMinor: number) {
  const net = selected.reduce((s, l) => s + netOf(l), 0);
  const clearedBalanceMinor = openingClearedMinor + net;
  return { clearedBalanceMinor, differenceMinor: statementBalanceMinor - clearedBalanceMinor, netMinor: net };
}

/** Rekening koran berjalan: saldo awal + mutasi urut tanggal/nomor. */
export function runningStatement<T extends { date: string; number: string; debitMinor: number; creditMinor: number }>(openingMinor: number, rows: T[]) {
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
  let bal = openingMinor, totalIn = 0, totalOut = 0;
  const withBalance = sorted.map(r => { bal += r.debitMinor - r.creditMinor; totalIn += r.debitMinor; totalOut += r.creditMinor; return { ...r, balanceMinor: bal }; });
  return { rows: withBalance, closingMinor: bal, totalIn, totalOut };
}

/** Parse angka bertanda untuk saldo rekening koran (boleh negatif untuk cerukan). Tidak valid → null. */
export function parseSignedRupiah(input: string): number | null {
  const t = input.replace(/^\s*Rp\s*/i, '').trim();
  const neg = t.startsWith('-');
  const digits = (neg ? t.slice(1) : t).replace(/[.\s]/g, '');
  if (digits === '') return 0;
  if (!/^\d+$/.test(digits)) return null;
  const n = Number(digits);
  return Number.isSafeInteger(n) ? (neg ? -n : n) : null;
}
