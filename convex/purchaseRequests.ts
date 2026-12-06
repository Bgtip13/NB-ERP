import { query, mutation } from './_generated/server';
import { MutationCtx, QueryCtx } from './_generated/server';
import { Doc, Id } from './_generated/dataModel';
import { v, ConvexError } from 'convex/values';
import { requirePermission, isValidISODate } from './lib';
import { audit, nextCode } from './codes';
import { cleanOptional } from './masterValidation';
import { computeLine, computeTotals, SalesMathError } from './salesMath';
import { insertDoc as insertPurchaseDoc } from './purchases';

// v1.10 — Permintaan Pembelian (PR).
// Dokumen internal tanpa jurnal: Draf → Diajukan → Disetujui → (Konversi) Pesanan Pembelian.
// Harga hanya perkiraan; angka sebenarnya ditentukan pada Pesanan/Faktur Pembelian.
const R = 'pembelian.permintaan';
const PREFIX = 'PR-';

const lineV = v.object({
  itemId: v.optional(v.id('items')), description: v.string(),
  quantityMilli: v.number(), unitPriceMinor: v.number(), discountMinor: v.number(),
});
const bodyArgs = {
  contactId: v.optional(v.id('contacts')), warehouseId: v.optional(v.id('warehouses')),
  date: v.string(), dueDate: v.optional(v.string()), memo: v.optional(v.string()),
  reference: v.string(), lines: v.array(lineV),
};

const wrap = <T,>(fn: () => T): T => {
  try { return fn(); } catch (e) { if (e instanceof SalesMathError) throw new ConvexError(e.message); throw e; }
};

export const STATUS_LABEL: Record<string, string> = {
  draft: 'Draf', submitted: 'Diajukan', approved: 'Disetujui', converted: 'Sudah dipesan', cancelled: 'Dibatalkan',
};
const TRANSITIONS: Record<string, string[]> = { draft: ['submitted', 'cancelled'], submitted: ['approved', 'cancelled', 'draft'], approved: ['cancelled'] };

async function loadDoc(ctx: QueryCtx | MutationCtx, id: Id<'transactions'>) {
  const doc = await ctx.db.get(id);
  if (!doc || doc.type !== 'purchase_request') throw new ConvexError('Permintaan pembelian tidak ditemukan.');
  return doc as Doc<'transactions'>;
}

async function prepare(ctx: MutationCtx, a: any) {
  if (!isValidISODate(a.date)) throw new ConvexError('Tanggal tidak valid.');
  if (a.dueDate && !isValidISODate(a.dueDate)) throw new ConvexError('Tanggal dibutuhkan tidak valid.');
  if (a.dueDate && a.dueDate < a.date) throw new ConvexError('Tanggal dibutuhkan tidak boleh sebelum tanggal dokumen.');
  const reference = (a.reference ?? '').trim();
  if (!reference) throw new ConvexError('Keterangan kebutuhan wajib diisi (mis. "Kebutuhan stok Desember").');
  if (a.contactId) {
    const c = await ctx.db.get(a.contactId as Id<'contacts'>) as Doc<'contacts'> | null;
    if (!c || c.type !== 'supplier' || !c.isActive) throw new ConvexError('Pemasok tidak valid atau nonaktif.');
  }
  if (a.warehouseId) { const w = await ctx.db.get(a.warehouseId as Id<'warehouses'>) as Doc<'warehouses'> | null; if (!w || !w.isActive) throw new ConvexError('Gudang tidak valid atau nonaktif.'); }
  if (a.lines.length < 1) throw new ConvexError('Minimal satu baris permintaan.');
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
  return { rows, totals, memo: cleanOptional(a.memo, 500), reference: reference.slice(0, 120) };
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, R, 'view');
    const rows = await ctx.db.query('transactions').withIndex('by_type_date', q => q.eq('type', 'purchase_request')).order('desc').take(500);
    const contacts = new Map((await ctx.db.query('contacts').collect()).map(c => [c._id, c.name]));
    return rows.map(r => ({ ...r, contactName: r.contactId ? contacts.get(r.contactId) ?? '-' : '—' }));
  },
});

export const get = query({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    await requirePermission(ctx, R, 'view');
    const doc = await loadDoc(ctx, id);
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    const contact = doc.contactId ? await ctx.db.get(doc.contactId) : null;
    return { ...doc, contactName: contact?.name ?? '—', lines };
  },
});

export const formOptions = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, R, 'view');
    const suppliers = (await ctx.db.query('contacts').withIndex('by_type_name', q => q.eq('type', 'supplier')).collect())
      .filter(c => c.isActive).map(c => ({ id: c._id, code: c.code, name: c.name }));
    const items = (await ctx.db.query('items').withIndex('by_name').collect()).filter(i => i.isActive)
      .map(i => ({ id: i._id, sku: i.sku, name: i.name, unit: i.unit, itemType: i.itemType, priceMinor: i.purchasePriceMinor }));
    const warehouses = (await ctx.db.query('warehouses').withIndex('by_code').collect()).filter(w => w.isActive).map(w => ({ id: w._id, code: w.code, name: w.name }));
    return { contacts: suppliers, items, warehouses };
  },
});

