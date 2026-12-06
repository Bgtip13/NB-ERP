// Uang Muka Penjualan (pelanggan membayar di muka) dan Uang Muka Pembelian (kita membayar di muka ke pemasok).
// Tiga jenis dokumen per sisi, semuanya langsung Diposting dan dikoreksi lewat pembatalan + jurnal pembalik:
//   • uang muka         (sales_advance / purchase_advance)        — kas/bank ↔ akun uang muka
//   • pemakaian         (sales_advance_use / purchase_advance_use) — akun uang muka ↔ piutang/utang; mengurangi sisa tagihan faktur
//   • pengembalian      (sales_advance_refund / purchase_advance_refund) — sisa uang muka ↔ kas/bank
// `paidMinor` pada dokumen uang muka = jumlah yang sudah dipakai + dikembalikan.
import { query, mutation, MutationCtx, QueryCtx } from './_generated/server';
import { Doc, Id } from './_generated/dataModel';
import { v, ConvexError } from 'convex/values';
import { requirePermission, isValidISODate } from './lib';
import { audit, nextCode } from './codes';
import { cleanOptional } from './masterValidation';
import { reverseJournal } from './salesMath';
import { ArApError } from './arApMath';
import { AdvanceError, Side, remainingOf, validateAmount, validateUse, validateRefund, receiptJournal, useJournal, refundJournal } from './advanceMath';
import { accountByCode, assertPeriodOpen, writeJournal, activeBankAccountIds, assertNotReconciled } from './ledger';

const SIDES = {
  sales: {
    resource: 'penjualan.uang_muka', label: 'Uang Muka Penjualan', contactType: 'customer', invoiceType: 'invoice',
    types: { advance: 'sales_advance', use: 'sales_advance_use', refund: 'sales_advance_refund' },
    prefix: { advance: 'UMJ-', use: 'PUM-', refund: 'PGU-' },
    advanceCode: '2400', advanceLabel: 'Uang Muka Pelanggan', controlCode: '1200', controlLabel: 'Piutang Usaha',
  },
  purchase: {
    resource: 'pembelian.uang_muka', label: 'Uang Muka Pembelian', contactType: 'supplier', invoiceType: 'purchase_invoice',
    types: { advance: 'purchase_advance', use: 'purchase_advance_use', refund: 'purchase_advance_refund' },
    prefix: { advance: 'UMB-', use: 'PUB-', refund: 'PGB-' },
    advanceCode: '1450', advanceLabel: 'Uang Muka Pemasok', controlCode: '2100', controlLabel: 'Utang Usaha',
  },
} as const;
type Kind = 'advance' | 'use' | 'refund';
const sideV = v.union(v.literal('sales'), v.literal('purchase'));
// Akun kas/bank tidak boleh akun kendali piutang/utang/persediaan maupun akun uang muka.
const FORBIDDEN_BANK_CODES = new Set(['1200', '1300', '2100', '1450', '2400']);
const wrap = <T,>(fn: () => T): T => { try { return fn(); } catch (e) { if (e instanceof AdvanceError || e instanceof ArApError) throw new ConvexError(e.message); throw e; } };

function classify(type: string): { side: Side; kind: Kind } | null {
  for (const side of ['sales', 'purchase'] as const) for (const kind of ['advance', 'use', 'refund'] as const) if (SIDES[side].types[kind] === type) return { side, kind };
  return null;
}
async function loadDoc(ctx: QueryCtx | MutationCtx, id: Id<'transactions'>) {
  const doc = await ctx.db.get(id); const k = doc ? classify(doc.type) : null;
  if (!doc || !k) throw new ConvexError('Dokumen tidak ditemukan.');
  return { doc, ...k };
}
async function loadAdvance(ctx: QueryCtx | MutationCtx, id: Id<'transactions'>) {
  const r = await loadDoc(ctx, id);
  if (r.kind !== 'advance') throw new ConvexError('Dokumen bukan uang muka.');
  return r;
}
const consumed = (d: Doc<'transactions'>) => d.paidMinor ?? 0;

