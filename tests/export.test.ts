import { describe, it, expect } from 'vitest';
import { ReportDoc, displayCell, safeFileName, assertWellFormed, numericValue } from '../lib/export/report-table';
import { buildXlsx, colLetter, sheetName } from '../lib/export/xlsx';
import { buildPdf, toWinAnsi, textWidth } from '../lib/export/pdf';
import { incomeStatementDoc, balanceSheetDoc, equityChangesDoc, cashFlowDoc, bankStatementDoc, cashMovementsDoc, agingDoc, stockValueDoc, minimumStockDoc, stockCardDoc, STOCK_SOURCE_LABEL } from '../lib/export/builders';
import { readZip, pdfText, pdfPages } from './export-helpers';

const meta = { company: 'PT Uji', printedAt: '2026-12-06 10:00', printedBy: 'Admin' };
const when = new Date(2026, 11, 6, 10, 0, 0);
const doc = (over: Partial<ReportDoc> = {}): ReportDoc => ({
  company: 'PT Uji', title: 'Laba Rugi', subtitle: ['Periode 2026-01-01 s/d 2026-12-06'], printedAt: meta.printedAt, printedBy: 'Admin',
  columns: [{ header: 'Keterangan' }, { header: 'Jumlah (Rp)', kind: 'money' }, { header: 'Stok', kind: 'qty' }],
  rows: [{ cells: ['Pendapatan', null, null], style: 'section' }, { cells: ['4100 Penjualan', 1250000, 2500], indent: 1 }, { cells: ['Total', 1250000, null], style: 'total' }], ...over,
});

describe('model laporan', () => {
  it('format tampilan: ribuan titik, negatif, jumlah milli dengan koma', () => {
    const m = { header: 'x', kind: 'money' as const }, q = { header: 'x', kind: 'qty' as const };
    expect(displayCell(m, 1250000)).toBe('1.250.000'); expect(displayCell(m, -5000)).toBe('-5.000'); expect(displayCell(m, 0)).toBe('0'); expect(displayCell(m, null)).toBe('');
    expect(displayCell(q, 2500)).toBe('2,5'); expect(displayCell(q, 12345678)).toBe('12.345,678'); expect(displayCell(q, -1500)).toBe('-1,5'); expect(displayCell(q, 3000)).toBe('3');
    expect(numericValue(q, 2500)).toBe(2.5); expect(numericValue(m, 2500)).toBe(2500);
  });
  it('nama berkas aman dan bentuk dokumen divalidasi', () => {
    expect(safeFileName('Laba Rugi', '2026-01-01', undefined)).toBe('laba-rugi_2026-01-01');
    expect(safeFileName('../../etc/passwd')).toBe('..-..-etc-passwd'); expect(/[\/\\]/.test(safeFileName('a/b\\c'))).toBe(false);
    expect(safeFileName('###')).toBe('laporan');
    expect(() => assertWellFormed(doc({ rows: [{ cells: ['a'] }] }))).toThrow('seharusnya 3');
    expect(() => assertWellFormed(doc({ rows: [{ cells: ['a', NaN, null] }] }))).toThrow('tidak valid');
  });
});

