import { describe, it, expect } from 'vitest';
import {
  validateCashLines, buildCashJournal, validateTransfer, buildTransferJournal, reconciliationSummary,
  runningStatement, parseSignedRupiah, isControlCode, CashError,
} from '../convex/cashMath';
import { MENU_RESOURCE, RESOURCE_BY_KEY } from '../convex/permissionCatalog';

const sum = (ls: { debitMinor: number; creditMinor: number }[]) => [ls.reduce((s, l) => s + l.debitMinor, 0), ls.reduce((s, l) => s + l.creditMinor, 0)];

describe('baris kas', () => {
  const lines = [{ accountId: 'A', amountMinor: 700_000 }, { accountId: 'B', amountMinor: 300_000, description: 'Parkir' }];
  it('menjumlahkan baris yang sah', () => expect(validateCashLines(lines, 'BANK')).toBe(1_000_000));
  it('menolak kosong, nol/pecahan, akun sama dengan bank, bank lain, dan >200 baris', () => {
    expect(() => validateCashLines([], 'BANK')).toThrow('minimal satu');
    expect(() => validateCashLines([{ accountId: 'A', amountMinor: 0 }], 'BANK')).toThrow('lebih dari 0');
    expect(() => validateCashLines([{ accountId: 'A', amountMinor: 1.5 }], 'BANK')).toThrow('bilangan bulat');
    expect(() => validateCashLines([{ accountId: 'BANK', amountMinor: 1 }], 'BANK')).toThrow('sama dengan akun kas');
    expect(() => validateCashLines([{ accountId: 'K2', amountMinor: 1 }], 'BANK', new Set(['K2']))).toThrow('Transfer Bank');
    expect(() => validateCashLines(Array.from({ length: 201 }, () => ({ accountId: 'A', amountMinor: 1 })), 'BANK')).toThrow(CashError);
  });
  it('akun kendali dikenali', () => { expect(isControlCode('1200')).toBe(true); expect(isControlCode('1120')).toBe(false); });
});

describe('jurnal kas', () => {
  const lines = [{ accountId: 'A', amountMinor: 700_000 }, { accountId: 'B', amountMinor: 300_000 }];
  it('penerimaan: Dr bank, Cr akun lawan, seimbang', () => {
    const j = buildCashJournal('cash_in', 'BANK', lines, 'm');
    expect(j[0]).toMatchObject({ accountId: 'BANK', debitMinor: 1_000_000, creditMinor: 0 });
    expect(j.slice(1).map(l => l.creditMinor)).toEqual([700_000, 300_000]);
    const [d, c] = sum(j); expect(d).toBe(c);
  });
  it('pembayaran: Dr akun lawan, Cr bank, seimbang', () => {
    const j = buildCashJournal('cash_out', 'BANK', lines, 'm');
    expect(j[j.length - 1]).toMatchObject({ accountId: 'BANK', debitMinor: 0, creditMinor: 1_000_000 });
    const [d, c] = sum(j); expect(d).toBe(c);
  });
  it('transfer: Dr tujuan, Cr asal; menolak akun sama dan jumlah tidak sah', () => {
    expect(buildTransferJournal('F', 'T', 500, 'm')).toEqual([
      { accountId: 'T', debitMinor: 500, creditMinor: 0, memo: 'm' }, { accountId: 'F', debitMinor: 0, creditMinor: 500, memo: 'm' }]);
    expect(() => validateTransfer('X', 'X', 1)).toThrow('tidak boleh sama');
    expect(() => validateTransfer('X', 'Y', 0)).toThrow('lebih dari 0');
    expect(() => validateTransfer('X', 'Y', 2.5)).toThrow('bilangan bulat');
    expect(() => validateTransfer('X', 'Y', 10)).not.toThrow();
  });
});

describe('rekonsiliasi', () => {
  it('selisih 0 bila saldo ter-rekon sama dengan rekening koran', () => {
    const r = reconciliationSummary(1_000_000, [{ debitMinor: 500_000, creditMinor: 0 }, { debitMinor: 0, creditMinor: 200_000 }], 1_300_000);
    expect(r).toEqual({ clearedBalanceMinor: 1_300_000, differenceMinor: 0, netMinor: 300_000 });
  });
  it('selisih tampak bertanda; saldo negatif (cerukan) didukung', () => {
    expect(reconciliationSummary(0, [{ debitMinor: 100, creditMinor: 0 }], 150).differenceMinor).toBe(50);
    expect(reconciliationSummary(0, [{ debitMinor: 0, creditMinor: 100 }], -100).differenceMinor).toBe(0);
  });
});

describe('rekening koran berjalan', () => {
  it('urut tanggal/nomor dengan saldo berjalan dan total masuk/keluar', () => {
    const r = runningStatement(1000, [
      { date: '2026-01-02', number: 'B', debitMinor: 0, creditMinor: 300 },
      { date: '2026-01-01', number: 'A', debitMinor: 500, creditMinor: 0 },
    ]);
    expect(r.rows.map(x => x.balanceMinor)).toEqual([1500, 1200]);
    expect([r.closingMinor, r.totalIn, r.totalOut]).toEqual([1200, 500, 300]);
  });
  it('tanpa mutasi: saldo akhir = saldo awal', () => expect(runningStatement(42, []).closingMinor).toBe(42));
});

describe('parse saldo bertanda', () => {
  it('menerima positif, negatif, Rp, dan pemisah ribuan', () => {
    expect(parseSignedRupiah('1.250.000')).toBe(1_250_000);
    expect(parseSignedRupiah('-500.000')).toBe(-500_000);
    expect(parseSignedRupiah('Rp 2.000')).toBe(2000);
    expect(parseSignedRupiah('')).toBe(0);
    expect(parseSignedRupiah('12abc')).toBeNull();
    expect(parseSignedRupiah('99999999999999999999')).toBeNull();
  });
});

describe('peta izin menu Kas & Bank', () => {
  it('tiap menu Kas & Bank terpetakan ke resource yang ada', () => {
    for (const m of ['Akun Kas & Bank', 'Kategori Kas & Bank', 'Penerimaan', 'Pembayaran', 'Transfer Bank', 'Rekonsiliasi Bank', 'Histori Bank', 'Laporan Rekonsiliasi Bank', 'Mutasi Rekening', 'Pergerakan Kas & Bank']) {
      expect(RESOURCE_BY_KEY.has(MENU_RESOURCE[m])).toBe(true);
    }
  });
});
