import { query, mutation } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission } from './lib';
import { audit } from './codes';
import { cleanOptional } from './masterValidation';

const kindV = v.union(v.literal('customer_category'), v.literal('supplier_category'), v.literal('item_category'), v.literal('unit'));
type Kind = 'customer_category' | 'supplier_category' | 'item_category' | 'unit';

const RESOURCE: Record<Kind, string> = {
  customer_category: 'penjualan.pelanggan',
  supplier_category: 'pembelian.pemasok',
  item_category: 'persediaan.kategori_satuan',
  unit: 'persediaan.kategori_satuan',
};
const LABEL: Record<Kind, string> = {
  customer_category: 'Kategori pelanggan', supplier_category: 'Kategori pemasok', item_category: 'Kategori barang', unit: 'Satuan',
};
export const DEFAULT_UNITS = ['Pcs', 'Unit', 'Box', 'Pak', 'Lusin', 'Kg', 'Gram', 'Liter', 'Meter', 'Set', 'Jam', 'Paket'];

export const list = query({
  args: { kind: kindV, activeOnly: v.optional(v.boolean()) },
  handler: async (ctx, { kind, activeOnly }) => {
    // Daftar pilihan (dropdown) boleh dibaca oleh siapa pun yang berhak melihat modul induknya;
    // untuk barang, pengguna Barang & Jasa juga perlu membaca kategori/satuan.
    await requirePermission(ctx, RESOURCE[kind], 'view').catch(async (e) => {
      if (kind === 'item_category' || kind === 'unit') return requirePermission(ctx, 'persediaan.barang_jasa', 'view');
      throw e;
    });
    const rows = await ctx.db.query('lookups').withIndex('by_kind_name', q => q.eq('kind', kind)).collect();
    return rows.filter(r => !activeOnly || r.isActive).sort((a, b) => a.name.localeCompare(b.name, 'id'));
  },
});

async function assertUniqueName(ctx: any, kind: Kind, name: string, exceptId?: string) {
  const rows = await ctx.db.query('lookups').withIndex('by_kind_name', (q: any) => q.eq('kind', kind)).collect();
  if (rows.some((r: any) => r._id !== exceptId && r.name.toLowerCase() === name.toLowerCase()))
    throw new ConvexError(`${LABEL[kind]} dengan nama tersebut sudah ada.`);
}

export const create = mutation({
  args: { kind: kindV, name: v.string(), description: v.optional(v.string()) },
  handler: async (ctx, { kind, name, description }) => {
    const { user } = await requirePermission(ctx, RESOURCE[kind], 'create');
    const n = name.trim();
    if (!n) throw new ConvexError('Nama wajib diisi.');
    if (n.length > 80) throw new ConvexError('Nama maksimal 80 karakter.');
    await assertUniqueName(ctx, kind, n);
    const id = await ctx.db.insert('lookups', { kind, name: n, description: cleanOptional(description, 200), isActive: true });
    await audit(ctx, user._id, 'create', kind, id, undefined, { name: n });
    return id;
  },
});

export const update = mutation({
  args: { id: v.id('lookups'), name: v.string(), description: v.optional(v.string()) },
  handler: async (ctx, { id, name, description }) => {
    const row = await ctx.db.get(id);
    if (!row) throw new ConvexError('Data tidak ditemukan.');
    const { user } = await requirePermission(ctx, RESOURCE[row.kind], 'update');
    const n = name.trim();
    if (!n) throw new ConvexError('Nama wajib diisi.');
    if (n.length > 80) throw new ConvexError('Nama maksimal 80 karakter.');
    await assertUniqueName(ctx, row.kind, n, id);
    // Satuan disalin sebagai teks ke barang → mengganti nama satuan yang sudah dipakai akan membuat data tidak konsisten.
    if (row.kind === 'unit' && n !== row.name) {
      const used = await ctx.db.query('items').collect();
      if (used.some(i => i.unit === row.name)) throw new ConvexError('Satuan sudah dipakai barang; nama tidak dapat diubah. Nonaktifkan lalu buat satuan baru.');
    }
    await ctx.db.patch(id, { name: n, description: cleanOptional(description, 200) });
    await audit(ctx, user._id, 'update', row.kind, id, { name: row.name }, { name: n });
  },
});

export const setActive = mutation({
  args: { id: v.id('lookups'), isActive: v.boolean() },
  handler: async (ctx, { id, isActive }) => {
    const row = await ctx.db.get(id);
    if (!row) throw new ConvexError('Data tidak ditemukan.');
    const { user } = await requirePermission(ctx, RESOURCE[row.kind], 'update');
    await ctx.db.patch(id, { isActive });
    await audit(ctx, user._id, isActive ? 'activate' : 'deactivate', row.kind, id);
  },
});

export const remove = mutation({
  args: { id: v.id('lookups') },
  handler: async (ctx, { id }) => {
    const row = await ctx.db.get(id);
    if (!row) throw new ConvexError('Data tidak ditemukan.');
    const { user } = await requirePermission(ctx, RESOURCE[row.kind], 'delete');
    if (row.kind === 'unit') {
      const items = await ctx.db.query('items').collect();
      if (items.some(i => i.unit === row.name)) throw new ConvexError('Satuan sudah dipakai barang dan tidak dapat dihapus. Nonaktifkan saja.');
    } else if (row.kind === 'item_category') {
      if (await ctx.db.query('items').withIndex('by_category', q => q.eq('categoryId', id)).first())
        throw new ConvexError('Kategori sudah dipakai barang dan tidak dapat dihapus. Nonaktifkan saja.');
    } else {
      if (await ctx.db.query('contacts').withIndex('by_category', q => q.eq('categoryId', id)).first())
        throw new ConvexError('Kategori sudah dipakai dan tidak dapat dihapus. Nonaktifkan saja.');
    }
    await ctx.db.delete(id);
    await audit(ctx, user._id, 'delete', row.kind, id, { name: row.name });
  },
});

/** Mengisi satuan umum untuk perusahaan baru. Hanya jika belum ada satuan sama sekali. */
export const seedDefaultUnits = mutation({
  args: {},
  handler: async (ctx) => {
    const { user } = await requirePermission(ctx, 'persediaan.kategori_satuan', 'create');
    const any = await ctx.db.query('lookups').withIndex('by_kind_name', q => q.eq('kind', 'unit')).first();
    if (any) throw new ConvexError('Satuan sudah berisi data.');
    for (const name of DEFAULT_UNITS) {
      const id = await ctx.db.insert('lookups', { kind: 'unit', name, isActive: true });
      await audit(ctx, user._id, 'seed', 'unit', id, undefined, { name });
    }
    return DEFAULT_UNITS.length;
  },
});
