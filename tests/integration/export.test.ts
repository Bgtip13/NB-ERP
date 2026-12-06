// @vitest-environment edge-runtime
import { describe, it, expect } from 'vitest';
import { api } from '../../convex/_generated/api';
import { fixture } from './setup';
import { buildXlsx } from '../../lib/export/xlsx';
import { buildPdf } from '../../lib/export/pdf';
import { assertWellFormed } from '../../lib/export/report-table';
import { incomeStatementDoc, balanceSheetDoc, cashFlowDoc, agingDoc, stockValueDoc, stockCardDoc } from '../../lib/export/builders';
import { readZip, pdfText } from '../export-helpers';

const meta = { company: 'PT Uji', printedAt: '2026-12-31 10:00', printedBy: 'Admin' };
const nf = (n: number) => n.toLocaleString('id-ID');
/** Semua nilai numerik pada lembar Excel (urutan baris). */
const numbers = (xlsx: Uint8Array) => [...readZip(xlsx)['xl/worksheets/sheet1.xml'].text.matchAll(/<c r="[A-Z]+\d+" s="\d+"><v>(-?[\d.]+)<\/v><\/c>/g)].map(m => Number(m[1]));

describe('Ekspor dari data server nyata', () => {
  it('Laba Rugi, Neraca, Arus Kas: angka berkas = angka server; Excel & PDF memuatnya', async () => {
    const f = await fixture();
    await f.buy('2026-12-01', 10, 100000);
    const inv = await f.sell('2026-12-02', 2);                                    // pendapatan Rp 300.000 (belum termasuk pajak bila ada)
    const a = await f.c.mutation(api.advances.create, { side: 'sales', contactId: f.ids.cust, accountId: f.ids.acc1120, date: '2026-12-10', amountMinor: 500000 });
    await f.c.mutation(api.advances.useAdvance, { advanceId: a.id, date: '2026-12-11', allocations: [{ invoiceId: inv, amountMinor: 100000 }] });

    const is = await f.c.query(api.financialReports.incomeStatement, { startDate: '2026-01-01', endDate: '2026-12-31' });
    const isDoc = incomeStatementDoc(is, meta, '2026-01-01', '2026-12-31'); assertWellFormed(isDoc);
    const x1 = numbers(buildXlsx(isDoc)); const p1 = pdfText(buildPdf(isDoc));
    for (const v of [is.revenueMinor, is.cogsMinor, is.grossProfitMinor, is.opexMinor, is.netIncomeMinor]) { expect(x1).toContain(v); expect(p1.includes(`(${nf(v)})`)).toBe(true); }

    const bs = await f.c.query(api.financialReports.balanceSheet, { asOf: '2026-12-31' });
    const bsDoc = balanceSheetDoc(bs, meta, '2026-12-31'); assertWellFormed(bsDoc);
    const x2 = numbers(buildXlsx(bsDoc));
    for (const v of [bs.assetsMinor, bs.liabilitiesMinor, bs.equityMinor, bs.liabilitiesAndEquityMinor]) expect(x2).toContain(v);
    expect(bs.assetsMinor).toBe(bs.liabilitiesAndEquityMinor);                    // neraca seimbang → angka di berkas pun seimbang
    expect(pdfText(buildPdf(bsDoc)).includes('Seimbang')).toBe(true);

    const cf = await f.c.query(api.financialReports.cashFlow, { startDate: '2026-12-01', endDate: '2026-12-31' });
    const cfDoc = cashFlowDoc(cf, meta, '2026-12-01', '2026-12-31'); assertWellFormed(cfDoc);
    const x3 = numbers(buildXlsx(cfDoc));
    for (const c of cf.categories) expect(x3).toContain(c.amountMinor);
    expect(cfDoc.rows.some(r => r.cells[0] === 'Uang muka dari pelanggan' && r.cells[1] === 500000)).toBe(true);
    expect(pdfText(buildPdf(cfDoc)).includes('(Uang muka dari pelanggan)')).toBe(true);
  });

  it('Umur Piutang (ringkas & rinci) dan laporan Persediaan: total berkas = total server', async () => {
    const f = await fixture();
    await f.buy('2026-12-01', 10, 100000);
    await f.sell('2026-12-02', 2); await f.sell('2026-12-03', 1);
    const rows = await f.c.query(api.aging.receivables, { asOf: '2026-12-31' });
    const sumServer = rows.reduce((s: number, r: any) => s + r.outstandingMinor, 0);
    expect(sumServer).toBeGreaterThan(0);
    for (const detail of [false, true]) {
      const d = agingDoc(rows, meta, 'ar', detail, '2026-12-31'); assertWellFormed(d);
      expect(numbers(buildXlsx(d))).toContain(sumServer); expect(pdfText(buildPdf(d)).includes(`(${nf(sumServer)})`)).toBe(true);
    }
    const sv = await f.c.query(api.inventory.stockOnHand, {});
    const svDoc = stockValueDoc(sv, meta); assertWellFormed(svDoc);
    const totalValue = sv.reduce((s: number, r: any) => s + r.valueMinor, 0);
    expect(totalValue).toBeGreaterThan(0); expect(numbers(buildXlsx(svDoc))).toContain(totalValue);
    const item = sv[0];
    const card = await f.c.query(api.inventory.stockCard, { itemId: item.itemId });
    const cDoc = stockCardDoc(card, meta, `${item.sku} — ${item.name}`, 'Semua gudang'); assertWellFormed(cDoc);
    expect(cDoc.rows.length).toBe(card.rows.length);
    expect(cDoc.rows.at(-1)!.cells[6]).toBe(item.quantityMilli);                  // saldo jumlah akhir kartu stok = stok di Nilai Persediaan
    expect(cDoc.rows.at(-1)!.cells[7]).toBe(item.valueMinor);
    expect(readZip(buildXlsx(cDoc))['xl/worksheets/sheet1.xml'].crcOk).toBe(true);
  });
});
