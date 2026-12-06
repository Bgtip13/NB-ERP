import { query, mutation, MutationCtx, QueryCtx } from './_generated/server';
import { Doc, Id } from './_generated/dataModel';
import { v, ConvexError } from 'convex/values';
import { requirePermission, isValidISODate } from './lib';
import { audit, nextCode } from './codes';
import { cleanOptional } from './masterValidation';
import { computeLine, computeTotals, reverseJournal, addDays, SalesMathError } from './salesMath';
import { buildPurchaseJournal, canOrderTransition, PurchaseDocType } from './purchaseMath';
import { accountByCode, assertPeriodOpen, resolveAccount, writeJournal } from './ledger';
import { receiveStock, reverseStockFor, assertNoLaterMovements } from './stock';

const CFG = {
  purchase_order: { resource: 'pembelian.pesanan', prefix: 'PO-', label: 'Pesanan Pembelian' },
  purchase_invoice: { resource: 'pembelian.faktur', prefix: 'FBL-', label: 'Faktur Pembelian' },
} as const;
const typeV = v.union(v.literal('purchase_order'), v.literal('purchase_invoice'));
const lineV = v.object({
  itemId: v.optional(v.id('items')), description: v.string(),
  quantityMilli: v.number(), unitPriceMinor: v.number(), discountMinor: v.number(),
  taxCodeId: v.optional(v.id('taxCodes')),
});
const bodyArgs = {
  contactId: v.id('contacts'), warehouseId: v.optional(v.id('warehouses')), date: v.string(), dueDate: v.optional(v.string()),
  memo: v.optional(v.string()), reference: v.optional(v.string()), lines: v.array(lineV),
};

// Akun bawaan (kode daftar akun standar). Jika tidak ada, posting ditolak dengan pesan yang menyebut kodenya.
const AP_CODE = '2100', TAX_IN_CODE = '1400', INVENTORY_CODE = '1300', EXPENSE_FALLBACK_CODE = '6900';

const wrap = <T,>(fn: () => T): T => {
  try { return fn(); } catch (e) { if (e instanceof SalesMathError) throw new ConvexError(e.message); throw e; }
};
const isPurchaseType = (t: string): t is PurchaseDocType => t === 'purchase_order' || t === 'purchase_invoice';

async function loadDoc(ctx: QueryCtx | MutationCtx, id: Id<'transactions'>) {
  const doc = await ctx.db.get(id);
  if (!doc || !isPurchaseType(doc.type)) throw new ConvexError('Dokumen tidak ditemukan.');
  return doc as Doc<'transactions'> & { type: PurchaseDocType };
}

