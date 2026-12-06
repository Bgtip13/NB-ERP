// Laporan keuangan & penutupan buku — murni TypeScript tanpa Convex, agar dapat diuji unit.
// Semua uang = bilangan bulat rupiah. net = debit − kredit.
import { JournalLine } from './salesMath';

export type Acc = { id: string; code: string; name: string; type: string };
export type Ln = { accountId: string; date: string; sourceType: string; debitMinor: number; creditMinor: number };
export type Row = { id: string; code: string; name: string; amountMinor: number };

/** Jurnal penutupan (dan pembatalannya) tidak ikut Laba Rugi supaya laba periode tetap terbaca setelah buku ditutup. */
export const isClosingType = (t: string) => t === 'closing' || t === 'closing_void';

export function netByAccount(lines: Ln[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of lines) m.set(l.accountId, (m.get(l.accountId) ?? 0) + l.debitMinor - l.creditMinor);
  return m;
}
const sum = (rows: Row[]) => rows.reduce((s, r) => s + r.amountMinor, 0);
function rowsOf(accs: Acc[], net: Map<string, number>, pick: (a: Acc) => boolean, sign: 1 | -1): Row[] {
  return accs.filter(pick).map(a => ({ id: a.id, code: a.code, name: a.name, amountMinor: sign * (net.get(a.id) ?? 0) }))
    .filter(r => r.amountMinor !== 0).sort((a, b) => a.code.localeCompare(b.code));
}

/** Laba Rugi untuk baris pada rentang tanggal. Beban berkode 5xxx = HPP; beban lain = beban operasional. */
export function buildIncomeStatement(accs: Acc[], periodLines: Ln[]) {
  const net = netByAccount(periodLines.filter(l => !isClosingType(l.sourceType)));
  const revenue = rowsOf(accs, net, a => a.type === 'income', -1);
  const cogs = rowsOf(accs, net, a => a.type === 'expense' && a.code.startsWith('5'), 1);
  const opex = rowsOf(accs, net, a => a.type === 'expense' && !a.code.startsWith('5'), 1);
  const revenueMinor = sum(revenue), cogsMinor = sum(cogs), opexMinor = sum(opex);
  return { revenue, cogs, opex, revenueMinor, cogsMinor, grossProfitMinor: revenueMinor - cogsMinor, opexMinor, netIncomeMinor: revenueMinor - cogsMinor - opexMinor };
}

/** Neraca per tanggal dari seluruh baris sampai tanggal itu. Laba tahun berjalan = saldo pendapatan/beban yang belum ditutup. */
export function buildBalanceSheet(accs: Acc[], linesUpTo: Ln[]) {
  const net = netByAccount(linesUpTo);
  const assets = rowsOf(accs, net, a => a.type === 'asset', 1);
  const liabilities = rowsOf(accs, net, a => a.type === 'liability', -1);
  const equity = rowsOf(accs, net, a => a.type === 'equity', -1);
  let plNet = 0;
  for (const a of accs) if (a.type === 'income' || a.type === 'expense') plNet += net.get(a.id) ?? 0;
  const currentEarningsMinor = 0 - plNet; // 0 − x (bukan −x) agar tidak menghasilkan −0
  const assetsMinor = sum(assets), liabilitiesMinor = sum(liabilities), equityMinor = sum(equity) + currentEarningsMinor;
  return { assets, liabilities, equity, currentEarningsMinor, assetsMinor, liabilitiesMinor, equityMinor,
    liabilitiesAndEquityMinor: liabilitiesMinor + equityMinor, balanced: assetsMinor === liabilitiesMinor + equityMinor };
}

