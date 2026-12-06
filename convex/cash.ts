// Penerimaan & Pembayaran kas langsung (tanpa faktur) dan Transfer Bank.
// Dokumen langsung berstatus Diposting; koreksi lewat pembatalan + jurnal pembalik.
import { query, mutation, MutationCtx, QueryCtx } from './_generated/server';
import { Doc, Id } from './_generated/dataModel';
import { v, ConvexError } from 'convex/values';
import { requirePermission, isValidISODate } from './lib';
import { audit, nextCode } from './codes';
import { cleanOptional } from './masterValidation';
import { reverseJournal, JournalLine } from './salesMath';
import { validateCashLines, buildCashJournal, validateTransfer, buildTransferJournal, isControlCode, CashError } from './cashMath';
import { assertPeriodOpen, writeJournal, activeBankAccountIds, assertNotReconciled } from './ledger';

const CFG = {
  cash_in: { resource: 'kas_bank.penerimaan', prefix: 'KM-', label: 'Penerimaan Kas' },
  cash_out: { resource: 'kas_bank.pembayaran', prefix: 'KK-', label: 'Pembayaran Kas' },
  bank_transfer: { resource: 'kas_bank.transfer_bank', prefix: 'TRF-', label: 'Transfer Bank' },
} as const;
type CType = keyof typeof CFG;
const typeV = v.union(v.literal('cash_in'), v.literal('cash_out'), v.literal('bank_transfer'));
const isCType = (t: string): t is CType => t in CFG;

async function loadDoc(ctx: QueryCtx | MutationCtx, id: Id<'transactions'>) {
  const doc = await ctx.db.get(id);
  if (!doc || !isCType(doc.type)) throw new ConvexError('Dokumen tidak ditemukan.');
  return doc as Doc<'transactions'> & { type: CType };
}
const accLabel = (a: Doc<'accounts'> | null) => (a ? `${a.code} — ${a.name}` : '-');

export const list = query({
  args: { type: typeV },
  handler: async (ctx, { type }) => {
    await requirePermission(ctx, CFG[type].resource, 'view');
    const rows = await ctx.db.query('transactions').withIndex('by_type_date', q => q.eq('type', type)).order('desc').take(500);
    const accounts = new Map((await ctx.db.query('accounts').collect()).map(a => [a._id, accLabel(a)]));
    return rows.map(r => ({ ...r, accountName: r.accountId ? accounts.get(r.accountId) ?? '-' : '-', toAccountName: r.toAccountId ? accounts.get(r.toAccountId) ?? '-' : '-' }));
  },
});

export const get = query({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    const doc = await loadDoc(ctx, id);
    await requirePermission(ctx, CFG[doc.type].resource, 'view');
    const lines = await ctx.db.query('cashLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    const rows = [];
    for (const l of lines) rows.push({ accountName: accLabel(await ctx.db.get(l.accountId)), description: l.description, amountMinor: l.amountMinor });
    return {
      ...doc, accountName: accLabel(doc.accountId ? await ctx.db.get(doc.accountId) : null),
      toAccountName: accLabel(doc.toAccountId ? await ctx.db.get(doc.toAccountId) : null), lines: rows,
    };
  },
});

/** Akun lawan untuk baris penerimaan/pembayaran: akun aktif selain kas/bank dan akun kendali. */
export const counterAccounts = query({
  args: { type: v.union(v.literal('cash_in'), v.literal('cash_out')) },
  handler: async (ctx, { type }) => {
    await requirePermission(ctx, CFG[type].resource, 'view');
    const bankIds = new Set((await ctx.db.query('bankAccounts').collect()).map(b => b.accountId));
    return (await ctx.db.query('accounts').withIndex('by_code').collect())
      .filter(a => a.isActive && !isControlCode(a.code) && !bankIds.has(a._id))
      .map(a => ({ id: a._id, code: a.code, name: a.name, type: a.type }));
  },
});

