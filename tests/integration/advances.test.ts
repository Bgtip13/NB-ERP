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
const recvAdv = (f: F, amountMinor: number, extra: any = {}) => f.c.mutation(api.advances.create, { side: 'sales', contactId: f.ids.cust, accountId: f.ids.acc1120, date: D, amountMinor, ...extra });
const payAdv = (f: F, amountMinor: number, extra: any = {}) => f.c.mutation(api.advances.create, { side: 'purchase', contactId: f.ids.supp, accountId: f.ids.acc1120, date: D, amountMinor, ...extra });
const useAdv = (f: F, advanceId: any, invoiceId: any, amountMinor: number, extra: any = {}) => f.c.mutation(api.advances.useAdvance, { advanceId, date: D, allocations: [{ invoiceId, amountMinor }], ...extra });
const adv = (f: F, id: any) => f.c.query(api.advances.get, { id });

describe('Uang Muka Penjualan', () => {
  it('terima: Dr Bank / Cr Uang Muka Pelanggan; sisa penuh; jurnal seimbang', async () => {
    const f = await fixture();
    const r = await recvAdv(f, 500000);
    expect(r.number).toBe('UMJ-0001');
    expect(await acct(f, '1120')).toBe(500000); expect(await acct(f, '2400')).toBe(-500000);
    const d = await adv(f, r.id); expect(d.remainingMinor).toBe(500000); expect(d.consumedMinor).toBe(0);
    await balanced(f);
  });

  it('pakai sebagian ke faktur: piutang turun, sisa uang muka berkurang, faktur tercatat terbayar', async () => {
    const f = await fixture();
    await f.buy('2026-12-01', 10, 100000);
    const inv = await f.sell('2026-12-02', 2);                         // 300.000
    const a = await recvAdv(f, 500000);
    const u = await useAdv(f, a.id, inv, 200000);
    expect(u.remainingMinor).toBe(300000);
    expect((await f.c.query(api.sales.get, { id: inv })).paidMinor).toBe(200000);
    expect(await acct(f, '1200')).toBe(100000);                         // 300.000 − 200.000
    expect(await acct(f, '2400')).toBe(-300000);
    const d = await adv(f, a.id); expect(d.remainingMinor).toBe(300000);
    expect(d.history).toHaveLength(1); expect(d.history[0].invoices[0].amountMinor).toBe(200000);
    await balanced(f);
  });

  it('pemakaian ke beberapa faktur sekaligus; lunas tercermin di umur piutang', async () => {
    const f = await fixture();
    await f.buy('2026-12-01', 10, 100000);
    const i1 = await f.sell('2026-12-02', 1), i2 = await f.sell('2026-12-02', 2);   // 150.000 + 300.000
    const a = await recvAdv(f, 450000);
    await f.c.mutation(api.advances.useAdvance, { advanceId: a.id, date: D, allocations: [{ invoiceId: i1, amountMinor: 150000 }, { invoiceId: i2, amountMinor: 300000 }] });
    expect((await adv(f, a.id)).remainingMinor).toBe(0);
    expect(await acct(f, '1200')).toBe(0); expect(await acct(f, '2400')).toBe(0);
    expect(await f.c.query(api.aging.receivables, { asOf: D })).toHaveLength(0);
    await balanced(f);
  });

  it('menolak: melebihi sisa uang muka, melebihi sisa tagihan, faktur ganda, tanggal sebelum uang muka, kontak lain', async () => {
    const f = await fixture();
    await f.buy('2026-12-01', 10, 100000);
    const inv = await f.sell('2026-12-02', 2);                         // 300.000
    const a = await recvAdv(f, 100000);
    await expect(useAdv(f, a.id, inv, 100001)).rejects.toThrow(/melebihi sisa uang muka/);
    const big = await recvAdv(f, 900000);
    await expect(useAdv(f, big.id, inv, 300001)).rejects.toThrow(/melebihi sisa tagihan/);
    await expect(f.c.mutation(api.advances.useAdvance, { advanceId: a.id, date: D, allocations: [{ invoiceId: inv, amountMinor: 10 }, { invoiceId: inv, amountMinor: 10 }] })).rejects.toThrow(/dua kali/);
    await expect(useAdv(f, a.id, inv, 10, { date: '2026-12-09' })).rejects.toThrow(/sebelum tanggal uang muka/);
    const other = await f.c.mutation(api.contacts.create, { type: 'customer', name: 'PT Lain', paymentTermDays: 0 });
    const a2 = await f.c.mutation(api.advances.create, { side: 'sales', contactId: other, accountId: f.ids.acc1120, date: D, amountMinor: 50000 });
    await expect(useAdv(f, a2.id, inv, 10)).rejects.toThrow(/Faktur tidak ditemukan untuk kontak/);
    expect(await acct(f, '2400')).toBe(-1050000);                      // tidak ada efek samping dari penolakan
    await balanced(f);
  });

  it('kembalikan sisa: Dr Uang Muka / Cr Bank; tidak boleh melebihi sisa; setelah habis tidak bisa dipakai', async () => {
    const f = await fixture();
    await f.buy('2026-12-01', 10, 100000);
    const inv = await f.sell('2026-12-02', 2);
    const a = await recvAdv(f, 500000);
    await useAdv(f, a.id, inv, 300000);                                // sisa 200.000
    await expect(f.c.mutation(api.advances.refund, { advanceId: a.id, accountId: f.ids.acc1120, date: D, amountMinor: 200001 })).rejects.toThrow(/melebihi sisa uang muka/);
    const r = await f.c.mutation(api.advances.refund, { advanceId: a.id, accountId: f.ids.acc1120, date: D, amountMinor: 200000 });
    expect(r.number).toBe('PGU-0001');
    expect(await acct(f, '2400')).toBe(0); expect(await acct(f, '1120')).toBe(300000);   // 500.000 − 200.000
    expect((await adv(f, a.id)).remainingMinor).toBe(0);
    const inv2 = await f.sell('2026-12-03', 1);
    await expect(useAdv(f, a.id, inv2, 1)).rejects.toThrow(/melebihi sisa uang muka/);
    await balanced(f);
  });

  it('pembatalan: uang muka terpakai ditolak; batalkan pemakaian memulihkan faktur dan sisa; lalu uang muka bisa dibatalkan', async () => {
    const f = await fixture();
    await f.buy('2026-12-01', 10, 100000);
    const inv = await f.sell('2026-12-02', 2);
    const a = await recvAdv(f, 500000);
    const u = await useAdv(f, a.id, inv, 300000);
    await expect(f.c.mutation(api.advances.voidDoc, { id: a.id, reason: 'salah' })).rejects.toThrow(/Batalkan pemakaian/);
    await expect(f.c.mutation(api.sales.voidInvoice, { id: inv, reason: 'x' })).rejects.toThrow();           // faktur punya pembayaran
    await expect(f.c.mutation(api.advances.voidDoc, { id: u.id, reason: '  ' })).rejects.toThrow(/Alasan/);
    await f.c.mutation(api.advances.voidDoc, { id: u.id, reason: 'salah faktur' });
    expect((await f.c.query(api.sales.get, { id: inv })).paidMinor).toBe(0);
    expect((await adv(f, a.id)).remainingMinor).toBe(500000);
    expect(await acct(f, '1200')).toBe(300000);
    await f.c.mutation(api.advances.voidDoc, { id: a.id, reason: 'batal' });
    expect(await acct(f, '2400')).toBe(0); expect(await acct(f, '1120')).toBe(0);
    await expect(f.c.mutation(api.advances.voidDoc, { id: a.id, reason: 'lagi' })).rejects.toThrow(/berstatus Diposting/);
    await balanced(f);
  });

  it('batal pengembalian memulihkan sisa; periode tertutup menolak posting dan pembatalan', async () => {
    const f = await fixture();
    const a = await recvAdv(f, 400000);
    const r = await f.c.mutation(api.advances.refund, { advanceId: a.id, accountId: f.ids.acc1120, date: D, amountMinor: 400000 });
    expect((await adv(f, a.id)).remainingMinor).toBe(0);
    await f.c.mutation(api.advances.voidDoc, { id: r.id, reason: 'salah rekening' });
    expect((await adv(f, a.id)).remainingMinor).toBe(400000);
    const pid = await f.c.mutation(api.periods.create, { name: 'Des 2026', startDate: '2026-12-01', endDate: '2026-12-31' });
    await f.c.mutation(api.periods.close, { id: pid });
    await expect(recvAdv(f, 1)).rejects.toThrow(/Periode/);
    await expect(f.c.mutation(api.advances.voidDoc, { id: a.id, reason: 'x' })).rejects.toThrow(/Periode/);
  });

  it('rekonsiliasi bank mengunci pembatalan uang muka', async () => {
    const f = await fixture();
    const a = await recvAdv(f, 400000);
    const lines = await f.c.query(api.reconciliation.unclearedLines, { accountId: f.ids.acc1120, statementDate: '2026-12-31' });
    await f.c.mutation(api.reconciliation.reconcile, { accountId: f.ids.acc1120, statementDate: '2026-12-31', statementBalanceMinor: 400000, lineIds: lines.rows.map((l: any) => l.lineId) });
    await expect(f.c.mutation(api.advances.voidDoc, { id: a.id, reason: 'x' })).rejects.toThrow(/rekonsiliasi/i);
  });

  it('akun uang muka belum ada: ditolak dengan petunjuk; ensureAccounts membuatnya (idempoten)', async () => {
    const f = await fixture();
    await f.t.run(async (ctx: any) => { for (const code of ['2400', '1450']) await ctx.db.delete(f.ids['acc' + code]); });
    expect((await f.c.query(api.advances.formOptions, { side: 'sales' })).ready).toBe(false);
    await expect(recvAdv(f, 1000)).rejects.toThrow(/Siapkan akun uang muka/);
    expect(await f.c.mutation(api.advances.ensureAccounts, {})).toBe(2);
    expect(await f.c.mutation(api.advances.ensureAccounts, {})).toBe(0);
    expect((await f.c.query(api.advances.formOptions, { side: 'sales' })).ready).toBe(true);
    await recvAdv(f, 1000);
  });
});

