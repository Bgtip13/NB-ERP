// @vitest-environment edge-runtime
import { describe, it, expect } from 'vitest';
import { api } from '../../convex/_generated/api';
import { fixture, asOperator } from './setup';

const J = (ids: any, d: number) => [
  { accountId: ids.acc1120, debitMinor: d, creditMinor: 0, memo: 'bank' },
  { accountId: ids.acc3200, debitMinor: 0, creditMinor: d, memo: 'laba ditahan' },
];

describe('Jurnal Umum manual (v1.6)', () => {
  it('nomor otomatis JU-0001, JU-0002; nomor ketikan tetap dihormati dan tidak bertabrakan', async () => {
    const { c, ids } = await fixture();
    await c.mutation(api.journals.createAndPost, { date: '2026-12-01', memo: 'a', lines: J(ids, 1000) });
    await c.mutation(api.journals.createAndPost, { date: '2026-12-02', memo: 'b', lines: J(ids, 2000) });
    await c.mutation(api.journals.createAndPost, { number: 'JU-0003', date: '2026-12-03', memo: 'ketik', lines: J(ids, 3000) });
    await c.mutation(api.journals.createAndPost, { date: '2026-12-04', memo: 'c', lines: J(ids, 4000) });   // pencacah melewati JU-0003
    const rows = await c.query(api.journals.search, { startDate: '2026-12-01', endDate: '2026-12-31' });
    expect(rows.map((r: any) => r.number).sort()).toEqual(['JU-0001', 'JU-0002', 'JU-0003', 'JU-0004']);
    expect(rows.find((r: any) => r.number === 'JU-0002')!.totalMinor).toBe(2000);
  });

  it('menolak jurnal tak seimbang, satu baris, baris debit+kredit sekaligus, dan akun nonaktif', async () => {
    const { c, ids } = await fixture();
    await expect(c.mutation(api.journals.createAndPost, { date: '2026-12-01', memo: 'x', lines: [{ accountId: ids.acc1120, debitMinor: 100, creditMinor: 0 }, { accountId: ids.acc3200, debitMinor: 0, creditMinor: 99 }] })).rejects.toThrow();
    await expect(c.mutation(api.journals.createAndPost, { date: '2026-12-01', memo: 'x', lines: [{ accountId: ids.acc1120, debitMinor: 100, creditMinor: 0 }] })).rejects.toThrow();
    await expect(c.mutation(api.journals.createAndPost, { date: '2026-12-01', memo: 'x', lines: [{ accountId: ids.acc1120, debitMinor: 100, creditMinor: 100 }, { accountId: ids.acc3200, debitMinor: 0, creditMinor: 0 }] })).rejects.toThrow();
    await c.mutation(api.accounts.setActive, { id: ids.acc3200, isActive: false });
    await expect(c.mutation(api.journals.createAndPost, { date: '2026-12-01', memo: 'x', lines: J(ids, 100) })).rejects.toThrow();
  });

  it('get menampilkan baris; Pembalikan membuat RV-…, tidak bisa dua kali, dan saldo kembali', async () => {
    const { c, ids, trial } = await fixture();
    const before = await trial();
    const id = await c.mutation(api.journals.createAndPost, { date: '2026-12-05', memo: 'koreksi', lines: J(ids, 7000) });
    const d = await c.query(api.journals.get, { id });
    expect(d.lines).toHaveLength(2); expect(d.isReversed).toBe(false);
    const r = await c.mutation(api.journals.reverse, { id, reason: 'salah akun' });
    expect(r.number).toBe(`RV-${d.number}`);
    await expect(c.mutation(api.journals.reverse, { id, reason: 'lagi' })).rejects.toThrow();
    await expect(c.mutation(api.journals.reverse, { id, reason: '   ' })).rejects.toThrow();
    expect((await c.query(api.journals.get, { id })).isReversed).toBe(true);
    const after = await trial();
    const bank = (x: any) => x.rows.find((y: any) => y._id === ids.acc1120);
    expect(bank(after)?.netDebit ?? 0).toBe(bank(before)?.netDebit ?? 0);            // pengaruh bersih nol
    expect(after.debit).toBe(after.credit);
  });

  it('jurnal sistem (dari faktur) tidak bisa dibalik lewat Jurnal Umum; tanggal pembalikan tidak boleh mundur', async () => {
    const f = await fixture();
    await f.buy('2026-12-01', 5, 100000); await f.sell('2026-12-02', 1);
    const sysEntry = await f.t.run(async (ctx: any) => (await ctx.db.query('journalEntries').collect()).find((e: any) => e.sourceType !== 'manual'));
    await expect(f.c.mutation(api.journals.reverse, { id: sysEntry._id, reason: 'x' })).rejects.toThrow();
    await expect(f.c.query(api.journals.get, { id: sysEntry._id })).rejects.toThrow();
    const id = await f.c.mutation(api.journals.createAndPost, { date: '2026-12-10', memo: 'm', lines: J(f.ids, 500) });
    await expect(f.c.mutation(api.journals.reverse, { id, reason: 'x', date: '2026-12-09' })).rejects.toThrow();
    const r = await f.c.mutation(api.journals.reverse, { id, reason: 'x', date: '2026-12-20' });
    const rev = await f.c.query(api.journals.get, { id: r.id });
    expect(rev.date).toBe('2026-12-20'); expect(rev.isReversal).toBe(true);
    await expect(f.c.mutation(api.journals.reverse, { id: r.id, reason: 'x' })).rejects.toThrow();     // pembalik tidak bisa dibalik
  });

  it('jurnal yang sudah direkonsiliasi bank tidak bisa dibalik', async () => {
    const { c, t, ids } = await fixture();
    const id = await c.mutation(api.journals.createAndPost, { date: '2026-12-05', memo: 'rekon', lines: J(ids, 9000) });
    const data = await c.query(api.reconciliation.unclearedLines, { accountId: ids.acc1120, statementDate: '2026-12-31' });
    await c.mutation(api.reconciliation.reconcile, { accountId: ids.acc1120, statementDate: '2026-12-31', statementBalanceMinor: 9000, lineIds: data.rows.map((r: any) => r.lineId) });
    await expect(c.mutation(api.journals.reverse, { id, reason: 'x' })).rejects.toThrow();
    void t;
  });
});

