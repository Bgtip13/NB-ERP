import { query, mutation } from './_generated/server';
import { MutationCtx, QueryCtx } from './_generated/server';
import { Doc, Id } from './_generated/dataModel';
import { v, ConvexError } from 'convex/values';
import { requirePermission, isValidISODate } from './lib';
import { audit, nextCode } from './codes';
import { cleanOptional } from './masterValidation';
import { computeLine, computeTotals, reverseJournal, SalesMathError } from './salesMath';
import { buildCogsJournal, CogsEntry } from './purchaseMath';
import { accountByCode, assertPeriodOpen, resolveAccount, writeJournal } from './ledger';
import { issueStock, reverseStockFor } from './stock';
import { insertDoc as insertSalesDoc } from './sales';

// v1.10 — Pengiriman Pesanan (surat jalan) terpisah dari faktur.
// Posting: stok keluar pada biaya rata-rata + jurnal Dr HPP / Cr Persediaan.
// Faktur penjualan yang dibuat dari pengiriman (sourceId = pengiriman) tidak mengurangi stok lagi.
const R = 'penjualan.pengiriman';
const PREFIX = 'SJ-';
const COGS_CODE = '5100', INVENTORY_CODE = '1300';

const lineV = v.object({
  itemId: v.optional(v.id('items')), description: v.string(),
  quantityMilli: v.number(), unitPriceMinor: v.number(), discountMinor: v.number(),
});
const bodyArgs = {
  contactId: v.id('contacts'), warehouseId: v.id('warehouses'), date: v.string(),
  sourceId: v.optional(v.id('transactions')), shippingAddressId: v.optional(v.id('shippingAddresses')),
  memo: v.optional(v.string()), reference: v.optional(v.string()), lines: v.array(lineV),
};
const wrap = <T,>(fn: () => T): T => {
  try { return fn(); } catch (e) { if (e instanceof SalesMathError) throw new ConvexError(e.message); throw e; }
};

async function loadDoc(ctx: QueryCtx | MutationCtx, id: Id<'transactions'>) {
  const doc = await ctx.db.get(id);
  if (!doc || doc.type !== 'sales_delivery') throw new ConvexError('Pengiriman tidak ditemukan.');
  return doc as Doc<'transactions'> & { type: 'sales_delivery' };
}

async function prepare(ctx: MutationCtx, a: any) {
  if (!isValidISODate(a.date)) throw new ConvexError('Tanggal tidak valid.');
  const contact = await ctx.db.get(a.contactId as Id<'contacts'>) as Doc<'contacts'> | null;
  if (!contact || contact.type !== 'customer' || !contact.isActive) throw new ConvexError('Pelanggan tidak valid atau nonaktif.');
  const wh = await ctx.db.get(a.warehouseId as Id<'warehouses'>) as Doc<'warehouses'> | null;
  if (!wh || !wh.isActive) throw new ConvexError('Gudang pengirim tidak valid atau nonaktif.');
  if (a.shippingAddressId) {
    const addr = await ctx.db.get(a.shippingAddressId as Id<'shippingAddresses'>) as Doc<'shippingAddresses'> | null;
    if (!addr || addr.contactId !== a.contactId || !addr.isActive) throw new ConvexError('Alamat pengiriman tidak valid untuk pelanggan ini.');
  }
  if (a.lines.length < 1) throw new ConvexError('Minimal satu baris barang.');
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
    const r = wrap(() => computeLine({ quantityMilli: l.quantityMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: l.discountMinor, taxRateBp: 0 }));
    rows.push({ itemId: l.itemId, description, quantityMilli: l.quantityMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: l.discountMinor, lineTotalMinor: r.netMinor });
  }
  const totals = wrap(() => computeTotals(rows.map(r => ({ quantityMilli: r.quantityMilli, unitPriceMinor: r.unitPriceMinor, discountMinor: r.discountMinor, taxRateBp: 0 }))));
  return { rows, totals, memo: cleanOptional(a.memo, 500), reference: cleanOptional(a.reference, 80) };
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, R, 'view');
    const rows = await ctx.db.query('transactions').withIndex('by_type_date', q => q.eq('type', 'sales_delivery')).order('desc').take(500);
    const contacts = new Map((await ctx.db.query('contacts').collect()).map(c => [c._id, c.name]));
    return rows.map(r => ({ ...r, contactName: r.contactId ? contacts.get(r.contactId) ?? '-' : '-' }));
  },
});

export const get = query({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    await requirePermission(ctx, R, 'view');
    const doc = await loadDoc(ctx, id);
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    const contact = doc.contactId ? await ctx.db.get(doc.contactId) : null;
    const invoice = await ctx.db.query('transactions').withIndex('by_source', q => q.eq('sourceId', id)).first();
    return { ...doc, contactName: contact?.name ?? '-', invoicedNumber: invoice?.number ?? null, lines };
  },
});

