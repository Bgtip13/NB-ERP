// @vitest-environment edge-runtime
import { describe, it, expect } from 'vitest';
import { api } from '../../convex/_generated/api';
import { fixture, asOperator } from './setup';

const invoice = (ids: any, extra: any = {}) => ({
  type: 'invoice' as const, contactId: ids.cust, date: '2026-12-02',
  lines: [{ itemId: ids.item, description: 'Barang A', quantityMilli: 1000, unitPriceMinor: 150000, discountMinor: 0 }],
  ...extra,
});

describe('v1.8 Penomoran', () => {
  it('awalan & panjang nomor kustom dipakai nomor berikutnya; reset kembali ke bawaan', async () => {
    const { c, ids } = await fixture();
    await c.mutation(api.numbering.update, { key: 'sales_invoice', prefix: 'inv-', width: 5 });
    const first = await c.mutation(api.sales.create, invoice(ids));
    expect(first.number).toBe('INV-00001');

    const list = await c.query(api.numbering.list, {});
    const inv = list.find((r: any) => r.key === 'sales_invoice')!;
    expect(inv.prefix).toBe('INV-');
    expect(inv.width).toBe(5);
    expect(inv.used).toBe(1);

    await c.mutation(api.numbering.reset, { key: 'sales_invoice' });
    const second = await c.mutation(api.sales.create, invoice(ids));
    expect(second.number).toBe('FKT-0002');
  });

  it('menolak awalan/panjang tidak valid dan kunci tak dikenal', async () => {
    const { c } = await fixture();
    await expect(c.mutation(api.numbering.update, { key: 'sales_invoice', prefix: 'A B', width: 4 })).rejects.toThrow('Awalan');
    await expect(c.mutation(api.numbering.update, { key: 'sales_invoice', prefix: 'FKT-', width: 2 })).rejects.toThrow('Panjang');
    await expect(c.mutation(api.numbering.update, { key: 'tidak_ada', prefix: 'X-', width: 4 })).rejects.toThrow('tidak dikenal');
  });

  it('operator tanpa izin Penomoran ditolak', async () => {
    const { t, c } = await fixture();
    const gid = await c.mutation(api.accessGroups.create, { name: 'Kasir2', modules: ['kas_bank'], permissions: [{ resource: 'kas_bank.penerimaan', canView: true, canCreate: true, canUpdate: false, canDelete: false }] });
    const op = await asOperator(t, 'kasir2@uji.id', gid);
    await expect(op.query(api.numbering.list, {})).rejects.toThrow();
    await expect(op.mutation(api.numbering.update, { key: 'cash_in', prefix: 'X-', width: 4 })).rejects.toThrow();
  });
});

describe('v1.8 Log Aktivitas', () => {
  it('memuat aktivitas dengan nama pelaku, filter jenis data, dan pencarian', async () => {
    const { c } = await fixture();
    const res = await c.query(api.audit.list, { from: '2000-01-01', to: '2100-12-31' });
    expect(res.rows.length).toBeGreaterThan(0);
    expect(res.rows.every((r: any) => r.actorName === 'Admin Uji')).toBe(true);
    const acc = await c.query(api.audit.list, { entityType: 'account' });
    expect(acc.rows.length).toBeGreaterThan(0);
    expect(acc.rows.every((r: any) => r.entityType === 'account')).toBe(true);
    const searched = await c.query(api.audit.list, { search: 'seed' });
    expect(searched.rows.length).toBeGreaterThan(0);
  });

  it('izin laporan.audit_trail atau perusahaan.log_aktivitas sama-sama boleh; tanpa izin ditolak', async () => {
    const { t, c } = await fixture();
    const gid = await c.mutation(api.accessGroups.create, { name: 'Auditor', modules: ['laporan'], permissions: [{ resource: 'laporan.audit_trail', canView: true, canCreate: false, canUpdate: false, canDelete: false }] });
    const auditor = await asOperator(t, 'auditor@uji.id', gid);
    await expect(auditor.query(api.audit.list, {})).resolves.toBeTruthy();

    const gid2 = await c.mutation(api.accessGroups.create, { name: 'Kasir3', modules: ['kas_bank'], permissions: [{ resource: 'kas_bank.penerimaan', canView: true, canCreate: true, canUpdate: false, canDelete: false }] });
    const op = await asOperator(t, 'kasir3@uji.id', gid2);
    await expect(op.query(api.audit.list, {})).rejects.toThrow();
  });
});

