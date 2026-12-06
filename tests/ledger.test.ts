import { describe, it, expect } from 'vitest';
import { buildTrialBalance, buildLedger, normalSide, splitNet, LAcc, LLine } from '../convex/ledgerMath';
import { trialBalanceDoc, generalLedgerDoc, journalReportDoc } from '../lib/export/builders';
import { assertWellFormed } from '../lib/export/report-table';
import { buildXlsx } from '../lib/export/xlsx';
import { buildPdf } from '../lib/export/pdf';
import { readZip, pdfText } from './export-helpers';
import { MENU_RESOURCE, RESOURCE_BY_KEY } from '../convex/permissionCatalog';

const accs: LAcc[] = [
  { id: 'kas', code: '1110', name: 'Kas', type: 'asset' }, { id: 'utg', code: '2100', name: 'Utang', type: 'liability' },
  { id: 'mdl', code: '3100', name: 'Modal', type: 'equity' }, { id: 'jual', code: '4100', name: 'Penjualan', type: 'income' }, { id: 'beb', code: '6100', name: 'Beban', type: 'expense' },
  { id: 'nol', code: '9999', name: 'Tanpa transaksi', type: 'asset' },
];
const L = (accountId: string, date: string, d: number, c: number): LLine => ({ accountId, date, debitMinor: d, creditMinor: c });
const lines: LLine[] = [
  L('kas', '2025-12-31', 10_000_000, 0), L('mdl', '2025-12-31', 0, 10_000_000),     // saldo awal sebelum periode
  L('kas', '2026-01-05', 3_000_000, 0), L('jual', '2026-01-05', 0, 3_000_000),
  L('beb', '2026-01-10', 500_000, 0), L('kas', '2026-01-10', 0, 500_000),
  L('kas', '2026-03-01', 1, 0), L('utg', '2026-03-01', 0, 1),                         // di luar rentang akhir
];

describe('Neraca Saldo', () => {
  const t = buildTrialBalance(accs, lines, '2026-01-01', '2026-01-31');
  it('saldo awal, mutasi, saldo akhir per akun; akun kosong dilewati; urut kode', () => {
    expect(t.rows.map(r => r.code)).toEqual(['1110', '3100', '4100', '6100']);
    const kas = t.rows[0];
    expect([kas.openingDebit, kas.openingCredit, kas.periodDebit, kas.periodCredit, kas.closingDebit, kas.closingCredit]).toEqual([10_000_000, 0, 3_000_000, 500_000, 12_500_000, 0]);
    const mdl = t.rows[1]; expect([mdl.openingCredit, mdl.closingCredit, mdl.closingDebit]).toEqual([10_000_000, 10_000_000, 0]);
  });
  it('total seimbang di ketiga kolom dan transaksi setelah tanggal akhir diabaikan', () => {
    expect(t.balanced).toBe(true);
    expect(t.totals.closingDebit).toBe(t.totals.closingCredit);
    expect(t.rows.some(r => r.code === '2100')).toBe(false);
  });
  it('saldo berlawanan sisi normal dipecah ke kolom yang benar; tidak ada −0', () => {
    expect(splitNet(-5)).toEqual({ debitMinor: 0, creditMinor: 5 });
    expect(Object.is(splitNet(0).creditMinor, 0)).toBe(true);
    expect(Object.is(splitNet(5).creditMinor, 0)).toBe(true);
  });
  it('jurnal tak seimbang terdeteksi', () => {
    expect(buildTrialBalance(accs, [L('kas', '2026-01-02', 100, 0)], '2026-01-01', '2026-01-31').balanced).toBe(false);
  });
});