/** Validasi isi dokumen dan hitung ulang semua angka di server (angka dari klien tidak dipercaya). */
async function prepare(ctx: MutationCtx, a: { contactId: Id<'contacts'>; warehouseId?: Id<'warehouses'>; date: string; dueDate?: string; memo?: string; reference?: string; lines: any[] }) {
  if (!isValidISODate(a.date)) throw new ConvexError('Tanggal tidak valid.');
  if (a.dueDate && !isValidISODate(a.dueDate)) throw new ConvexError('Tanggal jatuh tempo tidak valid.');
  if (a.dueDate && a.dueDate < a.date) throw new ConvexError('Tanggal jatuh tempo tidak boleh sebelum tanggal dokumen.');
  const contact = await ctx.db.get(a.contactId);
  if (!contact || contact.type !== 'supplier' || !contact.isActive) throw new ConvexError('Pemasok tidak valid atau nonaktif.');
  if (a.warehouseId) { const w = await ctx.db.get(a.warehouseId); if (!w || !w.isActive) throw new ConvexError('Gudang tidak valid atau nonaktif.'); }
  if (a.lines.length < 1) throw new ConvexError('Minimal satu baris barang/jasa.');
  if (a.lines.length > 200) throw new ConvexError('Maksimal 200 baris per dokumen.');
  const rows: any[] = [];
  for (const [i, l] of a.lines.entries()) {
    const n = i + 1;
    let item: Doc<'items'> | null = null;
    if (l.itemId) {
      item = await ctx.db.get(l.itemId as Id<'items'>);
      if (!item || !item.isActive) throw new ConvexError(`Baris ${n}: barang tidak valid atau nonaktif.`);
    }
    const description = (l.description?.trim() || item?.name || '').slice(0, 300);
    if (!description) throw new ConvexError(`Baris ${n}: pilih barang atau isi deskripsi.`);
    let rateBp = 0;
    if (l.taxCodeId) {
      const tc = await ctx.db.get(l.taxCodeId as Id<'taxCodes'>);
      if (!tc || !tc.isActive || tc.taxType !== 'ppn_masukan') throw new ConvexError(`Baris ${n}: kode pajak harus PPN Masukan yang aktif.`);
      rateBp = tc.rateBasisPoints;
    }
    const r = wrap(() => computeLine({ quantityMilli: l.quantityMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: l.discountMinor, taxRateBp: rateBp }));
    rows.push({ itemId: l.itemId, description, quantityMilli: l.quantityMilli, unitPriceMinor: l.unitPriceMinor,
      discountMinor: l.discountMinor, taxCodeId: l.taxCodeId, lineTotalMinor: r.netMinor, taxMinor: r.taxMinor, _rateBp: rateBp });
  }
  const totals = wrap(() => computeTotals(rows.map(r => ({ quantityMilli: r.quantityMilli, unitPriceMinor: r.unitPriceMinor, discountMinor: r.discountMinor, taxRateBp: r._rateBp }))));
  const lines = rows.map(({ _rateBp, ...rest }) => rest);
  return { contact, lines, totals, memo: cleanOptional(a.memo, 500), reference: cleanOptional(a.reference, 80) };
}

export async function insertDoc(ctx: MutationCtx, type: PurchaseDocType, userId: Id<'users'>, a: any, extra: { sourceId?: Id<'transactions'> } = {}) {
  const p = await prepare(ctx, a);
  let dueDate: string | undefined = a.dueDate;
  if (!dueDate && type === 'purchase_invoice') dueDate = addDays(a.date, p.contact.paymentTermDays);
  const exists = async (c: string) => !!(await ctx.db.query('transactions').withIndex('by_number', q => q.eq('number', c)).first());
  const number = await nextCode(ctx, type, CFG[type].prefix, exists);
  let warehouseId: Id<'warehouses'> | undefined = a.warehouseId;
  if (!warehouseId) {
    const pref = await ctx.db.query('preferences').first();
    if (pref?.defaultWarehouseId) {
      const w = await ctx.db.get(pref.defaultWarehouseId);
      if (w && w.isActive) warehouseId = w._id;
    }
  }
  const id = await ctx.db.insert('transactions', {
    number, type, date: a.date, status: 'draft', contactId: a.contactId, warehouseId, ...p.totals,
    memo: p.memo, createdBy: userId, createdAt: Date.now(), dueDate, reference: p.reference, sourceId: extra.sourceId,
  });
  for (const l of p.lines) await ctx.db.insert('transactionLines', { transactionId: id, ...l });
  await audit(ctx, userId, 'create', type, id, undefined, { number, total: p.totals.totalMinor });
  return { id, number };
}

export const list = query({
  args: { type: typeV },
  handler: async (ctx, { type }) => {
    await requirePermission(ctx, CFG[type].resource, 'view');
    const rows = await ctx.db.query('transactions').withIndex('by_type_date', q => q.eq('type', type)).order('desc').take(500);
    const contacts = new Map((await ctx.db.query('contacts').collect()).map(c => [c._id, c.name]));
    return rows.map(r => ({ ...r, contactName: r.contactId ? contacts.get(r.contactId) ?? '-' : '-' }));
  },
});

export const get = query({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    const doc = await loadDoc(ctx, id);
    await requirePermission(ctx, CFG[doc.type].resource, 'view');
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    const contact = doc.contactId ? await ctx.db.get(doc.contactId) : null;
    return { ...doc, contactName: contact?.name ?? '-', lines };
  },
});

