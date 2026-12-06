// @vitest-environment edge-runtime
import { describe, it, expect } from 'vitest';
import { api } from '../../convex/_generated/api';
import { fixture, asOperator } from './setup';

const range = (startDate: string, endDate: string) => ({ startDate, endDate });

describe('v1.9 Penjualan & Pembelian per pelanggan/pemasok dan per barang', () => {
  it('menjumlahkan faktur bersih retur per pelanggan dan per barang', async () => {
    const { c, ids, buy, sell } = await fixture();
    await buy('2026-11-01', 10, 100000);           // stok untuk penjualan
    const inv = await sell('2026-11-05', 4);        // 4 × 150.000 = 600.000
    const doc = await c.query(api.sales.get, { id: inv });
    await c.mutation(api.returns.create, {
      type: 'sales_return', invoiceId: inv, date: '2026-11-10',
      lines: [{ lineId: doc.lines[0]._id, quantityMilli: 1000 }],   // retur 1 unit = 150.000
    });

    const byContact = await c.query(api.tradeReports.summary, { side: 'sales', by: 'contact', ...range('2026-11-01', '2026-11-30') });
    expect(byContact.rows).toHaveLength(1);
    expect(byContact.rows[0].label).toBe('PT Pelanggan');
    expect(byContact.rows[0].docCount).toBe(1);
    expect(byContact.rows[0].returnCount).toBe(1);
    expect(byContact.rows[0].netMinor).toBe(450000);
    expect(byContact.rows[0].totalMinor).toBe(450000);
    expect(byContact.rows[0].returnMinor).toBe(150000);
    expect(byContact.totals.totalMinor).toBe(450000);

    const byItem = await c.query(api.tradeReports.summary, { side: 'sales', by: 'item', ...range('2026-11-01', '2026-11-30') });
    expect(byItem.rows).toHaveLength(1);
    expect(byItem.rows[0].quantityMilli).toBe(3000);
    expect(byItem.rows[0].netMinor).toBe(450000);

    const empty = await c.query(api.tradeReports.summary, { side: 'sales', by: 'item', ...range('2027-01-01', '2027-01-31') });
    expect(empty.rows).toHaveLength(0);
    expect(empty.totals.totalMinor).toBe(0);
    void ids;
  });

  it('laporan pembelian memakai pemasok dan barang yang sama, hanya dokumen Diposting', async () => {
    const { c, ids, buy } = await fixture();
    await buy('2026-11-02', 10, 100000);
    // Draf faktur pembelian tidak boleh ikut dihitung.
    await c.mutation(api.purchases.create, {
      type: 'purchase_invoice', contactId: ids.supp, warehouseId: ids.wh, date: '2026-11-03',
      lines: [{ itemId: ids.item, description: 'Barang A', quantityMilli: 5000, unitPriceMinor: 100000, discountMinor: 0 }],
    });

    const bySupplier = await c.query(api.tradeReports.summary, { side: 'purchase', by: 'contact', ...range('2026-11-01', '2026-11-30') });
    expect(bySupplier.rows).toHaveLength(1);
    expect(bySupplier.rows[0].label).toBe('PT Pemasok');
    expect(bySupplier.rows[0].docCount).toBe(1);
    expect(bySupplier.rows[0].totalMinor).toBe(1000000);

    const byItem = await c.query(api.tradeReports.summary, { side: 'purchase', by: 'item', ...range('2026-11-01', '2026-11-30') });
    expect(byItem.rows[0].quantityMilli).toBe(10000);
    expect(byItem.rows[0].netMinor).toBe(1000000);
  });

  it('menolak rentang terbalik dan operator tanpa izin laporan terkait', async () => {
    const { t, c } = await fixture();
    await expect(c.query(api.tradeReports.summary, { side: 'sales', by: 'contact', startDate: '2026-12-31', endDate: '2026-01-01' })).rejects.toThrow('Rentang');
    const gid = await c.mutation(api.accessGroups.create, { name: 'KasirLaporan', modules: ['kas_bank'], permissions: [{ resource: 'kas_bank.penerimaan', canView: true, canCreate: true, canUpdate: false, canDelete: false }] });
    const op = await asOperator(t, 'kl@uji.id', gid);
    await expect(op.query(api.tradeReports.summary, { side: 'sales', by: 'contact', ...range('2026-01-01', '2026-12-31') })).rejects.toThrow();
    await expect(op.query(api.tradeReports.summary, { side: 'purchase', by: 'contact', ...range('2026-01-01', '2026-12-31') })).rejects.toThrow();
  });
});

