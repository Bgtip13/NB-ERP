import { query, mutation } from './_generated/server';
import { MutationCtx, QueryCtx } from './_generated/server';
import { Doc, Id } from './_generated/dataModel';
import { v, ConvexError } from 'convex/values';
import { requirePermission, isValidISODate } from './lib';
import { audit, nextCode } from './codes';
import { cleanOptional } from './masterValidation';
import { computeLine, computeTotals, reverseJournal, SalesMathError, JournalLine } from './salesMath';
import { accountByCode, assertPeriodOpen, resolveAccount, writeJournal } from './ledger';
import { receiveStock, reverseStockFor } from './stock';
import { insertDoc as insertPurchaseDoc } from './purchases';

// v1.10 — Penerimaan Barang terpisah dari faktur.
// Posting penerimaan: stok bertambah dan jurnal Dr Persediaan / Cr Barang Diterima Belum Difakturkan (2150).
// Saat faktur pembelian dibuat dari penerimaan (sourceId = penerimaan), faktur TIDAK menerima stok lagi:
// jurnalnya Dr 2150 (bukan Dr Persediaan) + Dr PPN Masukan, Cr Utang Usaha.
const R = 'pembelian.penerimaan_barang';
const PREFIX = 'PB-';
const GRNI_CODE = '2150', INVENTORY_CODE = '1300';

const lineV = v.object({
  itemId: v.id('items'), description: v.string(),
  quantityMilli: v.number(), unitPriceMinor: v.number(), discountMinor: v.number(),
});
const bodyArgs = {
  contactId: v.id('contacts'), warehouseId: v.id('warehouses'), date: v.string(),
  sourceId: v.optional(v.id('transactions')), memo: v.optional(v.string()), reference: v.optional(v.string()),
  lines: v.array(lineV),
};

const wrap = <T,>(fn: () => T): T => {
  try { return fn(); } catch (e) { if (e instanceof SalesMathError) throw new ConvexError(e.message); throw e; }
};

async function loadDoc(ctx: QueryCtx | MutationCtx, id: Id<'transactions'>) {
  const doc = await ctx.db.get(id);
  if (!doc || doc.type !== 'purchase_receipt') throw new ConvexError('Penerimaan barang tidak ditemukan.');
  return doc as Doc<'transactions'> & { type: 'purchase_receipt' };
}

async function prepare(ctx: MutationCtx, a: any) {
  if (!isValidISODate(a.date)) throw new ConvexError('Tanggal tidak valid.');
  const contact = await ctx.db.get(a.contactId as Id<'contacts'>) as Doc<'contacts'> | null;
  if (!contact || contact.type !== 'supplier' || !contact.isActive) throw new ConvexError('Pemasok tidak valid atau nonaktif.');
  const wh = await ctx.db.get(a.warehouseId as Id<'warehouses'>) as Doc<'warehouses'> | null;
  if (!wh || !wh.isActive) throw new ConvexError('Gudang penerima tidak valid atau nonaktif.');
  if (a.lines.length < 1) throw new ConvexError('Minimal satu baris barang.');
  if (a.lines.length > 200) throw new ConvexError('Maksimal 200 baris per dokumen.');
  const rows: any[] = [];
  for (const [i, l] of a.lines.entries()) {
    const n = i + 1;
    const item = await ctx.db.get(l.itemId as Id<'items'>);
    if (!item || !item.isActive) throw new ConvexError(`Baris ${n}: barang tidak valid atau nonaktif.`);
    if (!item.trackInventory) throw new ConvexError(`Baris ${n}: penerimaan barang hanya untuk barang berjenis Persediaan.`);
    const r = wrap(() => computeLine({ quantityMilli: l.quantityMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: l.discountMinor, taxRateBp: 0 }));
    rows.push({ itemId: l.itemId, description: (l.description?.trim() || item.name).slice(0, 300), quantityMilli: l.quantityMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: l.discountMinor, lineTotalMinor: r.netMinor });
  }
  const totals = wrap(() => computeTotals(rows.map(r => ({ quantityMilli: r.quantityMilli, unitPriceMinor: r.unitPriceMinor, discountMinor: r.discountMinor, taxRateBp: 0 }))));
  return { rows, totals, memo: cleanOptional(a.memo, 500), reference: cleanOptional(a.reference, 80) };
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, R, 'view');
    const rows = await ctx.db.query('transactions').withIndex('by_type_date', q => q.eq('type', 'purchase_receipt')).order('desc').take(500);
    const contacts = new Map((await ctx.db.query('contacts').collect()).map(c => [c._id, c.name]));
    const whs = new Map((await ctx.db.query('warehouses').collect()).map(w => [w._id, w.name]));
    return rows.map(r => ({
      ...r, contactName: r.contactId ? contacts.get(r.contactId) ?? '-' : '-',
      warehouseName: r.warehouseId ? whs.get(r.warehouseId) ?? '-' : '-',
    }));
  },
});

