// Aturan pelunasan piutang/hutang dan umur saldo — murni TypeScript, dapat diuji unit.
export class ArApError extends Error {}

export type Allocation = { invoiceId: string; amountMinor: number };

/** Memvalidasi alokasi pembayaran terhadap sisa tagihan tiap faktur. Mengembalikan total. */
export function validateAllocations(allocs: Allocation[], outstanding: Map<string, number>): number {
  if (allocs.length < 1) throw new ArApError('Pilih minimal satu faktur dan isi jumlahnya.');
  if (allocs.length > 100) throw new ArApError('Maksimal 100 faktur per dokumen.');
  const seen = new Set<string>();
  let total = 0;
  for (const a of allocs) {
    if (seen.has(a.invoiceId)) throw new ArApError('Faktur yang sama tidak boleh dialokasikan dua kali.');
    seen.add(a.invoiceId);
    if (!Number.isSafeInteger(a.amountMinor) || a.amountMinor <= 0) throw new ArApError('Jumlah alokasi harus bilangan bulat rupiah lebih dari 0.');
    const open = outstanding.get(a.invoiceId);
    if (open === undefined) throw new ArApError('Faktur tidak ditemukan.');
    if (a.amountMinor > open) throw new ArApError('Jumlah alokasi melebihi sisa tagihan faktur.');
    total += a.amountMinor;
    if (!Number.isSafeInteger(total)) throw new ArApError('Total melebihi batas yang dapat diproses.');
  }
  return total;
}

/** Selisih hari kalender (b − a), tanpa pergeseran zona waktu. */
export function daysBetween(a: string, b: string): number {
  const p = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((p(b) - p(a)) / 86_400_000);
}

export type Bucket = 'current' | 'd30' | 'd60' | 'd90' | 'd90plus';
export const BUCKETS: { key: Bucket; label: string }[] = [
  { key: 'current', label: 'Belum jatuh tempo' }, { key: 'd30', label: '1–30 hari' }, { key: 'd60', label: '31–60 hari' },
  { key: 'd90', label: '61–90 hari' }, { key: 'd90plus', label: '> 90 hari' },
];
export function bucketOf(daysOverdue: number): Bucket {
  if (daysOverdue <= 0) return 'current';
  if (daysOverdue <= 30) return 'd30';
  if (daysOverdue <= 60) return 'd60';
  if (daysOverdue <= 90) return 'd90';
  return 'd90plus';
}

export type AgingRow = { contactId: string; contactName: string; outstandingMinor: number; bucket: Bucket };
export type AgingSummary = { contactId: string; contactName: string; totalMinor: number; buckets: Record<Bucket, number> };

/** Ringkasan per kontak dan baris total. Urut menurun menurut total. */
export function summarizeAging(rows: AgingRow[]): { contacts: AgingSummary[]; totals: Record<Bucket, number>; grandTotal: number } {
  const empty = (): Record<Bucket, number> => ({ current: 0, d30: 0, d60: 0, d90: 0, d90plus: 0 });
  const by = new Map<string, AgingSummary>();
  const totals = empty(); let grandTotal = 0;
  for (const r of rows) {
    const s = by.get(r.contactId) ?? { contactId: r.contactId, contactName: r.contactName, totalMinor: 0, buckets: empty() };
    s.buckets[r.bucket] += r.outstandingMinor; s.totalMinor += r.outstandingMinor;
    totals[r.bucket] += r.outstandingMinor; grandTotal += r.outstandingMinor;
    by.set(r.contactId, s);
  }
  return { contacts: [...by.values()].sort((a, b) => b.totalMinor - a.totalMinor || a.contactName.localeCompare(b.contactName)), totals, grandTotal };
}
