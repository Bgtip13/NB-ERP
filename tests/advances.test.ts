import { describe, it, expect } from 'vitest';
import { AdvanceError, remainingOf, validateAmount, validateRefund, validateUse, receiptJournal, useJournal, refundJournal } from '../convex/advanceMath';
import { MENU_RESOURCE, RESOURCE_BY_KEY } from '../convex/permissionCatalog';
import { cashCategoryOf, buildCashFlow } from '../convex/financialMath';

const bal = (ls: { debitMinor: number; creditMinor: number }[]) => [ls.reduce((s, l) => s + l.debitMinor, 0), ls.reduce((s, l) => s + l.creditMinor, 0)];
const net = (ls: { accountId: string; debitMinor: number; creditMinor: number }[], id: string) => ls.filter(l => l.accountId === id).reduce((s, l) => s + l.debitMinor - l.creditMinor, 0);

describe('validasi uang muka', () => {
  it('jumlah harus bilangan bulat > 0', () => {
    expect(validateAmount(1)).toBe(1);
    for (const bad of [0, -5, 1.5, NaN, Infinity, 2 ** 60]) expect(() => validateAmount(bad)).toThrow(AdvanceError);
  });
  it('sisa = total − terpakai; menolak data tidak konsisten', () => {
    expect(remainingOf(500_000, 200_000)).toBe(300_000);
    expect(remainingOf(500_000, 500_000)).toBe(0);
    expect(() => remainingOf(500_000, 500_001)).toThrow('tidak konsisten');
    expect(() => remainingOf(500_000, -1)).toThrow('tidak konsisten');
  });
  it('pemakaian: sah per faktur dan total ≤ sisa uang muka', () => {
    const open = new Map([['A', 300_000], ['B', 400_000]]);
    expect(validateUse([{ invoiceId: 'A', amountMinor: 300_000 }, { invoiceId: 'B', amountMinor: 100_000 }], open, 400_000)).toBe(400_000);
    expect(() => validateUse([{ invoiceId: 'A', amountMinor: 300_000 }, { invoiceId: 'B', amountMinor: 100_001 }], open, 400_000)).toThrow('melebihi sisa uang muka');
    expect(() => validateUse([{ invoiceId: 'A', amountMinor: 300_001 }], open, 1_000_000)).toThrow('melebihi sisa tagihan');
    expect(() => validateUse([{ invoiceId: 'A', amountMinor: 1 }, { invoiceId: 'A', amountMinor: 1 }], open, 10)).toThrow('dua kali');
    expect(() => validateUse([], open, 10)).toThrow('minimal satu');
  });
  it('pengembalian ≤ sisa', () => {
    expect(validateRefund(200_000, 200_000)).toBe(200_000);
    expect(() => validateRefund(200_001, 200_000)).toThrow('melebihi sisa uang muka');
    expect(() => validateRefund(0, 200_000)).toThrow(AdvanceError);
  });
});

describe('jurnal uang muka', () => {
  const p = { bankAccountId: 'BANK', advanceAccountId: 'UM', amountMinor: 500_000, memo: 'm' };
  it('penjualan: terima Dr Bank / Cr Uang Muka Pelanggan; kembali kebalikannya', () => {
    const r = receiptJournal('sales', p);
    expect(net(r, 'BANK')).toBe(500_000); expect(net(r, 'UM')).toBe(-500_000);
    const f = refundJournal('sales', p);
    expect(net(f, 'BANK')).toBe(-500_000); expect(net(f, 'UM')).toBe(500_000);
  });
  it('pembelian: bayar Dr Uang Muka Pemasok / Cr Bank; kembali kebalikannya', () => {
    const r = receiptJournal('purchase', p);
    expect(net(r, 'UM')).toBe(500_000); expect(net(r, 'BANK')).toBe(-500_000);
    const f = refundJournal('purchase', p);
    expect(net(f, 'UM')).toBe(-500_000); expect(net(f, 'BANK')).toBe(500_000);
  });
  it('pemakaian: penjualan Dr UM / Cr Piutang; pembelian Dr Utang / Cr UM', () => {
    const s = useJournal('sales', { advanceAccountId: 'UM', controlAccountId: 'AR', amountMinor: 300_000, memo: 'm' });
    expect(net(s, 'UM')).toBe(300_000); expect(net(s, 'AR')).toBe(-300_000);
    const b = useJournal('purchase', { advanceAccountId: 'UM', controlAccountId: 'AP', amountMinor: 300_000, memo: 'm' });
    expect(net(b, 'AP')).toBe(300_000); expect(net(b, 'UM')).toBe(-300_000);
  });
  it('selalu seimbang dan menolak akun sama / nilai tidak valid', () => {
    for (const j of [receiptJournal('sales', p), receiptJournal('purchase', p), refundJournal('sales', p), refundJournal('purchase', p)]) { const [d, c] = bal(j); expect(d).toBe(c); }
    expect(() => receiptJournal('sales', { ...p, advanceAccountId: 'BANK' })).toThrow('tidak boleh sama');
    expect(() => useJournal('sales', { advanceAccountId: 'UM', controlAccountId: 'AR', amountMinor: 0, memo: '' })).toThrow(AdvanceError);
  });
});

describe('katalog v1.4', () => {
  it('menu Uang Muka terpetakan ke resource yang ada', () => {
    for (const label of ['Uang Muka Penjualan', 'Uang Muka Pembelian']) expect(RESOURCE_BY_KEY.has(MENU_RESOURCE[label])).toBe(true);
  });
  it('arus kas: uang muka punya kategori sendiri (bukan "Lainnya"), pembatalan menyatu dengan asalnya', () => {
    expect(cashCategoryOf('sales_advance')).toBe('sales_advance');
    expect(cashCategoryOf('purchase_advance_void')).toBe('purchase_advance');
    expect(cashCategoryOf('sales_advance_refund')).toBe('sales_advance_refund');
    expect(cashCategoryOf('sales_advance_refund_void')).toBe('sales_advance_refund');
    const cf = buildCashFlow(new Set(['BANK']), [
      { accountId: 'BANK', date: '2026-12-01', sourceType: 'sales_advance', debitMinor: 500_000, creditMinor: 0 },
      { accountId: 'BANK', date: '2026-12-02', sourceType: 'sales_advance_refund', debitMinor: 0, creditMinor: 200_000 },
    ] as any, '2026-12-01');
    expect(cf.categories.map(c => [c.key, c.amountMinor])).toEqual([['sales_advance', 500_000], ['sales_advance_refund', -200_000]]);
    expect(cf.consistent).toBe(true);
  });
});
