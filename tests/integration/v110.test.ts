import { describe, it, expect } from 'vitest';
import { api } from '../../convex/_generated/api';
import { fixture } from './setup';

// v1.10 — Penerimaan Barang terpisah dari faktur, Permintaan Pembelian,
// Pengiriman Pesanan, Kontak Person, dan Alamat Pengiriman.
describe('v1.10 Kontak Person & Alamat Pengiriman', () => {
  it('menyimpan beberapa kontak person; hanya satu yang utama', async () => {
    const { c, ids } = await fixture();
    const a = await c.mutation(api.contactDetails.createPerson, { contactId: ids.cust, name: 'Budi', position: 'Purchasing', phone: '0811', isPrimary: true });
    const b = await c.mutation(api.contactDetails.createPerson, { contactId: ids.cust, name: 'Sari', email: 'sari@contoh.id', isPrimary: true });
    const rows = await c.query(api.contactDetails.listPersons, { contactId: ids.cust });
    expect(rows).toHaveLength(2);
    expect(rows.find(r => r._id === a)?.isPrimary).toBe(false);
    expect(rows.find(r => r._id === b)?.isPrimary).toBe(true);
    expect(rows.find(r => r._id === b)?.contactName).toBe('PT Pelanggan');
    await expect(c.mutation(api.contactDetails.createPerson, { contactId: ids.cust, name: 'X', email: 'bukan-email' })).rejects.toThrow();
  });

  it('alamat pengiriman per pelanggan dan alamat utama tunggal', async () => {
    const { c, ids } = await fixture();
    const a = await c.mutation(api.contactDetails.createAddress, { contactId: ids.cust, label: 'Kantor Pusat', address: 'Jl. Sudirman 1', city: 'Jakarta', isDefault: true });
    const b = await c.mutation(api.contactDetails.createAddress, { contactId: ids.cust, label: 'Gudang Bandung', address: 'Jl. Asia Afrika 2', isDefault: true });
    const rows = await c.query(api.contactDetails.listAddresses, { contactId: ids.cust });
    expect(rows).toHaveLength(2);
    expect(rows.find(r => r._id === a)?.isDefault).toBe(false);
    expect(rows.find(r => r._id === b)?.isDefault).toBe(true);
    await c.mutation(api.contactDetails.setAddressActive, { id: b, isActive: false });
    expect(await c.query(api.contactDetails.listAddresses, { contactId: ids.cust })).toHaveLength(1);
  });
});

describe('v1.10 Permintaan Pembelian', () => {
  it('alur Draf → Diajukan → Disetujui → Pesanan Pembelian', async () => {
    const { c, ids } = await fixture();
    const pr = await c.mutation(api.purchaseRequests.create, {
      contactId: ids.supp, warehouseId: ids.wh, date: '2026-12-01', reference: 'Kebutuhan stok Desember',
      lines: [{ itemId: ids.item, description: 'Barang A', quantityMilli: 5000, unitPriceMinor: 100000, discountMinor: 0 }],
    });
    expect(pr.number).toBe('PR-0001');
    await expect(c.mutation(api.purchaseRequests.convert, { id: pr.id })).rejects.toThrow();
    await c.mutation(api.purchaseRequests.setStatus, { id: pr.id, to: 'submitted' });
    await c.mutation(api.purchaseRequests.setStatus, { id: pr.id, to: 'approved' });
    const po = await c.mutation(api.purchaseRequests.convert, { id: pr.id });
    expect(po.number).toBe('PO-0001');
    const saved = await c.query(api.purchases.get, { id: po.id });
    expect(saved.lines).toHaveLength(1);
    expect(saved.status).toBe('draft');
    expect((await c.query(api.purchaseRequests.get, { id: pr.id })).status).toBe('converted');
    await expect(c.mutation(api.purchaseRequests.convert, { id: pr.id })).rejects.toThrow();
  });

  it('menolak permintaan tanpa keterangan dan transisi status yang tidak sah', async () => {
    const { c, ids } = await fixture();
    await expect(c.mutation(api.purchaseRequests.create, {
      date: '2026-12-01', reference: '  ',
      lines: [{ itemId: ids.item, description: 'Barang A', quantityMilli: 1000, unitPriceMinor: 1, discountMinor: 0 }],
    })).rejects.toThrow();
    const pr = await c.mutation(api.purchaseRequests.create, {
      date: '2026-12-01', reference: 'x',
      lines: [{ itemId: ids.item, description: 'Barang A', quantityMilli: 1000, unitPriceMinor: 1, discountMinor: 0 }],
    });
    await expect(c.mutation(api.purchaseRequests.setStatus, { id: pr.id, to: 'approved' })).rejects.toThrow();
  });
});

