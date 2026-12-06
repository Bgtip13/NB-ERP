import { describe, it, expect } from 'vitest';
import {
  normalizeCode, isValidCode, normalizeTaxNumber, isValidTaxNumber, isValidPaymentTerm,
  isSafeMinor, isSafeQuantityMilli, formatSequence, cleanOptional, tracksInventory,
} from '../convex/masterValidation';
import { parseRupiah, parseQuantityMilli, formatQuantityMilli, formatRupiah } from '../lib/format';
import { MENU_RESOURCE, RESOURCE_BY_KEY } from '../convex/permissionCatalog';

describe('kode master', () => {
  it('normalisasi & validasi', () => {
    expect(normalizeCode('  pel 001 ')).toBe('PEL001');
    expect(isValidCode('PEL-0001')).toBe(true);
    expect(isValidCode('A/B.1_2')).toBe(true);
    expect(isValidCode('-AWAL')).toBe(false);
    expect(isValidCode('')).toBe(false);
    expect(isValidCode('A'.repeat(31))).toBe(false);
    expect(isValidCode('KODE$')).toBe(false);
  });
  it('urutan otomatis', () => {
    expect(formatSequence('PEL-', 7)).toBe('PEL-0007');
    expect(formatSequence('BRG-', 12345)).toBe('BRG-12345');
  });
});

describe('NPWP, termin, angka', () => {
  it('NPWP 15/16 digit, pemisah diabaikan', () => {
    expect(normalizeTaxNumber('01.234.567.8-901.000')).toBe('012345678901000');
    expect(isValidTaxNumber('012345678901000')).toBe(true);
    expect(isValidTaxNumber('1234567890123456')).toBe(true);
    expect(isValidTaxNumber('12345')).toBe(false);
    expect(isValidTaxNumber('01234567890100A')).toBe(false);
  });
  it('termin 0–365 bulat', () => {
    expect(isValidPaymentTerm(0)).toBe(true);
    expect(isValidPaymentTerm(365)).toBe(true);
    expect(isValidPaymentTerm(366)).toBe(false);
    expect(isValidPaymentTerm(-1)).toBe(false);
    expect(isValidPaymentTerm(7.5)).toBe(false);
  });
  it('uang & jumlah harus bilangan bulat aman ≥ 0', () => {
    expect(isSafeMinor(1500000)).toBe(true);
    expect(isSafeMinor(-1)).toBe(false);
    expect(isSafeMinor(1.5)).toBe(false);
    expect(isSafeMinor(Number.MAX_SAFE_INTEGER + 1)).toBe(false);
    expect(isSafeQuantityMilli(12500)).toBe(true);
    expect(isSafeQuantityMilli(NaN)).toBe(false);
  });
  it('cleanOptional & jenis barang', () => {
    expect(cleanOptional('   ')).toBeUndefined();
    expect(cleanOptional(' abc ')).toBe('abc');
    expect(cleanOptional('x'.repeat(10), 4)).toBe('xxxx');
    expect(tracksInventory('inventory')).toBe(true);
    expect(tracksInventory('service')).toBe(false);
    expect(tracksInventory('non_inventory')).toBe(false);
  });
});

describe('format & parsing formulir', () => {
  it('parseRupiah', () => {
    expect(parseRupiah('1.250.000')).toBe(1250000);
    expect(parseRupiah('Rp 1.250.000')).toBe(1250000);
    expect(parseRupiah('')).toBe(0);
    expect(parseRupiah('12,5')).toBeNull();
    expect(parseRupiah('-5')).toBeNull();
    expect(parseRupiah('99999999999999999999')).toBeNull();
  });
  it('parseQuantityMilli tanpa floating point', () => {
    expect(parseQuantityMilli('12,5')).toBe(12500);
    expect(parseQuantityMilli('12.005')).toBe(12005);
    expect(parseQuantityMilli('0,1')).toBe(100);
    expect(parseQuantityMilli('1.2345')).toBeNull();
    expect(parseQuantityMilli('abc')).toBeNull();
    expect(parseQuantityMilli('')).toBe(0);
  });
  it('formatQuantityMilli & formatRupiah', () => {
    expect(formatQuantityMilli(12500)).toBe('12,5');
    expect(formatQuantityMilli(3000)).toBe('3');
    expect(formatQuantityMilli(5)).toBe('0,005');
    expect(formatRupiah(1250000)).toBe('Rp 1.250.000');
  });
});

describe('peta menu v0.6', () => {
  it('menu master terpetakan ke resource yang ada', () => {
    for (const label of ['Pelanggan', 'Kategori Pelanggan', 'Pemasok', 'Kategori Pemasok', 'Barang & Jasa', 'Gudang', 'Kategori Barang', 'Satuan Barang']) {
      const key = MENU_RESOURCE[label];
      expect(key, label).toBeTruthy();
      expect(RESOURCE_BY_KEY.has(key), `${label} → ${key}`).toBe(true);
    }
  });
});
