import { describe, it, expect } from 'vitest';
import { EMPTY_STOCK, InventoryError, applyDelta, avgCostMinor, issue, issueValue, receive, runningBalance } from '../convex/inventoryMath';
import { buildCogsJournal, buildPurchaseJournal, canOrderTransition } from '../convex/purchaseMath';

describe('biaya rata-rata bergerak', () => {
  it('pembelian bertahap membentuk rata-rata tertimbang', () => {
    let s = receive(EMPTY_STOCK, 10_000, 1_000_000);          // 10 unit @100.000
    s = receive(s, 10_000, 2_000_000);                         // 10 unit @200.000
    expect(s).toEqual({ quantityMilli: 20_000, valueMinor: 3_000_000 });
    expect(avgCostMinor(s)).toBe(150_000);
  });
  it('barang keluar dinilai pada rata-rata; nilai sisa konsisten', () => {
    const s = { quantityMilli: 20_000, valueMinor: 3_000_000 };
    const r = issue(s, 4_000);
    expect(r.valueMinor).toBe(600_000);
    expect(r.state).toEqual({ quantityMilli: 16_000, valueMinor: 2_400_000 });
  });
  it('mengeluarkan seluruh stok mengambil seluruh nilai (tanpa sisa pembulatan)', () => {
    const s = { quantityMilli: 3_000, valueMinor: 100 };       // 33,33 per unit
    const a = issue(s, 1_000);                                  // 33 (sisa 67)
    const b = issue(a.state, 1_000);                            // 67/2 = 33,5 → 34 (sisa 33)
    const c = issue(b.state, 1_000);                            // sisa 33 diambil semua
    expect([a.valueMinor, b.valueMinor, c.valueMinor]).toEqual([33, 34, 33]);
    expect(c.state).toEqual(EMPTY_STOCK);
    expect(a.valueMinor + b.valueMinor + c.valueMinor).toBe(100);
  });
  it('jumlah pecahan (2,5 unit) memakai BigInt dan pembulatan setengah ke atas', () => {
    expect(issueValue({ quantityMilli: 10_000, valueMinor: 1_001 }, 2_500)).toBe(250);   // 250,25
    expect(issueValue({ quantityMilli: 4_000, valueMinor: 10 }, 1_000)).toBe(3);         // 2,5 → 3
  });
  it('menolak stok negatif dengan pesan yang menyebut jumlah', () => {
    expect(() => issue({ quantityMilli: 2_000, valueMinor: 200 }, 2_500)).toThrow('tersedia 2');
    expect(() => issue(EMPTY_STOCK, 1_000)).toThrow(InventoryError);
  });
  it('menolak masukan tidak valid', () => {
    expect(() => receive(EMPTY_STOCK, 0, 10)).toThrow('jumlah');
    expect(() => receive(EMPTY_STOCK, 1_000, -1)).toThrow('nilai');
    expect(() => receive(EMPTY_STOCK, 1_000, 1.5)).toThrow('nilai');
    expect(receive(EMPTY_STOCK, 1_000, 0)).toEqual({ quantityMilli: 1_000, valueMinor: 0 }); // barang gratis
  });
  it('pembalikan persis (applyDelta negatif) memulihkan keadaan semula', () => {
    const before = { quantityMilli: 6_000, valueMinor: 900_000 };
    const out = issue(before, 2_000);
    const back = applyDelta(out.state, 2_000, out.valueMinor);
    expect(back).toEqual(before);
  });
  it('applyDelta menolak sisa nilai tanpa jumlah dan nilai negatif', () => {
    expect(() => applyDelta({ quantityMilli: 1_000, valueMinor: 500 }, -1_000, -400)).toThrow('sisa nilai');
    expect(() => applyDelta({ quantityMilli: 2_000, valueMinor: 100 }, -1_000, -200)).toThrow('negatif');
  });
  it('saldo berjalan kartu stok', () => {
    const rows = runningBalance([
      { quantityMilli: 10_000, valueMinor: 1_000_000 }, { quantityMilli: -4_000, valueMinor: -400_000 }, { quantityMilli: 5_000, valueMinor: 600_000 },
    ]);
    expect(rows.map(r => [r.balanceQtyMilli, r.balanceValueMinor])).toEqual([[10_000, 1_000_000], [6_000, 600_000], [11_000, 1_200_000]]);
  });
});

describe('jurnal pembelian & HPP', () => {
  it('faktur pembelian: Dr Persediaan + Dr PPN Masukan, Cr Utang = total', () => {
    const j = buildPurchaseJournal({ totalMinor: 1_110_000, taxMinor: 110_000, debitByAccount: new Map([['1300', 900_000], ['6900', 100_000]]), payableAccountId: '2100', taxAccountId: '1400', memo: 'x' });
    expect(j.reduce((s, l) => s + l.debitMinor, 0)).toBe(j.reduce((s, l) => s + l.creditMinor, 0));
    expect(j[j.length - 1]).toMatchObject({ accountId: '2100', creditMinor: 1_110_000 });
    expect(j.find(l => l.accountId === '1400')?.debitMinor).toBe(110_000);
  });
  it('tanpa pajak tidak ada baris pajak; menolak jika tidak seimbang', () => {
    const j = buildPurchaseJournal({ totalMinor: 500, taxMinor: 0, debitByAccount: new Map([['1300', 500]]), payableAccountId: 'U', taxAccountId: 'T', memo: '' });
    expect(j.map(l => l.accountId)).toEqual(['1300', 'U']);
    expect(() => buildPurchaseJournal({ totalMinor: 500, taxMinor: 0, debitByAccount: new Map([['1300', 400]]), payableAccountId: 'U', taxAccountId: 'T', memo: '' })).toThrow('tidak seimbang');
  });
  it('jurnal HPP diringkas per akun dan seimbang; nilai 0 dilewati', () => {
    const j = buildCogsJournal([
      { cogsAccountId: '5100', inventoryAccountId: '1300', valueMinor: 600_000 },
      { cogsAccountId: '5100', inventoryAccountId: '1300', valueMinor: 150_000 },
      { cogsAccountId: '5100', inventoryAccountId: '1300', valueMinor: 0 },
    ], 'HPP');
    expect(j).toEqual([
      { accountId: '5100', debitMinor: 750_000, creditMinor: 0, memo: 'HPP' },
      { accountId: '1300', debitMinor: 0, creditMinor: 750_000, memo: 'HPP' },
    ]);
    expect(buildCogsJournal([], 'x')).toEqual([]);
  });
  it('transisi pesanan pembelian', () => {
    expect(canOrderTransition('draft', 'confirmed')).toBe(true);
    expect(canOrderTransition('confirmed', 'cancelled')).toBe(true);
    expect(canOrderTransition('invoiced', 'cancelled')).toBe(false);
    expect(canOrderTransition('draft', 'invoiced')).toBe(false);
  });
});

import { MENU_RESOURCE, RESOURCE_BY_KEY } from '../convex/permissionCatalog';
describe('peta menu v0.8', () => {
  it('menu pembelian dan laporan persediaan terpetakan ke resource yang ada', () => {
    for (const label of ['Pesanan Pembelian', 'Faktur Pembelian', 'Kartu Stok', 'Nilai Persediaan', 'Stok Minimum']) {
      const key = MENU_RESOURCE[label];
      expect(key === undefined).toBe(false);
      expect(RESOURCE_BY_KEY.has(key)).toBe(true);
    }
  });
});
