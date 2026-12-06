// @vitest-environment edge-runtime
import { describe, it, expect } from 'vitest';
import { api } from '../../convex/_generated/api';
import { fixture, asOperator } from './setup';

describe('v1.7 Daftar Akun', () => {
  it('membuat, mengubah, dan menolak kode ganda', async () => {
    const { c } = await fixture();
    const id = await c.mutation(api.accounts.create, { code: '1130', name: 'Bank Mandiri', type: 'asset', isControl: false });
    await expect(c.mutation(api.accounts.create, { code: '1130', name: 'Duplikat', type: 'asset', isControl: false })).rejects.toThrow('sudah digunakan');
    const created = (await c.query(api.accounts.list, {})).find((a: any) => a._id === id)!;
    expect(created.normalBalance).toBe('debit');

    await c.mutation(api.accounts.update, { id, code: '1131', name: 'Bank Mandiri Operasional', type: 'asset', isControl: true });
    const updated = (await c.query(api.accounts.list, {})).find((a: any) => a._id === id)!;
    expect(updated.code).toBe('1131');
    expect(updated.name).toBe('Bank Mandiri Operasional');
    expect(updated.isControl).toBe(true);
  });

  it('menolak induk diri sendiri/siklus dan mengunci jenis akun yang sudah dipakai jurnal', async () => {
    const { c, ids, buy } = await fixture();
    const parent = await c.mutation(api.accounts.create, { code: '1900', name: 'Aset Lain', type: 'asset', isControl: true });
    const child = await c.mutation(api.accounts.create, { code: '1910', name: 'Aset Lain-lain', type: 'asset', parentId: parent, isControl: false });
    await expect(c.mutation(api.accounts.update, { id: parent, code: '1900', name: 'Aset Lain', type: 'asset', parentId: parent, isControl: true })).rejects.toThrow('dirinya sendiri');
    await expect(c.mutation(api.accounts.update, { id: parent, code: '1900', name: 'Aset Lain', type: 'asset', parentId: child, isControl: true })).rejects.toThrow('siklus');
    // Jenis akun bebas diubah selama belum dipakai jurnal.
    await c.mutation(api.accounts.update, { id: child, code: '1910', name: 'Aset Lain-lain', type: 'expense', isControl: false });
    // Akun 1300 sudah dipakai jurnal pembelian → jenis terkunci.
    await buy('2026-12-01', 1, 100000);
    await expect(c.mutation(api.accounts.update, { id: ids.acc1300, code: '1300', name: 'Persediaan', type: 'expense', isControl: false })).rejects.toThrow('sudah dipakai dalam jurnal');
  });

  it('hapus hanya bila belum dipakai; akun terpakai harus dinonaktifkan', async () => {
    const { c, buy } = await fixture();
    const id = await c.mutation(api.accounts.create, { code: '1190', name: 'Akun Uji', type: 'asset', isControl: false });
    await c.mutation(api.accounts.remove, { id });
    expect((await c.query(api.accounts.list, {})).some((a: any) => a._id === id)).toBe(false);

    await buy('2026-12-01', 1, 100000);
    await expect(c.mutation(api.accounts.remove, { id: (await c.query(api.accounts.list, {})).find((a: any) => a.code === '1300')!._id })).rejects.toThrow('jurnal');
    await expect(c.mutation(api.accounts.setActive, { id: (await c.query(api.accounts.list, {})).find((a: any) => a.code === '1300')!._id, isActive: false })).rejects.toThrow('tidak dapat dinonaktifkan');
  });

  it('operator tanpa izin Daftar Akun ditolak', async () => {
    const { t, c } = await fixture();
    const gid = await c.mutation(api.accessGroups.create, { name: 'Gudang Saja', modules: ['persediaan'], permissions: [{ resource: 'persediaan.gudang', canView: true, canCreate: false, canUpdate: false, canDelete: false }] });
    const op = await asOperator(t, 'gudang@uji.id', gid);
    await expect(op.query(api.accounts.list, {})).rejects.toThrow();
    await expect(op.mutation(api.accounts.update, { id: (await c.query(api.accounts.list, {}))[0]._id, code: 'X', name: 'X', type: 'asset', isControl: false })).rejects.toThrow();
  });
});

describe('v1.7 Periode Akuntansi', () => {
  it('menolak periode bertumpang tindih dan penutupan ganda', async () => {
    const { c } = await fixture();
    const id = await c.mutation(api.periods.create, { name: '2026', startDate: '2026-01-01', endDate: '2026-12-31' });
    await expect(c.mutation(api.periods.create, { name: 'Q4', startDate: '2026-10-01', endDate: '2026-12-31' })).rejects.toThrow('bertumpang tindih');
    await c.mutation(api.periods.close, { id });
    await expect(c.mutation(api.periods.close, { id })).rejects.toThrow('sudah ditutup');
    const rows = await c.query(api.periods.list, {});
    expect(rows.find((p: any) => p._id === id)!.status).toBe('closed');
  });

  it('menolak rentang tidak valid', async () => {
    const { c } = await fixture();
    await expect(c.mutation(api.periods.create, { name: 'X', startDate: '2026-02-30', endDate: '2026-03-01' })).rejects.toThrow();
    await expect(c.mutation(api.periods.create, { name: 'X', startDate: '2026-05-01', endDate: '2026-04-01' })).rejects.toThrow();
  });
});

