import { describe, it, expect } from 'vitest';
import { safeEqual, sha256Hex, generateActivationCode, isValidISODate, normalizeEmail, isPlausibleEmail } from '../convex/lib';

describe('util keamanan', () => {
  it('safeEqual', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(safeEqual('', '')).toBe(true);
  });
  it('sha256Hex deterministik dan benar', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('kode aktivasi berformat XXXX-XXXX-XXXX tanpa karakter ambigu dan acak', () => {
    const a = generateActivationCode(), b = generateActivationCode();
    expect(a).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    expect(a).not.toBe(b);
  });
  it('tanggal & email', () => {
    expect(isValidISODate('2026-02-29')).toBe(false);
    expect(isValidISODate('2028-02-29')).toBe(true);
    expect(normalizeEmail('  Budi@Contoh.CO.ID ')).toBe('budi@contoh.co.id');
    expect(isPlausibleEmail('a@b.co')).toBe(true);
    expect(isPlausibleEmail('a b@c.co')).toBe(false);
  });
});
