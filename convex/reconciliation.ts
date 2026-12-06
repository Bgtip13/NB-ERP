// Rekonsiliasi bank: mencocokkan baris jurnal akun bank dengan rekening koran.
// Baris yang dicentang dan disimpan menjadi "ter-rekon"; selisih terhadap saldo rekening koran harus 0.
import { query, mutation, QueryCtx } from './_generated/server';
import { Id } from './_generated/dataModel';
import { v, ConvexError } from 'convex/values';
import { requirePermission, isValidISODate } from './lib';
import { audit } from './codes';
import { reconciliationSummary, netOf } from './cashMath';

const R = 'kas_bank.rekonsiliasi';
const MAX_LINES = 1000;

async function requireBank(ctx: QueryCtx, accountId: Id<'accounts'>) {
  const bank = await ctx.db.query('bankAccounts').withIndex('by_account', q => q.eq('accountId', accountId)).first();
  if (!bank) throw new ConvexError('Akun ini bukan Akun Kas & Bank.');
  return bank;
}

/** Saldo ter-rekon saat ini dan rekonsiliasi terakhir untuk satu akun. */
async function clearedState(ctx: QueryCtx, accountId: Id<'accounts'>) {
  const rec = await ctx.db.query('reconciledLines').withIndex('by_account', q => q.eq('accountId', accountId)).collect();
  let opening = 0;
  for (const r of rec) { const l = await ctx.db.get(r.journalLineId); if (l) opening += netOf(l); }
  const last = await ctx.db.query('reconciliations').withIndex('by_account', q => q.eq('accountId', accountId)).order('desc').first();
  return { clearedIds: new Set(rec.map(r => r.journalLineId as string)), openingClearedMinor: opening, last };
}

export const unclearedLines = query({
  args: { accountId: v.id('accounts'), statementDate: v.string() },
  handler: async (ctx, { accountId, statementDate }) => {
    await requirePermission(ctx, R, 'view');
    if (!isValidISODate(statementDate)) throw new ConvexError('Tanggal rekening koran tidak valid.');
    await requireBank(ctx, accountId);
    const st = await clearedState(ctx, accountId);
    const lines = await ctx.db.query('journalLines').withIndex('by_account', q => q.eq('accountId', accountId)).collect();
    const rows = [];
    for (const l of lines) {
      if (st.clearedIds.has(l._id as string)) continue;
      const e = await ctx.db.get(l.journalEntryId);
      if (!e || e.status !== 'posted' || e.date > statementDate) continue;
      rows.push({ lineId: l._id, date: e.date, number: e.number, memo: l.memo || e.memo, debitMinor: l.debitMinor, creditMinor: l.creditMinor, sourceType: e.sourceType });
    }
    rows.sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
    return { openingClearedMinor: st.openingClearedMinor, lastStatementDate: st.last?.statementDate ?? null, lastStatementBalanceMinor: st.last?.statementBalanceMinor ?? null, rows };
  },
});

