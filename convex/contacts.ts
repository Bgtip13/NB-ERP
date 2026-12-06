import { query, mutation } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission } from './lib';
import { audit, nextCode } from './codes';
import {
  normalizeCode, isValidCode, normalizeTaxNumber, isValidTaxNumber, isValidPaymentTerm, isSafeMinor, cleanOptional,
} from './masterValidation';
import { isPlausibleEmail } from './lib';

const typeV = v.union(v.literal('customer'), v.literal('supplier'));
const RESOURCE = { customer: 'penjualan.pelanggan', supplier: 'pembelian.pemasok' } as const;
const PREFIX = { customer: 'PEL-', supplier: 'PSK-' } as const;
const NOUN = { customer: 'Pelanggan', supplier: 'Pemasok' } as const;

const fields = {
  code: v.optional(v.string()), name: v.string(),
  email: v.optional(v.string()), phone: v.optional(v.string()), taxNumber: v.optional(v.string()),
  address: v.optional(v.string()), city: v.optional(v.string()), shippingAddress: v.optional(v.string()),
  contactPerson: v.optional(v.string()), notes: v.optional(v.string()),
  categoryId: v.optional(v.id('lookups')),
  paymentTermDays: v.number(), paymentTermId: v.optional(v.id('paymentTerms')),
  creditLimitMinor: v.optional(v.number()),
};

/** Bila syarat pembayaran master dipilih, jumlah hari mengikuti master tersebut. */
async function resolveTerm(ctx: any, id: any) {
  if (!id) return null;
  const t = await ctx.db.get(id);
  if (!t || !t.isActive) throw new ConvexError('Syarat pembayaran tidak valid atau nonaktif.');
  return t;
}

function clean(args: any, type: 'customer' | 'supplier') {
  const name = String(args.name ?? '').trim();
  if (!name) throw new ConvexError(`Nama ${NOUN[type].toLowerCase()} wajib diisi.`);
  if (name.length > 150) throw new ConvexError('Nama maksimal 150 karakter.');
  const email = cleanOptional(args.email, 254)?.toLowerCase();
  if (email && !isPlausibleEmail(email)) throw new ConvexError('Format email tidak valid.');
  let taxNumber = cleanOptional(args.taxNumber, 30);
  if (taxNumber) {
    taxNumber = normalizeTaxNumber(taxNumber);
    if (!isValidTaxNumber(taxNumber)) throw new ConvexError('NPWP harus 15 atau 16 digit angka.');
  }
  if (!isValidPaymentTerm(args.paymentTermDays)) throw new ConvexError('Termin pembayaran harus 0–365 hari.');
  if (args.creditLimitMinor !== undefined && !isSafeMinor(args.creditLimitMinor)) throw new ConvexError('Batas kredit harus bilangan bulat rupiah ≥ 0.');
  return {
    name, email, taxNumber,
    phone: cleanOptional(args.phone, 40), address: cleanOptional(args.address), city: cleanOptional(args.city, 80),
    shippingAddress: cleanOptional(args.shippingAddress), contactPerson: cleanOptional(args.contactPerson, 120),
    notes: cleanOptional(args.notes, 1000),
    categoryId: args.categoryId, paymentTermDays: args.paymentTermDays, creditLimitMinor: args.creditLimitMinor,
  };
}

async function checkCategory(ctx: any, categoryId: any, type: 'customer' | 'supplier') {
  if (!categoryId) return;
  const cat = await ctx.db.get(categoryId);
  if (!cat || cat.kind !== `${type}_category` || !cat.isActive) throw new ConvexError('Kategori tidak valid.');
}