export const create = mutation({
  args: bodyArgs,
  handler: async (ctx, a) => {
    const { user } = await requirePermission(ctx, R, 'create');
    const p = await prepare(ctx, a);
    const exists = async (c: string) => !!(await ctx.db.query('transactions').withIndex('by_number', q => q.eq('number', c)).first());
    const number = await nextCode(ctx, 'purchase_request', PREFIX, exists);
    const id = await ctx.db.insert('transactions', {
      number, type: 'purchase_request', date: a.date, status: 'draft', contactId: a.contactId, warehouseId: a.warehouseId,
      ...p.totals, memo: p.memo, createdBy: user._id, createdAt: Date.now(), dueDate: a.dueDate, reference: p.reference,
    });
    for (const l of p.rows) await ctx.db.insert('transactionLines', { transactionId: id, ...l });
    await audit(ctx, user._id, 'create', 'purchase_request', id, undefined, { number, total: p.totals.totalMinor });
    return { id, number };
  },
});

export const update = mutation({
  args: { id: v.id('transactions'), ...bodyArgs },
  handler: async (ctx, { id, ...a }) => {
    await requirePermission(ctx, R, 'update');
    const doc = await loadDoc(ctx, id);
    if (doc.status !== 'draft') throw new ConvexError('Hanya permintaan berstatus Draf yang dapat diubah.');
    const { user } = await requirePermission(ctx, R, 'update');
    const p = await prepare(ctx, a);
    const old = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    for (const l of old) await ctx.db.delete(l._id);
    for (const l of p.rows) await ctx.db.insert('transactionLines', { transactionId: id, ...l });
    await ctx.db.patch(id, {
      date: a.date, contactId: a.contactId, warehouseId: a.warehouseId, dueDate: a.dueDate,
      ...p.totals, memo: p.memo, reference: p.reference,
    });
    await audit(ctx, user._id, 'update', 'purchase_request', id, { total: doc.totalMinor }, { total: p.totals.totalMinor });
  },
});

export const remove = mutation({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    const { user } = await requirePermission(ctx, R, 'delete');
    const doc = await loadDoc(ctx, id);
    if (doc.status !== 'draft') throw new ConvexError('Hanya permintaan berstatus Draf yang dapat dihapus. Dokumen lain dibatalkan.');
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    for (const l of lines) await ctx.db.delete(l._id);
    await ctx.db.delete(id);
    await audit(ctx, user._id, 'delete', 'purchase_request', id, { number: doc.number });
  },
});

export const setStatus = mutation({
  args: { id: v.id('transactions'), to: v.string() },
  handler: async (ctx, { id, to }) => {
    const { user } = await requirePermission(ctx, R, 'update');
    const doc = await loadDoc(ctx, id);
    if (!(TRANSITIONS[doc.status] ?? []).includes(to)) throw new ConvexError(`Status ${STATUS_LABEL[doc.status] ?? doc.status} tidak dapat diubah menjadi ${STATUS_LABEL[to] ?? to}.`);
    await ctx.db.patch(id, { status: to });
    await audit(ctx, user._id, 'status', 'purchase_request', id, { status: doc.status }, { status: to });
  },
});

/** Permintaan disetujui → draf Pesanan Pembelian berisi salinan baris. */
export const convert = mutation({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    const src = await loadDoc(ctx, id);
    const { user } = await requirePermission(ctx, R, 'update');
    await requirePermission(ctx, 'pembelian.pesanan', 'create');
    if (src.status !== 'approved') throw new ConvexError('Permintaan harus berstatus Disetujui sebelum dipesan.');
    if (await ctx.db.query('transactions').withIndex('by_source', q => q.eq('sourceId', id)).first()) throw new ConvexError('Permintaan ini sudah pernah dikonversi.');
    if (!src.contactId) throw new ConvexError('Pilih pemasok pada permintaan sebelum dikonversi menjadi pesanan.');
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    const today = new Date().toISOString().slice(0, 10);
    const res = await insertPurchaseDoc(ctx, 'purchase_order', user._id, {
      contactId: src.contactId, warehouseId: src.warehouseId, date: today, memo: src.memo, reference: src.number,
      lines: lines.map(l => ({ itemId: l.itemId, description: l.description, quantityMilli: l.quantityMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: l.discountMinor })),
    }, { sourceId: id });
    await ctx.db.patch(id, { status: 'converted' });
    await audit(ctx, user._id, 'convert', 'purchase_request', id, undefined, { to: res.number });
    return res;
  },
});
