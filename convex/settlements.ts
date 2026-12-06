// Penerimaan Penjualan (pelanggan membayar faktur) dan Pembayaran Pembelian (kita membayar faktur pemasok).
// Dokumen langsung berstatus Diposting saat disimpan (jurnal dibuat); koreksi dilakukan dengan pembatalan + jurnal pembalik.
import { query, mutation, MutationCtx, QueryCtx } from './_generated/server';
import { Doc, Id } from './_generated/dataModel';
import { v, ConvexError } from 'convex/values';
import { requirePermission, isValidISODate } from './lib';
import { audit, nextCode } from './codes';
import { cleanOptional } from './masterValidation';
import { reverseJournal, JournalLine } from './salesMath';
import { validateAllocations, ArApError } from './arApMath';
import { accountByCode, assertPeriodOpen, writeJournal, activeBankAccountIds, assertNotReconciled } from './ledger';

const CFG = {
  sales_receipt: { resource: 'penjualan.penerimaan', prefix: 'PNP-', contactType: 'customer', invoiceType: 'invoice', controlCode: '1200', controlLabel: 'Piutang Usaha', label: 'Penerimaan Penjualan' },
  purchase_payment: { resource: 'pembelian.pembayaran', prefix: 'PBP-', contactType: 'supplier', invoiceType: 'purchase_invoice', controlCode: '2100', controlLabel: 'Utang Usaha', label: 'Pembayaran Pembelian' },
} as const;
type SType = keyof typeof CFG;
const typeV = v.union(v.literal('sales_receipt'), v.literal('purchase_payment'));
const isSType = (t: string): t is SType => t === 'sales_receipt' || t === 'purchase_payment';
// Akun kas/bank tidak boleh akun kendali piutang/utang atau persediaan.
const FORBIDDEN_BANK_CODES = new Set(['1200', '1300', '2100']);

async function loadDoc(ctx: QueryCtx | MutationCtx, id: Id<'transactions'>) {
  const doc = await ctx.db.get(id);
  if (!doc || !isSType(doc.type)) throw new ConvexError('Dokumen tidak ditemukan.');
  return doc as Doc<'transactions'> & { type: SType };
}

export const list = query({
  args: { type: typeV },
  handler: async (ctx, { type }) => {
    await requirePermission(ctx, CFG[type].resource, 'view');
    const rows = await ctx.db.query('transactions').withIndex('by_type_date', q => q.eq('type', type)).order('desc').take(500);
    const contacts = new Map((await ctx.db.query('contacts').collect()).map(c => [c._id, c.name]));
    const accounts = new Map((await ctx.db.query('accounts').collect()).map(a => [a._id, `${a.code} — ${a.name}`]));
    return rows.map(r => ({ ...r, contactName: r.contactId ? contacts.get(r.contactId) ?? '-' : '-', accountName: r.accountId ? accounts.get(r.accountId) ?? '-' : '-' }));
  },
});

export const get = query({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    const doc = await loadDoc(ctx, id);
    await requirePermission(ctx, CFG[doc.type].resource, 'view');
    const allocs = await ctx.db.query('settlementAllocations').withIndex('by_settlement', q => q.eq('settlementId', id)).collect();
    const rows = [];
    for (const a of allocs) { const inv = await ctx.db.get(a.invoiceId); rows.push({ invoiceId: a.invoiceId, number: inv?.number ?? '-', amountMinor: a.amountMinor }); }
    const contact = doc.contactId ? await ctx.db.get(doc.contactId) : null;
    const acc = doc.accountId ? await ctx.db.get(doc.accountId) : null;
    return { ...doc, contactName: contact?.name ?? '-', accountName: acc ? `${acc.code} — ${acc.name}` : '-', allocations: rows };
  },
});

/** Pilihan form: pelanggan/pemasok dan akun kas/bank (akun aset aktif; layar memprioritaskan kode 11xx). */
export const formOptions = query({
  args: { type: typeV },
  handler: async (ctx, { type }) => {
    await requirePermission(ctx, CFG[type].resource, 'view');
    const contacts = (await ctx.db.query('contacts').withIndex('by_type_name', q => q.eq('type', CFG[type].contactType)).collect())
      .map(c => ({ id: c._id, code: c.code, name: c.name }));
    const bankIds = await activeBankAccountIds(ctx); // master Kas & Bank (v1.0); null = belum dibuat → akun aset aktif
    const accounts = (await ctx.db.query('accounts').collect())
      .filter(a => a.isActive && a.type === 'asset' && !FORBIDDEN_BANK_CODES.has(a.code) && (!bankIds || bankIds.has(a._id)))
      .sort((a, b) => a.code.localeCompare(b.code)).map(a => ({ id: a._id, code: a.code, name: a.name }));
    return { contacts, accounts };
  },
});

/** Faktur Diposting milik kontak yang masih punya sisa tagihan. */
export const openInvoices = query({
  args: { type: typeV, contactId: v.id('contacts') },
  handler: async (ctx, { type, contactId }) => {
    await requirePermission(ctx, CFG[type].resource, 'view');
    const rows = await ctx.db.query('transactions').withIndex('by_contact', q => q.eq('contactId', contactId)).collect();
    return rows.filter(r => r.type === CFG[type].invoiceType && r.status === 'posted' && r.totalMinor - (r.paidMinor ?? 0) > 0)
      .sort((a, b) => (a.dueDate ?? a.date).localeCompare(b.dueDate ?? b.date) || a.number.localeCompare(b.number))
      .map(r => ({ id: r._id, number: r.number, date: r.date, dueDate: r.dueDate, totalMinor: r.totalMinor, paidMinor: r.paidMinor ?? 0, outstandingMinor: r.totalMinor - (r.paidMinor ?? 0) }));
  },
});

