import { describe, it, expect } from 'vitest';
import { validateAllocations, daysBetween, bucketOf, summarizeAging, ArApError } from '../convex/arApMath';
import { MENU_RESOURCE, RESOURCE_BY_KEY } from '../convex/permissionCatalog';

describe('alokasi pelunasan', () => {
  const open = new Map([['A', 1_000_000], ['B', 500_000]]);
  it('menjumlahkan alokasi yang sah, termasuk pelunasan sebagian', () => {
    expect(validateAllocations([{ invoiceId: 'A', amountMinor: 400_000 }, { invoiceId: 'B', amountMinor: 500_000 }], open)).toBe(900_000);
  });
  it('menolak kosong, ganda, nol/pecahan, melebihi sisa, dan faktur tak dikenal', () => {
    expect(() => validateAllocations([], open)).toThrow('minimal satu');
    expect(() => validateAllocations([{ invoiceId: 'A', amountMinor: 1 }, { invoiceId: 'A', amountMinor: 1 }], open)).toThrow('dua kali');
    expect(() => validateAllocations([{ invoiceId: 'A', amountMinor: 0 }], open)).toThrow('lebih dari 0');
    expect(() => validateAllocations([{ invoiceId: 'A', amountMinor: 1.5 }], open)).toThrow('bilangan bulat');
    expect(() => validateAllocations([{ invoiceId: 'B', amountMinor: 500_001 }], open)).toThrow('melebihi sisa');
    expect(() => validateAllocations([{ invoiceId: 'Z', amountMinor: 1 }], open)).toThrow(ArApError);
  });
});

describe('umur saldo', () => {
  it('daysBetween lintas bulan, tahun, kabisat', () => {
    expect(daysBetween('2026-12-25', '2027-01-24')).toBe(30);
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(daysBetween('2026-05-10', '2026-05-10')).toBe(0);
    expect(daysBetween('2026-05-10', '2026-05-01')).toBe(-9);
  });
  it('batas kelompok umur', () => {
    expect([-5, 0, 1, 30, 31, 60, 61, 90, 91].map(bucketOf)).toEqual(['current', 'current', 'd30', 'd30', 'd60', 'd60', 'd90', 'd90', 'd90plus']);
  });
  it('ringkasan per kontak dan total seimbang', () => {
    const s = summarizeAging([
      { contactId: 'x', contactName: 'Toko X', outstandingMinor: 100, bucket: 'current' },
      { contactId: 'y', contactName: 'PT Y', outstandingMinor: 700, bucket: 'd90plus' },
      { contactId: 'x', contactName: 'Toko X', outstandingMinor: 50, bucket: 'd30' },
    ]);
    expect(s.grandTotal).toBe(850);
    expect(s.contacts.map(c => c.contactName)).toEqual(['PT Y', 'Toko X']);
    expect(s.contacts[1].buckets).toEqual({ current: 100, d30: 50, d60: 0, d90: 0, d90plus: 0 });
    expect(s.totals.d90plus).toBe(700);
  });
});

describe('peta menu v0.9', () => {
  it('menu pelunasan dan laporan umur terpetakan ke resource yang ada', () => {
    for (const label of ['Penerimaan Penjualan', 'Pembayaran Pembelian', 'Umur Piutang', 'Rincian Piutang', 'Umur Hutang', 'Rincian Hutang']) {
      const key = MENU_RESOURCE[label];
      expect(key === undefined).toBe(false);
      expect(RESOURCE_BY_KEY.has(key)).toBe(true);
    }
  });
});
