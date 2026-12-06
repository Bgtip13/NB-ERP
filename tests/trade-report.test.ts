import { describe, it, expect } from 'vitest';
import { summarizeTrade, summarizeMovements } from '../convex/tradeReportMath';
import { reminderMessage, idDate, rupiahText } from '../convex/reminderText';

describe('summarizeTrade', () => {
  it('retur mengurangi angka faktur dan dihitung terpisah', () => {
    const r = summarizeTrade([
      { key: 'c1', label: 'PT A', kind: 'doc', netMinor: 600000, taxMinor: 66000, totalMinor: 666000 },
      { key: 'c1', label: 'PT A', kind: 'return', netMinor: 150000, taxMinor: 16500, totalMinor: 166500 },
      { key: 'c2', label: 'PT B', kind: 'doc', netMinor: 300000, taxMinor: 0, totalMinor: 300000 },
    ]);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0].label).toBe('PT A');
    expect(r.rows[0].netMinor).toBe(450000);
    expect(r.rows[0].taxMinor).toBe(49500);
    expect(r.rows[0].totalMinor).toBe(499500);
    expect(r.rows[0].returnMinor).toBe(166500);
    expect(r.totals.netMinor).toBe(750000);
    expect(r.totals.totalMinor).toBe(799500);
  });

  it('menjumlahkan jumlah barang dan mengurutkan menurut total', () => {
    const r = summarizeTrade([
      { key: 'i1', label: 'A', unit: 'Pcs', kind: 'doc', quantityMilli: 4000, netMinor: 100, taxMinor: 0, totalMinor: 100 },
      { key: 'i1', label: 'A', unit: 'Pcs', kind: 'return', quantityMilli: 1000, netMinor: 25, taxMinor: 0, totalMinor: 25 },
      { key: 'i2', label: 'B', unit: 'Pcs', kind: 'doc', quantityMilli: 2000, netMinor: 500, taxMinor: 0, totalMinor: 500 },
    ]);
    expect(r.rows[0].key).toBe('i2');
    expect(r.rows[1].quantityMilli).toBe(3000);
    expect(r.rows[1].netMinor).toBe(75);
    expect(r.totals.quantityMilli).toBe(5000);
  });

  it('menolak angka bukan bilangan bulat', () => {
    expect(() => summarizeTrade([{ key: 'x', label: 'X', kind: 'doc', netMinor: 1.5, taxMinor: 0, totalMinor: 1.5 }])).toThrow('bulat');
  });
});

describe('summarizeMovements', () => {
  it('memisahkan saldo awal, masuk, keluar, dan saldo akhir', () => {
    const r = summarizeMovements([
      { key: 'a', label: 'A', warehouse: 'G1', date: '2026-10-30', quantityMilli: 5000, valueMinor: 500000 },
      { key: 'a', label: 'A', warehouse: 'G1', date: '2026-11-02', quantityMilli: 3000, valueMinor: 300000 },
      { key: 'a', label: 'A', warehouse: 'G1', date: '2026-11-10', quantityMilli: -2000, valueMinor: -200000 },
      { key: 'b', label: 'B', warehouse: 'G1', date: '2026-09-01', quantityMilli: 1000, valueMinor: 1000 },
    ], '2026-11-01');
    expect(r.rows.map(x => x.label)).toEqual(['A', 'B']);
    const a = r.rows[0];
    expect(a.openingQtyMilli).toBe(5000);
    expect(a.inQtyMilli).toBe(3000);
    expect(a.outQtyMilli).toBe(2000);
    expect(a.closingQtyMilli).toBe(6000);
    expect(a.closingValueMinor).toBe(600000);
    const b = r.rows[1];
    expect(b.inQtyMilli).toBe(0);
    expect(b.closingQtyMilli).toBe(1000);
    expect(r.totals.closingValueMinor).toBe(601000);
  });

  it('tetap menampilkan kelompok yang masuk dan keluar penuh pada rentang', () => {
    const r = summarizeMovements([
      { key: 'a', label: 'A', warehouse: 'G1', date: '2026-11-02', quantityMilli: 1000, valueMinor: 1000 },
      { key: 'a', label: 'A', warehouse: 'G1', date: '2026-11-03', quantityMilli: -1000, valueMinor: -1000 },
    ], '2026-11-01');
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].inQtyMilli).toBe(1000);
    expect(r.rows[0].outQtyMilli).toBe(1000);
    expect(r.rows[0].closingQtyMilli).toBe(0);
    expect(r.totals.closingValueMinor).toBe(0);
  });
});

describe('reminderMessage', () => {
  it('membuat pesan dengan tanggal dan rupiah Indonesia', () => {
    const text = reminderMessage({
      company: 'PT NB', contactName: 'PT Pelanggan', invoiceNumber: 'FKT-0007',
      dueDate: '2026-11-15', daysOverdue: 35, outstandingMinor: 1110000,
    });
    expect(idDate('2026-11-15')).toBe('15 November 2026');
    expect(rupiahText(1110000)).toBe('Rp 1.110.000');
    expect(text).toContain('Yth. PT Pelanggan');
    expect(text).toContain('FKT-0007');
    expect(text).toContain('15 November 2026');
    expect(text).toContain('Rp 1.110.000');
    expect(text).toContain('lewat 35 hari');
    expect(text.endsWith('PT NB')).toBe(true);
  });

  it('memakai teks jatuh tempo bila belum lewat', () => {
    const text = reminderMessage({ company: '', contactName: 'A', invoiceNumber: 'X', dueDate: '2026-12-01', daysOverdue: 0, outstandingMinor: 1000 });
    expect(text).toContain('akan segera jatuh tempo');
    expect(text.endsWith('NB ERP')).toBe(true);
  });
});
