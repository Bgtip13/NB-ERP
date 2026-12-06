import { query } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission, isValidISODate } from './lib';
import { postedLinesUpTo } from './ledger';
import { buildTrialBalance, buildLedger } from './ledgerMath';

export const trialBalance = query({
  args: { startDate: v.string(), endDate: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, 'laporan.laporan_keuangan', 'view');
    if (args.startDate > args.endDate) throw new ConvexError('Rentang tanggal tidak valid.');
    const accounts = await ctx.db.query('accounts').withIndex('by_code').collect();
    const entries = await ctx.db.query('journalEntries').withIndex('by_date').collect();
    const posted = entries.filter(e => e.status === 'posted' && e.date >= args.startDate && e.date <= args.endDate);
    const totals = new Map<string,{debit:number;credit:number}>();
    for (const entry of posted) {
      const lines = await ctx.db.query('journalLines').withIndex('by_entry', q => q.eq('journalEntryId', entry._id)).collect();
      for (const line of lines) {
        const current = totals.get(line.accountId) || {debit:0,credit:0};
        current.debit += line.debitMinor; current.credit += line.creditMinor;
        totals.set(line.accountId,current);
      }
    }
    return accounts.map(account => {
      const total = totals.get(account._id) || {debit:0,credit:0};
      return {...account,...total,netDebit:total.debit-total.credit};
    }).filter(row => row.debit !== 0 || row.credit !== 0);
  },
});

export const generalLedger = query({
  args:{accountId:v.id('accounts'),startDate:v.string(),endDate:v.string()},
  handler:async(ctx,args)=>{
    await requirePermission(ctx, 'laporan.laporan_keuangan', 'view');
    if(args.startDate>args.endDate) throw new ConvexError('Rentang tanggal tidak valid.');
    const account=await ctx.db.get(args.accountId);
    if(!account) throw new ConvexError('Akun tidak ditemukan.');
    const lines=await ctx.db.query('journalLines').withIndex('by_account',q=>q.eq('accountId',args.accountId)).collect();
    const result=[];
    for(const line of lines){
      const entry=await ctx.db.get(line.journalEntryId);
      if(entry && entry.status==='posted' && entry.date>=args.startDate && entry.date<=args.endDate)
        result.push({date:entry.date,number:entry.number,memo:line.memo||entry.memo,debitMinor:line.debitMinor,creditMinor:line.creditMinor,sourceType:entry.sourceType});
    }
    return result.sort((a,b)=>a.date.localeCompare(b.date)||a.number.localeCompare(b.number));
  },
});

const RPT = 'laporan.laporan_keuangan';
function checkRange(start: string, end: string) {
  if (!isValidISODate(start) || !isValidISODate(end)) throw new ConvexError('Tanggal tidak valid.');
  if (start > end) throw new ConvexError('Rentang tanggal tidak valid.');
}

/** Pilihan akun untuk laporan (semua akun, termasuk nonaktif yang masih punya riwayat). */
export const accountOptions = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, RPT, 'view');
    return (await ctx.db.query('accounts').withIndex('by_code').collect()).map(a => ({ id: a._id, code: a.code, name: a.name, type: a.type, isActive: a.isActive }));
  },
});

/** Neraca Saldo lengkap: saldo awal, mutasi, saldo akhir per akun (jurnal penutupan ikut dihitung). */
export const trialBalanceFull = query({
  args: { startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { startDate, endDate }) => {
    await requirePermission(ctx, RPT, 'view'); checkRange(startDate, endDate);
    const accs = (await ctx.db.query('accounts').withIndex('by_code').collect()).map(a => ({ id: a._id as string, code: a.code, name: a.name, type: a.type }));
    const lines = (await postedLinesUpTo(ctx, endDate)).map(l => ({ ...l, accountId: l.accountId as string }));
    return buildTrialBalance(accs, lines, startDate, endDate);
  },
});

/** Buku Besar satu akun dengan saldo awal dan saldo berjalan menurut sisi normal akun. */
export const generalLedgerFull = query({
  args: { accountId: v.id('accounts'), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { accountId, startDate, endDate }) => {
    await requirePermission(ctx, RPT, 'view'); checkRange(startDate, endDate);
    const account = await ctx.db.get(accountId);
    if (!account) throw new ConvexError('Akun tidak ditemukan.');
    const lines = await ctx.db.query('journalLines').withIndex('by_account', q => q.eq('accountId', accountId)).collect();
    let openingNet = 0; const rows = [];
    for (const l of lines) {
      const e = await ctx.db.get(l.journalEntryId);
      if (!e || e.status !== 'posted' || e.date > endDate) continue;
      if (e.date < startDate) { openingNet += l.debitMinor - l.creditMinor; continue; }
      rows.push({ date: e.date, number: e.number, memo: l.memo || e.memo, debitMinor: l.debitMinor, creditMinor: l.creditMinor, sourceType: e.sourceType });
    }
    return { account: { code: account.code, name: account.name, type: account.type }, ...buildLedger(account.type, openingNet, rows) };
  },
});

/** Laporan Jurnal Umum: seluruh jurnal Diposting (semua sumber) pada rentang tanggal beserta barisnya. */
export const journalReport = query({
  args: { startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { startDate, endDate }) => {
    await requirePermission(ctx, RPT, 'view'); checkRange(startDate, endDate);
    const LIMIT = 1000;
    const entries = (await ctx.db.query('journalEntries').withIndex('by_date', q => q.gte('date', startDate).lte('date', endDate)).collect())
      .filter(e => e.status === 'posted').sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
    const accounts = new Map((await ctx.db.query('accounts').collect()).map(a => [a._id as string, a]));
    const out = [];
    for (const e of entries.slice(0, LIMIT)) {
      const ls = await ctx.db.query('journalLines').withIndex('by_entry', q => q.eq('journalEntryId', e._id)).collect();
      out.push({ id: e._id, date: e.date, number: e.number, memo: e.memo, sourceType: e.sourceType,
        lines: ls.map(l => { const a = accounts.get(l.accountId as string); return { code: a?.code ?? '-', name: a?.name ?? '-', memo: l.memo ?? '', debitMinor: l.debitMinor, creditMinor: l.creditMinor }; }) });
    }
    return { entries: out, truncated: entries.length > LIMIT, totalEntries: entries.length };
  },
});