export const reconcile = mutation({
  args: { accountId: v.id('accounts'), statementDate: v.string(), statementBalanceMinor: v.number(), lineIds: v.array(v.id('journalLines')) },
  handler: async (ctx, a) => {
    const { user } = await requirePermission(ctx, R, 'create');
    if (!isValidISODate(a.statementDate)) throw new ConvexError('Tanggal rekening koran tidak valid.');
    if (!Number.isSafeInteger(a.statementBalanceMinor)) throw new ConvexError('Saldo rekening koran harus bilangan bulat rupiah.');
    await requireBank(ctx, a.accountId);
    if (a.lineIds.length < 1) throw new ConvexError('Centang minimal satu transaksi yang cocok dengan rekening koran.');
    if (a.lineIds.length > MAX_LINES) throw new ConvexError(`Maksimal ${MAX_LINES} transaksi per rekonsiliasi; bagi menjadi beberapa tanggal.`);
    if (new Set(a.lineIds).size !== a.lineIds.length) throw new ConvexError('Ada transaksi yang dipilih dua kali.');
    const st = await clearedState(ctx, a.accountId);
    if (st.last && a.statementDate < st.last.statementDate) throw new ConvexError(`Tanggal tidak boleh sebelum rekonsiliasi terakhir (${st.last.statementDate}).`);
    const picked = [];
    for (const id of a.lineIds) {
      const l = await ctx.db.get(id);
      if (!l || l.accountId !== a.accountId) throw new ConvexError('Ada transaksi yang bukan milik akun ini.');
      if (st.clearedIds.has(id as string)) throw new ConvexError('Ada transaksi yang sudah direkonsiliasi sebelumnya.');
      const e = await ctx.db.get(l.journalEntryId);
      if (!e || e.status !== 'posted') throw new ConvexError('Ada transaksi yang tidak valid.');
      if (e.date > a.statementDate) throw new ConvexError(`Transaksi ${e.number} bertanggal setelah tanggal rekening koran.`);
      picked.push(l);
    }
    const sum = reconciliationSummary(st.openingClearedMinor, picked, a.statementBalanceMinor);
    if (sum.differenceMinor !== 0) throw new ConvexError(`Selisih rekonsiliasi harus 0 (saat ini ${sum.differenceMinor}). Periksa saldo rekening koran dan transaksi yang dicentang.`);
    const recId = await ctx.db.insert('reconciliations', { accountId: a.accountId, statementDate: a.statementDate, statementBalanceMinor: a.statementBalanceMinor, lineCount: picked.length, createdBy: user._id, createdAt: Date.now() });
    for (const l of picked) await ctx.db.insert('reconciledLines', { reconciliationId: recId, accountId: a.accountId, journalLineId: l._id });
    await audit(ctx, user._id, 'reconcile', 'reconciliation', recId, undefined, { statementDate: a.statementDate, balance: a.statementBalanceMinor, lines: picked.length });
    return recId;
  },
});

export const history = query({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, { accountId }) => {
    await requirePermission(ctx, R, 'view');
    await requireBank(ctx, accountId);
    const rows = await ctx.db.query('reconciliations').withIndex('by_account', q => q.eq('accountId', accountId)).order('desc').collect();
    return rows.map((r, i) => ({ ...r, isLatest: i === 0 }));
  },
});

export const detail = query({
  args: { reconciliationId: v.id('reconciliations') },
  handler: async (ctx, { reconciliationId }) => {
    await requirePermission(ctx, R, 'view');
    const lines = await ctx.db.query('reconciledLines').withIndex('by_reconciliation', q => q.eq('reconciliationId', reconciliationId)).collect();
    const rows = [];
    for (const rl of lines) {
      const l = await ctx.db.get(rl.journalLineId); if (!l) continue;
      const e = await ctx.db.get(l.journalEntryId);
      rows.push({ lineId: l._id, date: e?.date ?? '', number: e?.number ?? '-', memo: l.memo || e?.memo || '', debitMinor: l.debitMinor, creditMinor: l.creditMinor });
    }
    return rows.sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
  },
});

/** Hanya rekonsiliasi terakhir suatu akun yang boleh dibatalkan, supaya saldo ter-rekon tetap konsisten. */
export const undoLast = mutation({
  args: { reconciliationId: v.id('reconciliations') },
  handler: async (ctx, { reconciliationId }) => {
    const { user } = await requirePermission(ctx, R, 'update');
    const rec = await ctx.db.get(reconciliationId);
    if (!rec) throw new ConvexError('Rekonsiliasi tidak ditemukan.');
    const latest = await ctx.db.query('reconciliations').withIndex('by_account', q => q.eq('accountId', rec.accountId)).order('desc').first();
    if (!latest || latest._id !== reconciliationId) throw new ConvexError('Hanya rekonsiliasi terakhir yang dapat dibatalkan.');
    const lines = await ctx.db.query('reconciledLines').withIndex('by_reconciliation', q => q.eq('reconciliationId', reconciliationId)).collect();
    for (const l of lines) await ctx.db.delete(l._id);
    await ctx.db.delete(reconciliationId);
    await audit(ctx, user._id, 'undo', 'reconciliation', reconciliationId, { statementDate: rec.statementDate, balance: rec.statementBalanceMinor, lines: rec.lineCount }, undefined);
  },
});