describe('Uang Muka Pembelian', () => {
  it('bayar: Dr Uang Muka Pemasok / Cr Bank; pakai ke faktur: Dr Utang / Cr Uang Muka; sisa dikembalikan pemasok', async () => {
    const f = await fixture();
    const a = await payAdv(f, 500000);
    expect(a.number).toBe('UMB-0001');
    expect(await acct(f, '1450')).toBe(500000); expect(await acct(f, '1120')).toBe(-500000);
    const bill = await f.buy('2026-12-11', 3, 100000);                 // 300.000
    const u = await f.c.mutation(api.advances.useAdvance, { advanceId: a.id, date: '2026-12-11', allocations: [{ invoiceId: bill, amountMinor: 300000 }] });
    expect(u.number).toBe('PUB-0001');
    expect((await f.c.query(api.purchases.get, { id: bill })).paidMinor).toBe(300000);
    expect(await acct(f, '2100')).toBe(0); expect(await acct(f, '1450')).toBe(200000);
    await f.c.mutation(api.advances.refund, { advanceId: a.id, accountId: f.ids.acc1120, date: '2026-12-12', amountMinor: 200000 });
    expect(await acct(f, '1450')).toBe(0); expect(await acct(f, '1120')).toBe(-300000);
    expect(await f.c.query(api.aging.payables, { asOf: '2026-12-12' })).toHaveLength(0);
    await balanced(f);
  });

  it('pembatalan pemakaian memulihkan utang faktur dan sisa uang muka', async () => {
    const f = await fixture();
    const a = await payAdv(f, 300000);
    const bill = await f.buy('2026-12-11', 3, 100000);
    const u = await f.c.mutation(api.advances.useAdvance, { advanceId: a.id, date: '2026-12-11', allocations: [{ invoiceId: bill, amountMinor: 300000 }] });
    await f.c.mutation(api.advances.voidDoc, { id: u.id, reason: 'salah' });
    expect((await f.c.query(api.purchases.get, { id: bill })).paidMinor).toBe(0);
    expect((await adv(f, a.id)).remainingMinor).toBe(300000);
    expect(await acct(f, '2100')).toBe(-300000);
    await balanced(f);
  });
});