describe('Neraca Saldo, Buku Besar, Laporan Jurnal Umum (v1.6)', () => {
  it('Neraca Saldo seimbang di tiga kolom dan cocok dengan trialBalance lama', async () => {
    const f = await fixture();
    await f.buy('2026-11-20', 10, 100000); await f.sell('2026-12-02', 2);
    await f.c.mutation(api.journals.createAndPost, { date: '2026-12-05', memo: 'm', lines: J(f.ids, 12345) });
    const tb = await f.c.query(api.reports.trialBalanceFull, { startDate: '2026-12-01', endDate: '2026-12-31' });
    expect(tb.balanced).toBe(true);
    expect(tb.totals.openingDebit).toBe(tb.totals.openingCredit); expect(tb.totals.openingDebit).toBeGreaterThan(0);   // pembelian 20 Nov = saldo awal Desember
    const old = await f.c.query(api.reports.trialBalance, { startDate: '2026-12-01', endDate: '2026-12-31' });
    expect(tb.totals.periodDebit).toBe(old.reduce((s: number, r: any) => s + r.debit, 0));
    const all = await f.c.query(api.reports.trialBalanceFull, { startDate: '2000-01-01', endDate: '2100-12-31' });
    expect(all.totals.openingDebit).toBe(0); expect(all.totals.closingDebit).toBe(all.totals.closingCredit);
  });

  it('Buku Besar: saldo akhir = saldo di Neraca Saldo = saldo Akun Kas & Bank; saldo berjalan konsisten', async () => {
    const f = await fixture();
    await f.c.mutation(api.journals.createAndPost, { date: '2026-11-15', memo: 'awal', lines: J(f.ids, 50000) });
    await f.c.mutation(api.journals.createAndPost, { date: '2026-12-05', memo: 'tambah', lines: J(f.ids, 7000) });
    const gl = await f.c.query(api.reports.generalLedgerFull, { accountId: f.ids.acc1120, startDate: '2026-12-01', endDate: '2026-12-31' });
    expect(gl.openingMinor).toBe(50000); expect(gl.closingMinor).toBe(57000); expect(gl.normal).toBe('debit');
    expect(gl.rows).toHaveLength(1); expect(gl.rows[0].balanceMinor).toBe(57000);
    const tb = await f.c.query(api.reports.trialBalanceFull, { startDate: '2026-12-01', endDate: '2026-12-31' });
    expect(tb.rows.find((r: any) => r.code === '1120')!.closingDebit).toBe(gl.closingMinor);
    const banks = await f.c.query(api.bankAccounts.list, {});
    expect(banks.find((b: any) => b.accountCode === '1120')!.balanceMinor).toBe(gl.closingMinor);
    const eq = await f.c.query(api.reports.generalLedgerFull, { accountId: f.ids.acc3200, startDate: '2026-12-01', endDate: '2026-12-31' });
    expect(eq.normal).toBe('credit'); expect(eq.closingMinor).toBe(57000);                // akun kredit-normal: saldo positif
    await expect(f.c.query(api.reports.generalLedgerFull, { accountId: f.ids.acc1120, startDate: '2026-12-31', endDate: '2026-12-01' })).rejects.toThrow();
  });

  it('Laporan Jurnal Umum memuat jurnal manual dan sistem; total debit = kredit; pembalik ikut tampil', async () => {
    const f = await fixture();
    await f.buy('2026-12-01', 5, 100000); await f.sell('2026-12-02', 1);
    const id = await f.c.mutation(api.journals.createAndPost, { date: '2026-12-03', memo: 'm', lines: J(f.ids, 800) });
    await f.c.mutation(api.journals.reverse, { id, reason: 'x' });
    const rep = await f.c.query(api.reports.journalReport, { startDate: '2026-12-01', endDate: '2026-12-31' });
    const kinds = new Set(rep.entries.map((e: any) => e.sourceType));
    expect(kinds.has('manual')).toBe(true); expect(kinds.has('manual_void')).toBe(true); expect(kinds.has('sales_invoice')).toBe(true);
    const d = rep.entries.flatMap((e: any) => e.lines).reduce((s: number, l: any) => s + l.debitMinor, 0);
    const k = rep.entries.flatMap((e: any) => e.lines).reduce((s: number, l: any) => s + l.creditMinor, 0);
    expect(d).toBe(k); expect(rep.truncated).toBe(false);
    for (const e of rep.entries) expect(e.lines.reduce((s: number, l: any) => s + l.debitMinor - l.creditMinor, 0)).toBe(0);
  });
});

