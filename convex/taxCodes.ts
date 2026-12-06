import { query, mutation } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission } from './lib';
import { audit } from './codes';
import { normalizeCode, isValidCode } from './masterValidation';

const R = 'pajak.kode_pajak';
const typeV = v.union(v.literal('ppn_keluaran'), v.literal('ppn_masukan'), v.literal('pph'), v.literal('lainnya'));

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, R, 'view');
    return (await ctx.db.query('taxCodes').withIndex('by_code').collect());
  },
});

function check(name: string, rateBasisPoints: number) {
  if (!name.trim()) throw new ConvexError('Nama pajak wajib diisi.');
  if (name.trim().length > 100) throw new ConvexError('Nama maksimal 100 karakter.');
  if (!Number.isInteger(rateBasisPoints) || rateBasisPoints < 0 || rateBasisPoints > 10000) throw new ConvexError('Tarif harus 0–100%.');
}

export const create = mutation({
  args: { code: v.string(), name: v.string(), rateBasisPoints: v.number(), taxType: typeV },
  handler: async (ctx, a) => {
    const { user } = await requirePermission(ctx, R, 'create');
    const code = normalizeCode(a.code);
    if (!isValidCode(code)) throw new ConvexError('Kode pajak tidak valid (huruf/angka, maks. 30 karakter).');
    check(a.name, a.rateBasisPoints);
    if (await ctx.db.query('taxCodes').withIndex('by_code', q => q.eq('code', code)).first()) throw new ConvexError('Kode pajak sudah digunakan.');
    const id = await ctx.db.insert('taxCodes', { code, name: a.name.trim(), rateBasisPoints: a.rateBasisPoints, taxType: a.taxType, isActive: true });
    await audit(ctx, user._id, 'create', 'taxCode', id, undefined, { code, rate: a.rateBasisPoints });
    return id;
  },
});

export const update = mutation({
  args: { id: v.id('taxCodes'), name: v.string(), rateBasisPoints: v.number() },
  handler: async (ctx, a) => {
    const { user } = await requirePermission(ctx, R, 'update');
    const row = await ctx.db.get(a.id);
    if (!row) throw new ConvexError('Kode pajak tidak ditemukan.');
    check(a.name, a.rateBasisPoints);
    // Tarif yang sudah dipakai pada dokumen tidak boleh berubah diam-diam; buat kode baru untuk tarif baru.
    if (a.rateBasisPoints !== row.rateBasisPoints) {
      const used = (await ctx.db.query('transactionLines').collect()).some(l => l.taxCodeId === a.id);
      if (used) throw new ConvexError('Tarif sudah dipakai pada dokumen. Buat kode pajak baru untuk tarif yang berbeda.');
    }
    await ctx.db.patch(a.id, { name: a.name.trim(), rateBasisPoints: a.rateBasisPoints });
    await audit(ctx, user._id, 'update', 'taxCode', a.id, { rate: row.rateBasisPoints }, { rate: a.rateBasisPoints });
  },
});

export const setActive = mutation({
  args: { id: v.id('taxCodes'), isActive: v.boolean() },
  handler: async (ctx, { id, isActive }) => {
    const { user } = await requirePermission(ctx, R, 'update');
    if (!(await ctx.db.get(id))) throw new ConvexError('Kode pajak tidak ditemukan.');
    await ctx.db.patch(id, { isActive });
    await audit(ctx, user._id, isActive ? 'activate' : 'deactivate', 'taxCode', id);
  },
});

export const remove = mutation({
  args: { id: v.id('taxCodes') },
  handler: async (ctx, { id }) => {
    const { user } = await requirePermission(ctx, R, 'delete');
    const row = await ctx.db.get(id);
    if (!row) throw new ConvexError('Kode pajak tidak ditemukan.');
    if ((await ctx.db.query('transactionLines').collect()).some(l => l.taxCodeId === id))
      throw new ConvexError('Kode pajak sudah dipakai pada dokumen dan tidak dapat dihapus. Nonaktifkan saja.');
    await ctx.db.delete(id);
    await audit(ctx, user._id, 'delete', 'taxCode', id, { code: row.code });
  },
});

/** Mengisi PPN 11% untuk perusahaan baru (hanya jika belum ada kode pajak). Tarif dapat diubah/ditambah pengguna. */
export const seedPPN = mutation({
  args: {},
  handler: async (ctx) => {
    const { user } = await requirePermission(ctx, R, 'create');
    if (await ctx.db.query('taxCodes').first()) throw new ConvexError('Kode pajak sudah berisi data.');
    const id = await ctx.db.insert('taxCodes', { code: 'PPN11', name: 'PPN Keluaran 11%', rateBasisPoints: 1100, taxType: 'ppn_keluaran', isActive: true });
    await audit(ctx, user._id, 'seed', 'taxCode', id, undefined, { code: 'PPN11' });
    return id;
  },
});

/** Mengisi PPN Masukan 11% (dipakai Faktur Pembelian) bila belum ada kode PPN Masukan. */
export const seedPPNMasukan = mutation({
  args: {},
  handler: async (ctx) => {
    const { user } = await requirePermission(ctx, R, 'create');
    const existing = (await ctx.db.query('taxCodes').collect()).some(t => t.taxType === 'ppn_masukan');
    if (existing) throw new ConvexError('Kode PPN Masukan sudah ada.');
    if (await ctx.db.query('taxCodes').withIndex('by_code', q => q.eq('code', 'PPNM11')).first()) throw new ConvexError('Kode PPNM11 sudah digunakan.');
    const id = await ctx.db.insert('taxCodes', { code: 'PPNM11', name: 'PPN Masukan 11%', rateBasisPoints: 1100, taxType: 'ppn_masukan', isActive: true });
    await audit(ctx, user._id, 'seed', 'taxCode', id, undefined, { code: 'PPNM11' });
    return id;
  },
});