export const formOptions = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, R, 'view');
    const customers = (await ctx.db.query('contacts').withIndex('by_type_name', q => q.eq('type', 'customer')).collect())
      .filter(c => c.isActive).map(c => ({ id: c._id, code: c.code, name: c.name }));
    const items = (await ctx.db.query('items').withIndex('by_name').collect()).filter(i => i.isActive)
      .map(i => ({ id: i._id, sku: i.sku, name: i.name, unit: i.unit, trackInventory: i.trackInventory, priceMinor: i.salesPriceMinor }));
    const warehouses = (await ctx.db.query('warehouses').withIndex('by_code').collect()).filter(w => w.isActive).map(w => ({ id: w._id, code: w.code, name: w.name }));
    const orders = (await ctx.db.query('transactions').withIndex('by_type_date', q => q.eq('type', 'order')).collect())
      .filter(o => o.status === 'confirmed')
      .map(o => ({ id: o._id, number: o.number, contactId: o.contactId ?? null, warehouseId: o.warehouseId ?? null }));
    const addresses = (await ctx.db.query('shippingAddresses').collect()).filter(a => a.isActive)
      .map(a => ({ id: a._id, contactId: a.contactId, label: a.label, address: a.address, city: a.city ?? '', isDefault: a.isDefault }));
    return { contacts: customers, items, warehouses, orders, addresses };
  },
});

export const orderLines = query({
  args: { orderId: v.id('transactions') },
  handler: async (ctx, { orderId }) => {
    await requirePermission(ctx, R, 'view');
    const order = await ctx.db.get(orderId);
    if (!order || order.type !== 'order') throw new ConvexError('Pesanan penjualan tidak ditemukan.');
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
      const order = await ctx.db.get(a.sourceId);
      if (!order || order.type !== 'order' || order.status !== 'confirmed') throw new ConvexError('Pesanan sumber harus berstatus Dikonfirmasi.');
    }
    const exists = async (c: string) => !!(await ctx.db.query('transactions').withIndex('by_number', q => q.eq('number', c)).first());
    const number = await nextCode(ctx, 'sales_delivery', PREFIX, exists);
    const id = await ctx.db.insert('transactions', {
      number, type: 'sales_delivery', date: a.date, status: 'draft', contactId: a.contactId,
      warehouseId: a.warehouseId, ...p.totals, memo: p.memo, createdBy: user._id, createdAt: Date.now(),
      reference: p.reference, sourceId: a.sourceId,
    });
    for (const l of p.rows) await ctx.db.insert('transactionLines', { transactionId: id, ...l });
    await audit(ctx, user._id, 'create', 'sales_delivery', id, undefined, { number, total: p.totals.totalMinor, addressId: a.shippingAddressId });
    return { id, number };
  },
});

export const update = mutation({
  args: { id: v.id('transactions'), ...bodyArgs },
  handler: async (ctx, { id, ...a }) => {
    const doc = await loadDoc(ctx, id);
    const { user } = await requirePermission(ctx, R, 'update');
    if (doc.status !== 'draft') throw new ConvexError('Hanya pengiriman berstatus Draf yang dapat diubah.');
    const p = await prepare(ctx, a);
    const old = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    for (const l of old) await ctx.db.delete(l._id);
    for (const l of p.rows) await ctx.db.insert('transactionLines', { transactionId: id, ...l });
    await ctx.db.patch(id, {
      date: a.date, contactId: a.contactId, warehouseId: a.warehouseId, sourceId: a.sourceId,
      ...p.totals, memo: p.memo, reference: p.reference,
    });
    await audit(ctx, user._id, 'update', 'sales_delivery', id, { total: doc.totalMinor }, { total: p.totals.totalMinor });
  },
});

export const remove = mutation({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    const doc = await loadDoc(ctx, id);
    const { user } = await requirePermission(ctx, R, 'delete');
    if (doc.status !== 'draft') throw new ConvexError('Hanya pengiriman berstatus Draf yang dapat dihapus.');
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    for (const l of lines) await ctx.db.delete(l._id);
    await ctx.db.delete(id);
    await audit(ctx, user._id, 'delete', 'sales_delivery', id, { number: doc.number });
  },
});

