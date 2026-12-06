// @vitest-environment edge-runtime
import { describe, it, expect, beforeAll } from 'vitest';
import { api } from '../../convex/_generated/api';
import { newBackend, asAdmin } from './setup';

const D = (s: string) => s;
let c: any, t: any;
const ids: Record<string, any> = {};

beforeAll(async () => {
  t = newBackend(); const a = await asAdmin(t); c = a.client;
  await c.mutation(api.accounts.seedIndonesiaDefault, {});
  await c.mutation(api.taxCodes.seedPPN, {}); await c.mutation(api.taxCodes.seedPPNMasukan, {});
  const accounts = await c.query(api.accounts.list, {});
  for (const x of accounts) ids['acc' + x.code] = x._id;
  const taxes = await c.query(api.taxCodes.list, {});
  for (const x of taxes) ids['tax' + x.code] = x._id;
  await c.mutation(api.lookups.seedDefaultUnits, {});
  ids.wh = await c.mutation(api.warehouses.create, { name: 'Gudang Utama' });
  ids.cust = await c.mutation(api.contacts.create, { type: 'customer', name: 'PT Pelanggan', paymentTermDays: 30 });
  ids.supp = await c.mutation(api.contacts.create, { type: 'supplier', name: 'PT Pemasok', paymentTermDays: 30 });
  ids.item = await c.mutation(api.items.create, { name: 'Barang A', itemType: 'inventory', unit: 'Pcs', salesPriceMinor: 150000, purchasePriceMinor: 100000 });
  ids.kas = await c.mutation(api.bankAccounts.create, { accountId: ids.acc1110, kind: 'cash', name: 'Kas Kecil' });
  ids.bank = await c.mutation(api.bankAccounts.create, { accountId: ids.acc1120, kind: 'bank', name: 'Bank BCA', bankName: 'BCA' });
});

const tb = async () => c.query(api.reports.trialBalance, { startDate: '2026-01-01', endDate: '2026-12-31' });

