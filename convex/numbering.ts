import { query, mutation } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission } from './lib';
import { NUMBERING_BY_KEY, NUMBERING_DOCS, isValidPrefix } from './numberingCatalog';
import { formatSequence } from './masterValidation';
import { audit } from './codes';

const RESOURCE = 'perusahaan.penomoran';

/** Daftar jenis dokumen dengan awalan/panjang nomor yang berlaku dan perkiraan nomor berikutnya. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, RESOURCE, 'view');
    const saved = new Map((await ctx.db.query('numbering').collect()).map(r => [r.key, r]));
    const counters = new Map((await ctx.db.query('counters').collect()).map(c => [c.key, c.value]));
    return NUMBERING_DOCS.map(d => {
      const s = saved.get(d.key);
      const prefix = s?.prefix ?? d.prefix;
      const width = s?.width ?? 4;
      const used = counters.get(d.key) ?? 0;
      return {
        key: d.key, label: d.label, group: d.group, prefix, width,
        defaultPrefix: d.prefix, used, isCustom: !!s,
        nextPreview: formatSequence(prefix, used + 1, width),
      };
    });
  },
});

export const update = mutation({
  args: { key: v.string(), prefix: v.string(), width: v.number() },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, RESOURCE, 'update');
    const def = NUMBERING_BY_KEY.get(args.key);
    if (!def) throw new ConvexError('Jenis dokumen tidak dikenal.');
    const prefix = args.prefix.trim().toUpperCase();
    if (!isValidPrefix(prefix)) throw new ConvexError('Awalan nomor hanya huruf/angka/titik/garis (maks. 12 karakter).');
    if (!Number.isInteger(args.width) || args.width < 3 || args.width > 8) throw new ConvexError('Panjang nomor 3–8 digit.');
    const row = await ctx.db.query('numbering').withIndex('by_key', q => q.eq('key', args.key)).unique();
    if (row) {
      await ctx.db.patch(row._id, { prefix, width: args.width });
      await audit(ctx, user._id, 'update', 'numbering', args.key,
        { prefix: row.prefix, width: row.width }, { prefix, width: args.width });
    } else {
      await ctx.db.insert('numbering', { key: args.key, prefix, width: args.width });
      await audit(ctx, user._id, 'update', 'numbering', args.key,
        { prefix: def.prefix, width: 4 }, { prefix, width: args.width });
    }
  },
});

/** Kembalikan satu jenis ke awalan bawaan (urutan nomor tetap berjalan). */
export const reset = mutation({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, RESOURCE, 'update');
    const def = NUMBERING_BY_KEY.get(args.key);
    if (!def) throw new ConvexError('Jenis dokumen tidak dikenal.');
    const row = await ctx.db.query('numbering').withIndex('by_key', q => q.eq('key', args.key)).unique();
    if (!row) return;
    await ctx.db.delete(row._id);
    await audit(ctx, user._id, 'reset', 'numbering', args.key, { prefix: row.prefix, width: row.width }, { prefix: def.prefix, width: 4 });
  },
});
