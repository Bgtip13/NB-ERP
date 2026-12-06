import { query, mutation } from './_generated/server';
import { MutationCtx, QueryCtx } from './_generated/server';
import { Doc, Id } from './_generated/dataModel';
import { v, ConvexError } from 'convex/values';
import { requirePermission, isValidISODate } from './lib';
import { audit, nextCode } from './codes';
import { cleanOptional } from './masterValidation';
import {
  computeLine, computeTotals, buildInvoiceJournal, reverseJournal, canTransition, addDays, SalesMathError, DocType,
} from './salesMath';
import { buildCogsJournal, CogsEntry } from './purchaseMath';
import { accountByCode, assertPeriodOpen, resolveAccount, writeJournal } from './ledger';
import { issueStock, reverseStockFor } from './stock';

const CFG = {
  quotation: { resource: 'penjualan.penawaran', prefix: 'PNW-', label: 'Penawaran' },
  order: { resource: 'penjualan.pesanan', prefix: 'PSN-', label: 'Pesanan' },
  invoice: { resource: 'penjualan.faktur', prefix: 'FKT-', label: 'Faktur' },
} as const;
const typeV = v.union(v.literal('quotation'), v.literal('order'), v.literal('invoice'));
const lineV = v.object({
  itemId: v.optional(v.id('items')), description: v.string(),
  quantityMilli: v.number(), unitPriceMinor: v.number(), discountMinor: v.number(),
  taxCodeId: v.optional(v.id('taxCodes')),
});
const bodyArgs = {
  contactId: v.id('contacts'), warehouseId: v.optional(v.id('warehouses')), date: v.string(), dueDate: v.optional(v.string()),
  memo: v.optional(v.string()), reference: v.optional(v.string()), lines: v.array(lineV),
};

// Akun bawaan (kode dari daftar akun standar). Jika tidak ada, posting ditolak dengan pesan jelas.
const AR_CODE = '1200', TAX_OUT_CODE = '2200', SALES_FALLBACK_CODE = '4100', INVENTORY_CODE = '1300', COGS_CODE = '5100';

const wrap = <T,>(fn: () => T): T => {
  try { return fn(); } catch (e) { if (e instanceof SalesMathError) throw new ConvexError(e.message); throw e; }
};
const isDocType = (t: string): t is DocType => t === 'quotation' || t === 'order' || t === 'invoice';

async function loadDoc(ctx: QueryCtx | MutationCtx, id: Id<'transactions'>) {
  const doc = await ctx.db.get(id);
  if (!doc || !isDocType(doc.type)) throw new ConvexError('Dokumen tidak ditemukan.');
  return doc as Doc<'transactions'> & { type: DocType };
}

