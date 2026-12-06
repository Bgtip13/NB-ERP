import { describe, it, expect } from 'vitest';
import { returnPortion, splitReturn, salesReturnJournal, purchaseReturnJournal, ReturnError } from '../convex/returnMath';

const sum = (js: { debitMinor: number; creditMinor: number }[]) => [js.reduce((s, l) => s + l.debitMinor, 0), js.reduce((s, l) => s + l.creditMinor, 0)];

describe('returnPortion', () => {
  const orig = { quantityMilli: 3000, valueMinor: 1000 };
  it('proporsional dan seluruh sisa tanpa selisih pembulatan', () => {
    let done = { quantityMilli: 0, valueMinor: 0 }, total = 0;
    for (let i = 0; i < 3; i++) { const v = returnPortion(orig, done, 1000); total += v; done = { quantityMilli: done.quantityMilli + 1000, valueMinor: done.valueMinor + v }; }
    expect(total).toBe(1000);                       // 333 + 334 + 333 = 1000 persis
  });
  it('retur penuh sekaligus = seluruh nilai', () => expect(returnPortion(orig, { quantityMilli: 0, valueMinor: 0 }, 3000)).toBe(1000));
  it('menolak melebihi sisa, nol, negatif, pecahan', () => {
    const done = { quantityMilli: 2000, valueMinor: 667 };
    expect(() => returnPortion(orig, done, 1001)).toThrow('melebihi sisa');
    expect(() => returnPortion(orig, done, 0)).toThrow(ReturnError);
    expect(() => returnPortion(orig, done, -1)).toThrow(ReturnError);
    expect(() => returnPortion(orig, done, 1.5)).toThrow(ReturnError);
    expect(returnPortion(orig, done, 1000)).toBe(333);   // sisa nilai
  });
  it('properti: pecahan acak selalu menjumlah tepat ke nilai asal', () => {
    let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let t = 0; t < 200; t++) {
      const o = { quantityMilli: 1 + Math.floor(rnd() * 20000), valueMinor: Math.floor(rnd() * 5_000_000) };
      let done = { quantityMilli: 0, valueMinor: 0 };
      while (done.quantityMilli < o.quantityMilli) {
        const qr = 1 + Math.floor(rnd() * (o.quantityMilli - done.quantityMilli));
        const v = returnPortion(o, done, qr); expect(v).toBeGreaterThanOrEqual(0);
        done = { quantityMilli: done.quantityMilli + qr, valueMinor: done.valueMinor + v };
      }
      expect(done.valueMinor).toBe(o.valueMinor);
    }
  });
});

describe('splitReturn', () => {
  it('dipakai mengurangi tagihan, sisanya dikembalikan', () => {
    expect(splitReturn(500, 800)).toEqual({ appliedMinor: 500, refundMinor: 0 });
    expect(splitReturn(500, 200)).toEqual({ appliedMinor: 200, refundMinor: 300 });
    expect(splitReturn(500, 0)).toEqual({ appliedMinor: 0, refundMinor: 500 });
    expect(() => splitReturn(-1, 0)).toThrow(ReturnError);
  });
});

describe('jurnal retur', () => {
  it('retur penjualan seimbang: pendapatan+PPN = piutang+kas; HPP kembali ke persediaan', () => {
    const j = salesReturnJournal({ revenueByAccount: new Map([['REV', 200_000]]), taxMinor: 22_000, taxAccountId: 'PPN', receivableAccountId: 'AR', appliedMinor: 150_000, refundAccountId: 'KAS', refundMinor: 72_000,
      costBack: [{ cogsAccountId: 'HPP', inventoryAccountId: 'INV', valueMinor: 120_000 }], memo: '' });
    const [d, c] = sum(j); expect(d).toBe(c); expect(d).toBe(342_000);
    expect(j.find(l => l.accountId === 'INV')?.debitMinor).toBe(120_000);
    expect(j.find(l => l.accountId === 'HPP')?.creditMinor).toBe(120_000);
  });
  it('tanpa refund tidak memuat baris kas; refund tanpa akun ditolak', () => {
    const j = salesReturnJournal({ revenueByAccount: new Map([['REV', 100]]), taxMinor: 0, taxAccountId: null, receivableAccountId: 'AR', appliedMinor: 100, refundAccountId: null, refundMinor: 0, costBack: [], memo: '' });
    expect(j.map(l => l.accountId).sort()).toEqual(['AR', 'REV']);
    expect(() => salesReturnJournal({ revenueByAccount: new Map([['REV', 100]]), taxMinor: 0, taxAccountId: null, receivableAccountId: 'AR', appliedMinor: 0, refundAccountId: null, refundMinor: 100, costBack: [], memo: '' })).toThrow('kas/bank');
  });
  it('retur pembelian seimbang dan menolak PPN tanpa akun', () => {
    const j = purchaseReturnJournal({ creditByAccount: new Map([['INV', 100_000]]), taxMinor: 11_000, taxAccountId: 'PPNM', payableAccountId: 'AP', appliedMinor: 61_000, refundAccountId: 'BANK', refundMinor: 50_000, memo: '' });
    const [d, c] = sum(j); expect(d).toBe(c); expect(d).toBe(111_000);
    expect(() => purchaseReturnJournal({ creditByAccount: new Map([['INV', 1]]), taxMinor: 1, taxAccountId: null, payableAccountId: 'AP', appliedMinor: 2, refundAccountId: null, refundMinor: 0, memo: '' })).toThrow('pajak');
  });
  it('menolak nilai nol', () => {
    expect(() => salesReturnJournal({ revenueByAccount: new Map(), taxMinor: 0, taxAccountId: null, receivableAccountId: 'AR', appliedMinor: 0, refundAccountId: null, refundMinor: 0, costBack: [], memo: '' })).toThrow('0');
  });
});
