// @vitest-environment edge-runtime
import { describe, it, expect } from 'vitest';
import { api } from '../../convex/_generated/api';
import { fixture } from './setup';

describe('pembatalan & pembalikan', () => {
  it('batal faktur penjualan mengembalikan stok & nilai; neraca saldo tetap seimbang', async () => {
    const { c, buy, sell, stock, trial } = await fixture();
    await buy('2026-12-01', 10, 100000); const s = await sell('2026-12-02', 4);
    expect((await stock()).quantityMilli).toBe(6000);
    await c.mutation(api.sales.voidInvoice, { id: s, reason: 'salah input' });
    const st = await stock(); expect([st.quantityMilli, st.valueMinor]).toEqual([10000, 1000000]);
    const tr = await trial(); expect(tr.debit).toBe(tr.credit);
    await expect(c.mutation(api.sales.voidInvoice, { id: s, reason: 'lagi' })).rejects.toThrow();   // tidak bisa dua kali
  });
  it('batal faktur pembelian ditolak bila ada pergerakan stok berikutnya; berurutan berhasil', async () => {
    const { c, buy, stock, trial } = await fixture();
    const p1 = await buy('2026-12-01', 10, 100000); const p2 = await buy('2026-12-02', 10, 200000);
    await expect(c.mutation(api.purchases.voidInvoice, { id: p1, reason: 'uji' })).rejects.toThrow();
    await c.mutation(api.purchases.voidInvoice, { id: p2, reason: 'uji' });
    await c.mutation(api.purchases.voidInvoice, { id: p1, reason: 'uji' });
    expect((await stock()).quantityMilli).toBe(0);
    const tr = await trial(); expect(tr.debit).toBe(tr.credit);
    expect(tr.rows.reduce((s: number, x: any) => s + x.debit - x.credit, 0)).toBe(0);
  });
  it('pembatalan pelunasan memulihkan sisa tagihan', async () => {
    const { c, ids, buy, sell } = await fixture();
    await buy('2026-12-01', 10, 100000); const s = await sell('2026-12-02', 2);
    const total = (await c.query(api.sales.get, { id: s })).totalMinor;
    const r = await c.mutation(api.settlements.create, { type: 'sales_receipt', contactId: ids.cust, accountId: ids.acc1120, date: '2026-12-03', allocations: [{ invoiceId: s, amountMinor: total }] });
    expect((await c.query(api.sales.get, { id: s })).paidMinor).toBe(total);
    const sid = r?.id ?? r; await c.mutation(api.settlements.voidSettlement, { id: sid, reason: 'uji' });
    expect((await c.query(api.sales.get, { id: s })).paidMinor).toBe(0);
  });
  it('kas masuk dibatalkan dengan jurnal pembalik; saldo bank kembali', async () => {
    const { c, ids, trial } = await fixture();
    const r = await c.mutation(api.cash.create, { type: 'cash_in', date: '2026-12-03', accountId: ids.acc1120, lines: [{ accountId: ids.acc4900, amountMinor: 500000 }] });
    await c.mutation(api.cash.voidDoc, { id: r?.id ?? r, reason: 'uji' });
    const tr = await trial(); const bank = tr.rows.find((x: any) => x.code === '1120');
    expect(bank!.debit - bank!.credit).toBe(0);
  });
});