export const create = mutation({
  args: {
    type: typeV, contactId: v.id('contacts'), accountId: v.id('accounts'), date: v.string(),
    memo: v.optional(v.string()), reference: v.optional(v.string()),
    allocations: v.array(v.object({ invoiceId: v.id('transactions'), amountMinor: v.number() })),
  },
  handler: async (ctx, { type, ...a }) => {
    const c = CFG[type];
    const { user } = await requirePermission(ctx, c.resource, 'create');
    if (!isValidISODate(a.date)) throw new ConvexError('Tanggal tidak valid.');
    const contact = await ctx.db.get(a.contactId);
    if (!contact || contact.type !== c.contactType) throw new ConvexError(c.contactType === 'customer' ? 'Pelanggan tidak valid.' : 'Pemasok tidak valid.');
    const bank = await ctx.db.get(a.accountId);
    if (!bank || !bank.isActive || bank.type !== 'asset' || FORBIDDEN_BANK_CODES.has(bank.code)) throw new ConvexError('Pilih akun kas/bank yang aktif.');
    const bankIds = await activeBankAccountIds(ctx);
    if (bankIds && !bankIds.has(a.accountId)) throw new ConvexError('Pilih akun yang terdaftar di Akun Kas & Bank dan masih aktif.');
    await assertPeriodOpen(ctx, a.date);

    const outstanding = new Map<string, number>();
    const invoices = new Map<string, Doc<'transactions'>>();
    for (const al of a.allocations) {
      const inv = await ctx.db.get(al.invoiceId);
      if (!inv || inv.type !== c.invoiceType || inv.contactId !== a.contactId) throw new ConvexError('Faktur tidak ditemukan untuk kontak ini.');
      if (inv.status !== 'posted') throw new ConvexError(`Faktur ${inv.number} belum diposting atau sudah dibatalkan.`);
      if (a.date < inv.date) throw new ConvexError(`Tanggal tidak boleh sebelum tanggal faktur ${inv.number} (${inv.date}).`);
      invoices.set(al.invoiceId, inv);
      outstanding.set(al.invoiceId, inv.totalMinor - (inv.paidMinor ?? 0));
    }
    let total: number;
    try { total = validateAllocations(a.allocations.map(x => ({ invoiceId: x.invoiceId as string, amountMinor: x.amountMinor })), outstanding); }
    catch (e) { if (e instanceof ArApError) throw new ConvexError(e.message); throw e; }

    const control = await accountByCode(ctx, c.controlCode, c.controlLabel);
    const exists = async (code: string) => !!(await ctx.db.query('transactions').withIndex('by_number', q => q.eq('number', code)).first());
    const number = await nextCode(ctx, type, c.prefix, exists);
    const memo = cleanOptional(a.memo, 500);
    const now = Date.now();
    const id = await ctx.db.insert('transactions', {
      number, type, date: a.date, status: 'posted', contactId: a.contactId, accountId: a.accountId,
      subtotalMinor: total, discountMinor: 0, taxMinor: 0, totalMinor: total, memo,
      createdBy: user._id, createdAt: now, postedAt: now, reference: cleanOptional(a.reference, 80),
    });
    for (const al of a.allocations) {
      await ctx.db.insert('settlementAllocations', { settlementId: id, invoiceId: al.invoiceId, amountMinor: al.amountMinor });
      const inv = invoices.get(al.invoiceId)!;
      await ctx.db.patch(al.invoiceId, { paidMinor: (inv.paidMinor ?? 0) + al.amountMinor });
    }
    const text = `${c.label} ${number} — ${contact.name}`;
    const lines: JournalLine[] = type === 'sales_receipt'
      ? [{ accountId: bank._id, debitMinor: total, creditMinor: 0, memo: text }, { accountId: control._id, debitMinor: 0, creditMinor: total, memo: text }]
      : [{ accountId: control._id, debitMinor: total, creditMinor: 0, memo: text }, { accountId: bank._id, debitMinor: 0, creditMinor: total, memo: text }];
    await writeJournal(ctx, user._id, `JV-${number}`, a.date, text, id, lines, type);
    await audit(ctx, user._id, 'create', type, id, undefined, { number, total, invoices: a.allocations.length });
    return { id, number };
  },
});

export const voidSettlement = mutation({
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
    const allocs = await ctx.db.query('settlementAllocations').withIndex('by_settlement', q => q.eq('settlementId', id)).collect();
    for (const al of allocs) {
      const inv = await ctx.db.get(al.invoiceId);
      if (!inv || (inv.paidMinor ?? 0) < al.amountMinor) throw new ConvexError('Saldo faktur tidak konsisten; pembatalan ditolak.');
      await ctx.db.patch(al.invoiceId, { paidMinor: (inv.paidMinor ?? 0) - al.amountMinor });
    }
    await writeJournal(ctx, user._id, `RV-${doc.number}`, doc.date, `Pembatalan ${CFG[doc.type].label} ${doc.number}: ${why}`, id, rev, `${doc.type}_void`);
    await ctx.db.patch(id, { status: 'void' });
    await audit(ctx, user._id, 'void', doc.type, id, { status: 'posted' }, { status: 'void', reason: why });
  },
});
