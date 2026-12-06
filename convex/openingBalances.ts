import { mutation, query } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission, assertSafeMinor, isValidISODate } from './lib';
import { nextCode } from './codes';

const RESOURCE = 'buku_besar.saldo_awal';

/** Akun aktif untuk formulir saldo awal (izin Saldo Awal, bukan Daftar Akun). */
export const accountOptions = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, RESOURCE, 'view');
    const rows = await ctx.db.query('accounts').withIndex('by_code').collect();
    return rows.filter(a => a.isActive).map(a => ({ id: a._id, code: a.code, name: a.name, type: a.type }));
  },
});

export const getStatus = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, RESOURCE, 'view');
    const existing = await ctx.db.query('journalEntries').withIndex('by_source', q => q.eq('sourceType', 'opening_balance')).first();
    return { isSet: !!existing, entry: existing ?? null };
  },
});

/** Saldo awal beserta barisnya (kode & nama akun) untuk tampilan setelah diposting. */
export const detail = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, RESOURCE, 'view');
    const entry = await ctx.db.query('journalEntries').withIndex('by_source', q => q.eq('sourceType', 'opening_balance')).first();
    if (!entry) return { isSet: false, entry: null, lines: [] as { accountId: string; code: string; name: string; debitMinor: number; creditMinor: number }[] };
    const rows = await ctx.db.query('journalLines').withIndex('by_entry', q => q.eq('journalEntryId', entry._id)).collect();
    const accounts = new Map((await ctx.db.query('accounts').collect()).map(a => [a._id, a]));
    const lines = rows.map(l => {
      const a = accounts.get(l.accountId);
      return { accountId: l.accountId, code: a?.code ?? '-', name: a?.name ?? '-', debitMinor: l.debitMinor, creditMinor: l.creditMinor };
    }).sort((a, b) => a.code.localeCompare(b.code, 'id'));
    return {
      isSet: true,
      entry: { id: entry._id, number: entry.number, date: entry.date, memo: entry.memo, postedAt: entry.postedAt ?? entry.createdAt },
      lines,
    };
  },
});

export const set = mutation({
  args: {
    date: v.string(), number: v.optional(v.string()), memo: v.string(),
    lines: v.array(v.object({ accountId: v.id('accounts'), debitMinor: v.number(), creditMinor: v.number() })),
  },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, RESOURCE, 'create');
    if (!isValidISODate(args.date)) throw new ConvexError('Tanggal saldo awal tidak valid.');
    const already = await ctx.db.query('journalEntries').withIndex('by_source', q => q.eq('sourceType', 'opening_balance')).first();
    if (already) throw new ConvexError('Saldo awal sudah pernah dicatat. Gunakan jurnal penyesuaian untuk koreksi.');
    if (args.lines.length < 2) throw new ConvexError('Saldo awal memerlukan minimal dua akun.');
    const seen = new Set<string>();
    let debit = 0, credit = 0;
    for (const line of args.lines) {
      assertSafeMinor(line.debitMinor, 'Debit'); assertSafeMinor(line.creditMinor, 'Kredit');
      if ((line.debitMinor === 0) === (line.creditMinor === 0)) throw new ConvexError('Setiap baris harus memiliki debit atau kredit saja.');
      const account = await ctx.db.get(line.accountId);
      if (!account || !account.isActive) throw new ConvexError('Akun tidak valid atau tidak aktif.');
      if (seen.has(line.accountId)) throw new ConvexError(`Akun ${account.code} dipakai lebih dari satu baris.`);
      seen.add(line.accountId);
      debit += line.debitMinor; credit += line.creditMinor;
    }
    assertSafeMinor(debit, 'Total debit'); assertSafeMinor(credit, 'Total kredit');
    if (debit !== credit) throw new ConvexError('Total saldo awal debit dan kredit harus sama.');

    const exists = async (number: string) =>
      !!(await ctx.db.query('journalEntries').withIndex('by_number', q => q.eq('number', number)).first());
    let number = args.number?.trim() ?? '';
    if (number) {
      if (await exists(number)) throw new ConvexError('Nomor jurnal sudah digunakan.');
    } else {
      number = await nextCode(ctx, 'journal_opening_balance', 'SA-', exists);
    }
    const now = Date.now();
    const entryId = await ctx.db.insert('journalEntries', {
      number, date: args.date, memo: args.memo.trim() || 'Pencatatan saldo awal',
      sourceType: 'opening_balance', status: 'posted', createdBy: user._id, createdAt: now, postedAt: now,
    });
    for (const line of args.lines) await ctx.db.insert('journalLines', { journalEntryId: entryId, ...line });
    await ctx.db.insert('auditLogs', {
      actorId: user._id, action: 'set', entityType: 'openingBalance', entityId: entryId,
      afterJson: JSON.stringify({ number, date: args.date, debit, credit }), createdAt: now,
    });
    return { id: entryId, number, debit, credit };
  },
});