async function advanceAccount(ctx: MutationCtx, side: Side) {
  const c = SIDES[side];
  const acc = await ctx.db.query('accounts').withIndex('by_code', q => q.eq('code', c.advanceCode)).first();
  if (!acc || !acc.isActive) throw new ConvexError(`Akun ${c.advanceLabel} (kode ${c.advanceCode}) belum ada atau nonaktif. Klik "Siapkan akun uang muka" di layar Uang Muka, atau buat/aktifkan di Daftar Akun.`);
  return acc;
}
async function checkedBank(ctx: MutationCtx, accountId: Id<'accounts'>) {
  const bank = await ctx.db.get(accountId);
  if (!bank || !bank.isActive || bank.type !== 'asset' || FORBIDDEN_BANK_CODES.has(bank.code)) throw new ConvexError('Pilih akun kas/bank yang aktif.');
  const ids = await activeBankAccountIds(ctx);
  if (ids && !ids.has(accountId)) throw new ConvexError('Pilih akun yang terdaftar di Akun Kas & Bank dan masih aktif.');
  return bank;
}
async function newNumber(ctx: MutationCtx, side: Side, kind: Kind) {
  const exists = async (code: string) => !!(await ctx.db.query('transactions').withIndex('by_number', q => q.eq('number', code)).first());
  return await nextCode(ctx, SIDES[side].types[kind], SIDES[side].prefix[kind], exists);
}

export const list = query({
  args: { side: sideV },
  handler: async (ctx, { side }) => {
    const c = SIDES[side];
    await requirePermission(ctx, c.resource, 'view');
    const rows = await ctx.db.query('transactions').withIndex('by_type_date', q => q.eq('type', c.types.advance)).order('desc').take(500);
    const contacts = new Map((await ctx.db.query('contacts').collect()).map(x => [x._id, x.name]));
    const accounts = new Map((await ctx.db.query('accounts').collect()).map(a => [a._id, `${a.code} — ${a.name}`]));
    return rows.map(r => ({
      ...r, contactName: r.contactId ? contacts.get(r.contactId) ?? '-' : '-', accountName: r.accountId ? accounts.get(r.accountId) ?? '-' : '-',
      consumedMinor: consumed(r), remainingMinor: r.status === 'posted' ? r.totalMinor - consumed(r) : 0,
    }));
  },
});

export const get = query({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    const { doc, side } = await loadAdvance(ctx, id);
    await requirePermission(ctx, SIDES[side].resource, 'view');
    const contact = doc.contactId ? await ctx.db.get(doc.contactId) : null;
    const acc = doc.accountId ? await ctx.db.get(doc.accountId) : null;
    const history = [];
    for (const h of await ctx.db.query('transactions').withIndex('by_source', q => q.eq('sourceId', id)).collect()) {
      const k = classify(h.type); if (!k || k.kind === 'advance') continue;
      const invoices: { number: string; amountMinor: number }[] = [];
      if (k.kind === 'use') for (const a of await ctx.db.query('settlementAllocations').withIndex('by_settlement', q => q.eq('settlementId', h._id)).collect()) invoices.push({ number: (await ctx.db.get(a.invoiceId))?.number ?? '-', amountMinor: a.amountMinor });
      history.push({ id: h._id, number: h.number, kind: k.kind, date: h.date, status: h.status, totalMinor: h.totalMinor, invoices });
    }
    history.sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
    return { ...doc, contactName: contact?.name ?? '-', accountName: acc ? `${acc.code} — ${acc.name}` : '-', consumedMinor: consumed(doc), remainingMinor: doc.status === 'posted' ? doc.totalMinor - consumed(doc) : 0, history };
  },
});

/** Pelanggan/pemasok, akun kas/bank, dan apakah akun uang muka standar sudah ada. */
export const formOptions = query({
  args: { side: sideV },
  handler: async (ctx, { side }) => {
    const c = SIDES[side];
    await requirePermission(ctx, c.resource, 'view');
    const contacts = (await ctx.db.query('contacts').withIndex('by_type_name', q => q.eq('type', c.contactType)).collect()).filter(x => x.isActive).map(x => ({ id: x._id, code: x.code, name: x.name }));
    const bankIds = await activeBankAccountIds(ctx);
    const all = await ctx.db.query('accounts').collect();
    const accounts = all.filter(a => a.isActive && a.type === 'asset' && !FORBIDDEN_BANK_CODES.has(a.code) && (!bankIds || bankIds.has(a._id)))
      .sort((a, b) => a.code.localeCompare(b.code)).map(a => ({ id: a._id, code: a.code, name: a.name }));
    const ready = all.some(a => a.code === c.advanceCode && a.isActive);
    return { contacts, accounts, ready, advanceAccount: `${c.advanceCode} — ${c.advanceLabel}` };
  },
});

