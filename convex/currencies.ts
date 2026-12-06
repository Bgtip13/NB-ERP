import { query, mutation } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission } from './lib';
import { audit } from './codes';

const RESOURCE = 'perusahaan.mata_uang';

export const get = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, RESOURCE, 'view');
    const company = await ctx.db.query('companySettings').first();
    const tx = await ctx.db.query('transactions').first();
    const journal = tx ? null : await ctx.db.query('journalEntries').first();
    return {
      currency: company?.currency ?? 'IDR',
      hasTransactions: !!(tx || journal),
      companyName: company?.name ?? null,
    };
  },
});

/** Mata uang dasar seluruh pembukuan. Hanya dapat diubah sebelum ada transaksi/jurnal. */
export const setBase = mutation({
  args: { currency: v.string() },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, RESOURCE, 'update');
    const currency = args.currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new ConvexError('Mata uang dasar harus 3 huruf, mis. IDR.');
    const company = await ctx.db.query('companySettings').first();
    if (company && company.currency === currency) return;
    const tx = await ctx.db.query('transactions').first();
    const journal = tx ? null : await ctx.db.query('journalEntries').first();
    if (tx || journal)
      throw new ConvexError('Mata uang dasar tidak dapat diubah setelah ada transaksi atau jurnal. Ubah hanya pada perusahaan baru.');
    const now = Date.now();
    if (company) {
      await ctx.db.patch(company._id, { currency, updatedAt: now });
      await audit(ctx, user._id, 'update', 'currency', company._id, { currency: company.currency }, { currency });
    } else {
      const id = await ctx.db.insert('companySettings', {
        name: process.env.COMPANY_NAME || 'Perusahaan Baru', currency,
        timezone: process.env.COMPANY_TIMEZONE || 'Asia/Jakarta', fiscalYearStartMonth: 1, updatedAt: now,
      });
      await audit(ctx, user._id, 'update', 'currency', id, undefined, { currency });
    }
  },
});
