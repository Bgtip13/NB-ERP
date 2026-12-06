// Retur Penjualan (nota kredit) dan Retur Pembelian (nota debit). Mengacu satu faktur Diposting; langsung berstatus Diposting.
// Nilai mengurangi sisa tagihan faktur; kelebihan (faktur sudah lunas) dikembalikan lewat akun Kas/Bank. Stok dan jurnal atomik.
import { query, mutation, MutationCtx, QueryCtx } from './_generated/server';
import { Doc, Id } from './_generated/dataModel';
import { v, ConvexError } from 'convex/values';
import { requirePermission, isValidISODate } from './lib';
import { audit, nextCode } from './codes';
import { cleanOptional } from './masterValidation';
import { reverseJournal } from './salesMath';
import { returnPortion, splitReturn, salesReturnJournal, purchaseReturnJournal, ReturnError, CostBack, Portion } from './returnMath';
import { accountByCode, assertPeriodOpen, resolveAccount, writeJournal, activeBankAccountIds, assertNotReconciled } from './ledger';
import { receiveStock, issueStockAtValue, reverseStockFor, assertNoLaterMovements } from './stock';

const CFG = {
  sales_return: { resource: 'penjualan.retur', prefix: 'RTJ-', contactType: 'customer', invoiceType: 'invoice', label: 'Retur Penjualan' },
  purchase_return: { resource: 'pembelian.retur', prefix: 'RTB-', contactType: 'supplier', invoiceType: 'purchase_invoice', label: 'Retur Pembelian' },
} as const;
type RType = keyof typeof CFG;
const typeV = v.union(v.literal('sales_return'), v.literal('purchase_return'));
const isR = (t: string): t is RType => t === 'sales_return' || t === 'purchase_return';
const FORBIDDEN_BANK_CODES = new Set(['1200', '1300', '2100']);
const wrap = <T,>(fn: () => T): T => { try { return fn(); } catch (e) { if (e instanceof ReturnError) throw new ConvexError(e.message); throw e; } };

async function loadDoc(ctx: QueryCtx | MutationCtx, id: Id<'transactions'>) {
  const doc = await ctx.db.get(id);
  if (!doc || !isR(doc.type)) throw new ConvexError('Dokumen tidak ditemukan.');
  return doc as Doc<'transactions'> & { type: RType };
}

/** Jumlah/neto/pajak yang sudah diretur per baris faktur (hanya retur berstatus Diposting). */
async function returnedSoFar(ctx: QueryCtx | MutationCtx, lineId: Id<'transactionLines'>) {
  const rows = await ctx.db.query('transactionLines').withIndex('by_source_line', q => q.eq('sourceLineId', lineId)).collect();
  let quantityMilli = 0, net = 0, tax = 0;
  for (const r of rows) {
    const t = await ctx.db.get(r.transactionId);
    if (!t || t.status !== 'posted' || !isR(t.type)) continue;
    quantityMilli += r.quantityMilli; net += r.lineTotalMinor; tax += r.taxMinor ?? 0;
  }
  return { quantityMilli, net, tax };
}

export const list = query({
  args: { type: typeV },
  handler: async (ctx, { type }) => {
    await requirePermission(ctx, CFG[type].resource, 'view');
    const rows = await ctx.db.query('transactions').withIndex('by_type_date', q => q.eq('type', type)).order('desc').take(500);
    const contacts = new Map((await ctx.db.query('contacts').collect()).map(c => [c._id, c.name]));
    const invoices = new Map<string, string>();
    for (const r of rows) if (r.sourceId && !invoices.has(r.sourceId)) invoices.set(r.sourceId, (await ctx.db.get(r.sourceId))?.number ?? '-');
    return rows.map(r => ({ ...r, contactName: r.contactId ? contacts.get(r.contactId) ?? '-' : '-', invoiceNumber: r.sourceId ? invoices.get(r.sourceId) ?? '-' : '-' }));
  },
});