describe('Izin & arus kas', () => {
  it('tanpa izin Buat/Ubah ditolak di server; Lihat saja boleh membaca', async () => {
    const f = await fixture();
    const a = await recvAdv(f, 200000);
    const grp = await f.c.mutation(api.accessGroups.create, { name: 'Lihat Uang Muka', modules: ['penjualan'], permissions: [{ resource: 'penjualan.uang_muka', canView: true, canCreate: false, canUpdate: false, canDelete: false }] });
    const op = await asOperator(f.t, 'lihat@uji.id', grp);
    await expect(op.query(api.advances.list, { side: 'sales' })).resolves.toBeTruthy();
    await expect(op.query(api.advances.list, { side: 'purchase' })).rejects.toThrow();
    await expect(op.mutation(api.advances.create, { side: 'sales', contactId: f.ids.cust, accountId: f.ids.acc1120, date: D, amountMinor: 1 })).rejects.toThrow();
    await expect(op.mutation(api.advances.refund, { advanceId: a.id, accountId: f.ids.acc1120, date: D, amountMinor: 1 })).rejects.toThrow();
    await expect(op.mutation(api.advances.voidDoc, { id: a.id, reason: 'x' })).rejects.toThrow();
    await expect(op.mutation(api.advances.ensureAccounts, {})).rejects.toThrow();
  });

  it('arus kas: uang muka dan pengembaliannya punya kategori sendiri', async () => {
    const f = await fixture();
    const a = await recvAdv(f, 500000);
    await f.c.mutation(api.advances.refund, { advanceId: a.id, accountId: f.ids.acc1120, date: D, amountMinor: 100000 });
    const cf = await f.c.query(api.financialReports.cashFlow, { startDate: '2026-12-01', endDate: '2026-12-31' });
    const by = Object.fromEntries(cf.categories.map((c: any) => [c.key, c.amountMinor]));
    expect(by.sales_advance).toBe(500000); expect(by.sales_advance_refund).toBe(-100000);
    expect(cf.consistent).toBe(true);
  });
});
