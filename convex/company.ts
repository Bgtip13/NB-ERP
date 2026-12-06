import { mutation, query } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission, isPlausibleEmail } from './lib';
import { cleanOptional, isValidTaxNumber, normalizeTaxNumber } from './masterValidation';

/** Publik & minimal: hanya untuk layar login (nama perusahaan + apakah setup awal dibutuhkan). */
export const publicInfo = query({
  args: {},
  handler: async (ctx) => {
    const company = await ctx.db.query('companySettings').first();
    const anyUser = await ctx.db.query('users').first();
    return { companyName: company?.name ?? null, needsSetup: !anyUser };
  },
});

/** Identitas perusahaan untuk layar Info Perusahaan dan kop cetakan. */
export const get = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, 'perusahaan.info_perusahaan', 'view');
    const c = await ctx.db.query('companySettings').first();
    if (!c) return null;
    return {
      id: c._id, name: c.name, legalName: c.legalName ?? '', taxNumber: c.taxNumber ?? '',
      address: c.address ?? '', phone: c.phone ?? '', email: c.email ?? '',
      currency: c.currency, timezone: c.timezone, fiscalYearStartMonth: c.fiscalYearStartMonth,
      updatedAt: c.updatedAt,
    };
  },
});

function isValidTimeZone(name: string) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: name }); return true; } catch { return false; }
}

export const update = mutation({
  args: {
    name: v.string(), legalName: v.optional(v.string()), taxNumber: v.optional(v.string()),
    address: v.optional(v.string()), phone: v.optional(v.string()), email: v.optional(v.string()),
    currency: v.string(), timezone: v.string(), fiscalYearStartMonth: v.number(),
  },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, 'perusahaan.info_perusahaan', 'update');
    const name = args.name.trim();
    if (!name) throw new ConvexError('Nama perusahaan wajib diisi.');
    const taxNumber = normalizeTaxNumber(args.taxNumber ?? '');
    if (taxNumber && !isValidTaxNumber(taxNumber)) throw new ConvexError('NPWP harus 15 atau 16 digit angka.');
    const email = (args.email ?? '').trim();
    if (email && !isPlausibleEmail(email)) throw new ConvexError('Format email perusahaan tidak valid.');
    const currency = args.currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new ConvexError('Mata uang dasar harus 3 huruf, mis. IDR.');
    const current = await ctx.db.query('companySettings').first();
    if (current && current.currency !== currency && await ctx.db.query('transactions').first())
      throw new ConvexError('Mata uang dasar tidak dapat diubah setelah ada transaksi. Gunakan menu Mata Uang sebelum transaksi pertama.');
    const timezone = args.timezone.trim() || 'Asia/Jakarta';
    if (!isValidTimeZone(timezone)) throw new ConvexError('Zona waktu tidak dikenal.');
    if (!Number.isInteger(args.fiscalYearStartMonth) || args.fiscalYearStartMonth < 1 || args.fiscalYearStartMonth > 12)
      throw new ConvexError('Bulan awal tahun buku harus 1 sampai 12.');

    const data = {
      name, legalName: cleanOptional(args.legalName, 160), taxNumber: taxNumber || undefined,
      address: cleanOptional(args.address, 500), phone: cleanOptional(args.phone, 60),
      email: email || undefined, currency, timezone,
      fiscalYearStartMonth: args.fiscalYearStartMonth, updatedAt: Date.now(),
    };
    const existing = await ctx.db.query('companySettings').first();
    if (existing) {
      await ctx.db.patch(existing._id, data);
      await ctx.db.insert('auditLogs', {
        actorId: user._id, action: 'update', entityType: 'companySettings', entityId: existing._id,
        beforeJson: JSON.stringify({ name: existing.name, taxNumber: existing.taxNumber ?? '', email: existing.email ?? '', currency: existing.currency, timezone: existing.timezone, fiscalYearStartMonth: existing.fiscalYearStartMonth }),
        afterJson: JSON.stringify({ name, taxNumber, email, currency, timezone, fiscalYearStartMonth: args.fiscalYearStartMonth }),
        createdAt: Date.now(),
      });
      return existing._id;
    }
    const id = await ctx.db.insert('companySettings', data);
    await ctx.db.insert('auditLogs', {
      actorId: user._id, action: 'create', entityType: 'companySettings', entityId: id,
      afterJson: JSON.stringify({ name, currency }), createdAt: Date.now(),
    });
    return id;
  },
});
