// @vitest-environment edge-runtime
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { api } from '../../convex/_generated/api';
import { fixture, asOperator } from './setup';

describe('tanpa login / tanpa izin', () => {
  it('semua pembacaan utama menolak pengguna anonim', async () => {
    const { t, ids } = await fixture();
    const range = { startDate: '2026-01-01', endDate: '2026-12-31' };
    for (const call of [
      () => t.query(api.accounts.list, {}), () => t.query(api.sales.list, { type: 'invoice' }), () => t.query(api.purchases.list, { type: 'purchase_invoice' }),
      () => t.query(api.users.list, {}), () => t.query(api.accessGroups.list, {}), () => t.query(api.reports.trialBalance, range),
      () => t.query(api.financialReports.balanceSheet, { asOf: '2026-12-31' }), () => t.query(api.contacts.list, { type: 'customer' }),
      () => t.query(api.bankAccounts.list, {}), () => t.query(api.closing.list, {}),
      () => t.mutation(api.sales.post, { id: ids.cust as any }), () => t.mutation(api.accounts.seedIndonesiaDefault, {}),
    ]) await expect(call()).rejects.toThrow();
  });
  it('operator tanpa grup ditolak di mana-mana; pengguna nonaktif ditolak', async () => {
    const { t, c, ids } = await fixture();
    const op = await asOperator(t, 'op@uji.id');
    await expect(op.query(api.accounts.list, {})).rejects.toThrow();
    await expect(op.query(api.sales.list, { type: 'invoice' })).rejects.toThrow();
    await expect(op.mutation(api.closing.close, { startDate: '2026-01-01', endDate: '2026-12-31' })).rejects.toThrow();
    await t.run(async (ctx: any) => ctx.db.patch(ids.admin, { isActive: false }));
    await expect(c.query(api.accounts.list, {})).rejects.toThrow();
  });
  it('operator dengan izin Lihat saja: boleh baca, tidak boleh buat/posting/batal; tidak boleh urus pengguna', async () => {
    const { t, c, ids, buy, sell } = await fixture();
    const gid = await c.mutation(api.accessGroups.create, { name: 'Pengawas', modules: ['penjualan'], permissions: [{ resource: 'penjualan.faktur', canView: true, canCreate: false, canUpdate: false, canDelete: false }] });
    const op = await asOperator(t, 'view@uji.id', gid);
    await buy('2026-12-01', 5, 100000); const s = await sell('2026-12-02', 1, false);
    await expect(op.query(api.sales.list, { type: 'invoice' })).resolves.toBeTruthy();
    await expect(op.mutation(api.sales.create, { type: 'invoice', contactId: ids.cust, date: '2026-12-02', lines: [{ description: 'x', quantityMilli: 1000, unitPriceMinor: 1, discountMinor: 0 }] })).rejects.toThrow();
    await expect(op.mutation(api.sales.post, { id: s })).rejects.toThrow();
    await expect(op.mutation(api.sales.voidInvoice, { id: s, reason: 'x' })).rejects.toThrow();
    await expect(op.query(api.purchases.list, { type: 'purchase_invoice' })).rejects.toThrow();     // modul lain tertutup
    await expect(op.query(api.users.list, {})).rejects.toThrow();
    await expect(op.mutation(api.users.create, { name: 'X', email: 'x@y.id', accessType: 'administrator' })).rejects.toThrow();
  });
  it('operator berizin Buat tapi modul tidak Aktif ditolak', async () => {
    const { t, c } = await fixture();
    const gid = await c.mutation(api.accessGroups.create, { name: 'NonAktif', modules: [], permissions: [{ resource: 'penjualan.faktur', canView: true, canCreate: true, canUpdate: true, canDelete: true }] });
    const op = await asOperator(t, 'na@uji.id', gid);
    await expect(op.query(api.sales.list, { type: 'invoice' })).rejects.toThrow();
  });
  it('proteksi administrator: tidak bisa menonaktifkan diri / menurunkan administrator terakhir; hanya admin membatalkan penutupan', async () => {
    const { t, c, ids } = await fixture();
    await expect(c.mutation(api.users.setActive, { id: ids.admin, isActive: false })).rejects.toThrow();
    await expect(c.mutation(api.users.update, { id: ids.admin, name: 'A', accessType: 'operator' })).rejects.toThrow();
    const gid = await c.mutation(api.accessGroups.create, { name: 'G', modules: ['buku_besar'], permissions: [{ resource: 'buku_besar.penutupan_buku', canView: true, canCreate: true, canUpdate: true, canDelete: true }] });
    const op = await asOperator(t, 'g@uji.id', gid);
    await expect(op.mutation(api.users.resetAccess, { id: ids.admin })).rejects.toThrow();
  });
  it('akses grup tidak boleh dihapus selagi dipakai; matriks dinormalisasi', async () => {
    const { t, c } = await fixture();
    const gid = await c.mutation(api.accessGroups.create, { name: 'Dipakai', modules: ['laporan'], permissions: [{ resource: 'laporan.laporan_keuangan', canView: false, canCreate: true, canUpdate: true, canDelete: true }] });
    await asOperator(t, 'p@uji.id', gid);
    await expect(c.mutation(api.accessGroups.remove, { id: gid })).rejects.toThrow();
    const g = (await c.query(api.accessGroups.list, {})).find((x: any) => x._id === gid);
    expect(g!.permissions).toEqual([]);   // Laporan hanya punya aksi Lihat; Buat/Ubah/Hapus dibuang, baris kosong hilang
    await expect(c.mutation(api.accessGroups.create, { name: 'Salah', modules: ['tidak_ada'], permissions: [] })).rejects.toThrow();
  });
});

describe('pemindaian statis: setiap fungsi publik wajib punya penjagaan', () => {
  const dir = join(__dirname, '../../convex');
  const GUARDS = ['requirePermission(', 'requireAnyPermission(', 'requireAdministrator(', 'requireActiveUser(', 'getActiveUserOrNull(', 'getAuthUserId('];
  const ALLOW = new Set(['auth.ts', 'company.ts']);       // auth: pustaka; company.publicInfo: publik minimal (nama perusahaan + status setup)
  it('tidak ada query/mutation/action publik tanpa guard', () => {
    const offenders: string[] = [];
    for (const f of readdirSync(dir).filter(x => x.endsWith('.ts') && !ALLOW.has(x))) {
      const src = readFileSync(join(dir, f), 'utf8');
      const parts = src.split(/\nexport const (\w+) = (query|mutation|action)\(/);
      for (let i = 1; i < parts.length; i += 3) {
        const name = parts[i], body = parts[i + 2].split(/\nexport /)[0];
        if (!GUARDS.some(g => body.includes(g)) && !/loadDoc\(|requireBank\(|checkAccess\(/.test(body)) offenders.push(`${f}:${name}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
