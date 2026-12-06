// Helper buku besar yang dipakai bersama modul penjualan dan pembelian.
import { MutationCtx, QueryCtx } from './_generated/server';
import { Doc, Id } from './_generated/dataModel';
import { ConvexError } from 'convex/values';
import { JournalLine } from './salesMath';

export async function accountByCode(ctx: MutationCtx, code: string, label: string) {
  const acc = await ctx.db.query('accounts').withIndex('by_code', q => q.eq('code', code)).first();
  if (!acc || !acc.isActive) throw new ConvexError(`Akun ${label} (kode ${code}) tidak ditemukan/aktif. Buat atau aktifkan dulu di Daftar Akun.`);
  return acc;
}

/** Akun pilihan barang bila aktif; jika kosong/nonaktif, jatuh ke akun standar berdasarkan kode. */
export async function resolveAccount(ctx: MutationCtx, preferred: Id<'accounts'> | undefined, fallbackCode: string, label: string): Promise<Doc<'accounts'>> {
  if (preferred) { const a = await ctx.db.get(preferred); if (a && a.isActive) return a; }
  return await accountByCode(ctx, fallbackCode, label);
}

export async function assertPeriodOpen(ctx: MutationCtx, date: string) {
  const periods = await ctx.db.query('fiscalPeriods').withIndex('by_dates').collect();
  if (periods.find(p => date >= p.startDate && date <= p.endDate)?.status === 'closed') throw new ConvexError('Periode akuntansi untuk tanggal dokumen sudah ditutup.');
}

export async function writeJournal(ctx: MutationCtx, userId: Id<'users'>, number: string, date: string, memo: string, sourceId: Id<'transactions'>, lines: JournalLine[], sourceType: string) {
  if (await ctx.db.query('journalEntries').withIndex('by_number', q => q.eq('number', number)).first()) throw new ConvexError('Nomor jurnal sudah digunakan.');
  const debit = lines.reduce((s, l) => s + l.debitMinor, 0), credit = lines.reduce((s, l) => s + l.creditMinor, 0);
  if (debit !== credit) throw new ConvexError('Jurnal tidak seimbang.');
  const now = Date.now();
  const entryId = await ctx.db.insert('journalEntries', { number, date, memo, sourceType, sourceId, status: 'posted', createdBy: userId, createdAt: now, postedAt: now });
  for (const l of lines) await ctx.db.insert('journalLines', { journalEntryId: entryId, accountId: l.accountId as Id<'accounts'>, memo: l.memo, debitMinor: l.debitMinor, creditMinor: l.creditMinor });
  return entryId;
}

/** Himpunan akun buku besar yang ditautkan sebagai Akun Kas & Bank aktif; null bila belum ada master (mode kompatibel v0.9). */
export async function activeBankAccountIds(ctx: QueryCtx | MutationCtx): Promise<Set<Id<'accounts'>> | null> {
  const rows = await ctx.db.query('bankAccounts').collect();
  if (rows.length === 0) return null;
  return new Set(rows.filter(r => r.isActive).map(r => r.accountId));
}

/** Menolak pembatalan bila ada baris jurnal dokumen yang sudah dicocokkan dalam rekonsiliasi bank. */
export async function assertNotReconciled(ctx: QueryCtx | MutationCtx, journalEntryId: Id<'journalEntries'>) {
  const lines = await ctx.db.query('journalLines').withIndex('by_entry', q => q.eq('journalEntryId', journalEntryId)).collect();
  for (const l of lines) {
    const hit = await ctx.db.query('reconciledLines').withIndex('by_line', q => q.eq('journalLineId', l._id)).first();
    if (hit) throw new ConvexError('Transaksi ini sudah direkonsiliasi bank. Batalkan rekonsiliasi terakhir (Histori Bank) terlebih dahulu.');
  }
}

/** Seluruh baris jurnal Diposting dengan tanggal ≤ `to`, dipipihkan untuk laporan keuangan. */
export async function postedLinesUpTo(ctx: QueryCtx | MutationCtx, to: string) {
  const entries = await ctx.db.query('journalEntries').withIndex('by_date', q => q.lte('date', to)).collect();
  const out: { accountId: Id<'accounts'>; date: string; sourceType: string; debitMinor: number; creditMinor: number }[] = [];
  for (const e of entries) {
    if (e.status !== 'posted') continue;
    const lines = await ctx.db.query('journalLines').withIndex('by_entry', q => q.eq('journalEntryId', e._id)).collect();
    for (const l of lines) out.push({ accountId: l.accountId, date: e.date, sourceType: e.sourceType, debitMinor: l.debitMinor, creditMinor: l.creditMinor });
  }
  return out;
}