/** Pilihan untuk form (pemasok, barang, pajak, gudang) — cukup izin Lihat pada dokumennya. */
export const formOptions = query({
  args: { type: typeV },
  handler: async (ctx, { type }) => {
    await requirePermission(ctx, CFG[type].resource, 'view');
    const suppliers = (await ctx.db.query('contacts').withIndex('by_type_name', q => q.eq('type', 'supplier')).collect())
      .filter(c => c.isActive).map(c => ({ id: c._id, code: c.code, name: c.name, paymentTermDays: c.paymentTermDays }));
    const items = (await ctx.db.query('items').withIndex('by_name').collect()).filter(i => i.isActive)
      .map(i => ({ id: i._id, sku: i.sku, name: i.name, unit: i.unit, itemType: i.itemType, trackInventory: i.trackInventory, priceMinor: i.purchasePriceMinor }));
    const taxCodes = (await ctx.db.query('taxCodes').withIndex('by_code').collect())
      .filter(t => t.isActive && t.taxType === 'ppn_masukan').map(t => ({ id: t._id, code: t.code, name: t.name, rateBasisPoints: t.rateBasisPoints }));
    const warehouses = (await ctx.db.query('warehouses').withIndex('by_code').collect()).filter(w => w.isActive).map(w => ({ id: w._id, code: w.code, name: w.name }));
    const pref = await ctx.db.query('preferences').first();
    const defaults = {
      warehouseId: warehouses.find(w => w.id === pref?.defaultWarehouseId)?.id ?? null,
      taxCodeId: taxCodes.find(t => t.id === pref?.defaultPurchaseTaxCodeId)?.id ?? null,
    };
    return { contacts: suppliers, items, taxCodes, warehouses, defaults };
  },
});

export const create = mutation({
  args: { type: typeV, ...bodyArgs },
  handler: async (ctx, { type, ...a }) => {
    const { user } = await requirePermission(ctx, CFG[type].resource, 'create');
    return await insertDoc(ctx, type, user._id, a);
  },
});

export const update = mutation({
  args: { id: v.id('transactions'), ...bodyArgs },
  handler: async (ctx, { id, ...a }) => {
    const doc = await loadDoc(ctx, id);
    const { user } = await requirePermission(ctx, CFG[doc.type].resource, 'update');
    if (doc.status !== 'draft') throw new ConvexError('Hanya dokumen berstatus Draf yang dapat diubah.');
    const p = await prepare(ctx, a);
    const old = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    for (const l of old) await ctx.db.delete(l._id);
    for (const l of p.lines) await ctx.db.insert('transactionLines', { transactionId: id, ...l });
    const dueDate = a.dueDate ?? (doc.type === 'purchase_invoice' ? addDays(a.date, p.contact.paymentTermDays) : undefined);
    await ctx.db.patch(id, { date: a.date, contactId: a.contactId, warehouseId: a.warehouseId, ...p.totals, memo: p.memo, reference: p.reference, dueDate });
    await audit(ctx, user._id, 'update', doc.type, id, { total: doc.totalMinor }, { total: p.totals.totalMinor });
  },
});

export const remove = mutation({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    const doc = await loadDoc(ctx, id);
    const { user } = await requirePermission(ctx, CFG[doc.type].resource, 'delete');
    if (doc.status !== 'draft') throw new ConvexError('Hanya dokumen berstatus Draf yang dapat dihapus. Dokumen lain dibatalkan, bukan dihapus.');
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    for (const l of lines) await ctx.db.delete(l._id);
    await ctx.db.delete(id);
    await audit(ctx, user._id, 'delete', doc.type, id, { number: doc.number });
  },
});

/** Pesanan pembelian: Konfirmasi / Batalkan. (Faktur memakai Posting atau Batalkan.) */
export const setStatus = mutation({
  args: { id: v.id('transactions'), to: v.string() },
  handler: async (ctx, { id, to }) => {
    const doc = await loadDoc(ctx, id);
    if (doc.type === 'purchase_invoice') throw new ConvexError('Status faktur diubah lewat Posting atau Batalkan.');
    const { user } = await requirePermission(ctx, CFG.purchase_order.resource, 'update');
    if (!canOrderTransition(doc.status, to)) throw new ConvexError(`Status ${doc.status} tidak dapat diubah menjadi ${to}.`);
    await ctx.db.patch(id, { status: to });
    await audit(ctx, user._id, 'status', doc.type, id, { status: doc.status }, { status: to });
  },
});