export const get = query({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    const doc = await loadDoc(ctx, id);
    await requirePermission(ctx, CFG[doc.type].resource, 'view');
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    const contact = doc.contactId ? await ctx.db.get(doc.contactId) : null;
    const inv = doc.sourceId ? await ctx.db.get(doc.sourceId) : null;
    const allocs = await ctx.db.query('settlementAllocations').withIndex('by_settlement', q => q.eq('settlementId', id)).collect();
    const applied = allocs.reduce((s, a) => s + a.amountMinor, 0);
    return { ...doc, contactName: contact?.name ?? '-', invoiceNumber: inv?.number ?? '-', lines, appliedMinor: applied, refundMinor: doc.totalMinor - applied };
  },
});

/** Pelanggan/pemasok yang punya faktur Diposting, plus akun kas/bank untuk pengembalian uang. */
export const formOptions = query({
  args: { type: typeV },
  handler: async (ctx, { type }) => {
    await requirePermission(ctx, CFG[type].resource, 'view');
    const c = CFG[type];
    const contacts = (await ctx.db.query('contacts').withIndex('by_type_name', q => q.eq('type', c.contactType)).collect()).map(x => ({ id: x._id, code: x.code, name: x.name }));
    const bankIds = await activeBankAccountIds(ctx);
    const accounts = (await ctx.db.query('accounts').collect())
      .filter(a => a.isActive && a.type === 'asset' && !FORBIDDEN_BANK_CODES.has(a.code) && (!bankIds || bankIds.has(a._id)))
      .sort((a, b) => a.code.localeCompare(b.code)).map(a => ({ id: a._id, code: a.code, name: a.name }));
    return { contacts, accounts };
  },
});

/** Faktur Diposting milik kontak (kandidat retur) beserta sisa tagihannya. */
export const invoicesOf = query({
  args: { type: typeV, contactId: v.id('contacts') },
  handler: async (ctx, { type, contactId }) => {
    await requirePermission(ctx, CFG[type].resource, 'view');
    const rows = await ctx.db.query('transactions').withIndex('by_contact', q => q.eq('contactId', contactId)).collect();
    return rows.filter(r => r.type === CFG[type].invoiceType && r.status === 'posted').sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
      .map(r => ({ id: r._id, number: r.number, date: r.date, totalMinor: r.totalMinor, outstandingMinor: r.totalMinor - (r.paidMinor ?? 0) }));
  },
});

/** Baris faktur beserta sisa jumlah yang masih dapat diretur. */
export const returnableLines = query({
  args: { type: typeV, invoiceId: v.id('transactions') },
  handler: async (ctx, { type, invoiceId }) => {
    await requirePermission(ctx, CFG[type].resource, 'view');
    const inv = await ctx.db.get(invoiceId);
    if (!inv || inv.type !== CFG[type].invoiceType) throw new ConvexError('Faktur tidak ditemukan.');
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', invoiceId)).collect();
    const out = [];
    for (const l of lines) {
      const done = await returnedSoFar(ctx, l._id);
      out.push({ lineId: l._id, description: l.description, itemId: l.itemId, quantityMilli: l.quantityMilli, returnedMilli: done.quantityMilli,
        remainingMilli: l.quantityMilli - done.quantityMilli, netMinor: l.lineTotalMinor, taxMinor: l.taxMinor ?? 0,
        returnedNetMinor: done.net, returnedTaxMinor: done.tax });
    }
    return out;
  },
});