/** Faktur Diposting milik kontak yang masih punya sisa tagihan (kandidat pemakaian uang muka). */
export const openInvoices = query({
  args: { side: sideV, contactId: v.id('contacts') },
  handler: async (ctx, { side, contactId }) => {
    const c = SIDES[side];
    await requirePermission(ctx, c.resource, 'view');
    const rows = await ctx.db.query('transactions').withIndex('by_contact', q => q.eq('contactId', contactId)).collect();
    return rows.filter(r => r.type === c.invoiceType && r.status === 'posted' && r.totalMinor - (r.paidMinor ?? 0) > 0)
      .sort((a, b) => (a.dueDate ?? a.date).localeCompare(b.dueDate ?? b.date) || a.number.localeCompare(b.number))
      .map(r => ({ id: r._id, number: r.number, date: r.date, dueDate: r.dueDate, totalMinor: r.totalMinor, outstandingMinor: r.totalMinor - (r.paidMinor ?? 0) }));
  },
});

/** Menyiapkan akun standar uang muka (2400 Uang Muka Pelanggan, 1450 Uang Muka Pemasok) pada perusahaan yang daftar akunnya sudah ada. */
export const ensureAccounts = mutation({
  args: {},
  handler: async (ctx) => {
    const { user } = await requirePermission(ctx, 'buku_besar.daftar_akun', 'create');
    const wanted = [{ code: '2400', name: 'Uang Muka Pelanggan', type: 'liability' as const }, { code: '1450', name: 'Uang Muka Pemasok', type: 'asset' as const }];
    let created = 0;
    for (const w of wanted) {
      const ex = await ctx.db.query('accounts').withIndex('by_code', q => q.eq('code', w.code)).first();
      if (ex) { if (!ex.isActive) throw new ConvexError(`Akun ${w.code} sudah ada tetapi nonaktif. Aktifkan di Daftar Akun.`); continue; }
      const id = await ctx.db.insert('accounts', { code: w.code, name: w.name, type: w.type, normalBalance: w.type === 'asset' ? 'debit' : 'credit', isControl: false, isActive: true });
      await audit(ctx, user._id, 'seed', 'account', id, undefined, { code: w.code, name: w.name });
      created++;
    }
    return created;
  },
});

export const create = mutation({
  args: {
    side: sideV, contactId: v.id('contacts'), accountId: v.id('accounts'), date: v.string(), amountMinor: v.number(),
    memo: v.optional(v.string()), reference: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    const c = SIDES[a.side];
    const { user } = await requirePermission(ctx, c.resource, 'create');
    if (!isValidISODate(a.date)) throw new ConvexError('Tanggal tidak valid.');
    const amount = wrap(() => validateAmount(a.amountMinor));
    const contact = await ctx.db.get(a.contactId);
    if (!contact || contact.type !== c.contactType || !contact.isActive) throw new ConvexError(c.contactType === 'customer' ? 'Pelanggan tidak valid atau nonaktif.' : 'Pemasok tidak valid atau nonaktif.');
    const bank = await checkedBank(ctx, a.accountId);
    await assertPeriodOpen(ctx, a.date);
    const adv = await advanceAccount(ctx, a.side);
    const number = await newNumber(ctx, a.side, 'advance');
    const now = Date.now();
    const id = await ctx.db.insert('transactions', {
      number, type: c.types.advance, date: a.date, status: 'posted', contactId: a.contactId, accountId: a.accountId,
      subtotalMinor: amount, discountMinor: 0, taxMinor: 0, totalMinor: amount, paidMinor: 0,
      memo: cleanOptional(a.memo, 500), reference: cleanOptional(a.reference, 80), createdBy: user._id, createdAt: now, postedAt: now,
    });
    const text = `${c.label} ${number} — ${contact.name}`;
    await writeJournal(ctx, user._id, `JV-${number}`, a.date, text, id, wrap(() => receiptJournal(a.side, { bankAccountId: bank._id, advanceAccountId: adv._id, amountMinor: amount, memo: text })), c.types.advance);
    await audit(ctx, user._id, 'create', c.types.advance, id, undefined, { number, amount });
    return { id, number };
  },
});

