// Validasi & normalisasi data master — murni TypeScript (tanpa dependensi Convex)
// agar bisa diuji unit dan dipakai bersama oleh backend dan web.

export const MAX_MINOR = Number.MAX_SAFE_INTEGER;

/** Kode master: huruf besar/angka dan . _ / - ; 1–30 karakter; diawali huruf/angka. */
export function normalizeCode(input: string): string {
  return input.trim().toUpperCase().replace(/\s+/g, '');
}
export function isValidCode(code: string): boolean {
  return /^[A-Z0-9][A-Z0-9._\/-]{0,29}$/.test(code);
}

/** NPWP: 15 digit (format lama) atau 16 digit (NIK/NPWP baru). Pemisah titik/strip diabaikan. */
export function normalizeTaxNumber(input: string): string {
  return input.replace(/[\s.\-]/g, '');
}
export function isValidTaxNumber(digits: string): boolean {
  return /^\d{15,16}$/.test(digits);
}

export function isValidPaymentTerm(days: number): boolean {
  return Number.isInteger(days) && days >= 0 && days <= 365;
}

export function isSafeMinor(n: number): boolean {
  return Number.isSafeInteger(n) && n >= 0;
}

/** Jumlah stok dalam satuan milli (1 unit = 1000). Maksimum 3 desimal sudah tercermin sebagai bilangan bulat. */
export function isSafeQuantityMilli(n: number): boolean {
  return Number.isSafeInteger(n) && n >= 0;
}

export function formatSequence(prefix: string, n: number, width = 4): string {
  return `${prefix}${String(n).padStart(width, '0')}`;
}

export function cleanOptional(input: string | undefined | null, max = 500): string | undefined {
  const v = (input ?? '').trim();
  if (!v) return undefined;
  return v.slice(0, max);
}

export const ITEM_TYPES = ['inventory', 'non_inventory', 'service'] as const;
export type ItemType = typeof ITEM_TYPES[number];
export const ITEM_TYPE_LABEL: Record<ItemType, string> = {
  inventory: 'Persediaan', non_inventory: 'Non-persediaan', service: 'Jasa',
};
/** Hanya barang jenis Persediaan yang stoknya dilacak. */
export function tracksInventory(t: ItemType): boolean { return t === 'inventory'; }
