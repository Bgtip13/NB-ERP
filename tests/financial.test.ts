import { describe, it, expect } from 'vitest';
import { buildIncomeStatement, buildBalanceSheet, buildEquityChanges, buildCashFlow, buildClosingJournal, cashCategoryOf, Acc, Ln } from '../convex/financialMath';
import { MENU_RESOURCE, RESOURCE_BY_KEY } from '../convex/permissionCatalog';

const accs: Acc[] = [
  { id: 'kas', code: '1110', name: 'Kas', type: 'asset' }, { id: 'bank', code: '1120', name: 'Bank', type: 'asset' },
  { id: 'piu', code: '1200', name: 'Piutang', type: 'asset' }, { id: 'utg', code: '2100', name: 'Utang', type: 'liability' },
  { id: 'mdl', code: '3100', name: 'Modal', type: 'equity' }, { id: 'sl', code: '3200', name: 'Saldo Laba', type: 'equity' },
  { id: 'jual', code: '4100', name: 'Penjualan', type: 'income' }, { id: 'hpp', code: '5100', name: 'HPP', type: 'expense' },
  { id: 'gaji', code: '6100', name: 'Gaji', type: 'expense' },
];
const L = (accountId: string, date: string, sourceType: string, d: number, c: number): Ln => ({ accountId, date, sourceType, debitMinor: d, creditMinor: c });
// 1) 01-01 setor modal 10jt ke bank  2) 01-10 faktur 4jt (piutang vs penjualan)  3) 01-12 HPP 1,5jt dibayar... (Dr HPP, Cr bank)  4) 01-20 terima pelunasan 4jt ke bank  5) 01-25 gaji 1jt dari kas
const lines: Ln[] = [
  L('bank', '2026-01-01', 'cash_in', 10_000_000, 0), L('mdl', '2026-01-01', 'cash_in', 0, 10_000_000),
  L('piu', '2026-01-10', 'invoice', 4_000_000, 0), L('jual', '2026-01-10', 'invoice', 0, 4_000_000),
  L('hpp', '2026-01-12', 'cash_out', 1_500_000, 0), L('bank', '2026-01-12', 'cash_out', 0, 1_500_000),
  L('bank', '2026-01-20', 'sales_receipt', 4_000_000, 0), L('piu', '2026-01-20', 'sales_receipt', 0, 4_000_000),
  L('kas', '2026-01-02', 'bank_transfer', 2_000_000, 0), L('bank', '2026-01-02', 'bank_transfer', 0, 2_000_000),
  L('gaji', '2026-01-25', 'cash_out', 1_000_000, 0), L('kas', '2026-01-25', 'cash_out', 0, 1_000_000),
];

describe('Laba Rugi', () => {
  const r = buildIncomeStatement(accs, lines);
  it('pendapatan, HPP, beban, laba', () => {
    expect([r.revenueMinor, r.cogsMinor, r.grossProfitMinor, r.opexMinor, r.netIncomeMinor]).toEqual([4_000_000, 1_500_000, 2_500_000, 1_000_000, 1_500_000]);
    expect(r.revenue[0]).toMatchObject({ code: '4100', amountMinor: 4_000_000 });
  });
  it('rentang tanggal membatasi', () => expect(buildIncomeStatement(accs, lines.filter(l => l.date >= '2026-01-15')).netIncomeMinor).toBe(-1_000_000));
});

describe('Neraca', () => {
  const b = buildBalanceSheet(accs, lines);
  it('seimbang dan laba tahun berjalan masuk ekuitas', () => {
    expect(b.currentEarningsMinor).toBe(1_500_000);
    expect(b.assetsMinor).toBe(11_500_000);
    expect(b.equityMinor).toBe(11_500_000);
    expect(b.balanced).toBe(true);
  });
  it('tetap seimbang setelah jurnal penutupan', () => {
    const close = buildClosingJournal([{ accountId: 'jual', netMinor: -4_000_000 }, { accountId: 'hpp', netMinor: 1_500_000 }, { accountId: 'gaji', netMinor: 1_000_000 }], 'sl', 'tutup');
    const after = [...lines, ...close.map(j => L(j.accountId, '2026-12-31', 'closing', j.debitMinor, j.creditMinor))];
    const b2 = buildBalanceSheet(accs, after);
    expect(b2.currentEarningsMinor).toBe(0);
    expect(b2.equity.find(e => e.code === '3200')?.amountMinor).toBe(1_500_000);
    expect(b2.balanced).toBe(true);
    expect(buildIncomeStatement(accs, after).netIncomeMinor).toBe(1_500_000); // laba rugi tidak terhapus oleh penutupan
  });
});