describe('v1.7 Saldo Awal', () => {
  it('mencatat saldo awal seimbang dengan nomor otomatis SA-0001 dan menampilkan rinciannya', async () => {
    const { c, ids } = await fixture();
    const res = await c.mutation(api.openingBalances.set, {
      date: '2026-01-01', memo: 'Saldo awal',
      lines: [
        { accountId: ids.acc1120, debitMinor: 10_000_000, creditMinor: 0 },
        { accountId: ids.acc3100, debitMinor: 0, creditMinor: 10_000_000 },
      ],
    });
    expect(res.number).toBe('SA-0001');
    expect(res.debit).toBe(10_000_000);
    const d = await c.query(api.openingBalances.detail, {});
    expect(d.isSet).toBe(true);
    expect(d.entry!.number).toBe('SA-0001');
    expect(d.lines).toHaveLength(2);
    expect(d.lines.find((l: any) => l.code === '1120')!.debitMinor).toBe(10_000_000);
    await expect(c.mutation(api.openingBalances.set, {
      date: '2026-01-02', memo: 'Ulang',
      lines: [{ accountId: ids.acc1120, debitMinor: 1, creditMinor: 0 }, { accountId: ids.acc3100, debitMinor: 0, creditMinor: 1 }],
    })).rejects.toThrow('sudah pernah dicatat');
  });

  it('menolak tidak seimbang, baris ganda, dan akun tidak aktif', async () => {
    const { c, ids } = await fixture();
    const base = { date: '2026-01-01', memo: 'x' };
    await expect(c.mutation(api.openingBalances.set, { ...base, lines: [
      { accountId: ids.acc1120, debitMinor: 100, creditMinor: 0 }, { accountId: ids.acc3100, debitMinor: 0, creditMinor: 90 },
    ] })).rejects.toThrow('harus sama');
    await expect(c.mutation(api.openingBalances.set, { ...base, lines: [
      { accountId: ids.acc1120, debitMinor: 100, creditMinor: 0 }, { accountId: ids.acc1120, debitMinor: 0, creditMinor: 100 },
    ] })).rejects.toThrow('lebih dari satu baris');
    await c.mutation(api.accounts.setActive, { id: ids.acc3100, isActive: false });
    await expect(c.mutation(api.openingBalances.set, { ...base, lines: [
      { accountId: ids.acc1120, debitMinor: 100, creditMinor: 0 }, { accountId: ids.acc3100, debitMinor: 0, creditMinor: 100 },
    ] })).rejects.toThrow('tidak aktif');
  });

  it('operator dengan izin Saldo Awal dapat membaca akun tanpa izin Daftar Akun', async () => {
    const { t, c } = await fixture();
    const gid = await c.mutation(api.accessGroups.create, {
      name: 'Pembukuan Awal', modules: ['buku_besar'],
      permissions: [{ resource: 'buku_besar.saldo_awal', canView: true, canCreate: true, canUpdate: false, canDelete: false }],
    });
    const op = await asOperator(t, 'awal@uji.id', gid);
    await expect(op.query(api.openingBalances.accountOptions, {})).resolves.toBeTruthy();
    await expect(op.query(api.accounts.list, {})).rejects.toThrow();
  });
});

describe('v1.7 Info Perusahaan', () => {
  it('menyimpan identitas dan menolak NPWP/email/mata uang tidak valid', async () => {
    const { c } = await fixture();
    await c.mutation(api.company.update, {
      name: 'PT Uji Sejahtera', legalName: 'PT Uji Sejahtera', taxNumber: '01.234.567.8-901.000',
      address: 'Jakarta', phone: '021-555', email: 'admin@uji.id', currency: 'idr',
      timezone: 'Asia/Jakarta', fiscalYearStartMonth: 1,
    });
    const d = await c.query(api.company.get, {});
    expect(d!.name).toBe('PT Uji Sejahtera');
    expect(d!.taxNumber).toBe('012345678901000');
    expect(d!.currency).toBe('IDR');

    await expect(c.mutation(api.company.update, {
      name: 'X', taxNumber: '12345', currency: 'IDR', timezone: 'Asia/Jakarta', fiscalYearStartMonth: 1,
    })).rejects.toThrow('NPWP');
    await expect(c.mutation(api.company.update, {
      name: 'X', email: 'bukan-email', currency: 'IDR', timezone: 'Asia/Jakarta', fiscalYearStartMonth: 1,
    })).rejects.toThrow('email');
    await expect(c.mutation(api.company.update, {
      name: 'X', currency: 'RUPIAH', timezone: 'Asia/Jakarta', fiscalYearStartMonth: 1,
    })).rejects.toThrow('Mata uang');
    await expect(c.mutation(api.company.update, {
      name: 'X', currency: 'IDR', timezone: 'Bukan/Zona', fiscalYearStartMonth: 1,
    })).rejects.toThrow('Zona waktu');
    await expect(c.mutation(api.company.update, {
      name: 'X', currency: 'IDR', timezone: 'Asia/Jakarta', fiscalYearStartMonth: 13,
    })).rejects.toThrow('Bulan awal');
  });

  it('operator tanpa izin Info Perusahaan ditolak', async () => {
    const { t, c } = await fixture();
    const gid = await c.mutation(api.accessGroups.create, { name: 'Kasir', modules: ['kas_bank'], permissions: [{ resource: 'kas_bank.penerimaan', canView: true, canCreate: true, canUpdate: false, canDelete: false }] });
    const op = await asOperator(t, 'kasir@uji.id', gid);
    await expect(op.query(api.company.get, {})).rejects.toThrow();
    await expect(op.mutation(api.company.update, { name: 'X', currency: 'IDR', timezone: 'Asia/Jakarta', fiscalYearStartMonth: 1 })).rejects.toThrow();
  });
});