describe('Izin Jurnal Umum & laporan buku besar (v1.6)', () => {
  it('anonim ditolak; operator tanpa izin ditolak; Lihat saja tidak bisa membuat/membalik; Buat saja tidak bisa membalik', async () => {
    const { t, c, ids } = await fixture();
    const range = { startDate: '2026-12-01', endDate: '2026-12-31' };
    for (const call of [() => t.query(api.reports.trialBalanceFull, range), () => t.query(api.reports.accountOptions, {}), () => t.query(api.reports.journalReport, range),
      () => t.query(api.journals.search, range), () => t.query(api.journals.accountOptions, {}), () => t.mutation(api.journals.createAndPost, { date: '2026-12-01', memo: 'x', lines: J(ids, 1) })])
      await expect(call()).rejects.toThrow();
    const none = await asOperator(t, 'none@uji.id');
    await expect(none.query(api.journals.search, range)).rejects.toThrow();
    await expect(none.query(api.reports.generalLedgerFull, { accountId: ids.acc1120, ...range })).rejects.toThrow();

    const id = await c.mutation(api.journals.createAndPost, { date: '2026-12-05', memo: 'm', lines: J(ids, 100) });
    const viewG = await c.mutation(api.accessGroups.create, { name: 'LihatJU', modules: ['buku_besar'], permissions: [{ resource: 'buku_besar.jurnal_umum', canView: true, canCreate: false, canUpdate: false, canDelete: false }] });
    const viewer = await asOperator(t, 'lihat@uji.id', viewG);
    await expect(viewer.query(api.journals.search, range)).resolves.toBeTruthy();
    await expect(viewer.mutation(api.journals.createAndPost, { date: '2026-12-06', memo: 'x', lines: J(ids, 1) })).rejects.toThrow();
    await expect(viewer.mutation(api.journals.reverse, { id, reason: 'x' })).rejects.toThrow();
    await expect(viewer.query(api.journals.accountOptions, {})).rejects.toThrow();

    const makerG = await c.mutation(api.accessGroups.create, { name: 'BuatJU', modules: ['buku_besar'], permissions: [{ resource: 'buku_besar.jurnal_umum', canView: true, canCreate: true, canUpdate: false, canDelete: false }] });
    const maker = await asOperator(t, 'buat@uji.id', makerG);
    await expect(maker.query(api.journals.accountOptions, {})).resolves.toBeTruthy();
    await expect(maker.mutation(api.journals.createAndPost, { date: '2026-12-06', memo: 'ok', lines: J(ids, 5) })).resolves.toBeTruthy();
    await expect(maker.mutation(api.journals.reverse, { id, reason: 'x' })).rejects.toThrow();
    await expect(maker.query(api.reports.trialBalanceFull, range)).rejects.toThrow();            // izin laporan terpisah
  });
});