describe('v1.9 Mutasi Persediaan', () => {
  it('memisahkan saldo awal, masuk, keluar, dan saldo akhir per rentang', async () => {
    const { c, buy, sell } = await fixture();
    await buy('2026-11-01', 10, 100000);
    await sell('2026-11-05', 4);
    await buy('2026-12-01', 5, 100000);

    const nov = await c.query(api.inventory.movementSummary, range('2026-11-01', '2026-11-30'));
    expect(nov.rows).toHaveLength(1);
    expect(nov.rows[0].openingQtyMilli).toBe(0);
    expect(nov.rows[0].inQtyMilli).toBe(10000);
    expect(nov.rows[0].inValueMinor).toBe(1000000);
    expect(nov.rows[0].outQtyMilli).toBe(4000);
    expect(nov.rows[0].outValueMinor).toBe(400000);
    expect(nov.rows[0].closingQtyMilli).toBe(6000);
    expect(nov.rows[0].closingValueMinor).toBe(600000);

    const dec = await c.query(api.inventory.movementSummary, range('2026-12-01', '2026-12-31'));
    expect(dec.rows[0].openingQtyMilli).toBe(6000);
    expect(dec.rows[0].openingValueMinor).toBe(600000);
    expect(dec.rows[0].inQtyMilli).toBe(5000);
    expect(dec.rows[0].closingQtyMilli).toBe(11000);
    expect(dec.rows[0].closingValueMinor).toBe(1100000);
  });

  it('menolak tanpa izin Laporan Persediaan', async () => {
    const { t, c } = await fixture();
    const gid = await c.mutation(api.accessGroups.create, { name: 'PenjualanSaja', modules: ['penjualan'], permissions: [{ resource: 'penjualan.faktur', canView: true, canCreate: false, canUpdate: false, canDelete: false }] });
    const op = await asOperator(t, 'ps@uji.id', gid);
    await expect(op.query(api.inventory.movementSummary, range('2026-01-01', '2026-12-31'))).rejects.toThrow();
  });
});

describe('v1.9 Pengingat Piutang', () => {
  it('memuat faktur lewat jatuh tempo dengan kontak dan menghormati batas hari', async () => {
    const { c, buy } = await fixture();
    await buy('2026-11-01', 5, 100000);
    const cust = await c.mutation(api.contacts.create, { type: 'customer', name: 'PT Tagih', paymentTermDays: 10, email: 'tagih@uji.id', phone: '0812000000' });
    const inv = await c.mutation(api.sales.create, {
      type: 'invoice', contactId: cust, warehouseId: (await c.query(api.sales.formOptions, { type: 'invoice' })).warehouses[0].id,
      date: '2026-11-05',
      lines: [{ itemId: (await c.query(api.sales.formOptions, { type: 'invoice' })).items[0].id, description: 'Barang A', quantityMilli: 1000, unitPriceMinor: 200000, discountMinor: 0 }],
    });
    await c.mutation(api.sales.post, { id: inv.id });

    const rows = await c.query(api.aging.reminders, { asOf: '2026-12-20', minDaysOverdue: 1 });
    expect(rows).toHaveLength(1);
    expect(rows[0].contactName).toBe('PT Tagih');
    expect(rows[0].contactEmail).toBe('tagih@uji.id');
    expect(rows[0].contactPhone).toBe('0812000000');
    expect(rows[0].outstandingMinor).toBe(200000);
    expect(rows[0].daysOverdue).toBe(35);          // jatuh tempo 15-11-2026, laporan 20-12-2026

    expect(await c.query(api.aging.reminders, { asOf: '2026-12-20', minDaysOverdue: 40 })).toHaveLength(0);
    await expect(c.query(api.aging.reminders, { asOf: '2026-12-20', minDaysOverdue: -1 })).rejects.toThrow('0–3650');
  });
});
