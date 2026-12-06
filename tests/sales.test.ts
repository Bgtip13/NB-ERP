import { describe, it, expect } from 'vitest';
import {
  mulDivRound, computeLine, computeTotals, buildInvoiceJournal, reverseJournal, canTransition, addDays, SalesMathError,
} from '../convex/salesMath';
import { parsePercentBp, formatPercentBp } from '../lib/format';

describe('pembulatan & baris', () => {
  it('mulDivRound setengah ke atas, aman untuk angka besar', () => {
    expect(mulDivRound(1, 1, 2)).toBe(1);        // 0,5 → 1
    expect(mulDivRound(1, 1, 3)).toBe(0);
    expect(mulDivRound(2500, 10000, 1000)).toBe(25000);
    expect(mulDivRound(9_000_000_000, 1_000_000, 1000)).toBe(9_000_000_000_000); // 9e15 < 2^53
    expect(() => mulDivRound(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 1)).toThrow(SalesMathError);
  });
  it('PPN 11% dihitung dari nilai neto', () => {
    const r = computeLine({ quantityMilli: 3000, unitPriceMinor: 100_000, discountMinor: 50_000, taxRateBp: 1100 });
    expect(r).toEqual({ grossMinor: 300_000, netMinor: 250_000, taxMinor: 27_500 });
  });
  it('jumlah pecahan (2,5 unit) dan pembulatan pajak', () => {
    const r = computeLine({ quantityMilli: 2500, unitPriceMinor: 10_001, discountMinor: 0, taxRateBp: 1100 });
    expect(r.grossMinor).toBe(25_003);            // 25002,5 → 25003
    expect(r.taxMinor).toBe(2_750);               // 2750,33 → 2750
  });
  it('menolak masukan tidak valid', () => {
    const base = { quantityMilli: 1000, unitPriceMinor: 100, discountMinor: 0, taxRateBp: 0 };
    expect(() => computeLine({ ...base, quantityMilli: 0 })).toThrow('Jumlah');
    expect(() => computeLine({ ...base, unitPriceMinor: -1 })).toThrow('Harga');
    expect(() => computeLine({ ...base, unitPriceMinor: 1.5 })).toThrow('Harga');
    expect(() => computeLine({ ...base, discountMinor: 101 })).toThrow('Diskon');
    expect(() => computeLine({ ...base, taxRateBp: 10001 })).toThrow('Tarif');
  });
});

describe('total & jurnal faktur', () => {
  const lines = [
    { quantityMilli: 2000, unitPriceMinor: 500_000, discountMinor: 100_000, taxRateBp: 1100 },
    { quantityMilli: 1000, unitPriceMinor: 250_000, discountMinor: 0, taxRateBp: 0 },
  ];
  it('total = subtotal − diskon + pajak', () => {
    const t = computeTotals(lines);
    expect(t).toEqual({ subtotalMinor: 1_250_000, discountMinor: 100_000, taxMinor: 99_000, totalMinor: 1_249_000 });
  });
  it('jurnal seimbang dan sesuai total', () => {
    const t = computeTotals(lines);
    const rev = new Map([['4100', 900_000 + 250_000]]);
    const j = buildInvoiceJournal({ ...t, revenueByAccount: rev, receivableAccountId: '1200', taxAccountId: '2200', memo: 'x' });
    expect(j.reduce((s, l) => s + l.debitMinor, 0)).toBe(j.reduce((s, l) => s + l.creditMinor, 0));
    expect(j[0]).toMatchObject({ accountId: '1200', debitMinor: 1_249_000 });
    expect(j.find(l => l.accountId === '2200')?.creditMinor).toBe(99_000);
  });
  it('jurnal tanpa pajak tidak memuat baris pajak; pendapatan banyak akun', () => {
    const j = buildInvoiceJournal({ totalMinor: 300, taxMinor: 0, revenueByAccount: new Map([['A', 100], ['B', 200]]), receivableAccountId: 'R', taxAccountId: 'T', memo: '' });
    expect(j.map(l => l.accountId)).toEqual(['R', 'A', 'B']);
  });
  it('menolak jika tidak seimbang', () => {
    expect(() => buildInvoiceJournal({ totalMinor: 300, taxMinor: 0, revenueByAccount: new Map([['A', 100]]), receivableAccountId: 'R', taxAccountId: 'T', memo: '' })).toThrow('tidak seimbang');
  });
  it('jurnal pembalik menukar debit/kredit', () => {
    const j = [{ accountId: 'R', debitMinor: 10, creditMinor: 0 }, { accountId: 'A', debitMinor: 0, creditMinor: 10 }];
    expect(reverseJournal(j)).toEqual([{ accountId: 'R', debitMinor: 0, creditMinor: 10 }, { accountId: 'A', debitMinor: 10, creditMinor: 0 }]);
  });
});

describe('alur status & tanggal', () => {
  it('transisi diizinkan / dilarang', () => {
    expect(canTransition('quotation', 'draft', 'sent')).toBe(true);
    expect(canTransition('quotation', 'draft', 'accepted')).toBe(false);
    expect(canTransition('quotation', 'converted', 'cancelled')).toBe(false);
    expect(canTransition('order', 'confirmed', 'cancelled')).toBe(true);
    expect(canTransition('order', 'invoiced', 'cancelled')).toBe(false);
  });
  it('addDays lintas bulan/tahun/kabisat', () => {
    expect(addDays('2026-12-25', 30)).toBe('2027-01-24');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', 0)).toBe('2026-03-01');
  });
  it('parsePercentBp', () => {
    expect(parsePercentBp('11')).toBe(1100);
    expect(parsePercentBp('1,5%')).toBe(150);
    expect(parsePercentBp('0.25')).toBe(25);
    expect(parsePercentBp('100')).toBe(10000);
    expect(parsePercentBp('101')).toBeNull();
    expect(parsePercentBp('1,234')).toBeNull();
    expect(formatPercentBp(1100)).toBe('11%');
  });
});