/** Posting: stok keluar pada biaya rata-rata + jurnal Dr HPP / Cr Persediaan. */
export const post = mutation({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    const doc = await loadDoc(ctx, id);
    const { user } = await requirePermission(ctx, R, 'update');
    if (doc.status !== 'draft') throw new ConvexError('Pengiriman sudah diposting atau dibatalkan.');
    if (!doc.warehouseId) throw new ConvexError('Pilih gudang pengirim.');
    await assertPeriodOpen(ctx, doc.date);
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    const cogs: CogsEntry[] = [];
    for (const l of lines) {
      const item = l.itemId ? await ctx.db.get(l.itemId) : null;
      if (!item || !item.trackInventory) continue;
      const value = await issueStock(ctx, {
        date: doc.date, itemId: item._id, warehouseId: doc.warehouseId, sourceType: 'sales_delivery', sourceId: id,
        label: item.name, quantityMilli: l.quantityMilli,
      });
      const cogsAcc = await resolveAccount(ctx, item.expenseAccountId, COGS_CODE, 'Harga Pokok Penjualan');
      const invAcc = await resolveAccount(ctx, item.inventoryAccountId, INVENTORY_CODE, 'Persediaan');
      cogs.push({ cogsAccountId: cogsAcc._id, inventoryAccountId: invAcc._id, valueMinor: value });
    }
    const jl = buildCogsJournal(cogs, `Pengiriman ${doc.number}`);
    if (jl.length === 0) throw new ConvexError('Tidak ada barang persediaan pada pengiriman ini; HPP tidak dapat dijurnal.');
    await writeJournal(ctx, user._id, `JV-${doc.number}`, doc.date, `Pengiriman Pesanan ${doc.number}`, id, jl, 'sales_delivery');
    await ctx.db.patch(id, { status: 'posted', postedAt: Date.now() });
    await audit(ctx, user._id, 'post', 'sales_delivery', id, undefined, { number: doc.number });
  },
});

export const voidDelivery = mutation({
  args: { id: v.id('transactions'), reason: v.string() },
  handler: async (ctx, { id, reason }) => {
    const doc = await loadDoc(ctx, id);
    const { user } = await requirePermission(ctx, R, 'update');
    if (doc.status !== 'posted') throw new ConvexError('Hanya pengiriman berstatus Diposting yang dapat dibatalkan.');
    const why = reason.trim();
    if (!why) throw new ConvexError('Alasan pembatalan wajib diisi.');
    const invoice = await ctx.db.query('transactions').withIndex('by_source', q => q.eq('sourceId', id)).first();
    if (invoice && invoice.status !== 'void') throw new ConvexError(`Pengiriman ini sudah difakturkan (${invoice.number}). Batalkan fakturnya lebih dulu.`);
    await assertPeriodOpen(ctx, doc.date);
    const orig = (await ctx.db.query('journalEntries').withIndex('by_source', q => q.eq('sourceType', 'sales_delivery').eq('sourceId', id)).collect())[0];
    if (!orig) throw new ConvexError('Jurnal pengiriman tidak ditemukan.');
    const ol = await ctx.db.query('journalLines').withIndex('by_entry', q => q.eq('journalEntryId', orig._id)).collect();
    const rev = reverseJournal(ol.map(l => ({ accountId: l.accountId as string, debitMinor: l.debitMinor, creditMinor: l.creditMinor, memo: `Pembatalan ${doc.number}` })));
    await writeJournal(ctx, user._id, `RV-${doc.number}`, doc.date, `Pembatalan Pengiriman ${doc.number}: ${why}`, id, rev, 'sales_delivery_void');
    await reverseStockFor(ctx, 'sales_delivery', id, 'sales_delivery_void', doc.date);
    await ctx.db.patch(id, { status: 'void' });
    await audit(ctx, user._id, 'void', 'sales_delivery', id, { status: 'posted' }, { status: 'void', reason: why });
  },
});

/** Pengiriman → draf Faktur Penjualan. Faktur ini tidak mengurangi stok lagi saat diposting. */
export const convert = mutation({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    const src = await loadDoc(ctx, id);
    const { user } = await requirePermission(ctx, R, 'view');
    await requirePermission(ctx, 'penjualan.faktur', 'create');
    if (src.status !== 'posted') throw new ConvexError('Pengiriman harus diposting sebelum difakturkan.');
    const existing = await ctx.db.query('transactions').withIndex('by_source', q => q.eq('sourceId', id)).first();
    if (existing) throw new ConvexError(`Pengiriman ini sudah difakturkan (${existing.number}).`);
    if (!src.contactId) throw new ConvexError('Pengiriman tidak memiliki pelanggan.');
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    const today = new Date().toISOString().slice(0, 10);
    const res = await insertSalesDoc(ctx, 'invoice', user._id, {
      contactId: src.contactId, warehouseId: src.warehouseId, date: today, memo: src.memo, reference: src.number,
      lines: lines.map(l => ({ itemId: l.itemId, description: l.description, quantityMilli: l.quantityMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: l.discountMinor })),
    }, { sourceId: id });
    await audit(ctx, user._id, 'convert', 'sales_delivery', id, undefined, { to: res.number });
    return res;
  },
});
