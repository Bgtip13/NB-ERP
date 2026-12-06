import { mutation, query } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission, assertSafeMinor, isValidISODate } from './lib';
import { audit, nextCode } from './codes';
import { assertPeriodOpen, assertNotReconciled } from './ledger';
import { reverseJournal } from './salesMath';

const lineValidator = v.object({
  accountId: v.id('accounts'), memo: v.optional(v.string()),
  debitMinor: v.number(), creditMinor: v.number(),
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, 'buku_besar.jurnal_umum', 'view');
    return await ctx.db.query('journalEntries').withIndex('by_date').order('desc').take(100);
  },
});

export const createAndPost = mutation({
  args: {
    number: v.optional(v.string()), date: v.string(), memo: v.string(),
    lines: v.array(lineValidator),
  },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, 'buku_besar.jurnal_umum', 'create');
    if (!isValidISODate(args.date)) throw new ConvexError('Tanggal valid wajib diisi.');
    if (args.memo.trim().length > 500) throw new ConvexError('Keterangan maksimal 500 karakter.');
    // Nomor kosong → otomatis JU-0001, dst. (melewati nomor yang sudah dipakai).
    const typed = (args.number ?? '').trim();
    const number = typed || await nextCode(ctx, 'manual_journal', 'JU-', async c => !!(await ctx.db.query('journalEntries').withIndex('by_number', q => q.eq('number', c)).first()));
    if (args.lines.length < 2) throw new ConvexError('Jurnal harus memiliki minimal dua baris.');
    const duplicate = await ctx.db.query('journalEntries').withIndex('by_number', q => q.eq('number', number)).unique();
    if (duplicate) throw new ConvexError('Nomor jurnal sudah digunakan.');
    const period = await ctx.db.query('fiscalPeriods').withIndex('by_dates').collect();
    const matching = period.find(p => args.date >= p.startDate && args.date <= p.endDate);
    if (matching?.status === 'closed') throw new ConvexError('Periode akuntansi sudah ditutup.');
    let debit = 0, credit = 0;
    const accountRows = [];
    for (const line of args.lines) {
      assertSafeMinor(line.debitMinor, 'Debit');
      assertSafeMinor(line.creditMinor, 'Kredit');
      if (line.debitMinor > 0 && line.creditMinor > 0) throw new ConvexError('Satu baris tidak boleh berisi debit dan kredit sekaligus.');
      if (line.debitMinor === 0 && line.creditMinor === 0) throw new ConvexError('Baris jurnal tidak boleh kosong.');
      const account = await ctx.db.get(line.accountId);
      if (!account || !account.isActive) throw new ConvexError('Jurnal menggunakan akun yang tidak aktif.');
      debit += line.debitMinor; credit += line.creditMinor;
    }
    assertSafeMinor(debit, 'Total debit'); assertSafeMinor(credit, 'Total kredit');
    if (debit !== credit) throw new ConvexError(`Jurnal tidak seimbang. Debit ${debit} dan kredit ${credit}.`);
    const now = Date.now();
    const entryId = await ctx.db.insert('journalEntries', {
      number, date: args.date, memo: args.memo.trim(), sourceType: 'manual',
      status: 'posted', createdBy: user._id, createdAt: now, postedAt: now,
    });
    for (const line of args.lines) await ctx.db.insert('journalLines', { journalEntryId: entryId, ...line });
    await ctx.db.insert('auditLogs', {
      actorId:user._id, action:'post', entityType:'journalEntry', entityId:entryId,
      afterJson:JSON.stringify({number,date:args.date,debit,credit}), createdAt:now,
    });
    return entryId;
  },
});

const R = 'buku_besar.jurnal_umum';
const isManual = (t: string) => t === 'manual' || t === 'manual_void';

/** Pilihan akun untuk form jurnal; cukup izin Buat Jurnal Umum (tidak perlu izin Daftar Akun). */
export const accountOptions = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, R, 'create');
    return (await ctx.db.query('accounts').withIndex('by_code').collect()).filter(a => a.isActive).map(a => ({ id: a._id, code: a.code, name: a.name, type: a.type }));
  },
});

