import { query, mutation } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission } from './lib';
import { audit, nextCode } from './codes';
import { normalizeCode, isValidCode, cleanOptional } from './masterValidation';

const R = 'persediaan.gudang';

export const list = query({
  args: { activeOnly: v.optional(v.boolean()) },
  handler: async (ctx, { activeOnly }) => {
    // Pemilih gudang juga dipakai form barang/transaksi stok; izin Gudang atau Barang & Jasa cukup.
    await requirePermission(ctx, R, 'view').catch(() => requirePermission(ctx, 'persediaan.barang_jasa', 'view'));
    const rows = await ctx.db.query('warehouses').withIndex('by_code').collect();
    return rows.filter(w => !activeOnly || w.isActive);
  },
});

export const create = mutation({
  args: { code: v.optional(v.string()), name: v.string(), address: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, R, 'create');
    const name = args.name.trim();
    if (!name) throw new ConvexError('Nama gudang wajib diisi.');
    if (name.length > 100) throw new ConvexError('Nama maksimal 100 karakter.');
    const taken = async (c: string) => !!(await ctx.db.query('warehouses').withIndex('by_code', q => q.eq('code', c)).first());
    let code: string;
    if (args.code && args.code.trim()) {
      code = normalizeCode(args.code);
      if (!isValidCode(code)) throw new ConvexError('Kode hanya boleh huruf, angka, titik, garis, atau garis miring (maks. 30 karakter).');
      if (await taken(code)) throw new ConvexError('Kode gudang sudah digunakan.');
    } else code = await nextCode(ctx, 'warehouse', 'GDG-', taken);
    const id = await ctx.db.insert('warehouses', { code, name, address: cleanOptional(args.address), isActive: true });
    await audit(ctx, user._id, 'create', 'warehouse', id, undefined, { code, name });
    return id;
  },
});

export const update = mutation({
  args: { id: v.id('warehouses'), name: v.string(), address: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, R, 'update');
    const row = await ctx.db.get(args.id);
    if (!row) throw new ConvexError('Gudang tidak ditemukan.');
    const name = args.name.trim();
    if (!name) throw new ConvexError('Nama gudang wajib diisi.');
    if (name.length > 100) throw new ConvexError('Nama maksimal 100 karakter.');
    await ctx.db.patch(args.id, { name, address: cleanOptional(args.address) });
    await audit(ctx, user._id, 'update', 'warehouse', args.id, { name: row.name }, { name });
  },
});

export const setActive = mutation({
  args: { id: v.id('warehouses'), isActive: v.boolean() },
  handler: async (ctx, { id, isActive }) => {
    const { user } = await requirePermission(ctx, R, 'update');
    const row = await ctx.db.get(id);
    if (!row) throw new ConvexError('Gudang tidak ditemukan.');
    if (!isActive) {
      const all = await ctx.db.query('warehouses').collect();
      if (all.filter(w => w.isActive && w._id !== id).length === 0)
        throw new ConvexError('Minimal harus ada satu gudang aktif.');
    }
    await ctx.db.patch(id, { isActive });
    await audit(ctx, user._id, isActive ? 'activate' : 'deactivate', 'warehouse', id);
  },
});

export const remove = mutation({
  args: { id: v.id('warehouses') },
  handler: async (ctx, { id }) => {
    const { user } = await requirePermission(ctx, R, 'delete');
    const row = await ctx.db.get(id);
    if (!row) throw new ConvexError('Gudang tidak ditemukan.');
    if (await ctx.db.query('inventoryMovements').withIndex('by_warehouse', q => q.eq('warehouseId', id)).first())
      throw new ConvexError('Gudang sudah memiliki pergerakan stok dan tidak dapat dihapus. Nonaktifkan saja.');
    await ctx.db.delete(id);
    await audit(ctx, user._id, 'delete', 'warehouse', id, { code: row.code, name: row.name });
  },
});