export const create = mutation({
  args: {
    type: typeV, invoiceId: v.id('transactions'), date: v.string(), accountId: v.optional(v.id('accounts')),
    memo: v.optional(v.string()), reference: v.optional(v.string()),
    lines: v.array(v.object({ lineId: v.id('transactionLines'), quantityMilli: v.number() })),
  },
  handler: async (ctx, a) => {
    const c = CFG[a.type];
    const { user } = await requirePermission(ctx, c.resource, 'create');
    if (!isValidISODate(a.date)) throw new ConvexError('Tanggal tidak valid.');
    const inv = await ctx.db.get(a.invoiceId);
    if (!inv || inv.type !== c.invoiceType || !inv.contactId) throw new ConvexError('Faktur tidak ditemukan.');
    if (inv.status !== 'posted') throw new ConvexError(`Faktur ${inv.number} belum diposting atau sudah dibatalkan.`);
    if (a.date < inv.date) throw new ConvexError(`Tanggal retur tidak boleh sebelum tanggal faktur ${inv.number} (${inv.date}).`);
    await assertPeriodOpen(ctx, a.date);
    if (a.lines.length < 1) throw new ConvexError('Pilih minimal satu baris yang diretur.');
    if (a.lines.length > 200) throw new ConvexError('Maksimal 200 baris per retur.');
    if (new Set(a.lines.map(l => l.lineId)).size !== a.lines.length) throw new ConvexError('Baris yang sama tidak boleh dipilih dua kali.');

    const isSales = a.type === 'sales_return';
    const sourceType = isSales ? 'sales_invoice' : 'purchase_invoice';
    // Akun kendali & pajak
    const control = await accountByCode(ctx, isSales ? '1200' : '2100', isSales ? 'Piutang Usaha' : 'Utang Usaha');

    // Biaya asal per barang (hanya retur penjualan): total jumlah/nilai keluar pada faktur dan yang sudah kembali.
    const origItem = new Map<string, Portion>(), doneItem = new Map<string, Portion>();
    if (isSales) {
      const issued = (await ctx.db.query('inventoryMovements').withIndex('by_source', q => q.eq('sourceId', a.invoiceId)).collect()).filter(m => m.sourceType === sourceType);
      for (const m of issued) { const p = origItem.get(m.itemId) ?? { quantityMilli: 0, valueMinor: 0 }; origItem.set(m.itemId, { quantityMilli: p.quantityMilli - m.quantityMilli, valueMinor: p.valueMinor - (m.valueMinor ?? 0) }); }
      const prior = (await ctx.db.query('transactions').withIndex('by_source', q => q.eq('sourceId', a.invoiceId)).collect()).filter(t => t.type === 'sales_return' && t.status === 'posted');
      for (const t of prior) for (const m of (await ctx.db.query('inventoryMovements').withIndex('by_source', q => q.eq('sourceId', t._id)).collect()).filter(x => x.sourceType === 'sales_return')) {
        const p = doneItem.get(m.itemId) ?? { quantityMilli: 0, valueMinor: 0 }; doneItem.set(m.itemId, { quantityMilli: p.quantityMilli + m.quantityMilli, valueMinor: p.valueMinor + (m.valueMinor ?? 0) });
      }
    }

    type Prep = { line: Doc<'transactionLines'>; item: Doc<'items'> | null; qr: number; net: number; tax: number; cost: number };
    const preps: Prep[] = [];
    for (const x of a.lines) {
      const line = await ctx.db.get(x.lineId);
      if (!line || line.transactionId !== a.invoiceId) throw new ConvexError('Baris tidak termasuk faktur ini.');
      const item = line.itemId ? await ctx.db.get(line.itemId) : null;
      const done = await returnedSoFar(ctx, line._id);
      const net = wrap(() => returnPortion({ quantityMilli: line.quantityMilli, valueMinor: line.lineTotalMinor }, { quantityMilli: done.quantityMilli, valueMinor: done.net }, x.quantityMilli));
      const tax = wrap(() => returnPortion({ quantityMilli: line.quantityMilli, valueMinor: line.taxMinor ?? 0 }, { quantityMilli: done.quantityMilli, valueMinor: done.tax }, x.quantityMilli));
      let cost = 0;
      if (isSales && item?.trackInventory) {
        const o = origItem.get(item._id) ?? { quantityMilli: 0, valueMinor: 0 }, d = doneItem.get(item._id) ?? { quantityMilli: 0, valueMinor: 0 };
        cost = wrap(() => returnPortion(o, d, x.quantityMilli));
        doneItem.set(item._id, { quantityMilli: d.quantityMilli + x.quantityMilli, valueMinor: d.valueMinor + cost });
      }
      preps.push({ line, item, qr: x.quantityMilli, net, tax, cost });
    }
    const netTotal = preps.reduce((s, p) => s + p.net, 0), taxTotal = preps.reduce((s, p) => s + p.tax, 0), total = netTotal + taxTotal;
    if (total <= 0) throw new ConvexError('Nilai retur harus lebih dari 0.');

    const { appliedMinor, refundMinor } = wrap(() => splitReturn(total, inv.totalMinor - (inv.paidMinor ?? 0)));
    let refundAcc: Doc<'accounts'> | null = null;
    if (refundMinor > 0) {
      if (!a.accountId) throw new ConvexError(`Faktur sudah lunas/sisa tagihan lebih kecil dari nilai retur: pilih akun kas/bank untuk pengembalian uang ${refundMinor.toLocaleString('id-ID')}.`);
      refundAcc = await ctx.db.get(a.accountId);
      if (!refundAcc || !refundAcc.isActive || refundAcc.type !== 'asset' || FORBIDDEN_BANK_CODES.has(refundAcc.code)) throw new ConvexError('Pilih akun kas/bank yang aktif.');
      const bankIds = await activeBankAccountIds(ctx);
      if (bankIds && !bankIds.has(a.accountId!)) throw new ConvexError('Pilih akun yang terdaftar di Akun Kas & Bank dan masih aktif.');
    }
    const taxAcc = taxTotal > 0 ? await accountByCode(ctx, isSales ? '2200' : '1400', isSales ? 'Utang Pajak' : 'Pajak Dibayar di Muka (PPN Masukan)') : null;

    const exists = async (code: string) => !!(await ctx.db.query('transactions').withIndex('by_number', q => q.eq('number', code)).first());
    const number = await nextCode(ctx, a.type, c.prefix, exists);
    const now = Date.now();
    const id = await ctx.db.insert('transactions', {
      number, type: a.type, date: a.date, status: 'posted', contactId: inv.contactId, warehouseId: inv.warehouseId, accountId: refundAcc?._id,
      sourceId: a.invoiceId, subtotalMinor: netTotal, discountMinor: 0, taxMinor: taxTotal, totalMinor: total,
      memo: cleanOptional(a.memo, 500), reference: cleanOptional(a.reference, 80) ?? inv.number, createdBy: user._id, createdAt: now, postedAt: now,
    });
    for (const p of preps) {
      await ctx.db.insert('transactionLines', {
        transactionId: id, itemId: p.line.itemId, description: p.line.description, quantityMilli: p.qr, unitPriceMinor: p.line.unitPriceMinor,
        discountMinor: 0, taxCodeId: p.line.taxCodeId, lineTotalMinor: p.net, taxMinor: p.tax, sourceLineId: p.line._id,
      });
    }

    // Stok + akun per baris
    const account = new Map<string, number>(), costBack: CostBack[] = [];
    try {
      for (const p of preps) {
        if (isSales) {
          let revId = p.item?.incomeAccountId; if (revId) { const r = await ctx.db.get(revId); if (!r || !r.isActive) revId = undefined; }
          const rev = revId ? (await ctx.db.get(revId))! : await accountByCode(ctx, '4100', 'Penjualan');
          account.set(rev._id, (account.get(rev._id) ?? 0) + p.net);
          if (p.item?.trackInventory && p.cost > 0 || (p.item?.trackInventory && p.qr > 0)) {
            const wh = inv.warehouseId; if (!wh) throw new ConvexError('Faktur tidak memiliki gudang; retur barang persediaan tidak dapat diproses.');
            await receiveStock(ctx, { date: a.date, itemId: p.item!._id, warehouseId: wh, sourceType: 'sales_return', sourceId: id, label: p.item!.name, quantityMilli: p.qr, valueMinor: p.cost });
            const cogs = await resolveAccount(ctx, p.item!.expenseAccountId, '5100', 'Harga Pokok Penjualan');
            const invA = await resolveAccount(ctx, p.item!.inventoryAccountId, '1300', 'Persediaan');
            costBack.push({ cogsAccountId: cogs._id, inventoryAccountId: invA._id, valueMinor: p.cost });
          }
        } else {
          let acc: Doc<'accounts'>;
          if (p.item?.trackInventory) {
            const wh = inv.warehouseId; if (!wh) throw new ConvexError('Faktur tidak memiliki gudang; retur barang persediaan tidak dapat diproses.');
            acc = await resolveAccount(ctx, p.item.inventoryAccountId, '1300', 'Persediaan');
            await issueStockAtValue(ctx, { date: a.date, itemId: p.item._id, warehouseId: wh, sourceType: 'purchase_return', sourceId: id, label: p.item.name, quantityMilli: p.qr, valueMinor: p.net });
          } else acc = await resolveAccount(ctx, p.item?.expenseAccountId, '6900', 'Beban Lain-lain');
          account.set(acc._id, (account.get(acc._id) ?? 0) + p.net);
        }
      }
    } catch (e) {
      if (e instanceof ConvexError && typeof e.data === 'string' && e.data.includes('pembatalan ditolak')) throw new ConvexError(e.data.replace('pembatalan ditolak', 'retur ditolak'));
      throw e;
    }

    const memo = `${c.label} ${number} — faktur ${inv.number}`;
    const lines = wrap(() => isSales
      ? salesReturnJournal({ revenueByAccount: account, taxMinor: taxTotal, taxAccountId: taxAcc?._id ?? null, receivableAccountId: control._id, appliedMinor, refundAccountId: refundAcc?._id ?? null, refundMinor, costBack, memo })
      : purchaseReturnJournal({ creditByAccount: account, taxMinor: taxTotal, taxAccountId: taxAcc?._id ?? null, payableAccountId: control._id, appliedMinor, refundAccountId: refundAcc?._id ?? null, refundMinor, memo }));
    await writeJournal(ctx, user._id, `JV-${number}`, a.date, memo, id, lines, a.type);
    if (appliedMinor > 0) {
      await ctx.db.insert('settlementAllocations', { settlementId: id, invoiceId: a.invoiceId, amountMinor: appliedMinor });
      await ctx.db.patch(a.invoiceId, { paidMinor: (inv.paidMinor ?? 0) + appliedMinor });
    }
    await audit(ctx, user._id, 'create', a.type, id, undefined, { number, invoice: inv.number, total, applied: appliedMinor, refund: refundMinor });
    return { id, number, appliedMinor, refundMinor };
  },
});