/** Pesanan Pembelian → Faktur Pembelian (draf berisi salinan baris). Pesanan asal tidak dapat dikonversi dua kali. */
export const convert = mutation({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    const src = await loadDoc(ctx, id);
    if (src.type !== 'purchase_order') throw new ConvexError('Hanya pesanan pembelian yang dapat dikonversi.');
    const { user } = await requirePermission(ctx, CFG.purchase_order.resource, 'update');
    await requirePermission(ctx, CFG.purchase_invoice.resource, 'create');
    if (src.status !== 'confirmed') throw new ConvexError('Pesanan harus berstatus Dikonfirmasi.');
    if (await ctx.db.query('transactions').withIndex('by_source', q => q.eq('sourceId', id)).first()) throw new ConvexError('Dokumen ini sudah pernah dikonversi.');
    if (!src.contactId) throw new ConvexError('Dokumen tidak memiliki pemasok.');
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    const today = new Date().toISOString().slice(0, 10);
    const res = await insertDoc(ctx, 'purchase_invoice', user._id, {
      contactId: src.contactId, warehouseId: src.warehouseId, date: today, memo: src.memo, reference: src.number,
      lines: lines.map(l => ({ itemId: l.itemId, description: l.description, quantityMilli: l.quantityMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: l.discountMinor, taxCodeId: l.taxCodeId })),
    }, { sourceId: id });
    await ctx.db.patch(id, { status: 'invoiced' });
    await audit(ctx, user._id, 'convert', src.type, id, undefined, { to: res.number });
    return res;
  },
});

/**
 * Posting faktur pembelian = penerimaan barang + utang:
 * barang persediaan masuk ke gudang pada nilai neto (Dr Persediaan), non-persediaan/jasa ke akun beban,
 * PPN Masukan ke akun pajak dibayar di muka, Cr Utang Usaha. Semuanya atomik dengan penambahan stok.
 */
export const post = mutation({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    const doc = await loadDoc(ctx, id);
    if (doc.type !== 'purchase_invoice') throw new ConvexError('Hanya faktur yang dapat diposting.');
    const { user } = await requirePermission(ctx, CFG.purchase_invoice.resource, 'update');
    if (doc.status !== 'draft') throw new ConvexError('Faktur sudah diposting atau dibatalkan.');
    if (doc.totalMinor <= 0) throw new ConvexError('Total faktur harus lebih dari 0 untuk diposting.');
    await assertPeriodOpen(ctx, doc.date);
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    const ap = await accountByCode(ctx, AP_CODE, 'Utang Usaha');
    const taxAcc = lines.some(l => (l.taxMinor ?? 0) > 0) ? await accountByCode(ctx, TAX_IN_CODE, 'Pajak Dibayar di Muka (PPN Masukan)') : null;
    // Faktur yang berasal dari Penerimaan Barang: stok sudah masuk saat penerimaan, jadi jurnal
    // mendebit Barang Diterima Belum Difakturkan (2150), bukan Persediaan lagi.
    const sourceDoc = doc.sourceId ? await ctx.db.get(doc.sourceId) : null;
    if (sourceDoc?.type === 'purchase_receipt') {
      const grni = await accountByCode(ctx, '2150', 'Barang Diterima Belum Difakturkan');
      const debit = new Map<string, number>([[grni._id, lines.reduce((s, l) => s + l.lineTotalMinor, 0)]]);
      const jl = wrap(() => buildPurchaseJournal({
        totalMinor: doc.totalMinor, taxMinor: doc.taxMinor, debitByAccount: debit,
        payableAccountId: ap._id, taxAccountId: taxAcc?._id ?? ap._id, memo: `Faktur Pembelian ${doc.number}`,
      }));
      await writeJournal(ctx, user._id, `JV-${doc.number}`, doc.date, `Faktur Pembelian ${doc.number}`, id, jl, 'purchase_invoice');
      await ctx.db.patch(id, { status: 'posted', postedAt: Date.now(), paidMinor: 0 });
      await audit(ctx, user._id, 'post', 'purchase_invoice', id, undefined, { number: doc.number, total: doc.totalMinor, fromReceipt: sourceDoc.number });
      return;
    }
    const debit = new Map<string, number>();
    for (const l of lines) {
      const item = l.itemId ? await ctx.db.get(l.itemId) : null;
      let acc: Doc<'accounts'>;
      if (item?.trackInventory) {
        if (!doc.warehouseId) throw new ConvexError('Pilih gudang penerima pada faktur untuk barang persediaan sebelum posting.');
        const wh = await ctx.db.get(doc.warehouseId);
        if (!wh || !wh.isActive) throw new ConvexError('Gudang pada faktur tidak valid atau nonaktif.');
        acc = await resolveAccount(ctx, item.inventoryAccountId, INVENTORY_CODE, 'Persediaan');
        await receiveStock(ctx, { date: doc.date, itemId: item._id, warehouseId: doc.warehouseId, sourceType: 'purchase_invoice', sourceId: id, label: item.name, quantityMilli: l.quantityMilli, valueMinor: l.lineTotalMinor });
      } else {
        acc = await resolveAccount(ctx, item?.expenseAccountId, EXPENSE_FALLBACK_CODE, 'Beban Lain-lain');
      }
      debit.set(acc._id, (debit.get(acc._id) ?? 0) + l.lineTotalMinor);
    }
    const jl = wrap(() => buildPurchaseJournal({
      totalMinor: doc.totalMinor, taxMinor: doc.taxMinor, debitByAccount: debit,
      payableAccountId: ap._id, taxAccountId: taxAcc?._id ?? ap._id, memo: `Faktur Pembelian ${doc.number}`,
    }));
    await writeJournal(ctx, user._id, `JV-${doc.number}`, doc.date, `Faktur Pembelian ${doc.number}`, id, jl, 'purchase_invoice');
    await ctx.db.patch(id, { status: 'posted', postedAt: Date.now(), paidMinor: 0 });
    await audit(ctx, user._id, 'post', 'purchase_invoice', id, undefined, { number: doc.number, total: doc.totalMinor });
  },
});

