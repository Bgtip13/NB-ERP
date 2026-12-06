import { mutation, query } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission, assertSafeMinor, isValidISODate } from './lib';

export const getStatus = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, 'buku_besar.saldo_awal', 'view');
    const existing = await ctx.db.query('journalEntries').withIndex('by_source',q=>q.eq('sourceType','opening_balance')).first();
    return {isSet:!!existing, entry:existing};
  },
});

export const set = mutation({
  args: {
    date:v.string(), number:v.string(), memo:v.string(),
    lines:v.array(v.object({accountId:v.id('accounts'),debitMinor:v.number(),creditMinor:v.number()})),
  },
  handler: async (ctx,args) => {
    const { user } = await requirePermission(ctx, 'buku_besar.saldo_awal', 'create');
    if (!isValidISODate(args.date) || !args.number.trim()) throw new ConvexError('Tanggal dan nomor saldo awal wajib valid.');
    const already = await ctx.db.query('journalEntries').withIndex('by_source',q=>q.eq('sourceType','opening_balance')).first();
    if (already) throw new ConvexError('Saldo awal sudah pernah dicatat. Gunakan jurnal penyesuaian untuk koreksi.');
    if (args.lines.length < 2) throw new ConvexError('Saldo awal memerlukan minimal dua akun.');
    let debit=0,credit=0;
    for (const line of args.lines) {
      assertSafeMinor(line.debitMinor,'Debit'); assertSafeMinor(line.creditMinor,'Kredit');
      if ((line.debitMinor===0)===(line.creditMinor===0)) throw new ConvexError('Setiap baris harus memiliki debit atau kredit saja.');
      const account=await ctx.db.get(line.accountId);
      if (!account || !account.isActive) throw new ConvexError('Akun tidak valid atau tidak aktif.');
      debit+=line.debitMinor; credit+=line.creditMinor;
    }
    assertSafeMinor(debit,'Total debit'); assertSafeMinor(credit,'Total kredit');
    if (debit!==credit) throw new ConvexError('Total saldo awal debit dan kredit harus sama.');
    const duplicate=await ctx.db.query('journalEntries').withIndex('by_number',q=>q.eq('number',args.number.trim())).unique();
    if (duplicate) throw new ConvexError('Nomor jurnal sudah digunakan.');
    const now=Date.now();
    const entryId=await ctx.db.insert('journalEntries',{
      number:args.number.trim(),date:args.date,memo:args.memo.trim()||'Pencatatan saldo awal',
      sourceType:'opening_balance',status:'posted',createdBy:user._id,createdAt:now,postedAt:now,
    });
    for (const line of args.lines) await ctx.db.insert('journalLines',{journalEntryId:entryId,...line});
    await ctx.db.insert('auditLogs',{actorId:user._id,action:'set',entityType:'openingBalance',entityId:entryId,afterJson:JSON.stringify({date:args.date,debit,credit}),createdAt:now});
    return entryId;
  },
});
