// Laporan kas & bank: Mutasi Rekening (rekening koran per akun) dan Pergerakan Kas & Bank (ringkasan semua akun).
import { query, QueryCtx } from './_generated/server';
import { Id } from './_generated/dataModel';
import { v, ConvexError } from 'convex/values';
import { requirePermission } from './lib';
import { runningStatement } from './cashMath';

const R = 'laporan.laporan_keuangan';

/** Baris jurnal akun beserta tanggal & nomor jurnal induknya (hanya jurnal Diposting). */
async function accountLines(ctx: QueryCtx, accountId: Id<'accounts'>) {
  const lines = await ctx.db.query('journalLines').withIndex('by_account', q => q.eq('accountId', accountId)).collect();
  const out = [];
  for (const l of lines) {
    const e = await ctx.db.get(l.journalEntryId);
    if (!e || e.status !== 'posted') continue;
    out.push({ lineId: l._id, date: e.date, number: e.number, memo: l.memo || e.memo, debitMinor: l.debitMinor, creditMinor: l.creditMinor, sourceType: e.sourceType });
  }
  return out;
}

export const statement = query({
  args: { accountId: v.id('accounts'), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, a) => {
    await requirePermission(ctx, R, 'view');
    if (a.startDate > a.endDate) throw new ConvexError('Rentang tanggal tidak valid.');
    const bank = await ctx.db.query('bankAccounts').withIndex('by_account', q => q.eq('accountId', a.accountId)).first();
    if (!bank) throw new ConvexError('Akun ini bukan Akun Kas & Bank.');
    const all = await accountLines(ctx, a.accountId);
    const opening = all.filter(l => l.date < a.startDate).reduce((s, l) => s + l.debitMinor - l.creditMinor, 0);
    const cleared = new Set((await ctx.db.query('reconciledLines').withIndex('by_account', q => q.eq('accountId', a.accountId)).collect()).map(r => r.journalLineId as string));
    const inRange = all.filter(l => l.date >= a.startDate && l.date <= a.endDate).map(l => ({ ...l, cleared: cleared.has(l.lineId as string) }));
    const st = runningStatement(opening, inRange);
    return { name: bank.name, openingMinor: opening, ...st };
  },
});

export const movements = query({
  args: { startDate: v.string(), endDate: v.string() },
  handler: async (ctx, a) => {
    await requirePermission(ctx, R, 'view');
    if (a.startDate > a.endDate) throw new ConvexError('Rentang tanggal tidak valid.');
    const banks = await ctx.db.query('bankAccounts').collect();
    const rows = [];
    for (const b of banks) {
      const acc = await ctx.db.get(b.accountId);
      const lines = await accountLines(ctx, b.accountId);
      let opening = 0, inMinor = 0, outMinor = 0;
      for (const l of lines) {
        if (l.date < a.startDate) opening += l.debitMinor - l.creditMinor;
        else if (l.date <= a.endDate) { inMinor += l.debitMinor; outMinor += l.creditMinor; }
      }
      rows.push({ accountId: b.accountId, code: acc?.code ?? '-', name: b.name, kind: b.kind, isActive: b.isActive, openingMinor: opening, inMinor, outMinor, closingMinor: opening + inMinor - outMinor });
    }
    return rows.sort((x, y) => x.code.localeCompare(y.code));
  },
});