/** Daftar jurnal manual pada rentang tanggal, dengan total dan penanda sudah dibalik. */
export const search = query({
  args: { startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { startDate, endDate }) => {
    await requirePermission(ctx, R, 'view');
    if (!isValidISODate(startDate) || !isValidISODate(endDate) || startDate > endDate) throw new ConvexError('Rentang tanggal tidak valid.');
    const entries = (await ctx.db.query('journalEntries').withIndex('by_date', q => q.gte('date', startDate).lte('date', endDate)).order('desc').collect())
      .filter(e => e.status === 'posted' && isManual(e.sourceType)).slice(0, 500);
    const out = [];
    for (const e of entries) {
      const lines = await ctx.db.query('journalLines').withIndex('by_entry', q => q.eq('journalEntryId', e._id)).collect();
      const reversed = e.sourceType === 'manual' && !!(await ctx.db.query('journalEntries').withIndex('by_number', q => q.eq('number', `RV-${e.number}`)).first());
      out.push({ id: e._id, number: e.number, date: e.date, memo: e.memo, isReversal: e.sourceType === 'manual_void', isReversed: reversed, totalMinor: lines.reduce((s, l) => s + l.debitMinor, 0) });
    }
    return out;
  },
});

export const get = query({
  args: { id: v.id('journalEntries') },
  handler: async (ctx, { id }) => {
    await requirePermission(ctx, R, 'view');
    const e = await ctx.db.get(id);
    if (!e || !isManual(e.sourceType)) throw new ConvexError('Jurnal tidak ditemukan.');
    const lines = await ctx.db.query('journalLines').withIndex('by_entry', q => q.eq('journalEntryId', id)).collect();
    const rows = [];
    for (const l of lines) { const a = await ctx.db.get(l.accountId); rows.push({ account: a ? `${a.code} — ${a.name}` : '-', memo: l.memo ?? '', debitMinor: l.debitMinor, creditMinor: l.creditMinor }); }
    const reversed = e.sourceType === 'manual' && !!(await ctx.db.query('journalEntries').withIndex('by_number', q => q.eq('number', `RV-${e.number}`)).first());
    return { id: e._id, number: e.number, date: e.date, memo: e.memo, isReversal: e.sourceType === 'manual_void', isReversed: reversed, lines: rows };
  },
});

/** Pembalikan Jurnal: membuat jurnal pembalik `RV-<nomor>` untuk jurnal manual. Jurnal sistem dibatalkan lewat dokumen asalnya. */
export const reverse = mutation({
  args: { id: v.id('journalEntries'), reason: v.string(), date: v.optional(v.string()) },
  handler: async (ctx, { id, reason, date }) => {
    const { user } = await requirePermission(ctx, R, 'update');
    const e = await ctx.db.get(id);
    if (!e || e.sourceType !== 'manual') throw new ConvexError('Hanya jurnal manual yang dapat dibalik di sini.');
    const why = reason.trim();
    if (!why) throw new ConvexError('Alasan pembalikan wajib diisi.');
    if (why.length > 300) throw new ConvexError('Alasan maksimal 300 karakter.');
    const rdate = date ?? e.date;
    if (!isValidISODate(rdate)) throw new ConvexError('Tanggal tidak valid.');
    if (rdate < e.date) throw new ConvexError('Tanggal pembalikan tidak boleh sebelum tanggal jurnal.');
    const number = `RV-${e.number}`;
    if (await ctx.db.query('journalEntries').withIndex('by_number', q => q.eq('number', number)).first()) throw new ConvexError('Jurnal ini sudah dibalik.');
    await assertPeriodOpen(ctx, rdate);
    await assertNotReconciled(ctx, id);
    const ol = await ctx.db.query('journalLines').withIndex('by_entry', q => q.eq('journalEntryId', id)).collect();
    const rev = reverseJournal(ol.map(l => ({ accountId: l.accountId as string, debitMinor: l.debitMinor, creditMinor: l.creditMinor, memo: `Pembalikan ${e.number}` })));
    const now = Date.now();
    const rid = await ctx.db.insert('journalEntries', { number, date: rdate, memo: `Pembalikan ${e.number}: ${why}`, sourceType: 'manual_void', status: 'posted', createdBy: user._id, createdAt: now, postedAt: now });
    for (const l of rev) await ctx.db.insert('journalLines', { journalEntryId: rid, accountId: l.accountId as any, memo: l.memo, debitMinor: l.debitMinor, creditMinor: l.creditMinor });
    await audit(ctx, user._id, 'reverse', 'journalEntry', id, { number: e.number }, { reversal: number, date: rdate, reason: why });
    return { id: rid, number };
  },
});