export const voidInvoice = mutation({
  args: { id: v.id('transactions'), reason: v.string() },
  handler: async (ctx, { id, reason }) => {
    const doc = await loadDoc(ctx, id);
    if (doc.type !== 'purchase_invoice') throw new ConvexError('Hanya faktur yang dapat dibatalkan dengan jurnal pembalik.');
    const { user } = await requirePermission(ctx, CFG.purchase_invoice.resource, 'update');
    if (doc.status !== 'posted') throw new ConvexError('Hanya faktur berstatus Diposting yang dapat dibatalkan.');
    if ((doc.paidMinor ?? 0) > 0) throw new ConvexError('Faktur sudah memiliki pembayaran dan tidak dapat dibatalkan.');
    const why = reason.trim();
    if (!why) throw new ConvexError('Alasan pembatalan wajib diisi.');
    await assertPeriodOpen(ctx, doc.date);
    await assertNoLaterMovements(ctx, 'purchase_invoice', id);
    const orig = (await ctx.db.query('journalEntries').withIndex('by_source', q => q.eq('sourceType', 'purchase_invoice').eq('sourceId', id)).collect())[0];
    if (!orig) throw new ConvexError('Jurnal faktur tidak ditemukan.');
    const ol = await ctx.db.query('journalLines').withIndex('by_entry', q => q.eq('journalEntryId', orig._id)).collect();
    const rev = reverseJournal(ol.map(l => ({ accountId: l.accountId as string, debitMinor: l.debitMinor, creditMinor: l.creditMinor, memo: `Pembatalan ${doc.number}` })));
    await writeJournal(ctx, user._id, `RV-${doc.number}`, doc.date, `Pembatalan Faktur ${doc.number}: ${why}`, id, rev, 'purchase_invoice_void');
    await reverseStockFor(ctx, 'purchase_invoice', id, 'purchase_invoice_void', doc.date);
    await ctx.db.patch(id, { status: 'void' });
    await audit(ctx, user._id, 'void', 'purchase_invoice', id, { status: 'posted' }, { status: 'void', reason: why });
  },
});
