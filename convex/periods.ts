import { mutation, query } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission, isValidISODate } from './lib';

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, 'buku_besar.periode_akuntansi', 'view');
    return await ctx.db.query('fiscalPeriods').withIndex('by_dates').collect();
  },
});

export const create = mutation({
  args: { name:v.string(), startDate:v.string(), endDate:v.string() },
  handler: async (ctx,args) => {
    const { user } = await requirePermission(ctx, 'buku_besar.periode_akuntansi', 'create');
    const name = args.name.trim();
    if (!name || !isValidISODate(args.startDate) || !isValidISODate(args.endDate) || args.startDate > args.endDate)
      throw new ConvexError('Nama dan rentang periode tidak valid.');
    const periods = await ctx.db.query('fiscalPeriods').collect();
    if (periods.some(p => args.startDate <= p.endDate && args.endDate >= p.startDate))
      throw new ConvexError('Periode bertumpang tindih dengan periode yang sudah ada.');
    const id = await ctx.db.insert('fiscalPeriods',{name,startDate:args.startDate,endDate:args.endDate,status:'open'});
    await ctx.db.insert('auditLogs',{actorId:user._id,action:'create',entityType:'fiscalPeriod',entityId:id,afterJson:JSON.stringify(args),createdAt:Date.now()});
    return id;
  },
});

export const close = mutation({
  args: { id:v.id('fiscalPeriods') },
  handler: async (ctx,args) => {
    const { user } = await requirePermission(ctx, 'buku_besar.periode_akuntansi', 'update');
    const period = await ctx.db.get(args.id);
    if (!period) throw new ConvexError('Periode tidak ditemukan.');
    if (period.status === 'closed') throw new ConvexError('Periode sudah ditutup.');
    const entries = await ctx.db.query('journalEntries').withIndex('by_date').collect();
    const posted = entries.filter(e => e.status === 'posted' && e.date >= period.startDate && e.date <= period.endDate);
    for (const entry of posted) {
      const lines = await ctx.db.query('journalLines').withIndex('by_entry',q=>q.eq('journalEntryId',entry._id)).collect();
      const debit = lines.reduce((s,l)=>s+l.debitMinor,0);
      const credit = lines.reduce((s,l)=>s+l.creditMinor,0);
      if (debit !== credit) throw new ConvexError(`Jurnal ${entry.number} tidak seimbang; periode tidak dapat ditutup.`);
    }
    await ctx.db.patch(args.id,{status:'closed',closedAt:Date.now(),closedBy:user._id});
    await ctx.db.insert('auditLogs',{actorId:user._id,action:'close',entityType:'fiscalPeriod',entityId:args.id,beforeJson:JSON.stringify({status:period.status}),afterJson:JSON.stringify({status:'closed'}),createdAt:Date.now()});
  },
});