/** Memakai uang muka untuk melunasi (sebagian) satu atau beberapa faktur milik kontak yang sama. */
export const useAdvance = mutation({
  args: {
    advanceId: v.id('transactions'), date: v.string(), memo: v.optional(v.string()),
    allocations: v.array(v.object({ invoiceId: v.id('transactions'), amountMinor: v.number() })),
  },
  handler: async (ctx, a) => {
    const { doc: adv, side } = await loadAdvance(ctx, a.advanceId);
    const c = SIDES[side];
    const { user } = await requirePermission(ctx, c.resource, 'update');
    if (adv.status !== 'posted') throw new ConvexError('Uang muka sudah dibatalkan.');
    if (!isValidISODate(a.date)) throw new ConvexError('Tanggal tidak valid.');
    if (a.date < adv.date) throw new ConvexError(`Tanggal pemakaian tidak boleh sebelum tanggal uang muka (${adv.date}).`);
    await assertPeriodOpen(ctx, a.date);
    const outstanding = new Map<string, number>(); const invoices = new Map<string, Doc<'transactions'>>();
    for (const al of a.allocations) {
      const inv = await ctx.db.get(al.invoiceId);
      if (!inv || inv.type !== c.invoiceType || inv.contactId !== adv.contactId) throw new ConvexError('Faktur tidak ditemukan untuk kontak uang muka ini.');
      if (inv.status !== 'posted') throw new ConvexError(`Faktur ${inv.number} belum diposting atau sudah dibatalkan.`);
      if (a.date < inv.date) throw new ConvexError(`Tanggal tidak boleh sebelum tanggal faktur ${inv.number} (${inv.date}).`);
      invoices.set(al.invoiceId, inv); outstanding.set(al.invoiceId, inv.totalMinor - (inv.paidMinor ?? 0));
    }
    const remaining = wrap(() => remainingOf(adv.totalMinor, consumed(adv)));
    const total = wrap(() => validateUse(a.allocations.map(x => ({ invoiceId: x.invoiceId as string, amountMinor: x.amountMinor })), outstanding, remaining));
    const advAcc = await advanceAccount(ctx, side);
    const control = await accountByCode(ctx, c.controlCode, c.controlLabel);
    const number = await newNumber(ctx, side, 'use');
    const now = Date.now();
    const id = await ctx.db.insert('transactions', {
      number, type: c.types.use, date: a.date, status: 'posted', contactId: adv.contactId, sourceId: a.advanceId,
      subtotalMinor: total, discountMinor: 0, taxMinor: 0, totalMinor: total, memo: cleanOptional(a.memo, 500), reference: adv.number,
      createdBy: user._id, createdAt: now, postedAt: now,
    });
    for (const al of a.allocations) {
      await ctx.db.insert('settlementAllocations', { settlementId: id, invoiceId: al.invoiceId, amountMinor: al.amountMinor });
      await ctx.db.patch(al.invoiceId, { paidMinor: (invoices.get(al.invoiceId)!.paidMinor ?? 0) + al.amountMinor });
    }
    await ctx.db.patch(a.advanceId, { paidMinor: consumed(adv) + total });
    const text = `Pemakaian ${c.label} ${adv.number} — ${number}`;
    await writeJournal(ctx, user._id, `JV-${number}`, a.date, text, id, wrap(() => useJournal(side, { advanceAccountId: advAcc._id, controlAccountId: control._id, amountMinor: total, memo: text })), c.types.use);
    await audit(ctx, user._id, 'create', c.types.use, id, undefined, { number, advance: adv.number, total, invoices: a.allocations.length });
    return { id, number, remainingMinor: remaining - total };
  },
});

