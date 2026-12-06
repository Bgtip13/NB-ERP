// @vitest-environment edge-runtime
import { describe, it, expect } from 'vitest';
import { api } from '../../convex/_generated/api';
import { fixture, asOperator } from './setup';

type F = Awaited<ReturnType<typeof fixture>>;
const D = '2026-12-10';
const acct = (f: F, code: string) => f.t.run(async (ctx: any) => {
  const ls = (await ctx.db.query('journalLines').collect()).filter((l: any) => l.accountId === f.ids['acc' + code]);
  return ls.reduce((s: number, l: any) => s + l.debitMinor - l.creditMinor, 0);
});
const balanced = async (f: F) => { const t = await f.trial(); expect(t.debit).toBe(t.credit); };
const lineIds = async (f: F, type: 'sales_return' | 'purchase_return', invoiceId: any) =>
  (await f.c.query(api.returns.returnableLines, { type, invoiceId })).map((l: any) => l.lineId);
const retSales = async (f: F, invoiceId: any, qty: number, extra: any = {}) => {
  const [lineId] = await lineIds(f, 'sales_return', invoiceId);
  return f.c.mutation(api.returns.create, { type: 'sales_return', invoiceId, date: D, lines: [{ lineId, quantityMilli: qty * 1000 }], ...extra });
};
const retBuy = async (f: F, invoiceId: any, qty: number, extra: any = {}) => {
  const [lineId] = await lineIds(f, 'purchase_return', invoiceId);
  return f.c.mutation(api.returns.create, { type: 'purchase_return', invoiceId, date: D, lines: [{ lineId, quantityMilli: qty * 1000 }], ...extra });
};