export const get = query({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    await requirePermission(ctx, R, 'view');
    const doc = await loadDoc(ctx, id);
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    const contact = doc.contactId ? await ctx.db.get(doc.contactId) : null;
    const wh = doc.warehouseId ? await ctx.db.get(doc.warehouseId) : null;
    const invoice = await ctx.db.query('transactions').withIndex('by_source', q => q.eq('sourceId', id)).first();
    return { ...doc, contactName: contact?.name ?? '-', warehouseName: wh?.name ?? '-', invoicedNumber: invoice?.number ?? null };
  },
});

export const formOptions = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, R, 'view');
    const suppliers = (await ctx.db.query('contacts').withIndex('by_type_name', q => q.eq('type', 'supplier')).collect())
      .filter(c => c.isActive).map(c => ({ id: c._id, code: c.code, name: c.name }));
    const items = (await ctx.db.query('items').withIndex('by_name').collect()).filter(i => i.isActive && i.trackInventory)
      .map(i => ({ id: i._id, sku: i.sku, name: i.name, unit: i.unit, priceMinor: i.purchasePriceMinor }));
    const warehouses = (await ctx.db.query('warehouses').withIndex('by_code').collect()).filter(w => w.isActive).map(w => ({ id: w._id, code: w.code, name: w.name }));
    const orders = (await ctx.db.query('transactions').withIndex('by_type_date', q => q.eq('type', 'purchase_order')).collect())
      .filter(o => o.status === 'confirmed')
      .map(o => ({ id: o._id, number: o.number, contactId: o.contactId ?? null, warehouseId: o.warehouseId ?? null }));
    return { contacts: suppliers, items, warehouses, orders };
  },
});

export const orderLines = query({
  args: { orderId: v.id('transactions') },
  handler: async (ctx, { orderId }) => {
    await requirePermission(ctx, R, 'view');
    const order = await ctx.db.get(orderId);
    if (!order || order.type !== 'purchase_order') throw new ConvexError('Pesanan pembelian tidak ditemukan.');
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', orderId)).collect();
    return {
      contactId: order.contactId ?? null, warehouseId: order.warehouseId ?? null,
      lines: lines.map(l => ({ itemId: l.itemId ?? null, description: l.description, quantityMilli: l.quantityMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: l.discountMinor })),
    };
  },
});

export const create = mutation({
  args: bodyArgs,
  handler: async (ctx, a) => {
    const { user } = await requirePermission(ctx, R, 'create');
    const p = await prepare(ctx, a);
    if (a.sourceId) {
      const po = await ctx.db.get(a.sourceId);
      if (!po || po.type !== 'purchase_order' || po.status !== 'confirmed') throw new ConvexError('Pesanan sumber harus berstatus Dikonfirmasi.');
    }
    const exists = async (c: string) => !!(await ctx.db.query('transactions').withIndex('by_number', q => q.eq('number', c)).first());
    const number = await nextCode(ctx, 'purchase_receipt', PREFIX, exists);
    const id = await ctx.db.insert('transactions', {
      number, type: 'purchase_receipt', date: a.date, status: 'draft', contactId: a.contactId,
      warehouseId: a.warehouseId, ...p.totals, memo: p.memo, createdBy: user._id, createdAt: Date.now(),
      reference: p.reference, sourceId: a.sourceId,
    });
    for (const l of p.rows) await ctx.db.insert('transactionLines', { transactionId: id, ...l });
    await audit(ctx, user._id, 'create', 'purchase_receipt', id, undefined, { number, total: p.totals.totalMinor });
    return { id, number };
  },
});