/** Mengembalikan sisa uang muka (kas keluar ke pelanggan / kas masuk dari pemasok). */
export const refund = mutation({
  args: { advanceId: v.id('transactions'), accountId: v.id('accounts'), date: v.string(), amountMinor: v.number(), memo: v.optional(v.string()) },
  handler: async (ctx, a) => {
    const { doc: adv, side } = await loadAdvance(ctx, a.advanceId);
    const c = SIDES[side];
    const { user } = await requirePermission(ctx, c.resource, 'update');
    if (adv.status !== 'posted') throw new ConvexError('Uang muka sudah dibatalkan.');
    if (!isValidISODate(a.date)) throw new ConvexError('Tanggal tidak valid.');
    if (a.date < adv.date) throw new ConvexError(`Tanggal pengembalian tidak boleh sebelum tanggal uang muka (${adv.date}).`);
    await assertPeriodOpen(ctx, a.date);
    const amount = wrap(() => validateRefund(a.amountMinor, remainingOf(adv.totalMinor, consumed(adv))));
    const bank = await checkedBank(ctx, a.accountId);
    const advAcc = await advanceAccount(ctx, side);
    const number = await newNumber(ctx, side, 'refund');
    const now = Date.now();
    const id = await ctx.db.insert('transactions', {
      number, type: c.types.refund, date: a.date, status: 'posted', contactId: adv.contactId, accountId: a.accountId, sourceId: a.advanceId,
      subtotalMinor: amount, discountMinor: 0, taxMinor: 0, totalMinor: amount, memo: cleanOptional(a.memo, 500), reference: adv.number,
      createdBy: user._id, createdAt: now, postedAt: now,
    });
    await ctx.db.patch(a.advanceId, { paidMinor: consumed(adv) + amount });
    const text = `Pengembalian ${c.label} ${adv.number} — ${number}`;
    await writeJournal(ctx, user._id, `JV-${number}`, a.date, text, id, wrap(() => refundJournal(side, { bankAccountId: bank._id, advanceAccountId: advAcc._id, amountMinor: amount, memo: text })), c.types.refund);
    await audit(ctx, user._id, 'create', c.types.refund, id, undefined, { number, advance: adv.number, amount });
    return { id, number };
  },
});

/** Membatalkan uang muka (hanya bila belum terpakai/dikembalikan), pemakaian, atau pengembalian — dengan jurnal pembalik. */
export const voidDoc = mutation({
  args: { id: v.id('transactions'), reason: v.string() },
  handler: async (ctx, { id, reason }) => {
    const { doc, side, kind } = await loadDoc(ctx, id);
    const c = SIDES[side];
    const { user } = await requirePermission(ctx, c.resource, 'update');
    if (doc.status !== 'posted') throw new ConvexError('Hanya dokumen berstatus Diposting yang dapat dibatalkan.');
    const why = reason.trim(); if (!why) throw new ConvexError('Alasan pembatalan wajib diisi.');
    await assertPeriodOpen(ctx, doc.date);
    if (kind === 'advance' && consumed(doc) > 0) throw new ConvexError('Uang muka sudah dipakai atau dikembalikan. Batalkan pemakaian/pengembaliannya terlebih dahulu.');
    const orig = (await ctx.db.query('journalEntries').withIndex('by_source', q => q.eq('sourceType', doc.type).eq('sourceId', id)).collect())[0];
    if (!orig) throw new ConvexError('Jurnal dokumen tidak ditemukan.');
    if (kind !== 'use') await assertNotReconciled(ctx, orig._id);   // uang muka & pengembalian menyentuh akun kas/bank
    if (kind !== 'advance') {
      const adv = doc.sourceId ? await ctx.db.get(doc.sourceId) : null;
      if (!adv || consumed(adv) < doc.totalMinor) throw new ConvexError('Saldo uang muka tidak konsisten; pembatalan ditolak.');
      if (kind === 'use') {
        for (const al of await ctx.db.query('settlementAllocations').withIndex('by_settlement', q => q.eq('settlementId', id)).collect()) {
          const inv = await ctx.db.get(al.invoiceId);
          if (!inv || (inv.paidMinor ?? 0) < al.amountMinor) throw new ConvexError('Saldo faktur tidak konsisten; pembatalan ditolak.');
          await ctx.db.patch(al.invoiceId, { paidMinor: (inv.paidMinor ?? 0) - al.amountMinor });
        }
      }
      await ctx.db.patch(adv._id, { paidMinor: consumed(adv) - doc.totalMinor });
    }
    const ol = await ctx.db.query('journalLines').withIndex('by_entry', q => q.eq('journalEntryId', orig._id)).collect();
    const rev = reverseJournal(ol.map(l => ({ accountId: l.accountId as string, debitMinor: l.debitMinor, creditMinor: l.creditMinor, memo: `Pembatalan ${doc.number}` })));
    await writeJournal(ctx, user._id, `RV-${doc.number}`, doc.date, `Pembatalan ${c.label} ${doc.number}: ${why}`, id, rev, `${doc.type}_void`);
    await ctx.db.patch(id, { status: 'void' });
    await audit(ctx, user._id, 'void', doc.type, id, { status: 'posted' }, { status: 'void', reason: why });
  },
});
