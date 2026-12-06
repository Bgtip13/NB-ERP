// Laporan keuangan: Laba Rugi, Neraca, Perubahan Modal, Arus Kas. Semua dihitung dari jurnal Diposting.
import { query } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission, isValidISODate } from './lib';
import { postedLinesUpTo } from './ledger';
import { buildIncomeStatement, buildBalanceSheet, buildEquityChanges, buildCashFlow, Acc } from './financialMath';

const R = 'laporan.laporan_keuangan';

function checkRange(start: string, end: string) {
  if (!isValidISODate(start) || !isValidISODate(end)) throw new ConvexError('Tanggal tidak valid.');
  if (start > end) throw new ConvexError('Rentang tanggal tidak valid.');
}
async function loadAccounts(ctx: any): Promise<Acc[]> {
  return (await ctx.db.query('accounts').withIndex('by_code').collect()).map((a: any) => ({ id: a._id as string, code: a.code, name: a.name, type: a.type }));
}

export const incomeStatement = query({
  args: { startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { startDate, endDate }) => {
    await requirePermission(ctx, R, 'view'); checkRange(startDate, endDate);
    const lines = (await postedLinesUpTo(ctx, endDate)).filter(l => l.date >= startDate);
    return buildIncomeStatement(await loadAccounts(ctx), lines);
  },
});

export const balanceSheet = query({
  args: { asOf: v.string() },
  handler: async (ctx, { asOf }) => {
    await requirePermission(ctx, R, 'view');
    if (!isValidISODate(asOf)) throw new ConvexError('Tanggal tidak valid.');
    return buildBalanceSheet(await loadAccounts(ctx), await postedLinesUpTo(ctx, asOf));
  },
});

export const equityChanges = query({
  args: { startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { startDate, endDate }) => {
    await requirePermission(ctx, R, 'view'); checkRange(startDate, endDate);
    return buildEquityChanges(await loadAccounts(ctx), await postedLinesUpTo(ctx, endDate), startDate);
  },
});

export const cashFlow = query({
  args: { startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { startDate, endDate }) => {
    await requirePermission(ctx, R, 'view'); checkRange(startDate, endDate);
    const banks = new Set((await ctx.db.query('bankAccounts').collect()).map(b => b.accountId as string));
    if (banks.size === 0) throw new ConvexError('Belum ada Akun Kas & Bank. Buat dulu di menu Akun Kas & Bank.');
    return buildCashFlow(banks, await postedLinesUpTo(ctx, endDate), startDate);
  },
});
