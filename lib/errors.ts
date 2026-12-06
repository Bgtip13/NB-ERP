import { ConvexError } from 'convex/values';

/** Pesan galat yang aman ditampilkan ke pengguna (ConvexError tidak disamarkan di produksi). */
export function errorMessage(e: unknown): string {
  if (e instanceof ConvexError) return typeof e.data === 'string' ? e.data : 'Terjadi kesalahan.';
  const msg = e instanceof Error ? e.message : '';
  const m = msg.match(/Uncaught (?:Convex)?Error:\s*(.*?)(?:\n|$)/);
  if (m) return m[1];
  if (/Server Error/i.test(msg)) return 'Terjadi kesalahan pada server. Coba lagi atau hubungi administrator.';
  return msg || 'Terjadi kesalahan.';
}