export const update = mutation({
  args: { id: v.id('transactions'), ...bodyArgs },
  handler: async (ctx, { id, ...a }) => {
    const doc = await loadDoc(ctx, id);
    const { user } = await requirePermission(ctx, R, 'update');
    if (doc.status !== 'draft') throw new ConvexError('Hanya penerimaan berstatus Draf yang dapat diubah.');
    const p = await prepare(ctx, a);
    const old = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    for (const l of old) await ctx.db.delete(l._id);
    for (const l of p.rows) await ctx.db.insert('transactionLines', { transactionId: id, ...l });
    await ctx.db.patch(id, {
      date: a.date, contactId: a.contactId, warehouseId: a.warehouseId, sourceId: a.sourceId,
      ...p.totals, memo: p.memo, reference: p.reference,
    });
    await audit(ctx, user._id, 'update', 'purchase_receipt', id, { total: doc.totalMinor }, { total: p.totals.totalMinor });
  },
});

export const remove = mutation({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    const doc = await loadDoc(ctx, id);
    const { user } = await requirePermission(ctx, R, 'delete');
    if (doc.status !== 'draft') throw new ConvexError('Hanya penerimaan berstatus Draf yang dapat dihapus.');
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    for (const l of lines) await ctx.db.delete(l._id);
    await ctx.db.delete(id);
    await audit(ctx, user._id, 'delete', 'purchase_receipt', id, { number: doc.number });
  },
});

/** Posting: stok masuk + jurnal Dr Persediaan / Cr Barang Diterima Belum Difakturkan (2150). */
export const post = mutation({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    const doc = await loadDoc(ctx, id);
    const { user } = await requirePermission(ctx, R, 'update');
    if (doc.status !== 'draft') throw new ConvexError('Penerimaan sudah diposting atau dibatalkan.');
    if (!doc.warehouseId) throw new ConvexError('Pilih gudang penerima.');
    if (doc.totalMinor <= 0) throw new ConvexError('Nilai penerimaan harus lebih dari 0.');
    await assertPeriodOpen(ctx, doc.date);
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    const grni = await accountByCode(ctx, GRNI_CODE, 'Barang Diterima Belum Difakturkan');
    const debit = new Map<string, number>();
    for (const l of lines) {
      if (!l.itemId) throw new ConvexError('Baris penerimaan harus memiliki barang.');
      const item = await ctx.db.get(l.itemId);
      if (!item || !item.trackInventory) throw new ConvexError(`Barang "${l.description}" bukan barang persediaan.`);
      const acc = await resolveAccount(ctx, item.inventoryAccountId, INVENTORY_CODE, 'Persediaan');
      await receiveStock(ctx, {
        date: doc.date, itemId: item._id, warehouseId: doc.warehouseId, sourceType: 'purchase_receipt', sourceId: id,
        label: item.name, quantityMilli: l.quantityMilli, valueMinor: l.lineTotalMinor,
      });
      debit.set(acc._id, (debit.get(acc._id) ?? 0) + l.lineTotalMinor);
    }
    const jl: JournalLine[] = [
      ...[...debit].map(([accountId, debitMinor]) => ({ accountId, debitMinor, creditMinor: 0, memo: `Penerimaan ${doc.number}` })),
      { accountId: grni._id, debitMinor: 0, creditMinor: doc.totalMinor, memo: `Penerimaan ${doc.number}` },
    ];
    const dr = jl.reduce((s, l) => s + l.debitMinor, 0), cr = jl.reduce((s, l) => s + l.creditMinor, 0);
    if (dr !== cr) throw new ConvexError('Jurnal penerimaan tidak seimbang.');
    await writeJournal(ctx, user._id, `JV-${doc.number}`, doc.date, `Penerimaan Barang ${doc.number}`, id, jl, 'purchase_receipt');
    await ctx.db.patch(id, { status: 'posted', postedAt: Date.now() });
    await audit(ctx, user._id, 'post', 'purchase_receipt', id, undefined, { number: doc.number, total: doc.totalMinor });
  },
});