describe('Jurnal penutupan', () => {
  it('seimbang untuk laba dan rugi; menolak kosong', () => {
    const profit = buildClosingJournal([{ accountId: 'jual', netMinor: -100 }, { accountId: 'gaji', netMinor: 30 }], 'sl', 'm');
    expect([profit.reduce((s, l) => s + l.debitMinor, 0), profit.reduce((s, l) => s + l.creditMinor, 0)]).toEqual([100, 100]);
    expect(profit[profit.length - 1]).toMatchObject({ accountId: 'sl', creditMinor: 70 });
    const loss = buildClosingJournal([{ accountId: 'jual', netMinor: -10 }, { accountId: 'gaji', netMinor: 30 }], 'sl', 'm');
    expect(loss[loss.length - 1]).toMatchObject({ accountId: 'sl', debitMinor: 20 });
    expect(() => buildClosingJournal([{ accountId: 'jual', netMinor: 0 }], 'sl', 'm')).toThrow('Tidak ada saldo');
  });
});

describe('Perubahan Modal', () => {
  it('modal awal + laba + mutasi = modal akhir', () => {
    const e = buildEquityChanges(accs, lines, '2026-01-05');
    expect(e.openingMinor).toBe(10_000_000);
    expect(e.netIncomeMinor).toBe(1_500_000);
    expect(e.movementsMinor).toBe(0);
    expect(e.closingMinor).toBe(11_500_000);
    expect(e.consistent).toBe(true);
    const e2 = buildEquityChanges(accs, lines, '2026-01-01');
    expect([e2.openingMinor, e2.movementsMinor, e2.consistent]).toEqual([0, 10_000_000, true]);
  });
  it('tetap konsisten bila ada penutupan di dalam periode', () => {
    const close = buildClosingJournal([{ accountId: 'jual', netMinor: -4_000_000 }, { accountId: 'hpp', netMinor: 1_500_000 }, { accountId: 'gaji', netMinor: 1_000_000 }], 'sl', 'm')
      .map(j => L(j.accountId, '2026-12-31', 'closing', j.debitMinor, j.creditMinor));
    const e = buildEquityChanges(accs, [...lines, ...close], '2026-01-01');
    expect(e.consistent).toBe(true); expect(e.netIncomeMinor).toBe(1_500_000); expect(e.closingMinor).toBe(11_500_000);
  });
});

describe('Arus Kas', () => {
  const banks = new Set(['kas', 'bank']);
  it('metode langsung per kategori; transfer antar kas/bank bernilai 0; saldo cocok', () => {
    const c = buildCashFlow(banks, lines, '2026-01-05');
    expect(c.openingMinor).toBe(10_000_000);
    const by = Object.fromEntries(c.categories.map(x => [x.key, x.amountMinor]));
    expect(by).toEqual({ sales_receipt: 4_000_000, cash_out: -2_500_000 });
    expect(c.closingMinor).toBe(11_500_000);
    expect(c.consistent).toBe(true);
  });
  it('kategori pembatalan menyatu dengan asalnya', () => {
    expect(cashCategoryOf('cash_in_void')).toBe('cash_in'); expect(cashCategoryOf('xyz')).toBe('other');
  });
});

describe('peta izin menu laporan keuangan & penutupan', () => {
  it('terpetakan ke resource yang ada', () => {
    for (const m of ['Neraca', 'Laba Rugi', 'Arus Kas', 'Perubahan Modal', 'Penutupan Buku']) expect(RESOURCE_BY_KEY.has(MENU_RESOURCE[m])).toBe(true);
  });
});
