import { query, mutation } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission, requireAnyPermission } from './lib';
import { audit } from './codes';

const RESOURCE = 'perusahaan.syarat_pembayaran';

const DEFAULT_TERMS = [
  { name: 'Tunai', days: 0 },
  { name: 'NET 14', days: 14 },
  { name: 'NET 30', days: 30 },
  { name: 'NET 45', days: 45 },
  { name: 'NET 60', days: 60 },
];

function clean(name: string, days: number) {
  const n = name.trim();
  if (!n) throw new ConvexError('Nama syarat pembayaran wajib diisi.');
  if (n.length > 80) throw new ConvexError('Nama maksimal 80 karakter.');
  if (!Number.isInteger(days) || days < 0 || days > 365) throw new ConvexError('Jumlah hari harus 0–365.');
  return { name: n, days };
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, RESOURCE, 'view');
    const rows = await ctx.db.query('paymentTerms').collect();
    const contacts = await ctx.db.query('contacts').collect();
    return rows.map(r => ({ ...r, usedBy: contacts.filter(c => c.paymentTermId === r._id).length }))
      .sort((a, b) => a.days - b.days || a.name.localeCompare(b.name, 'id'));
  },
});

/** Pilihan untuk form pelanggan/pemasok — cukup izin salah satu menu kontak atau syarat pembayaran. */
export const options = query({
  args: {},
  handler: async (ctx) => {
    await requireAnyPermission(ctx, [
      [RESOURCE, 'view'], ['penjualan.pelanggan', 'view'], ['pembelian.pemasok', 'view'],
    ]);
    const rows = await ctx.db.query('paymentTerms').collect();
    return rows.filter(r => r.isActive).sort((a, b) => a.days - b.days || a.name.localeCompare(b.name, 'id'))
      .map(r => ({ id: r._id, name: r.name, days: r.days, isDefault: r.isDefault }));
  },
});

export const create = mutation({
  args: { name: v.string(), days: v.number(), isDefault: v.boolean() },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, RESOURCE, 'create');
    const data = clean(args.name, args.days);
    if (await ctx.db.query('paymentTerms').withIndex('by_name', q => q.eq('name', data.name)).first())
      throw new ConvexError('Nama syarat pembayaran sudah digunakan.');
    if (args.isDefault) await clearDefault(ctx);
    const id = await ctx.db.insert('paymentTerms', { ...data, isDefault: args.isDefault, isActive: true });
    await audit(ctx, user._id, 'create', 'paymentTerm', id, undefined, { ...data, isDefault: args.isDefault });
    return id;
  },
});

export const update = mutation({
  args: { id: v.id('paymentTerms'), name: v.string(), days: v.number(), isDefault: v.boolean() },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, RESOURCE, 'update');
    const row = await ctx.db.get(args.id);
    if (!row) throw new ConvexError('Syarat pembayaran tidak ditemukan.');
    const data = clean(args.name, args.days);
    const same = await ctx.db.query('paymentTerms').withIndex('by_name', q => q.eq('name', data.name)).first();
    if (same && same._id !== args.id) throw new ConvexError('Nama syarat pembayaran sudah digunakan.');
    if (args.isDefault && !row.isDefault) await clearDefault(ctx);
    await ctx.db.patch(args.id, { ...data, isDefault: args.isDefault });
    await audit(ctx, user._id, 'update', 'paymentTerm', args.id,
      { name: row.name, days: row.days, isDefault: row.isDefault }, { ...data, isDefault: args.isDefault });
  },
});

export const setActive = mutation({
  args: { id: v.id('paymentTerms'), isActive: v.boolean() },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, RESOURCE, 'update');
    const row = await ctx.db.get(args.id);
    if (!row) throw new ConvexError('Syarat pembayaran tidak ditemukan.');
    await ctx.db.patch(args.id, { isActive: args.isActive, isDefault: args.isActive ? row.isDefault : false });
    await audit(ctx, user._id, args.isActive ? 'activate' : 'deactivate', 'paymentTerm', args.id);
  },
});

export const remove = mutation({
  args: { id: v.id('paymentTerms') },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, RESOURCE, 'delete');
    const row = await ctx.db.get(args.id);
    if (!row) throw new ConvexError('Syarat pembayaran tidak ditemukan.');
    const contacts = await ctx.db.query('contacts').collect();
    if (contacts.some(c => c.paymentTermId === args.id))
      throw new ConvexError('Syarat pembayaran dipakai pelanggan/pemasok. Nonaktifkan saja.');
    await ctx.db.delete(args.id);
    await audit(ctx, user._id, 'delete', 'paymentTerm', args.id, { name: row.name, days: row.days });
  },
});

/** Isi syarat pembayaran umum sekali klik (hanya bila belum ada). */
export const seedDefaults = mutation({
  args: {},
  handler: async (ctx) => {
    const { user } = await requirePermission(ctx, RESOURCE, 'create');
    const existing = await ctx.db.query('paymentTerms').first();
    if (existing) throw new ConvexError('Syarat pembayaran sudah berisi data.');
    for (const t of DEFAULT_TERMS) {
      const id = await ctx.db.insert('paymentTerms', { name: t.name, days: t.days, isDefault: t.name === 'Tunai', isActive: true });
      await audit(ctx, user._id, 'seed', 'paymentTerm', id, undefined, t);
    }
    return DEFAULT_TERMS.length;
  },
});

async function clearDefault(ctx: any) {
  const current = (await ctx.db.query('paymentTerms').collect()).filter((r: any) => r.isDefault);
  for (const row of current) await ctx.db.patch(row._id, { isDefault: false });
}