describe('Retur Penjualan', () => {
  it('sebagian: mengurangi piutang, stok kembali pada biaya asal, jurnal seimbang', async () => {
    const f = await fixture();
    await f.buy('2026-12-01', 10, 100000);
    const inv = await f.sell('2026-12-02', 4);                        // 600.000, HPP 400.000
    expect((await f.stock()).quantityMilli).toBe(6000);
    const r = await retSales(f, inv, 1);
    expect(r.appliedMinor).toBe(150000); expect(r.refundMinor).toBe(0);
    const doc = await f.c.query(api.sales.get, { id: inv });
    expect(doc.paidMinor).toBe(150000);                               // sisa tagihan 450.000
    const s = await f.stock(); expect(s.quantityMilli).toBe(7000); expect(s.valueMinor).toBe(700000);
    expect(await acct(f, '1200')).toBe(450000);                        // piutang
    expect(await acct(f, '5100')).toBe(300000);                        // HPP turun 100.000
    expect(await acct(f, '1300')).toBe(700000);                        // persediaan naik kembali
    await balanced(f);
  });

  it('faktur sudah lunas: wajib akun kas/bank, uang dikembalikan, tagihan tidak berubah', async () => {
    const f = await fixture();
    await f.buy('2026-12-01', 10, 100000);
    const inv = await f.sell('2026-12-02', 2);                        // 300.000
    await f.c.mutation(api.settlements.create, { type: 'sales_receipt', contactId: f.ids.cust, accountId: f.ids.acc1120, date: '2026-12-03', allocations: [{ invoiceId: inv, amountMinor: 300000 }] });
    await expect(retSales(f, inv, 1)).rejects.toThrow(/kas\/bank/);
    const r = await retSales(f, inv, 1, { accountId: f.ids.acc1120 });
    expect(r.appliedMinor).toBe(0); expect(r.refundMinor).toBe(150000);
    expect((await f.c.query(api.sales.get, { id: inv })).paidMinor).toBe(300000);
    expect(await acct(f, '1120')).toBe(150000);                        // 300.000 diterima − 150.000 dikembalikan
    expect(await acct(f, '1200')).toBe(0);
    await balanced(f);
  });

  it('retur bertahap: tidak boleh melebihi sisa; total biaya kembali persis (tanpa selisih bulat)', async () => {
    const f = await fixture();
    await f.buy('2026-12-01', 7, 100000); await f.buy('2026-12-01', 3, 100001);   // 10 unit, nilai 1.000.003
    const inv = await f.sell('2026-12-02', 3);                        // HPP = round(1.000.003×3/10) = 300.001
    const afterSell = await f.stock(); expect(afterSell.valueMinor).toBe(700002);
    await retSales(f, inv, 2);
    await expect(retSales(f, inv, 2)).rejects.toThrow(/melebihi sisa/);
    await retSales(f, inv, 1);
    await expect(retSales(f, inv, 1)).rejects.toThrow(/melebihi sisa/);
    const s = await f.stock(); expect(s.quantityMilli).toBe(10000); expect(s.valueMinor).toBe(1000003);
    expect(await acct(f, '5100')).toBe(0);
    expect((await f.c.query(api.sales.get, { id: inv })).paidMinor).toBe(450000);
    await balanced(f);
  });

  it('dengan PPN: pajak keluaran dikoreksi proporsional dan jumlah akhir persis', async () => {
    const f = await fixture();
    await f.buy('2026-12-01', 10, 100000);
    const r0 = await f.c.mutation(api.sales.create, { type: 'invoice', contactId: f.ids.cust, warehouseId: f.ids.wh, date: '2026-12-02', lines: [{ itemId: f.ids.item, description: 'Barang A', quantityMilli: 2000, unitPriceMinor: 150000, discountMinor: 0, taxCodeId: f.ids.taxPPN11 }] });
    await f.c.mutation(api.sales.post, { id: r0.id });                 // 300.000 + 33.000
    expect(await acct(f, '2200')).toBe(-33000);
    const a = await retSales(f, r0.id, 1); expect(a.appliedMinor).toBe(166500);
    const b = await retSales(f, r0.id, 1); expect(b.appliedMinor).toBe(166500);
    expect(await acct(f, '2200')).toBe(0);
    const doc = await f.c.query(api.sales.get, { id: r0.id }); expect(doc.paidMinor).toBe(333000);
    await balanced(f);
  });

  it('pembatalan retur memulihkan tagihan, stok, dan neraca saldo; tidak bisa dua kali', async () => {
    const f = await fixture();
    await f.buy('2026-12-01', 10, 100000);
    const inv = await f.sell('2026-12-02', 4);
    const before = { stock: await f.stock(), ar: await acct(f, '1200') };
    const r = await retSales(f, inv, 1);
    await expect(f.c.mutation(api.returns.voidReturn, { id: r.id, reason: '  ' })).rejects.toThrow(/Alasan/);
    await f.c.mutation(api.returns.voidReturn, { id: r.id, reason: 'salah input' });
    expect((await f.c.query(api.sales.get, { id: inv })).paidMinor).toBe(0);
    const s = await f.stock(); expect(s.quantityMilli).toBe(before.stock.quantityMilli); expect(s.valueMinor).toBe(before.stock.valueMinor);
    expect(await acct(f, '1200')).toBe(before.ar);
    expect((await f.c.query(api.returns.get, { id: r.id })).status).toBe('void');
    await expect(f.c.mutation(api.returns.voidReturn, { id: r.id, reason: 'lagi' })).rejects.toThrow(/Diposting/);
    // setelah retur dibatalkan, jumlahnya bisa diretur lagi
    await retSales(f, inv, 4);
    await balanced(f);
  });

  it('pembatalan ditolak bila sudah ada pergerakan stok berikutnya', async () => {
    const f = await fixture();
    await f.buy('2026-12-01', 10, 100000);
    const inv = await f.sell('2026-12-02', 4);
    const r = await retSales(f, inv, 1);
    await f.sell('2026-12-11', 1);
    await expect(f.c.mutation(api.returns.voidReturn, { id: r.id, reason: 'x' })).rejects.toThrow(/pergerakan stok berikutnya/);
    expect((await f.c.query(api.returns.get, { id: r.id })).status).toBe('posted');
  });

  it('faktur dengan retur terpakai tidak dapat dibatalkan sebelum returnya dibatalkan', async () => {
    const f = await fixture();
    await f.buy('2026-12-01', 10, 100000);
    const inv = await f.sell('2026-12-02', 2);
    const r = await retSales(f, inv, 1);
    await expect(f.c.mutation(api.sales.voidInvoice, { id: inv, reason: 'x' })).rejects.toThrow(/pembayaran/);
    await f.c.mutation(api.returns.voidReturn, { id: r.id, reason: 'x' });
    await f.c.mutation(api.sales.voidInvoice, { id: inv, reason: 'x' });
    await balanced(f);
  });

  it('validasi: faktur draf/lain pelanggan, tanggal sebelum faktur, baris dari faktur lain', async () => {
    const f = await fixture();
    await f.buy('2026-12-01', 10, 100000);
    const draft = await f.sell('2026-12-02', 1, false);
    const [dl] = await f.t.run(async (ctx: any) => (await ctx.db.query('transactionLines').collect()).filter((l: any) => l.transactionId === draft).map((l: any) => l._id));
    await expect(f.c.mutation(api.returns.create, { type: 'sales_return', invoiceId: draft, date: D, lines: [{ lineId: dl, quantityMilli: 1000 }] })).rejects.toThrow(/belum diposting/);
    const inv = await f.sell('2026-12-02', 2);
    const [lid] = await lineIds(f, 'sales_return', inv);
    await expect(f.c.mutation(api.returns.create, { type: 'sales_return', invoiceId: inv, date: '2026-12-01', lines: [{ lineId: lid, quantityMilli: 1000 }] })).rejects.toThrow(/sebelum tanggal faktur/);
    await expect(f.c.mutation(api.returns.create, { type: 'sales_return', invoiceId: inv, date: D, lines: [{ lineId: dl, quantityMilli: 1000 }] })).rejects.toThrow(/tidak termasuk/);
    await expect(f.c.mutation(api.returns.create, { type: 'sales_return', invoiceId: inv, date: D, lines: [] })).rejects.toThrow(/minimal satu/i);
    await expect(f.c.mutation(api.returns.create, { type: 'purchase_return', invoiceId: inv, date: D, lines: [{ lineId: lid, quantityMilli: 1000 }] })).rejects.toThrow(/Faktur tidak ditemukan/);
  });
});