describe('v1.10 Penerimaan Barang terpisah dari faktur', () => {
  it('posting penerimaan menambah stok dan mengkredit 2150; faktur dari penerimaan tidak menambah stok lagi', async () => {
    const { t, c, ids, stock } = await fixture();
    const gr = await c.mutation(api.goodsReceipts.create, {
      contactId: ids.supp, warehouseId: ids.wh, date: '2026-12-02', reference: 'SJ-Pemasok-1',
      lines: [{ itemId: ids.item, description: 'Barang A', quantityMilli: 10000, unitPriceMinor: 100000, discountMinor: 0 }],
    });
    await c.mutation(api.goodsReceipts.post, { id: gr.id });
    const s1 = await stock();
    expect(s1.quantityMilli).toBe(10000);
    expect(s1.valueMinor).toBe(1000000);

    const acct = async (code: string) => {
      const rows = await t.run(async (ctx: any) => ctx.db.query('journalLines').collect());
      const accounts = await c.query(api.accounts.list, {});
      const id = accounts.find((a: any) => a.code === code)!._id as string;
      return rows.filter((l: any) => l.accountId === id).reduce((s: number, l: any) => s + l.debitMinor - l.creditMinor, 0);
    };
    expect(await acct('1300')).toBe(1000000);
    expect(await acct('2150')).toBe(-1000000);

    const inv = await c.mutation(api.goodsReceipts.convert, { id: gr.id });
    await c.mutation(api.purchases.post, { id: inv.id });
    const s2 = await stock();
    expect(s2.quantityMilli).toBe(10000);                 // tidak dobel
    expect(await acct('2150')).toBe(0);                   // GRNI lunas oleh faktur
    expect(await acct('2100')).toBe(-1000000);
    expect(await acct('1300')).toBe(1000000);
  });

  it('penerimaan hanya untuk barang persediaan dan pembatalan mengembalikan stok', async () => {
    const { c, ids, stock } = await fixture();
    const svc = await c.mutation(api.items.create, { name: 'Jasa Pasang', itemType: 'service', unit: 'Pcs', salesPriceMinor: 0, purchasePriceMinor: 0 });
    await expect(c.mutation(api.goodsReceipts.create, {
      contactId: ids.supp, warehouseId: ids.wh, date: '2026-12-02',
      lines: [{ itemId: svc, description: 'Jasa', quantityMilli: 1000, unitPriceMinor: 1000, discountMinor: 0 }],
    })).rejects.toThrow();
    const gr = await c.mutation(api.goodsReceipts.create, {
      contactId: ids.supp, warehouseId: ids.wh, date: '2026-12-02',
      lines: [{ itemId: ids.item, description: 'Barang A', quantityMilli: 3000, unitPriceMinor: 100000, discountMinor: 0 }],
    });
    await c.mutation(api.goodsReceipts.post, { id: gr.id });
    expect((await stock()).quantityMilli).toBe(3000);
    await c.mutation(api.goodsReceipts.voidReceipt, { id: gr.id, reason: 'salah input' });
    expect((await stock()).quantityMilli).toBe(0);
  });
});

describe('v1.10 Pengiriman Pesanan', () => {
  it('posting pengiriman mengurangi stok dan menjurnal HPP; faktur dari pengiriman tidak mengurangi stok lagi', async () => {
    const { t, c, ids, buy, stock } = await fixture();
    await buy('2026-12-01', 10, 100000);
    const sj = await c.mutation(api.deliveries.create, {
      contactId: ids.cust, warehouseId: ids.wh, date: '2026-12-03',
      lines: [{ itemId: ids.item, description: 'Barang A', quantityMilli: 4000, unitPriceMinor: 150000, discountMinor: 0 }],
    });
    await c.mutation(api.deliveries.post, { id: sj.id });
    const s1 = await stock();
    expect(s1.quantityMilli).toBe(6000);
    expect(s1.valueMinor).toBe(600000);

    const cogsLines = await t.run(async (ctx: any) => ctx.db.query('journalLines').collect());
    const accounts = await c.query(api.accounts.list, {});
    const hpp = accounts.find((a: any) => a.code === '5100')!._id as string;
    expect(cogsLines.filter((l: any) => l.accountId === hpp).reduce((s: number, l: any) => s + l.debitMinor, 0)).toBe(400000);

    const inv = await c.mutation(api.deliveries.convert, { id: sj.id });
    await c.mutation(api.sales.post, { id: inv.id });
    expect((await stock()).quantityMilli).toBe(6000);       // tidak dobel
    const sisaHpp = (await t.run(async (ctx: any) => ctx.db.query('journalLines').collect()))
      .filter((l: any) => l.accountId === hpp).reduce((s: number, l: any) => s + l.debitMinor, 0);
    expect(sisaHpp).toBe(400000);
  });
});