describe('v1.8 Syarat Pembayaran', () => {
  it('seed umum, satu default, dan dipakai kontak (hari mengikuti master)', async () => {
    const { c, ids } = await fixture();
    const n = await c.mutation(api.paymentTerms.seedDefaults, {});
    expect(n).toBe(5);
    let rows = await c.query(api.paymentTerms.list, {});
    expect(rows.find((r: any) => r.name === 'Tunai')!.isDefault).toBe(true);

    const net90 = await c.mutation(api.paymentTerms.create, { name: 'NET 90', days: 90, isDefault: true });
    rows = await c.query(api.paymentTerms.list, {});
    expect(rows.filter((r: any) => r.isDefault)).toHaveLength(1);
    expect(rows.find((r: any) => r._id === net90)!.isDefault).toBe(true);

    const cust = await c.mutation(api.contacts.create, {
      type: 'customer', name: 'PT Termin', paymentTermDays: 0, paymentTermId: net90,
    });
    const saved = (await c.query(api.contacts.list, { type: 'customer' })).find((x: any) => x._id === cust)!;
    expect(saved.paymentTermDays).toBe(90);
    expect(saved.paymentTermId).toBe(net90);

    await expect(c.mutation(api.paymentTerms.remove, { id: net90 })).rejects.toThrow('dipakai');
    const tunai = rows.find((r: any) => r.name === 'Tunai')!;
    await c.mutation(api.paymentTerms.remove, { id: tunai._id });
    void ids;
  });

  it('menolak nama ganda, hari di luar 0–365, dan syarat nonaktif', async () => {
    const { c } = await fixture();
    await c.mutation(api.paymentTerms.create, { name: 'NET 30', days: 30, isDefault: false });
    await expect(c.mutation(api.paymentTerms.create, { name: 'NET 30', days: 30, isDefault: false })).rejects.toThrow('sudah digunakan');
    await expect(c.mutation(api.paymentTerms.create, { name: 'X', days: 400, isDefault: false })).rejects.toThrow('0–365');
    const id = await c.mutation(api.paymentTerms.create, { name: 'NET 7', days: 7, isDefault: false });
    await c.mutation(api.paymentTerms.setActive, { id, isActive: false });
    await expect(c.mutation(api.contacts.create, { type: 'customer', name: 'PT X', paymentTermDays: 0, paymentTermId: id })).rejects.toThrow('tidak valid');
  });
});

describe('v1.8 Preferensi', () => {
  it('gudang & pajak default dipakai formulir dan server (gudang)', async () => {
    const { c, ids } = await fixture();
    await c.mutation(api.preferences.update, {
      defaultWarehouseId: ids.wh, defaultSalesTaxCodeId: ids.taxPPN11, defaultPurchaseTaxCodeId: ids.taxPPNM11,
    });
    const sale = await c.query(api.sales.formOptions, { type: 'invoice' });
    expect((sale as any).defaults.warehouseId).toBe(ids.wh);
    expect((sale as any).defaults.taxCodeId).toBe(ids.taxPPN11);
    const purchase = await c.query(api.purchases.formOptions, { type: 'purchase_invoice' });
    expect((purchase as any).defaults.taxCodeId).toBe(ids.taxPPNM11);

    const doc = await c.mutation(api.sales.create, invoice(ids));
    const saved = await c.query(api.sales.get, { id: doc.id });
    expect((saved as any).warehouseId).toBe(ids.wh);
  });

  it('menolak pajak dengan jenis salah dan operator tanpa izin', async () => {
    const { t, c, ids } = await fixture();
    await expect(c.mutation(api.preferences.update, { defaultSalesTaxCodeId: ids.taxPPNM11 })).rejects.toThrow('PPN Keluaran');
    await expect(c.mutation(api.preferences.update, { defaultPurchaseTaxCodeId: ids.taxPPN11 })).rejects.toThrow('PPN Masukan');
    const gid = await c.mutation(api.accessGroups.create, { name: 'Gudang2', modules: ['persediaan'], permissions: [{ resource: 'persediaan.gudang', canView: true, canCreate: false, canUpdate: false, canDelete: false }] });
    const op = await asOperator(t, 'g2@uji.id', gid);
    await expect(op.query(api.preferences.get, {})).rejects.toThrow();
  });
});

describe('v1.8 Mata Uang dasar', () => {
  it('dapat diubah sebelum transaksi; terkunci setelah transaksi (lewat dua jalur)', async () => {
    const { c, buy } = await fixture();
    await c.mutation(api.currencies.setBase, { currency: 'usd' });
    expect((await c.query(api.currencies.get, {})).currency).toBe('USD');
    await buy('2026-12-01', 1, 100000);
    expect((await c.query(api.currencies.get, {})).hasTransactions).toBe(true);
    await expect(c.mutation(api.currencies.setBase, { currency: 'EUR' })).rejects.toThrow('tidak dapat diubah');
    await expect(c.mutation(api.company.update, {
      name: 'PT X', currency: 'SGD', timezone: 'Asia/Jakarta', fiscalYearStartMonth: 1,
    })).rejects.toThrow('tidak dapat diubah');
  });

  it('menolak kode mata uang tidak valid dan operator tanpa izin', async () => {
    const { t, c } = await fixture();
    await expect(c.mutation(api.currencies.setBase, { currency: 'RUPIAH' })).rejects.toThrow('3 huruf');
    const gid = await c.mutation(api.accessGroups.create, { name: 'Kasir4', modules: ['kas_bank'], permissions: [{ resource: 'kas_bank.penerimaan', canView: true, canCreate: true, canUpdate: false, canDelete: false }] });
    const op = await asOperator(t, 'kasir4@uji.id', gid);
    await expect(op.query(api.currencies.get, {})).rejects.toThrow();
    await expect(op.mutation(api.currencies.setBase, { currency: 'USD' })).rejects.toThrow();
  });
});
