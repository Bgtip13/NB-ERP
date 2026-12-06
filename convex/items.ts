import { query, mutation } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission } from './lib';
import { audit, nextCode } from './codes';
import {
  normalizeCode, isValidCode, isSafeMinor, isSafeQuantityMilli, cleanOptional, ITEM_TYPES, tracksInventory, ItemType,
} from './masterValidation';

const R = 'persediaan.barang_jasa';
const itemTypeV = v.union(v.literal('inventory'), v.literal('non_inventory'), v.literal('service'));

const fields = {
  name: v.string(), itemType: itemTypeV, unit: v.string(),
  salesPriceMinor: v.number(), purchasePriceMinor: v.number(),
  incomeAccountId: v.optional(v.id('accounts')), expenseAccountId: v.optional(v.id('accounts')), inventoryAccountId: v.optional(v.id('accounts')),
  categoryId: v.optional(v.id('lookups')), barcode: v.optional(v.string()), description: v.optional(v.string()),
  minStockMilli: v.optional(v.number()),
};

async function clean(ctx: any, a: any) {
  const name = String(a.name ?? '').trim();
  if (!name) throw new ConvexError('Nama barang wajib diisi.');
  if (name.length > 150) throw new ConvexError('Nama maksimal 150 karakter.');
  if (!(ITEM_TYPES as readonly string[]).includes(a.itemType)) throw new ConvexError('Jenis barang tidak valid.');
  if (!isSafeMinor(a.salesPriceMinor)) throw new ConvexError('Harga jual harus bilangan bulat rupiah ≥ 0.');
  if (!isSafeMinor(a.purchasePriceMinor)) throw new ConvexError('Harga beli harus bilangan bulat rupiah ≥ 0.');
  if (a.minStockMilli !== undefined && !isSafeQuantityMilli(a.minStockMilli)) throw new ConvexError('Stok minimum tidak valid.');

  const unit = await ctx.db.query('lookups').withIndex('by_kind_name', (q: any) => q.eq('kind', 'unit').eq('name', a.unit)).first();
  if (!unit || !unit.isActive) throw new ConvexError('Satuan tidak valid. Tambahkan dulu di Satuan Barang.');

  if (a.categoryId) {
    const cat = await ctx.db.get(a.categoryId);
    if (!cat || cat.kind !== 'item_category' || !cat.isActive) throw new ConvexError('Kategori barang tidak valid.');
  }
  const checkAcc = async (id: any, types: string[], label: string) => {
    if (!id) return;
    const acc = await ctx.db.get(id);
    if (!acc || !acc.isActive || !types.includes(acc.type)) throw new ConvexError(`Akun ${label} tidak valid.`);
  };
  await checkAcc(a.incomeAccountId, ['income'], 'pendapatan');
  await checkAcc(a.expenseAccountId, ['expense'], 'beban/HPP');
  await checkAcc(a.inventoryAccountId, ['asset'], 'persediaan');

  const type = a.itemType as ItemType;
  const barcode = cleanOptional(a.barcode, 64);
  if (barcode) {
    const dup = (await ctx.db.query('items').collect()).find((i: any) => i.barcode === barcode);
    if (dup && dup._id !== a._self) throw new ConvexError('Barcode sudah dipakai barang lain.');
  }
  return {
    name, itemType: type, unit: a.unit, salesPriceMinor: a.salesPriceMinor, purchasePriceMinor: a.purchasePriceMinor,
    incomeAccountId: a.incomeAccountId, expenseAccountId: a.expenseAccountId,
    // Akun persediaan hanya bermakna untuk barang persediaan.
    inventoryAccountId: tracksInventory(type) ? a.inventoryAccountId : undefined,
    categoryId: a.categoryId, barcode, description: cleanOptional(a.description, 1000),
    minStockMilli: tracksInventory(type) ? a.minStockMilli : undefined,
    trackInventory: tracksInventory(type),
  };
}