/** Validasi isi dokumen dan hitung ulang semua angka di server (angka dari klien tidak dipercaya). */
async function prepare(ctx: MutationCtx, a: { contactId: Id<'contacts'>; warehouseId?: Id<'warehouses'>; date: string; dueDate?: string; memo?: string; reference?: string; lines: any[] }) {
  if (!isValidISODate(a.date)) throw new ConvexError('Tanggal tidak valid.');
  if (a.dueDate && !isValidISODate(a.dueDate)) throw new ConvexError('Tanggal jatuh tempo/berlaku tidak valid.');
  if (a.dueDate && a.dueDate < a.date) throw new ConvexError('Tanggal jatuh tempo tidak boleh sebelum tanggal dokumen.');
  const contact = await ctx.db.get(a.contactId);
  if (!contact || contact.type !== 'customer' || !contact.isActive) throw new ConvexError('Pelanggan tidak valid atau nonaktif.');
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
      if (!tc || !tc.isActive || tc.taxType !== 'ppn_keluaran') throw new ConvexError(`Baris ${n}: kode pajak harus PPN Keluaran yang aktif.`);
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

export async function insertDoc(ctx: MutationCtx, type: DocType, userId: Id<'users'>, a: any, extra: { sourceId?: Id<'transactions'> } = {}) {
  const p = await prepare(ctx, a);
  let dueDate: string | undefined = a.dueDate;
  if (!dueDate && type === 'invoice') dueDate = addDays(a.date, p.contact.paymentTermDays);
  const exists = async (c: string) => !!(await ctx.db.query('transactions').withIndex('by_number', q => q.eq('number', c)).first());
  const number = await nextCode(ctx, `sales_${type}`, CFG[type].prefix, exists);
  // Gudang default dari Preferensi dipakai bila dokumen tidak menentukan gudang.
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
  await audit(ctx, userId, 'create', `sales_${type}`, id, undefined, { number, total: p.totals.totalMinor });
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

/** Pilihan untuk form (pelanggan, barang, pajak) — cukup izin Lihat pada dokumennya, tanpa harus berhak membuka master. */
export const formOptions = query({
  args: { type: typeV },
  handler: async (ctx, { type }) => {
    await requirePermission(ctx, CFG[type].resource, 'view');
    const customers = (await ctx.db.query('contacts').withIndex('by_type_name', q => q.eq('type', 'customer')).collect())
      .filter(c => c.isActive).map(c => ({ id: c._id, code: c.code, name: c.name, paymentTermDays: c.paymentTermDays }));
    const items = (await ctx.db.query('items').withIndex('by_name').collect()).filter(i => i.isActive)
      .map(i => ({ id: i._id, sku: i.sku, name: i.name, unit: i.unit, itemType: i.itemType, trackInventory: i.trackInventory, salesPriceMinor: i.salesPriceMinor }));
    const warehouses = (await ctx.db.query('warehouses').withIndex('by_code').collect()).filter(w => w.isActive).map(w => ({ id: w._id, code: w.code, name: w.name }));
    const taxCodes = (await ctx.db.query('taxCodes').withIndex('by_code').collect())
      .filter(t => t.isActive && t.taxType === 'ppn_keluaran').map(t => ({ id: t._id, code: t.code, name: t.name, rateBasisPoints: t.rateBasisPoints }));
    const pref = await ctx.db.query('preferences').first();
    const defaults = {
      warehouseId: warehouses.find(w => w.id === pref?.defaultWarehouseId)?.id ?? null,
      taxCodeId: taxCodes.find(t => t.id === pref?.defaultSalesTaxCodeId)?.id ?? null,
    };
    return { customers, items, taxCodes, warehouses, defaults };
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
    const dueDate = a.dueDate ?? (doc.type === 'invoice' ? addDays(a.date, p.contact.paymentTermDays) : undefined);
    await ctx.db.patch(id, { date: a.date, contactId: a.contactId, warehouseId: a.warehouseId, ...p.totals, memo: p.memo, reference: p.reference, dueDate });
    await audit(ctx, user._id, 'update', `sales_${doc.type}`, id, { total: doc.totalMinor }, { total: p.totals.totalMinor });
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
    await audit(ctx, user._id, 'delete', `sales_${doc.type}`, id, { number: doc.number });
  },
});

/** Perpindahan status manual untuk penawaran & pesanan. */
export const setStatus = mutation({
  args: { id: v.id('transactions'), to: v.string() },
  handler: async (ctx, { id, to }) => {
    const doc = await loadDoc(ctx, id);
    if (doc.type === 'invoice') throw new ConvexError('Status faktur diubah lewat Posting atau Batalkan.');
    const { user } = await requirePermission(ctx, CFG[doc.type].resource, 'update');
    if (!canTransition(doc.type, doc.status, to)) throw new ConvexError(`Status ${doc.status} tidak dapat diubah menjadi ${to}.`);
    await ctx.db.patch(id, { status: to });
    await audit(ctx, user._id, 'status', `sales_${doc.type}`, id, { status: doc.status }, { status: to });
  },
});

/** Penawaran → Pesanan, Pesanan → Faktur. Salinan berupa draf; dokumen asal ditandai agar tidak dikonversi dua kali. */
export const convert = mutation({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    const src = await loadDoc(ctx, id);
    if (src.type === 'invoice') throw new ConvexError('Faktur tidak dapat dikonversi.');
    const target: DocType = src.type === 'quotation' ? 'order' : 'invoice';
    const { user } = await requirePermission(ctx, CFG[src.type].resource, 'update');
    await requirePermission(ctx, CFG[target].resource, 'create');
    const okStatus = src.type === 'quotation' ? ['sent', 'accepted'] : ['confirmed'];
    if (!okStatus.includes(src.status)) throw new ConvexError(src.type === 'quotation' ? 'Penawaran harus berstatus Terkirim atau Disetujui.' : 'Pesanan harus berstatus Dikonfirmasi.');
    if (await ctx.db.query('transactions').withIndex('by_source', q => q.eq('sourceId', id)).first()) throw new ConvexError('Dokumen ini sudah pernah dikonversi.');
    if (!src.contactId) throw new ConvexError('Dokumen tidak memiliki pelanggan.');
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    const today = new Date().toISOString().slice(0, 10);
    const res = await insertDoc(ctx, target, user._id, {
      contactId: src.contactId, warehouseId: src.warehouseId, date: today, memo: src.memo, reference: src.number,
      lines: lines.map(l => ({ itemId: l.itemId, description: l.description, quantityMilli: l.quantityMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: l.discountMinor, taxCodeId: l.taxCodeId })),
    }, { sourceId: id });
    await ctx.db.patch(id, { status: src.type === 'quotation' ? 'converted' : 'invoiced' });
    await audit(ctx, user._id, 'convert', `sales_${src.type}`, id, undefined, { to: res.number });
    return res;
  },
});

export const post = mutation({
  args: { id: v.id('transactions') },
  handler: async (ctx, { id }) => {
    const doc = await loadDoc(ctx, id);
    if (doc.type !== 'invoice') throw new ConvexError('Hanya faktur yang dapat diposting.');
    const { user } = await requirePermission(ctx, CFG.invoice.resource, 'update');
    if (doc.status !== 'draft') throw new ConvexError('Faktur sudah diposting atau dibatalkan.');
    if (doc.totalMinor <= 0) throw new ConvexError('Total faktur harus lebih dari 0 untuk diposting.');
    await assertPeriodOpen(ctx, doc.date);
    const lines = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', id)).collect();
    const ar = await accountByCode(ctx, AR_CODE, 'Piutang Usaha');
    const needTax = lines.some(l => (l.taxMinor ?? 0) > 0);
    const taxAcc = needTax ? await accountByCode(ctx, TAX_OUT_CODE, 'Utang Pajak') : null;
    const fallback = await ctx.db.query('accounts').withIndex('by_code', q => q.eq('code', SALES_FALLBACK_CODE)).first();
    const revenue = new Map<string, number>();
    for (const l of lines) {
      const item = l.itemId ? await ctx.db.get(l.itemId) : null;
      let accId = item?.incomeAccountId;
      if (accId) { const a = await ctx.db.get(accId); if (!a || !a.isActive) accId = undefined; }
      const acc = accId ?? (fallback?.isActive ? fallback._id : undefined);
      if (!acc) throw new ConvexError(`Akun pendapatan untuk "${l.description}" tidak ada. Isi Akun Pendapatan pada barang atau aktifkan akun ${SALES_FALLBACK_CODE}.`);
      revenue.set(acc, (revenue.get(acc) ?? 0) + l.lineTotalMinor);
    }
    const jl = wrap(() => buildInvoiceJournal({
      totalMinor: doc.totalMinor, taxMinor: doc.taxMinor, revenueByAccount: revenue,
      receivableAccountId: ar._id, taxAccountId: taxAcc?._id ?? ar._id, memo: `Faktur Penjualan ${doc.number}`,
    }));
    // Barang persediaan: kurangi stok pada biaya rata-rata dan jurnal HPP (Dr HPP, Cr Persediaan).
    // Faktur yang berasal dari Pengiriman Pesanan: stok sudah keluar saat pengiriman (Dr HPP sudah dijurnal).
    const sourceDoc = doc.sourceId ? await ctx.db.get(doc.sourceId) : null;
    const stockAlreadyIssued = sourceDoc?.type === 'sales_delivery';
    const cogs: CogsEntry[] = [];
    for (const l of stockAlreadyIssued ? [] : lines) {
      const item = l.itemId ? await ctx.db.get(l.itemId) : null;
      if (!item || !item.trackInventory) continue;
      if (!doc.warehouseId) throw new ConvexError('Pilih gudang pada faktur untuk barang persediaan sebelum posting.');
      const wh = await ctx.db.get(doc.warehouseId);
      if (!wh || !wh.isActive) throw new ConvexError('Gudang pada faktur tidak valid atau nonaktif.');
      const value = await issueStock(ctx, { date: doc.date, itemId: item._id, warehouseId: doc.warehouseId, sourceType: 'sales_invoice', sourceId: id, label: item.name, quantityMilli: l.quantityMilli });
      const cogsAcc = await resolveAccount(ctx, item.expenseAccountId, COGS_CODE, 'Harga Pokok Penjualan');
      const invAcc = await resolveAccount(ctx, item.inventoryAccountId, INVENTORY_CODE, 'Persediaan');
      cogs.push({ cogsAccountId: cogsAcc._id, inventoryAccountId: invAcc._id, valueMinor: value });
    }
    const allLines = [...jl, ...buildCogsJournal(cogs, `HPP ${doc.number}`)];
    await writeJournal(ctx, user._id, `JV-${doc.number}`, doc.date, `Faktur Penjualan ${doc.number}`, id, allLines, 'sales_invoice');
    await ctx.db.patch(id, { status: 'posted', postedAt: Date.now(), paidMinor: 0 });
    await audit(ctx, user._id, 'post', 'sales_invoice', id, undefined, { number: doc.number, total: doc.totalMinor });
  },
});

export const voidInvoice = mutation({
  args: { id: v.id('transactions'), reason: v.string() },
  handler: async (ctx, { id, reason }) => {
    const doc = await loadDoc(ctx, id);
    if (doc.type !== 'invoice') throw new ConvexError('Hanya faktur yang dapat dibatalkan dengan jurnal pembalik.');
    const { user } = await requirePermission(ctx, CFG.invoice.resource, 'update');
    if (doc.status !== 'posted') throw new ConvexError('Hanya faktur berstatus Diposting yang dapat dibatalkan.');
    if ((doc.paidMinor ?? 0) > 0) throw new ConvexError('Faktur sudah memiliki penerimaan pembayaran dan tidak dapat dibatalkan.');
    const why = reason.trim();
    if (!why) throw new ConvexError('Alasan pembatalan wajib diisi.');
    await assertPeriodOpen(ctx, doc.date);
    const orig = (await ctx.db.query('journalEntries').withIndex('by_source', q => q.eq('sourceType', 'sales_invoice').eq('sourceId', id)).collect())[0];
    if (!orig) throw new ConvexError('Jurnal faktur tidak ditemukan.');
    const ol = await ctx.db.query('journalLines').withIndex('by_entry', q => q.eq('journalEntryId', orig._id)).collect();
    const rev = reverseJournal(ol.map(l => ({ accountId: l.accountId as string, debitMinor: l.debitMinor, creditMinor: l.creditMinor, memo: `Pembatalan ${doc.number}` })));
    await writeJournal(ctx, user._id, `RV-${doc.number}`, doc.date, `Pembatalan Faktur ${doc.number}: ${why}`, id, rev, 'sales_invoice_void');
    await reverseStockFor(ctx, 'sales_invoice', id, 'sales_invoice_void', doc.date);   // stok kembali pada nilai semula
    await ctx.db.patch(id, { status: 'void' });
    await audit(ctx, user._id, 'void', 'sales_invoice', id, { status: 'posted' }, { status: 'void', reason: why });
  },
});
