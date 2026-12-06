// Pemformatan & parsing angka untuk formulir. Tanpa floating point untuk uang/jumlah.

export const formatRupiah = (minor: number) =>
  'Rp ' + new Intl.NumberFormat('id-ID').format(minor);

/** "1.250.000" / "1250000" / "Rp 1.250.000" → 1250000. Kosong → 0. Tidak valid → null. */
export function parseRupiah(input: string): number | null {
  const digits = input.replace(/^\s*Rp\s*/i, '').replace(/[.\s]/g, '');
  if (digits === '') return 0;
  if (!/^\d+$/.test(digits)) return null;
  const n = Number(digits);
  return Number.isSafeInteger(n) ? n : null;
}

/** "12,5" / "12.5" → 12500 (milli). Maksimum 3 desimal; dihitung dari string, bukan float. */
export function parseQuantityMilli(input: string): number | null {
  const t = input.trim().replace(',', '.');
  if (t === '') return 0;
  const m = t.match(/^(\d+)(?:\.(\d{1,3}))?$/);
  if (!m) return null;
  const whole = Number(m[1]);
  const frac = Number((m[2] ?? '').padEnd(3, '0') || '0');
  const n = whole * 1000 + frac;
  return Number.isSafeInteger(n) ? n : null;
}

export function formatQuantityMilli(milli: number): string {
  const whole = Math.trunc(milli / 1000);
  const frac = String(milli % 1000).padStart(3, '0').replace(/0+$/, '');
  return new Intl.NumberFormat('id-ID').format(whole) + (frac ? ',' + frac : '');
}

/** "11" / "1,5" / "11%" → basis poin (1100 / 150). Maksimal 2 desimal, 0–100%. */
export function parsePercentBp(input: string): number | null {
  const t = input.trim().replace('%', '').replace(',', '.');
  const m = t.match(/^(\d{1,3})(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  const bp = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || '0');
  return bp <= 10000 ? bp : null;
}
export const formatPercentBp = (bp: number) =>
  (bp / 100).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + '%';