/** Batalkan penerimaan yang sudah diposting: stok ditarik kembali dan jurnal dibalik. */
export const voidReceipt = mutation({
  args: { id: v.id('transactions'), reason: v.string() },
  handler: async (ctx, { id, reason }) => {
    const doc = await loadDoc(ctx, id);
    const { user } = await requirePermission(ctx, R, 'update');
    if (doc.status !== 'posted') throw new ConvexError('Hanya penerimaan berstatus Diposting yang dapat dibatalkan.');
    const why = reason.trim();
    if (!why) throw new ConvexError('Alasan pembatalan wajib diisi.');
    const invoice = await ctx.db.query('transactions').withIndex('by_source', q => q.eq('sourceId', id)).first();
    if (invoice && invoice.status !== 'void') throw new ConvexError(`Penerimaan ini sudah difakturkan (${invoice.number}). Batalkan fakturnya lebih dulu.`);
    await assertPeriodOpen(ctx, doc.date);
    const orig = (await ctx.db.query('journalEntries').withIndex('by_source', q => q.eq('sourceType', 'purchase_receipt').eq('sourceId', id)).collect())[0];
    if (!orig) throw new ConvexError('Jurnal penerimaan tidak ditemukan.');
    const ol = await ctx.db.query('journalLines').withIndex('by_entry', q => q.eq('journalEntryId', orig._id)).collect();
    const rev = reverseJournal(ol.map(l => ({ accountId: l.accountId as string, debitMinor: l.debitMinor, creditMinor: l.creditMinor, memo: `Pembatalan ${doc.number}` })));
    await writeJournal(ctx, user._id, `RV-${doc.number}`, doc.date, `Pembatalan Penerimaan ${doc.number}: ${why}`, id, rev, 'purchase_receipt_void');
    await reverseStockFor(ctx, 'purchase_receipt', id, 'purchase_receipt_void', doc.date);
    await ctx.db.patch(id, { status: 'void' });
    await audit(ctx, user._id, 'void', 'purchase_receipt', id, { status: 'posted' }, { status: 'void', reason: why });
  },
});

/** Penerimaan → draf Faktur Pembelian. Faktur ini tidak menerima stok lagi saat diposting. */
export const convert = mutation({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    const src = await loadDoc(ctx, id);
    const { user } = await requirePermission(ctx, R, 'view');
    await requirePermission(ctx, 'pembelian.faktur', 'create');
    if (src.status !== 'posted') throw new ConvexError('Penerimaan harus diposting sebelum difakturkan.');
    const existing = await ctx.db.query('transactions').withIndex('by_source', q => q.eq('sourceId', id)).first();
    if (existing) throw new ConvexError(`Penerimaan ini sudah difakturkan (${existing.number}).`);
    if (!src.contactId) throw new ConvexError('Penerimaan tidak memiliki pemasok.');
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    const today = new Date().toISOString().slice(0, 10);
    const res = await insertPurchaseDoc(ctx, 'purchase_invoice', user._id, {
      contactId: src.contactId, warehouseId: src.warehouseId, date: today, memo: src.memo, reference: src.number,
      lines: lines.map(l => ({ itemId: l.itemId, description: l.description, quantityMilli: l.quantityMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: l.discountMinor })),
    }, { sourceId: id });
    await audit(ctx, user._id, 'convert', 'purchase_receipt', id, undefined, { to: res.number });
    return res;
  },
});