export const list = query({
  args: { type: typeV, activeOnly: v.optional(v.boolean()) },
  handler: async (ctx, { type, activeOnly }) => {
    await requirePermission(ctx, RESOURCE[type], 'view');
    const rows = await ctx.db.query('contacts').withIndex('by_type_name', q => q.eq('type', type)).collect();
    const cats = new Map((await ctx.db.query('lookups').collect()).map(l => [l._id, l.name]));
    return rows.filter(r => !activeOnly || r.isActive)
      .map(r => ({ ...r, categoryName: r.categoryId ? cats.get(r.categoryId) ?? null : null }));
  },
});

export const create = mutation({
  args: { type: typeV, ...fields },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, RESOURCE[args.type], 'create');
    const data = clean(args, args.type);
    await checkCategory(ctx, data.categoryId, args.type);
    const term = await resolveTerm(ctx, args.paymentTermId);
    if (term) data.paymentTermDays = term.days;
    const taken = async (c: string) => !!(await ctx.db.query('contacts').withIndex('by_code', q => q.eq('code', c)).first());
    let code: string;
    if (args.code && args.code.trim()) {
      code = normalizeCode(args.code);
      if (!isValidCode(code)) throw new ConvexError('Kode hanya boleh huruf, angka, titik, garis, atau garis miring (maks. 30 karakter).');
      if (await taken(code)) throw new ConvexError('Kode sudah digunakan.');
    } else code = await nextCode(ctx, args.type, PREFIX[args.type], taken);
    const id = await ctx.db.insert('contacts', { type: args.type, code, ...data, paymentTermId: term?._id, isActive: true });
    await audit(ctx, user._id, 'create', args.type, id, undefined, { code, name: data.name });
    return id;
  },
});

export const update = mutation({
  args: { id: v.id('contacts'), ...fields },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.id);
    if (!row || (row.type !== 'customer' && row.type !== 'supplier')) throw new ConvexError('Data tidak ditemukan.');
    const type = row.type as 'customer' | 'supplier';
    const { user } = await requirePermission(ctx, RESOURCE[type], 'update');
    const data = clean(args, type);
    await checkCategory(ctx, data.categoryId, type);
    const term = await resolveTerm(ctx, args.paymentTermId);
    if (term) data.paymentTermDays = term.days;
    // Kode tidak dapat diubah setelah dibuat (dipakai sebagai referensi dokumen).
    await ctx.db.replace(args.id, { type, code: row.code, ...data, paymentTermId: term?._id, isActive: row.isActive });
    await audit(ctx, user._id, 'update', type, args.id, { name: row.name }, { name: data.name });
  },
});

export const setActive = mutation({
  args: { id: v.id('contacts'), isActive: v.boolean() },
  handler: async (ctx, { id, isActive }) => {
    const row = await ctx.db.get(id);
    if (!row || (row.type !== 'customer' && row.type !== 'supplier')) throw new ConvexError('Data tidak ditemukan.');
    const { user } = await requirePermission(ctx, RESOURCE[row.type as 'customer' | 'supplier'], 'update');
    await ctx.db.patch(id, { isActive });
    await audit(ctx, user._id, isActive ? 'activate' : 'deactivate', row.type, id);
  },
});

export const remove = mutation({
  args: { id: v.id('contacts') },
  handler: async (ctx, { id }) => {
    const row = await ctx.db.get(id);
    if (!row || (row.type !== 'customer' && row.type !== 'supplier')) throw new ConvexError('Data tidak ditemukan.');
    const type = row.type as 'customer' | 'supplier';
    const { user } = await requirePermission(ctx, RESOURCE[type], 'delete');
    const usedTx = await ctx.db.query('transactions').withIndex('by_contact', q => q.eq('contactId', id)).first();
    const usedJl = await ctx.db.query('journalLines').withIndex('by_contact', q => q.eq('contactId', id)).first();
    if (usedTx || usedJl) throw new ConvexError(`${NOUN[type]} sudah memiliki transaksi dan tidak dapat dihapus. Nonaktifkan saja.`);
    await ctx.db.delete(id);
    await audit(ctx, user._id, 'delete', type, id, { code: row.code, name: row.name });
  },
});