export const create = mutation({
  args: {
    type: typeV, date: v.string(), accountId: v.id('accounts'), toAccountId: v.optional(v.id('accounts')),
    amountMinor: v.optional(v.number()), memo: v.optional(v.string()), reference: v.optional(v.string()),
    lines: v.optional(v.array(v.object({ accountId: v.id('accounts'), description: v.optional(v.string()), amountMinor: v.number() }))),
  },
  handler: async (ctx, a) => {
    const c = CFG[a.type];
    const { user } = await requirePermission(ctx, c.resource, 'create');
    if (!isValidISODate(a.date)) throw new ConvexError('Tanggal tidak valid.');
    const bankIds = await activeBankAccountIds(ctx);
    if (!bankIds || bankIds.size === 0) throw new ConvexError('Belum ada Akun Kas & Bank aktif. Buat dulu di menu Akun Kas & Bank.');
    if (!bankIds.has(a.accountId)) throw new ConvexError('Pilih akun kas/bank yang terdaftar dan aktif.');
    const bank = await ctx.db.get(a.accountId);
    if (!bank || !bank.isActive) throw new ConvexError('Akun kas/bank tidak aktif.');
    await assertPeriodOpen(ctx, a.date);

    const memo = cleanOptional(a.memo, 500), reference = cleanOptional(a.reference, 80);
    const exists = async (code: string) => !!(await ctx.db.query('transactions').withIndex('by_number', q => q.eq('number', code)).first());
    let total: number, journal: JournalLine[], text: string;
    let cashLines: { accountId: Id<'accounts'>; description: string; amountMinor: number }[] = [];
    let to: Doc<'accounts'> | null = null;
    try {
      if (a.type === 'bank_transfer') {
        if (!a.toAccountId || a.amountMinor === undefined) throw new CashError('Akun tujuan dan jumlah wajib diisi.');
        if (!bankIds.has(a.toAccountId)) throw new ConvexError('Pilih akun tujuan yang terdaftar dan aktif.');
        to = await ctx.db.get(a.toAccountId);
        if (!to || !to.isActive) throw new ConvexError('Akun tujuan tidak aktif.');
        validateTransfer(a.accountId as string, a.toAccountId as string, a.amountMinor);
        total = a.amountMinor;
        text = `Transfer ${bank.name} → ${to.name}`;
        journal = buildTransferJournal(a.accountId as string, a.toAccountId as string, total, memo ?? text);
      } else {
        if (!a.lines) throw new CashError('Isi minimal satu baris akun.');
        const forbidden = new Set<string>(bankIds as Set<string>);
        total = validateCashLines(a.lines.map(l => ({ accountId: l.accountId as string, description: l.description, amountMinor: l.amountMinor })), a.accountId as string, forbidden);
        for (const l of a.lines) {
          const acc = await ctx.db.get(l.accountId);
          if (!acc || !acc.isActive) throw new ConvexError('Ada akun lawan yang tidak aktif.');
          if (isControlCode(acc.code)) throw new ConvexError(`Akun ${acc.code} (${acc.name}) dikelola sub-buku; gunakan Penerimaan/Pembayaran faktur.`);
          cashLines.push({ accountId: l.accountId, description: (l.description ?? '').trim(), amountMinor: l.amountMinor });
        }
        text = `${c.label} — ${bank.name}`;
        journal = buildCashJournal(a.type, a.accountId as string, cashLines.map(l => ({ accountId: l.accountId as string, description: l.description, amountMinor: l.amountMinor })), memo ?? text);
      }
    } catch (e) { if (e instanceof CashError) throw new ConvexError(e.message); throw e; }

    const number = await nextCode(ctx, a.type, c.prefix, exists);
    const now = Date.now();
    const id = await ctx.db.insert('transactions', {
      number, type: a.type, date: a.date, status: 'posted', accountId: a.accountId, toAccountId: a.toAccountId,
      subtotalMinor: total, discountMinor: 0, taxMinor: 0, totalMinor: total, memo, reference,
      createdBy: user._id, createdAt: now, postedAt: now,
    });
    for (const l of cashLines) await ctx.db.insert('cashLines', { transactionId: id, ...l });
    await writeJournal(ctx, user._id, `JV-${number}`, a.date, `${text} ${number}`, id, journal, a.type);
    await audit(ctx, user._id, 'create', a.type, id, undefined, { number, total, lines: cashLines.length });
    return { id, number };
  },
});

export const voidDoc = mutation({
  args: { id: v.id('transactions'), reason: v.string() },
  handler: async (ctx, { id, reason }) => {
    const doc = await loadDoc(ctx, id);
    const { user } = await requirePermission(ctx, CFG[doc.type].resource, 'update');
    if (doc.status !== 'posted') throw new ConvexError('Hanya dokumen berstatus Diposting yang dapat dibatalkan.');
    const why = reason.trim();
    if (!why) throw new ConvexError('Alasan pembatalan wajib diisi.');
    await assertPeriodOpen(ctx, doc.date);
    const orig = (await ctx.db.query('journalEntries').withIndex('by_source', q => q.eq('sourceType', doc.type).eq('sourceId', id)).collect())[0];
    if (!orig) throw new ConvexError('Jurnal dokumen tidak ditemukan.');
    await assertNotReconciled(ctx, orig._id);
    const ol = await ctx.db.query('journalLines').withIndex('by_entry', q => q.eq('journalEntryId', orig._id)).collect();
    const rev = reverseJournal(ol.map(l => ({ accountId: l.accountId as string, debitMinor: l.debitMinor, creditMinor: l.creditMinor, memo: `Pembatalan ${doc.number}` })));
    await writeJournal(ctx, user._id, `RV-${doc.number}`, doc.date, `Pembatalan ${CFG[doc.type].label} ${doc.number}: ${why}`, id, rev, `${doc.type}_void`);
    await ctx.db.patch(id, { status: 'void' });
    await audit(ctx, user._id, 'void', doc.type, id, { status: 'posted' }, { status: 'void', reason: why });
  },
});