describe('Retur Pembelian', () => {
  it('mengurangi utang dan mengeluarkan stok pada harga beli asal; pembatalan memulihkan', async () => {
    const f = await fixture();
    const inv = await f.buy('2026-12-01', 10, 100000);                 // 1.000.000
    const r = await retBuy(f, inv, 4);
    expect(r.appliedMinor).toBe(400000);
    const s = await f.stock(); expect(s.quantityMilli).toBe(6000); expect(s.valueMinor).toBe(600000);
    expect((await f.c.query(api.purchases.get, { id: inv })).paidMinor).toBe(400000);
    expect(await acct(f, '2100')).toBe(-600000);                       // utang tersisa
    expect(await acct(f, '1300')).toBe(600000);
    await balanced(f);
    await f.c.mutation(api.returns.voidReturn, { id: r.id, reason: 'batal' });
    const s2 = await f.stock(); expect(s2.quantityMilli).toBe(10000); expect(s2.valueMinor).toBe(1000000);
    expect(await acct(f, '2100')).toBe(-1000000);
    await balanced(f);
  });

  it('faktur sudah dibayar: uang kembali dari pemasok masuk ke kas/bank', async () => {
    const f = await fixture();
    const inv = await f.buy('2026-12-01', 10, 100000);
    await f.c.mutation(api.settlements.create, { type: 'purchase_payment', contactId: f.ids.supp, accountId: f.ids.acc1120, date: '2026-12-02', allocations: [{ invoiceId: inv, amountMinor: 1000000 }] });
    await expect(retBuy(f, inv, 2)).rejects.toThrow(/kas\/bank/);
    const r = await retBuy(f, inv, 2, { accountId: f.ids.acc1120 });
    expect(r.refundMinor).toBe(200000); expect(r.appliedMinor).toBe(0);
    expect(await acct(f, '1120')).toBe(-800000);                       // 1.000.000 keluar − 200.000 kembali
    await balanced(f);
  });

  it('stok sudah terjual: retur ditolak dan tidak meninggalkan jejak (atomik)', async () => {
    const f = await fixture();
    const inv = await f.buy('2026-12-01', 5, 100000);
    await f.sell('2026-12-02', 5);                                     // stok habis
    await expect(retBuy(f, inv, 1)).rejects.toThrow(/stok tidak cukup|tidak cukup/i);
    const n = await f.t.run(async (ctx: any) => (await ctx.db.query('transactions').collect()).filter((x: any) => x.type === 'purchase_return').length);
    expect(n).toBe(0);
    expect((await f.c.query(api.purchases.get, { id: inv })).paidMinor).toBe(0);
    await balanced(f);
  });

  it('retur dengan PPN masukan proporsional', async () => {
    const f = await fixture();
    const r0 = await f.c.mutation(api.purchases.create, { type: 'purchase_invoice', contactId: f.ids.supp, warehouseId: f.ids.wh, date: '2026-12-01', lines: [{ itemId: f.ids.item, description: 'Barang A', quantityMilli: 10000, unitPriceMinor: 100000, discountMinor: 0, taxCodeId: f.ids.taxPPNM11 }] });
    await f.c.mutation(api.purchases.post, { id: r0.id });             // 1.000.000 + 110.000
    const a = await retBuy(f, r0.id, 3); expect(a.appliedMinor).toBe(333000);
    expect(await acct(f, '1400')).toBe(77000);                          // 110.000 − 33.000
    await balanced(f);
  });
});

describe('Keamanan Retur', () => {
  it('operator tanpa izin ditolak; anonim ditolak', async () => {
    const f = await fixture();
    await f.buy('2026-12-01', 10, 100000);
    const inv = await f.sell('2026-12-02', 2);
    const [lineId] = await lineIds(f, 'sales_return', inv);
    const op = await asOperator(f.t, 'op@uji.id');
    await expect(op.mutation(api.returns.create, { type: 'sales_return', invoiceId: inv, date: D, lines: [{ lineId, quantityMilli: 1000 }] })).rejects.toThrow();
    await expect(op.query(api.returns.list, { type: 'sales_return' })).rejects.toThrow();
    await expect(f.t.mutation(api.returns.create, { type: 'sales_return', invoiceId: inv, date: D, lines: [{ lineId, quantityMilli: 1000 }] })).rejects.toThrow();
  });
});