describe('integritas', () => {
  it('faktur diposting tidak dapat diubah/dihapus; draf boleh', async () => {
    const { c, ids, buy, sell } = await fixture();
    await buy('2026-12-01', 5, 100000); const s = await sell('2026-12-02', 1);
    await expect(c.mutation(api.sales.remove, { id: s })).rejects.toThrow();
    await expect(c.mutation(api.sales.update, { id: s, contactId: ids.cust, date: '2026-12-02', lines: [{ description: 'x', quantityMilli: 1000, unitPriceMinor: 1, discountMinor: 0 }] })).rejects.toThrow();
    const d = await sell('2026-12-02', 1, false); await c.mutation(api.sales.remove, { id: d });
  });
  it('periode tertutup menolak posting & pembatalan', async () => {
    const { c, buy, sell } = await fixture();
    await buy('2026-11-01', 10, 100000); const s = await sell('2026-11-05', 1);
    const pid = await c.mutation(api.periods.create, { name: 'Nov 2026', startDate: '2026-11-01', endDate: '2026-11-30' });
    await c.mutation(api.periods.close, { id: pid });
    const d = await sell('2026-11-10', 1, false);
    await expect(c.mutation(api.sales.post, { id: d })).rejects.toThrow();
    await expect(c.mutation(api.sales.voidInvoice, { id: s, reason: 'uji' })).rejects.toThrow();
    const e = await sell('2026-12-01', 1); expect(e).toBeTruthy();   // periode lain tetap boleh
  });
  it('jurnal manual tidak seimbang ditolak; seimbang diterima', async () => {
    const { c, ids } = await fixture();
    const bad = [{ accountId: ids.acc1110, debitMinor: 100, creditMinor: 0 }, { accountId: ids.acc4900, debitMinor: 0, creditMinor: 99 }];
    await expect(c.mutation(api.journals.createAndPost, { number: 'JU-1', date: '2026-12-01', memo: 'uji', lines: bad })).rejects.toThrow();
    const ok = [{ accountId: ids.acc1110, debitMinor: 100, creditMinor: 0 }, { accountId: ids.acc4900, debitMinor: 0, creditMinor: 100 }];
    await c.mutation(api.journals.createAndPost, { number: 'JU-1', date: '2026-12-01', memo: 'uji', lines: ok });
    await expect(c.mutation(api.journals.createAndPost, { number: 'JU-1', date: '2026-12-01', memo: 'uji', lines: ok })).rejects.toThrow();
  });
});

describe('penutupan buku & rekonsiliasi', () => {
  it('tutup buku lalu batalkan: laba kembali; tutup ulang tanpa saldo ditolak', async () => {
    const { c, buy, sell } = await fixture();
    await buy('2026-12-01', 10, 100000); await sell('2026-12-02', 4);
    const range = { startDate: '2026-01-01', endDate: '2026-12-31' };
    const base = (await c.query(api.financialReports.incomeStatement, range)).netIncomeMinor; expect(base).toBeGreaterThan(0);
    await c.mutation(api.closing.close, range);
    const list = await c.query(api.closing.list, {}); expect(list.length).toBe(1);
    await expect(c.mutation(api.closing.close, range)).rejects.toThrow();
    await c.mutation(api.closing.cancel, { id: list[0].id, reason: 'uji' });
    expect((await c.query(api.closing.list, {}))[0].isReversed).toBe(true);
    await c.mutation(api.closing.close, range);       // bisa ditutup ulang
    expect((await c.query(api.closing.list, {})).length).toBe(2);
  });
  it('rekonsiliasi: selisih ≠ 0 ditolak; benar diterima; dokumen terekonsiliasi tak bisa dibatalkan', async () => {
    const { c, ids } = await fixture();
    const r = await c.mutation(api.cash.create, { type: 'cash_in', date: '2026-12-03', accountId: ids.acc1120, lines: [{ accountId: ids.acc4900, amountMinor: 500000 }] });
    const lines = await c.query(api.reconciliation.unclearedLines, { accountId: ids.acc1120, statementDate: '2026-12-31' });
    const lineIds = lines.rows.map((l: any) => l.lineId);
    expect(lineIds.length).toBeGreaterThan(0);
    await expect(c.mutation(api.reconciliation.reconcile, { accountId: ids.acc1120, statementDate: '2026-12-31', statementBalanceMinor: 1, lineIds })).rejects.toThrow();
    await c.mutation(api.reconciliation.reconcile, { accountId: ids.acc1120, statementDate: '2026-12-31', statementBalanceMinor: 500000, lineIds });
    await expect(c.mutation(api.cash.voidDoc, { id: r?.id ?? r, reason: 'uji' })).rejects.toThrow();
  });
});