export const voidReturn = mutation({
  args: { id: v.id('transactions'), reason: v.string() },
  handler: async (ctx, { id, reason }) => {
    const doc = await loadDoc(ctx, id);
    const { user } = await requirePermission(ctx, CFG[doc.type].resource, 'update');
    if (doc.status !== 'posted') throw new ConvexError('Hanya retur berstatus Diposting yang dapat dibatalkan.');
    const why = reason.trim(); if (!why) throw new ConvexError('Alasan pembatalan wajib diisi.');
    await assertPeriodOpen(ctx, doc.date);
    await assertNoLaterMovements(ctx, doc.type, id);
    const orig = (await ctx.db.query('journalEntries').withIndex('by_source', q => q.eq('sourceType', doc.type).eq('sourceId', id)).collect())[0];
    if (!orig) throw new ConvexError('Jurnal retur tidak ditemukan.');
    await assertNotReconciled(ctx, orig._id);
    const allocs = await ctx.db.query('settlementAllocations').withIndex('by_settlement', q => q.eq('settlementId', id)).collect();
    for (const al of allocs) {
      const inv = await ctx.db.get(al.invoiceId);
      if (!inv || (inv.paidMinor ?? 0) < al.amountMinor) throw new ConvexError('Saldo faktur tidak konsisten; pembatalan ditolak.');
      await ctx.db.patch(al.invoiceId, { paidMinor: (inv.paidMinor ?? 0) - al.amountMinor });
    }
    const ol = await ctx.db.query('journalLines').withIndex('by_entry', q => q.eq('journalEntryId', orig._id)).collect();
    const rev = reverseJournal(ol.map(l => ({ accountId: l.accountId as string, debitMinor: l.debitMinor, creditMinor: l.creditMinor, memo: `Pembatalan ${doc.number}` })));
    await writeJournal(ctx, user._id, `RV-${doc.number}`, doc.date, `Pembatalan ${CFG[doc.type].label} ${doc.number}: ${why}`, id, rev, `${doc.type}_void`);
    await reverseStockFor(ctx, doc.type, id, `${doc.type}_void`, doc.date);
    await ctx.db.patch(id, { status: 'void' });
    await audit(ctx, user._id, 'void', doc.type, id, { status: 'posted' }, { status: 'void', reason: why });
  },
});