describe('Buku Besar', () => {
  const rows = [
    { date: '2026-01-10', number: 'B', memo: 'bayar', debitMinor: 0, creditMinor: 500_000, sourceType: 'cash_out' },
    { date: '2026-01-05', number: 'A', memo: 'jual', debitMinor: 3_000_000, creditMinor: 0, sourceType: 'invoice' },
  ];
  it('akun debit-normal: saldo berjalan = awal + debit − kredit, diurutkan', () => {
    const g = buildLedger('asset', 10_000_000, rows);
    expect(g.rows.map(r => r.balanceMinor)).toEqual([13_000_000, 12_500_000]);
    expect([g.openingMinor, g.closingMinor, g.totalDebit, g.totalCredit]).toEqual([10_000_000, 12_500_000, 3_000_000, 500_000]);
  });
  it('akun kredit-normal: saldo positif bila kredit lebih besar', () => {
    const g = buildLedger('income', -2_000_000, [{ date: '2026-01-05', number: 'A', memo: '', debitMinor: 0, creditMinor: 1_000_000, sourceType: 'x' }]);
    expect([g.openingMinor, g.closingMinor, g.normal]).toEqual([2_000_000, 3_000_000, 'credit']);
  });
  it('sisi normal menurut tipe', () => { expect(['asset', 'expense'].map(normalSide)).toEqual(['debit', 'debit']); expect(['liability', 'equity', 'income'].map(normalSide)).toEqual(['credit', 'credit', 'credit']); });
});

describe('ekspor Neraca Saldo, Buku Besar, Laporan Jurnal Umum', () => {
  const meta = { company: 'PT Uji', printedAt: '2026-12-06 10:00', printedBy: 'Admin' };
  const nums = (x: Uint8Array) => [...readZip(x)['xl/worksheets/sheet1.xml'].text.matchAll(/<c r="[A-Z]+\d+" s="\d+"><v>(-?[\d.]+)<\/v><\/c>/g)].map(m => Number(m[1]));
  it('Neraca Saldo: bentuk benar, angka numerik di Excel, nol dikosongkan', () => {
    const d = buildTrialBalance(accs, lines, '2026-01-01', '2026-01-31');
    const doc = trialBalanceDoc(d, meta, '2026-01-01', '2026-01-31'); assertWellFormed(doc);
    expect(doc.rows[0].cells).toEqual(['1110 Kas', 10_000_000, null, 3_000_000, 500_000, 12_500_000, null]);
    const n = nums(buildXlsx(doc)); for (const v of [d.totals.closingDebit, d.totals.periodCredit, 12_500_000]) expect(n).toContain(v);
    expect(pdfText(buildPdf(doc)).includes('Seimbang')).toBe(true);
  });
  it('Buku Besar: baris saldo awal, total, dan catatan sisi normal', () => {
    const g = buildLedger('asset', 10_000_000, [{ date: '2026-01-05', number: 'A', memo: 'jual', debitMinor: 3_000_000, creditMinor: 0, sourceType: 'invoice' }]);
    const doc = generalLedgerDoc({ ...g, account: { code: '1110', name: 'Kas', type: 'asset' } }, meta, '2026-01-01', '2026-01-31'); assertWellFormed(doc);
    expect(doc.subtitle?.[0]).toBe('1110 Kas'); expect(doc.rows[0].cells[5]).toBe(10_000_000); expect(doc.rows[doc.rows.length - 1].cells[5]).toBe(13_000_000);
    expect(doc.notes?.[0]).toContain('Debit');
  });
  it('Laporan Jurnal Umum: tanggal/nomor hanya pada baris pertama, total seimbang, catatan terpotong', () => {
    const d = { totalEntries: 3, truncated: true, entries: [{ date: '2026-01-05', number: 'JU-0001', memo: 'x', lines: [
      { code: '1110', name: 'Kas', memo: '', debitMinor: 100, creditMinor: 0 }, { code: '4100', name: 'Penjualan', memo: '', debitMinor: 0, creditMinor: 100 }] }] };
    const doc = journalReportDoc(d, meta, '2026-01-01', '2026-01-31'); assertWellFormed(doc);
    expect(doc.rows[0].cells.slice(0, 2)).toEqual(['2026-01-05', 'JU-0001']); expect(doc.rows[1].cells.slice(0, 2)).toEqual(['', '']);
    const last = doc.rows[doc.rows.length - 1]; expect([last.cells[4], last.cells[5]]).toEqual([100, 100]);
    expect(doc.notes?.[0]).toContain('1 dari 3');
  });
});

describe('peta izin menu buku besar', () => {
  it('terpetakan ke resource yang ada', () => {
    for (const m of ['Neraca Saldo', 'Buku Besar', 'Laporan Jurnal Umum', 'Jurnal Umum', 'Pembalikan Jurnal']) expect(RESOURCE_BY_KEY.has(MENU_RESOURCE[m])).toBe(true);
  });
});
