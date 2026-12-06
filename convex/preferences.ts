import { query, mutation } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission } from './lib';
import { audit } from './codes';

const RESOURCE = 'perusahaan.preferensi';

const shape = (p: any) => ({
  defaultWarehouseId: p?.defaultWarehouseId ?? null,
  defaultSalesTaxCodeId: p?.defaultSalesTaxCodeId ?? null,
  defaultPurchaseTaxCodeId: p?.defaultPurchaseTaxCodeId ?? null,
  updatedAt: p?.updatedAt ?? null,
});

export const get = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, RESOURCE, 'view');
    return shape(await ctx.db.query('preferences').first());
  },
});

/** Pilihan untuk layar Preferensi. */
export const options = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, RESOURCE, 'view');
    const warehouses = (await ctx.db.query('warehouses').withIndex('by_code').collect())
      .filter(w => w.isActive).map(w => ({ id: w._id, code: w.code, name: w.name }));
    const taxCodes = (await ctx.db.query('taxCodes').withIndex('by_code').collect())
      .filter(t => t.isActive).map(t => ({ id: t._id, code: t.code, name: t.name, taxType: t.taxType }));
    return { warehouses, taxCodes };
  },
});

export const update = mutation({
  args: {
    defaultWarehouseId: v.optional(v.id('warehouses')),
    defaultSalesTaxCodeId: v.optional(v.id('taxCodes')),
    defaultPurchaseTaxCodeId: v.optional(v.id('taxCodes')),
  },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, RESOURCE, 'update');
    if (args.defaultWarehouseId) {
      const w = await ctx.db.get(args.defaultWarehouseId);
      if (!w || !w.isActive) throw new ConvexError('Gudang default tidak valid atau nonaktif.');
    }
    for (const [id, expect] of [[args.defaultSalesTaxCodeId, 'ppn_keluaran'], [args.defaultPurchaseTaxCodeId, 'ppn_masukan']] as const) {
      if (!id) continue;
      const tc = await ctx.db.get(id);
      if (!tc || !tc.isActive) throw new ConvexError('Kode pajak default tidak valid atau nonaktif.');
      if (tc.taxType !== expect) throw new ConvexError(expect === 'ppn_keluaran' ? 'Pajak default penjualan harus PPN Keluaran.' : 'Pajak default pembelian harus PPN Masukan.');
    }
    const before = await ctx.db.query('preferences').first();
    const data = {
      defaultWarehouseId: args.defaultWarehouseId,
      defaultSalesTaxCodeId: args.defaultSalesTaxCodeId,
      defaultPurchaseTaxCodeId: args.defaultPurchaseTaxCodeId,
      updatedAt: Date.now(),
    };
    if (before) await ctx.db.patch(before._id, data);
    else await ctx.db.insert('preferences', data);
    await audit(ctx, user._id, 'update', 'preferences', before?._id ?? 'preferences',
      shape(before), {
        defaultWarehouseId: args.defaultWarehouseId ?? null,
        defaultSalesTaxCodeId: args.defaultSalesTaxCodeId ?? null,
        defaultPurchaseTaxCodeId: args.defaultPurchaseTaxCodeId ?? null,
      });
  },
});