describe('alur akuntansi end-to-end', () => {
  it('pembelian: faktur diposting menambah stok dan jurnal seimbang', async () => {
    const inv = await c.mutation(api.purchases.create, { type: 'purchase_invoice', contactId: ids.supp, warehouseId: ids.wh, date: D('2026-12-01'),
      lines: [{ itemId: ids.item, description: 'Barang A', quantityMilli: 10000, unitPriceMinor: 100000, discountMinor: 0, taxCodeId: ids.taxPPNM11 }] });
    ids.pinv1 = inv.id;
    await c.mutation(api.purchases.post, { id: inv.id });
    const doc = await c.query(api.purchases.get, { id: inv.id });
    expect(doc.status).toBe('posted'); expect(doc.totalMinor).toBe(1110000);
    const j = await t.run(async (ctx: any) => { const e = (await ctx.db.query('journalEntries').collect()).find((x: any) => x.number.startsWith('JV-FBL')); const l = await ctx.db.query('journalLines').collect(); return l.filter((x: any) => x.journalEntryId === e._id); });
    expect(j.reduce((s: number, l: any) => s + l.debitMinor, 0)).toBe(j.reduce((s: number, l: any) => s + l.creditMinor, 0));
  });
  it('rata-rata bergerak: pembelian kedua 10 @200.000 → 20 unit bernilai 3.000.000', async () => {
    const inv = await c.mutation(api.purchases.create, { type: 'purchase_invoice', contactId: ids.supp, warehouseId: ids.wh, date: D('2026-12-02'),
      lines: [{ itemId: ids.item, description: 'Barang A', quantityMilli: 10000, unitPriceMinor: 200000, discountMinor: 0 }] });
    ids.pinv2 = inv.id; await c.mutation(api.purchases.post, { id: inv.id });
    const bal = await t.run(async (ctx: any) => ctx.db.query('stockBalances').collect());
    expect(bal.length).toBe(1); expect(bal[0].quantityMilli).toBe(20000); expect(bal[0].valueMinor).toBe(3000000);
  });
  it('penjualan: HPP memakai rata-rata (4 unit = 600.000), stok tak cukup ditolak', async () => {
    const inv = await c.mutation(api.sales.create, { type: 'invoice', contactId: ids.cust, warehouseId: ids.wh, date: D('2026-12-03'),
      lines: [{ itemId: ids.item, description: 'Barang A', quantityMilli: 4000, unitPriceMinor: 150000, discountMinor: 0, taxCodeId: ids.taxPPN11 }] });
    ids.sinv = inv.id; await c.mutation(api.sales.post, { id: inv.id });
    const doc = await c.query(api.sales.get, { id: inv.id });
    expect(doc.totalMinor).toBe(666000);                       // 600.000 + PPN 66.000
    const bal = await t.run(async (ctx: any) => ctx.db.query('stockBalances').collect());
    expect(bal[0].quantityMilli).toBe(16000); expect(bal[0].valueMinor).toBe(2400000);
    const big = await c.mutation(api.sales.create, { type: 'invoice', contactId: ids.cust, warehouseId: ids.wh, date: D('2026-12-03'),
      lines: [{ itemId: ids.item, description: 'Barang A', quantityMilli: 17000, unitPriceMinor: 150000, discountMinor: 0 }] });
    await expect(c.mutation(api.sales.post, { id: big.id })).rejects.toThrow();
  });
  it('pelunasan sebagian & penuh; kelebihan alokasi ditolak', async () => {
    await expect(c.mutation(api.settlements.create, { type: 'sales_receipt', contactId: ids.cust, accountId: ids.acc1120, date: D('2026-12-04'),
      allocations: [{ invoiceId: ids.sinv, amountMinor: 700000 }] })).rejects.toThrow();
    await c.mutation(api.settlements.create, { type: 'sales_receipt', contactId: ids.cust, accountId: ids.acc1120, date: D('2026-12-04'), allocations: [{ invoiceId: ids.sinv, amountMinor: 300000 }] });
    expect((await c.query(api.sales.get, { id: ids.sinv })).paidMinor).toBe(300000);
    await expect(c.mutation(api.sales.voidInvoice, { id: ids.sinv, reason: 'uji' })).rejects.toThrow();
    await c.mutation(api.settlements.create, { type: 'sales_receipt', contactId: ids.cust, accountId: ids.acc1120, date: D('2026-12-05'), allocations: [{ invoiceId: ids.sinv, amountMinor: 366000 }] });
    expect((await c.query(api.sales.get, { id: ids.sinv })).paidMinor).toBe(666000);
    await c.mutation(api.settlements.create, { type: 'purchase_payment', contactId: ids.supp, accountId: ids.acc1120, date: D('2026-12-05'), allocations: [{ invoiceId: ids.pinv1, amountMinor: 1110000 }] });
  });
  it('kas & bank: penerimaan, pembayaran, transfer', async () => {
    await c.mutation(api.cash.create, { type: 'cash_in', date: D('2026-12-06'), accountId: ids.acc1120, lines: [{ accountId: ids.acc4900, amountMinor: 700000 }, { accountId: ids.acc6900, amountMinor: 300000 }] });
    await c.mutation(api.cash.create, { type: 'cash_out', date: D('2026-12-06'), accountId: ids.acc1120, lines: [{ accountId: ids.acc6900, amountMinor: 250000 }] });
    await c.mutation(api.cash.create, { type: 'bank_transfer', date: D('2026-12-06'), accountId: ids.acc1120, toAccountId: ids.acc1110, amountMinor: 500000 });
    await expect(c.mutation(api.cash.create, { type: 'bank_transfer', date: D('2026-12-06'), accountId: ids.acc1120, toAccountId: ids.acc1120, amountMinor: 1 })).rejects.toThrow();
  });
  it('neraca saldo seimbang dan neraca keuangan seimbang', async () => {
    const r: any = await tb();
    const rows = r;
    const d = rows.reduce((s: number, x: any) => s + (x.debit ?? 0), 0), k = rows.reduce((s: number, x: any) => s + (x.credit ?? 0), 0);
    expect(d).toBe(k); expect(d).toBeGreaterThan(0);
    const bs = await c.query(api.financialReports.balanceSheet, { asOf: D('2026-12-31') });
    expect(bs.balanced).toBe(true);
  });
  it('arus kas: saldo akhir = saldo awal + kenaikan, dan sama dengan kas/bank di buku besar', async () => {
    const cf: any = await c.query(api.financialReports.cashFlow, { startDate: D('2026-12-01'), endDate: D('2026-12-31') });
    expect(cf.openingMinor + cf.netChangeMinor).toBe(cf.closingMinor);
    const r: any = await tb(); const rows = r;
    const cash = rows.filter((x: any) => ['1110', '1120'].includes(x.code)).reduce((s: number, x: any) => s + (x.debit ?? 0) - (x.credit ?? 0), 0);
    expect(cf.closingMinor).toBe(cash);
  });
  it('tutup buku: laba rugi tetap, neraca seimbang, tutup ulang & batal', async () => {
    const before = await c.query(api.financialReports.incomeStatement, { startDate: D('2026-01-01'), endDate: D('2026-12-31') });
    await c.mutation(api.closing.close, { startDate: D('2026-01-01'), endDate: D('2026-12-31') });
    const after = await c.query(api.financialReports.incomeStatement, { startDate: D('2026-01-01'), endDate: D('2026-12-31') });
    expect(after.netIncomeMinor).toBe(before.netIncomeMinor);
    expect((await c.query(api.financialReports.balanceSheet, { asOf: D('2026-12-31') })).balanced).toBe(true);
    await expect(c.mutation(api.closing.close, { startDate: D('2026-01-01'), endDate: D('2026-12-31') })).rejects.toThrow();
  });
});