/** Perubahan Modal: modal awal + laba bersih + mutasi akun ekuitas lain = modal akhir (diperiksa). */
export function buildEquityChanges(accs: Acc[], linesUpToEnd: Ln[], startDate: string) {
  const totalEquity = (lines: Ln[]) => {
    const n = netByAccount(lines); let t = 0;
    for (const a of accs) if (a.type === 'equity' || a.type === 'income' || a.type === 'expense') t -= n.get(a.id) ?? 0;
    return t;
  };
  const before = linesUpToEnd.filter(l => l.date < startDate);
  const period = linesUpToEnd.filter(l => l.date >= startDate);
  const openingMinor = totalEquity(before);
  const netIncomeMinor = buildIncomeStatement(accs, period).netIncomeMinor;
  const movements = rowsOf(accs, netByAccount(period.filter(l => !isClosingType(l.sourceType))), a => a.type === 'equity', -1);
  const closingMinor = totalEquity(linesUpToEnd);
  return { openingMinor, netIncomeMinor, movements, movementsMinor: sum(movements), closingMinor,
    consistent: openingMinor + netIncomeMinor + sum(movements) === closingMinor };
}

export const CASH_CATEGORIES: { key: string; label: string }[] = [
  { key: 'sales_receipt', label: 'Penerimaan dari pelanggan' },
  { key: 'purchase_payment', label: 'Pembayaran kepada pemasok' },
  { key: 'sales_advance', label: 'Uang muka dari pelanggan' },
  { key: 'sales_advance_refund', label: 'Pengembalian uang muka pelanggan' },
  { key: 'purchase_advance', label: 'Uang muka kepada pemasok' },
  { key: 'purchase_advance_refund', label: 'Pengembalian uang muka dari pemasok' },
  { key: 'cash_in', label: 'Penerimaan kas lain-lain' },
  { key: 'cash_out', label: 'Pengeluaran kas lain-lain' },
  { key: 'bank_transfer', label: 'Transfer antar kas/bank' },
  { key: 'opening_balance', label: 'Jurnal saldo awal' },
  { key: 'manual', label: 'Jurnal umum' },
  { key: 'other', label: 'Lainnya' },
];
export const cashCategoryOf = (sourceType: string) => {
  const base = sourceType.replace(/_void$/, '');
  return CASH_CATEGORIES.some(c => c.key === base) ? base : 'other';
};

/** Arus Kas metode langsung dari baris akun kas/bank; pembatalan menyatu dengan kategori asalnya. */
export function buildCashFlow(bankAccountIds: Set<string>, linesUpToEnd: Ln[], startDate: string) {
  const bank = linesUpToEnd.filter(l => bankAccountIds.has(l.accountId));
  const openingMinor = bank.filter(l => l.date < startDate).reduce((s, l) => s + l.debitMinor - l.creditMinor, 0);
  const by = new Map<string, number>();
  for (const l of bank) if (l.date >= startDate) { const k = cashCategoryOf(l.sourceType); by.set(k, (by.get(k) ?? 0) + l.debitMinor - l.creditMinor); }
  const categories = CASH_CATEGORIES.filter(c => by.has(c.key)).map(c => ({ ...c, amountMinor: by.get(c.key)! }));
  const netChangeMinor = categories.reduce((s, c) => s + c.amountMinor, 0);
  const closingMinor = bank.reduce((s, l) => s + l.debitMinor - l.creditMinor, 0);
  return { openingMinor, categories, netChangeMinor, closingMinor, consistent: openingMinor + netChangeMinor === closingMinor };
}

/** Jurnal penutupan: membalik saldo tiap akun pendapatan/beban; selisihnya masuk ke Saldo Laba. Seimbang menurut konstruksi. */
export function buildClosingJournal(netByPl: { accountId: string; netMinor: number }[], retainedEarningsId: string, memo: string): JournalLine[] {
  const lines: JournalLine[] = [];
  let debit = 0, credit = 0;
  for (const p of netByPl) {
    if (p.netMinor === 0) continue;
    const d = p.netMinor < 0 ? -p.netMinor : 0, c = p.netMinor > 0 ? p.netMinor : 0;
    lines.push({ accountId: p.accountId, debitMinor: d, creditMinor: c, memo }); debit += d; credit += c;
  }
  if (lines.length === 0) throw new Error('Tidak ada saldo pendapatan/beban untuk ditutup.');
  if (debit > credit) lines.push({ accountId: retainedEarningsId, debitMinor: 0, creditMinor: debit - credit, memo });
  else if (credit > debit) lines.push({ accountId: retainedEarningsId, debitMinor: credit - debit, creditMinor: 0, memo });
  return lines;
}