describe('xlsx', () => {
  const files = readZip(buildXlsx(doc(), when));
  it('paket OOXML lengkap dengan CRC benar', () => {
    for (const n of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']) { expect(!!files[n]).toBe(true); expect(files[n].crcOk).toBe(true); }
  });
  it('angka disimpan sebagai angka (jumlah milli → satuan), bukan teks', () => {
    const s = files['xl/worksheets/sheet1.xml'].text;
    expect(s.includes('<v>1250000</v>')).toBe(true); expect(s.includes('<v>2.5</v>')).toBe(true);
    expect(s.includes('t="inlineStr"><is><t xml:space="preserve">1250000')).toBe(false);
  });
  it('teks tidak pernah jadi rumus; karakter XML di-escape; karakter kontrol dibuang', () => {
    const f = readZip(buildXlsx(doc({ company: 'A & B <"C">', rows: [{ cells: ['=HYPERLINK("http://x")', 1, null] }, { cells: ['+cmd|x\u0001', 2, null] }] }), when));
    const s = f['xl/worksheets/sheet1.xml'].text;
    expect(s.includes('A &amp; B &lt;&quot;C&quot;&gt;')).toBe(true);
    expect(s.includes('t="inlineStr"><is><t xml:space="preserve">=HYPERLINK(')).toBe(true);
    expect(s.includes('<f>')).toBe(false); expect(s.includes('\u0001')).toBe(false);
  });
  it('panel beku di bawah header, gaya total tebal, lebar kolom', () => {
    const s = files['xl/worksheets/sheet1.xml'].text;
    expect(s.includes('state="frozen"')).toBe(true); expect(s.includes('<cols>')).toBe(true);
    expect(files['xl/styles.xml'].text.includes('numFmtId="164" formatCode="#,##0.###"')).toBe(true);
  });
  it('helper kolom dan nama sheet', () => {
    expect([0, 25, 26, 27, 701, 702].map(colLetter)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
    expect(/[\[\]:*?\/\\]/.test(sheetName('Laba/Rugi: [2026]*?'))).toBe(false); expect(sheetName('///')).toBe('Laporan');
    expect(sheetName('x'.repeat(50)).length).toBe(31);
  });
  it('menolak laporan berbentuk salah', () => { expect(() => buildXlsx(doc({ rows: [{ cells: ['a'] }] }))).toThrow(); });
});

describe('pdf', () => {
  it('WinAnsi: ASCII, Latin-1, tanda baca khusus; selain itu "?"', () => {
    expect(toWinAnsi('Rp 1.000 — é ’')).toBe('Rp 1.000 \x97 é \x92'); expect(toWinAnsi('✓ 日本')).toBe('? ??'); expect(toWinAnsi('a\tb\nc')).toBe('a b c');
  });
  it('metrik: digit sama lebar (angka rata), tebal ≥ reguler', () => {
    for (const d of '0123456789') expect(textWidth(d, false, 10)).toBe(5.56);
    expect(textWidth('Total', true, 10) >= textWidth('Total', false, 10)).toBe(true);
  });
  it('struktur PDF valid: header, xref menunjuk objek yang benar, trailer', () => {
    const t = pdfText(buildPdf(doc(), when));
    expect(t.startsWith('%PDF-1.4')).toBe(true); expect(t.trimEnd().endsWith('%%EOF')).toBe(true);
    const x = Number(/startxref\n(\d+)/.exec(t)![1]); expect(t.slice(x, x + 4)).toBe('xref');
    const size = Number(/xref\n0 (\d+)/.exec(t.slice(x))![1]);
    const offs = [...t.slice(x).matchAll(/(\d{10}) 00000 n /g)].map(m => Number(m[1]));
    expect(offs.length).toBe(size - 1);
    offs.forEach((o, i) => expect(t.slice(o, o + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
    const len = [...t.matchAll(/\/Length (\d+) >>\nstream\n/g)];
    for (const m of len) { const start = m.index! + m[0].length; expect(t.slice(start + Number(m[1]), start + Number(m[1]) + 9)).toBe('endstream'); }
  });
  it('memuat teks dan angka berformat, nomor halaman, nama pencetak', () => {
    const t = pdfText(buildPdf(doc(), when));
    for (const s of ['(PT Uji)', '(Laba Rugi)', '(1.250.000)', '(2,5)', '(Halaman 1 dari 1)', 'oleh Admin)']) expect(t.includes(s)).toBe(true);
  });
  it('paginasi: banyak baris → banyak halaman, header tabel diulang, "dari N" benar', () => {
    const rows = Array.from({ length: 300 }, (_, i) => ({ cells: [`Baris ${i}`, i, null] }));
    const t = pdfText(buildPdf(doc({ rows }), when)); const n = pdfPages(t);
    expect(n).toBeGreaterThan(3);
    expect(t.includes(`(Halaman ${n} dari ${n})`)).toBe(true); expect(t.includes('(Halaman 1 dari ' + n + ')')).toBe(true);
    expect((t.match(/\(Jumlah \\\(Rp\\\)\)/g) ?? []).length).toBe(n);
    expect(t.includes('(Baris 0)')).toBe(true); expect(t.includes('(Baris 299)')).toBe(true);
  });
  it('teks panjang dibungkus (tidak melebar), karakter ( ) \\ di-escape', () => {
    const long = 'kata '.repeat(120).trim();
    const t = pdfText(buildPdf(doc({ rows: [{ cells: [long + ' (a\\b)', 1, null] }] }), when));
    expect(t.includes('\\(a\\\\b\\)')).toBe(true);
    expect((t.match(/kata kata/g) ?? []).length).toBeGreaterThan(1);
  });
  it('banyak kolom → lanskap; sedikit kolom → potret', () => {
    const wide = doc({ columns: Array.from({ length: 8 }, (_, i) => ({ header: 'K' + i, kind: 'money' as const })), rows: [{ cells: Array(8).fill(1) }] });
    expect(pdfText(buildPdf(wide, when)).includes('/MediaBox [0 0 841.89 595.28]')).toBe(true);
    const narrow = doc({ columns: [{ header: 'A' }, { header: 'B', kind: 'money' }], rows: [{ cells: ['x', 1] }] });
    expect(pdfText(buildPdf(narrow, when)).includes('/MediaBox [0 0 595.28 841.89]')).toBe(true);
  });
  it('laporan kosong tetap menghasilkan PDF/Excel sah', () => {
    expect(pdfPages(pdfText(buildPdf(doc({ rows: [] }), when)))).toBe(1);
    expect(readZip(buildXlsx(doc({ rows: [] }), when))['xl/worksheets/sheet1.xml'].crcOk).toBe(true);
  });
});

describe('pembangun laporan', () => {
  const acc = (code: string, name: string, amountMinor: number) => ({ id: code, code, name, amountMinor });
  const sumCol = (d: ReportDoc, col: number, style: string) => d.rows.filter(r => r.style === style).map(r => r.cells[col]);
  it('Laba Rugi: bagian, akun, total dan label laba/rugi sesuai tanda', () => {
    const d = { revenue: [acc('4100', 'Penjualan', 1000)], cogs: [], opex: [acc('6100', 'Gaji', 400)], revenueMinor: 1000, cogsMinor: 0, grossProfitMinor: 1000, opexMinor: 400, netIncomeMinor: 600 };
    const r = incomeStatementDoc(d, meta, '2026-01-01', '2026-12-06');
    expect(r.rows.map(x => x.cells[0])).toContain('4100 Penjualan'); expect(r.rows.map(x => x.cells[0])).toContain('Laba Bersih');
    expect(r.rows.find(x => x.cells[0] === 'Laba Bersih')!.cells[1]).toBe(600); expect(() => assertWellFormed(r)).not.toThrow();
    expect(incomeStatementDoc({ ...d, netIncomeMinor: -5 }, meta, 'a', 'b').rows.at(-1)!.cells[0]).toBe('Rugi Bersih');
  });
  it('Neraca: catatan seimbang / tidak seimbang menyebut selisih', () => {
    const d = { assets: [acc('1100', 'Kas', 500)], liabilities: [], equity: [acc('3100', 'Modal', 500)], currentEarningsMinor: 0, assetsMinor: 500, liabilitiesMinor: 0, equityMinor: 500, liabilitiesAndEquityMinor: 500, balanced: true };
    expect(balanceSheetDoc(d, meta, '2026-12-06').notes![0]).toContain('Seimbang');
    expect(balanceSheetDoc({ ...d, balanced: false, liabilitiesAndEquityMinor: 400 }, meta, 'x').notes![0]).toContain('100');
  });
  it('Perubahan Modal & Arus Kas: baris dan penanda tidak konsisten', () => {
    const e = equityChangesDoc({ openingMinor: 1, netIncomeMinor: -2, movements: [acc('3200', 'Prive', -3)], closingMinor: -4, consistent: false }, meta, 'a', 'b');
    expect(e.rows.map(x => x.cells[0])).toContain('Rugi bersih periode'); expect(e.notes).toBeTruthy();
    const c = cashFlowDoc({ openingMinor: 10, categories: [{ key: 'sales_advance', label: 'Uang muka dari pelanggan', amountMinor: 5 }], netChangeMinor: 5, closingMinor: 15, consistent: true }, meta, 'a', 'b');
    expect(c.rows.map(x => x.cells[0])).toContain('Uang muka dari pelanggan'); expect(c.notes).toBeUndefined();
  });
  it('Mutasi Rekening & Pergerakan Kas: kolom Rekon, total', () => {
    const b = bankStatementDoc({ openingMinor: 100, rows: [{ date: '2026-12-01', number: 'JV-1', memo: 'x', debitMinor: 50, creditMinor: 0, balanceMinor: 150, cleared: true }], totalIn: 50, totalOut: 0, closingMinor: 150 }, meta, '1120 — Bank', 'a', 'b');
    expect(b.rows[1].cells).toEqual(['2026-12-01', 'JV-1', 'x', 50, null, 150, 'Ya']); expect(b.rows.at(-1)!.cells[5]).toBe(150);
    const m = cashMovementsDoc([{ code: '1120', name: 'Bank', kind: 'bank', isActive: false, openingMinor: 1, inMinor: 2, outMinor: 3, closingMinor: 4 }], meta, 'a', 'b');
    expect(m.rows[0].cells[0]).toContain('(nonaktif)'); expect(m.rows.at(-1)!.cells.slice(2)).toEqual([1, 2, 3, 4]);
    expect(cashMovementsDoc([], meta, 'a', 'b').rows).toHaveLength(0);
  });
  it('Umur: ringkasan menjumlah kelompok, rincian memuat sisa dan umur; total = sisa semua faktur', () => {
    const rows: any[] = [
      { invoiceId: 'a', number: 'FKT-1', contactId: 'c1', contactName: 'PT A', date: '2026-10-01', dueDate: '2026-11-01', totalMinor: 100, paidMinor: 20, outstandingMinor: 80, daysOverdue: 35, bucket: 'd60' },
      { invoiceId: 'b', number: 'FKT-2', contactId: 'c1', contactName: 'PT A', date: '2026-12-01', dueDate: '2027-01-01', totalMinor: 50, paidMinor: 0, outstandingMinor: 50, daysOverdue: -26, bucket: 'current' },
    ];
    const s = agingDoc(rows, meta, 'ar', false, '2026-12-06');
    expect(s.title).toBe('Umur Piutang'); expect(s.rows.at(-1)!.cells).toEqual(['Total', 50, 0, 80, 0, 0, 130]);
    const d = agingDoc(rows, meta, 'ap', true, '2026-12-06');
    expect(d.title).toBe('Rincian Hutang'); expect(d.columns[0].header).toBe('Pemasok'); expect(d.rows[0].cells[7]).toBe('35 hari lewat'); expect(d.rows[1].cells[7]).toBe('Belum jatuh tempo'); expect(d.rows.at(-1)!.cells[6]).toBe(130);
    for (const x of [s, d]) expect(() => assertWellFormed(x)).not.toThrow();
  });
  it('Persediaan: nilai, stok minimum, kartu stok dengan label sumber (termasuk retur) dan catatan terpotong', () => {
    const v = stockValueDoc([{ sku: 'B1', name: 'Barang', warehouse: 'Utama', quantityMilli: 2500, unit: 'pcs', avgCostMinor: 100, valueMinor: 250 }], meta);
    expect(v.rows.at(-1)!.cells[6]).toBe(250);
    expect(minimumStockDoc([{ sku: 'B1', name: 'Barang', quantityMilli: 1000, minStockMilli: 5000, unit: 'pcs' }], meta).rows[0].cells).toEqual(['B1', 'Barang', 1000, 5000, 'pcs']);
    const c = stockCardDoc({ truncated: true, rows: [{ date: '2026-12-01', sourceType: 'sales_return', number: 'RJ-1', warehouse: 'Utama', quantityMilli: 1000, valueMinor: 100, balanceQtyMilli: 1000, balanceValueMinor: 100 }] }, meta, 'B1 — Barang', 'Semua gudang');
    expect(c.rows[0].cells[1]).toBe('Retur Penjualan'); expect(c.notes![0]).toContain('2.000');
    expect(Object.keys(STOCK_SOURCE_LABEL)).toContain('purchase_return_void');
  });
  it('semua dokumen dari pembangun menghasilkan berkas Excel dan PDF sah', () => {
    const docs = [stockValueDoc([], meta), minimumStockDoc([], meta), cashMovementsDoc([], meta, 'a', 'b'), agingDoc([], meta, 'ar', false, 'x'), agingDoc([], meta, 'ap', true, 'x')];
    for (const d of docs) { expect(readZip(buildXlsx(d, when))['xl/worksheets/sheet1.xml'].crcOk).toBe(true); expect(pdfText(buildPdf(d, when)).startsWith('%PDF')).toBe(true); }
  });
});