export const list = query({
  args: { activeOnly: v.optional(v.boolean()) },
  handler: async (ctx, { activeOnly }) => {
    await requirePermission(ctx, R, 'view');
    const rows = await ctx.db.query('items').withIndex('by_name').collect();
    const cats = new Map((await ctx.db.query('lookups').collect()).map(l => [l._id, l.name]));
    return rows.filter(r => !activeOnly || r.isActive)
      .map(r => ({ ...r, categoryName: r.categoryId ? cats.get(r.categoryId) ?? null : null }));
  },
});

export const create = mutation({
  args: { sku: v.optional(v.string()), ...fields },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, R, 'create');
    const data = await clean(ctx, args);
    const taken = async (c: string) => !!(await ctx.db.query('items').withIndex('by_sku', q => q.eq('sku', c)).first());
    let sku: string;
    if (args.sku && args.sku.trim()) {
      sku = normalizeCode(args.sku);
      if (!isValidCode(sku)) throw new ConvexError('Kode barang hanya boleh huruf, angka, titik, garis, atau garis miring (maks. 30 karakter).');
      if (await taken(sku)) throw new ConvexError('Kode barang sudah digunakan.');
    } else sku = await nextCode(ctx, 'item', 'BRG-', taken);
    const id = await ctx.db.insert('items', { sku, ...data, isActive: true });
    await audit(ctx, user._id, 'create', 'item', id, undefined, { sku, name: data.name });
    return id;
  },
});

export const update = mutation({
  args: { id: v.id('items'), ...fields },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, R, 'update');
    const row = await ctx.db.get(args.id);
    if (!row) throw new ConvexError('Barang tidak ditemukan.');
    const data = await clean(ctx, { ...args, _self: args.id });
    // Jenis & satuan dikunci jika barang sudah punya pergerakan stok atau dipakai di dokumen.
    const moved = await ctx.db.query('inventoryMovements').withIndex('by_item_warehouse', q => q.eq('itemId', args.id)).first();
    const used = await ctx.db.query('transactionLines').withIndex('by_item', q => q.eq('itemId', args.id)).first();
    if ((moved || used) && (data.itemType !== row.itemType || data.unit !== row.unit))
      throw new ConvexError('Jenis dan satuan tidak dapat diubah karena barang sudah dipakai dalam transaksi atau stok.');
    await ctx.db.replace(args.id, { sku: row.sku, ...data, isActive: row.isActive });
    await audit(ctx, user._id, 'update', 'item', args.id,
      { name: row.name, salesPriceMinor: row.salesPriceMinor, purchasePriceMinor: row.purchasePriceMinor },
      { name: data.name, salesPriceMinor: data.salesPriceMinor, purchasePriceMinor: data.purchasePriceMinor });
  },
});

export const setActive = mutation({
  args: { id: v.id('items'), isActive: v.boolean() },
  handler: async (ctx, { id, isActive }) => {
    const { user } = await requirePermission(ctx, R, 'update');
    if (!(await ctx.db.get(id))) throw new ConvexError('Barang tidak ditemukan.');
    await ctx.db.patch(id, { isActive });
    await audit(ctx, user._id, isActive ? 'activate' : 'deactivate', 'item', id);
  },
});

export const remove = mutation({
  args: { id: v.id('items') },
  handler: async (ctx, { id }) => {
    const { user } = await requirePermission(ctx, R, 'delete');
    const row = await ctx.db.get(id);
    if (!row) throw new ConvexError('Barang tidak ditemukan.');
    const moved = await ctx.db.query('inventoryMovements').withIndex('by_item_warehouse', q => q.eq('itemId', id)).first();
    const used = await ctx.db.query('transactionLines').withIndex('by_item', q => q.eq('itemId', id)).first();
    if (moved || used) throw new ConvexError('Barang sudah dipakai dalam transaksi atau stok dan tidak dapat dihapus. Nonaktifkan saja.');
    await ctx.db.delete(id);
    await audit(ctx, user._id, 'delete', 'item', id, { sku: row.sku, name: row.name });
  },
});
