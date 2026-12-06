import { query, mutation } from './_generated/server';
import { Doc, Id } from './_generated/dataModel';
import { v, ConvexError } from 'convex/values';
import { requireAnyPermission, isPlausibleEmail } from './lib';
import { audit } from './codes';
import { cleanOptional } from './masterValidation';

// v1.10 — Kontak Person & Alamat Pengiriman.
// Keduanya milik satu kontak (pelanggan/pemasok). Izin mengikuti master kontaknya:
// data pelanggan memakai penjualan.pelanggan, data pemasok memakai pembelian.pemasok.
const RES: Record<'customer' | 'supplier', string> = { customer: 'penjualan.pelanggan', supplier: 'pembelian.pemasok' };

async function contactOf(ctx: any, id: Id<'contacts'>, type: 'customer' | 'supplier') {
  const c = await ctx.db.get(id);
  if (!c || c.type !== type) throw new ConvexError(type === 'customer' ? 'Pelanggan tidak valid.' : 'Pemasok tidak valid.');
  return c as Doc<'contacts'>;
}

async function checkAccess(ctx: any, contactId: Id<'contacts'>, action: 'view' | 'create' | 'update' | 'delete') {
  const c = await ctx.db.get(contactId);
  if (!c) throw new ConvexError('Kontak tidak ditemukan.');
  const res = RES[c.type === 'supplier' ? 'supplier' : 'customer'];
  return await requireAnyPermission(ctx, [[res, action]]);
}

/* ---------------- Kontak Person ---------------- */

export const listPersons = query({
  args: { contactId: v.optional(v.id('contacts')), includeInactive: v.optional(v.boolean()) },
  handler: async (ctx, { contactId, includeInactive }) => {
    await requireAnyPermission(ctx, [['penjualan.pelanggan', 'view'], ['pembelian.pemasok', 'view']]);
    const rows = contactId
      ? await ctx.db.query('contactPersons').withIndex('by_contact', q => q.eq('contactId', contactId)).collect()
      : await ctx.db.query('contactPersons').collect();
    const contacts = new Map((await ctx.db.query('contacts').collect()).map(c => [c._id, c]));
    return rows
      .filter(r => includeInactive || r.isActive)
      .map(r => {
        const c = contacts.get(r.contactId);
        return { ...r, contactName: c?.name ?? '-', contactCode: c?.code ?? '-', contactType: c?.type ?? '-' };
      })
      .sort((a, b) => a.contactName.localeCompare(b.contactName, 'id') || a.name.localeCompare(b.name, 'id'));
  },
});

export const createPerson = mutation({
  args: {
    contactId: v.id('contacts'), name: v.string(), position: v.optional(v.string()),
    phone: v.optional(v.string()), email: v.optional(v.string()), isPrimary: v.optional(v.boolean()),
  },
  handler: async (ctx, a) => {
    const { user } = await checkAccess(ctx, a.contactId, 'create');
    const name = a.name.trim();
    if (!name) throw new ConvexError('Nama kontak person wajib diisi.');
    if (name.length > 120) throw new ConvexError('Nama maksimal 120 karakter.');
    const email = cleanOptional(a.email, 254);
    if (email && !isPlausibleEmail(email)) throw new ConvexError('Format email tidak valid.');
    const isPrimary = !!a.isPrimary;
    const id = await ctx.db.insert('contactPersons', {
      contactId: a.contactId, name, position: cleanOptional(a.position, 80),
      phone: cleanOptional(a.phone, 40), email, isPrimary, isActive: true,
    });
    // Hanya satu kontak utama per kontak induk.
    if (isPrimary) {
      const rows = await ctx.db.query('contactPersons').withIndex('by_contact', q => q.eq('contactId', a.contactId)).collect();
      for (const r of rows) if (r._id !== id && r.isPrimary) await ctx.db.patch(r._id, { isPrimary: false });
    }
    await audit(ctx, user._id, 'create', 'contact_person', id, undefined, { name, contactId: a.contactId });
    return id;
  },
});

export const updatePerson = mutation({
  args: {
    id: v.id('contactPersons'), name: v.string(), position: v.optional(v.string()),
    phone: v.optional(v.string()), email: v.optional(v.string()), isPrimary: v.optional(v.boolean()),
  },
  handler: async (ctx, a) => {
    const row = await ctx.db.get(a.id);
    if (!row) throw new ConvexError('Kontak person tidak ditemukan.');
    const { user } = await checkAccess(ctx, row.contactId, 'update');
    const name = a.name.trim();
    if (!name) throw new ConvexError('Nama kontak person wajib diisi.');
    const email = cleanOptional(a.email, 254);
    if (email && !isPlausibleEmail(email)) throw new ConvexError('Format email tidak valid.');
    const isPrimary = !!a.isPrimary;
    await ctx.db.patch(a.id, {
      name, position: cleanOptional(a.position, 80), phone: cleanOptional(a.phone, 40), email, isPrimary,
    });
    if (isPrimary) {
      const rows = await ctx.db.query('contactPersons').withIndex('by_contact', q => q.eq('contactId', row.contactId)).collect();
      for (const r of rows) if (r._id !== a.id && r.isPrimary) await ctx.db.patch(r._id, { isPrimary: false });
    }
    await audit(ctx, user._id, 'update', 'contact_person', a.id, { name: row.name }, { name });
  },
});

export const setPersonActive = mutation({
  args: { id: v.id('contactPersons'), isActive: v.boolean() },
  handler: async (ctx, { id, isActive }) => {
    const row = await ctx.db.get(id);
    if (!row) throw new ConvexError('Kontak person tidak ditemukan.');
    const { user } = await checkAccess(ctx, row.contactId, 'update');
    await ctx.db.patch(id, { isActive });
    await audit(ctx, user._id, isActive ? 'activate' : 'deactivate', 'contact_person', id);
  },
});

export const removePerson = mutation({
  args: { id: v.id('contactPersons') },
  handler: async (ctx, { id }) => {
    const row = await ctx.db.get(id);
    if (!row) throw new ConvexError('Kontak person tidak ditemukan.');
    const { user } = await checkAccess(ctx, row.contactId, 'delete');
    await ctx.db.delete(id);
    await audit(ctx, user._id, 'delete', 'contact_person', id, { name: row.name });
  },
});

/* ---------------- Alamat Pengiriman ---------------- */

export const listAddresses = query({
  args: { contactId: v.optional(v.id('contacts')), includeInactive: v.optional(v.boolean()) },
  handler: async (ctx, { contactId, includeInactive }) => {
    await requireAnyPermission(ctx, [['penjualan.pelanggan', 'view'], ['pembelian.pemasok', 'view']]);
    const rows = contactId
      ? await ctx.db.query('shippingAddresses').withIndex('by_contact', q => q.eq('contactId', contactId)).collect()
      : await ctx.db.query('shippingAddresses').collect();
    const contacts = new Map((await ctx.db.query('contacts').collect()).map(c => [c._id, c]));
    return rows
      .filter(r => includeInactive || r.isActive)
      .map(r => {
        const c = contacts.get(r.contactId);
        return { ...r, contactName: c?.name ?? '-', contactCode: c?.code ?? '-' };
      })
      .sort((a, b) => a.contactName.localeCompare(b.contactName, 'id') || a.label.localeCompare(b.label, 'id'));
  },
});

export const createAddress = mutation({
  args: {
    contactId: v.id('contacts'), label: v.string(), recipient: v.optional(v.string()),
    phone: v.optional(v.string()), address: v.string(), city: v.optional(v.string()), isDefault: v.optional(v.boolean()),
  },
  handler: async (ctx, a) => {
    const { user } = await checkAccess(ctx, a.contactId, 'create');
    const label = a.label.trim(), address = a.address.trim();
    if (!label) throw new ConvexError('Label alamat wajib diisi (mis. Kantor Pusat, Gudang Bandung).');
    if (!address) throw new ConvexError('Alamat wajib diisi.');
    if (address.length > 500) throw new ConvexError('Alamat maksimal 500 karakter.');
    const isDefault = !!a.isDefault;
    const id = await ctx.db.insert('shippingAddresses', {
      contactId: a.contactId, label, recipient: cleanOptional(a.recipient, 120),
      phone: cleanOptional(a.phone, 40), address, city: cleanOptional(a.city, 80), isDefault, isActive: true,
    });
    if (isDefault) {
      const rows = await ctx.db.query('shippingAddresses').withIndex('by_contact', q => q.eq('contactId', a.contactId)).collect();
      for (const r of rows) if (r._id !== id && r.isDefault) await ctx.db.patch(r._id, { isDefault: false });
    }
    await audit(ctx, user._id, 'create', 'shipping_address', id, undefined, { label, contactId: a.contactId });
    return id;
  },
});

export const updateAddress = mutation({
  args: {
    id: v.id('shippingAddresses'), label: v.string(), recipient: v.optional(v.string()),
    phone: v.optional(v.string()), address: v.string(), city: v.optional(v.string()), isDefault: v.optional(v.boolean()),
  },
  handler: async (ctx, a) => {
    const row = await ctx.db.get(a.id);
    if (!row) throw new ConvexError('Alamat pengiriman tidak ditemukan.');
    const { user } = await checkAccess(ctx, row.contactId, 'update');
    const label = a.label.trim(), address = a.address.trim();
    if (!label || !address) throw new ConvexError('Label dan alamat wajib diisi.');
    if (address.length > 500) throw new ConvexError('Alamat maksimal 500 karakter.');
    const isDefault = !!a.isDefault;
    await ctx.db.patch(a.id, {
      label, recipient: cleanOptional(a.recipient, 120), phone: cleanOptional(a.phone, 40),
      address, city: cleanOptional(a.city, 80), isDefault,
    });
    if (isDefault) {
      const rows = await ctx.db.query('shippingAddresses').withIndex('by_contact', q => q.eq('contactId', row.contactId)).collect();
      for (const r of rows) if (r._id !== a.id && r.isDefault) await ctx.db.patch(r._id, { isDefault: false });
    }
    await audit(ctx, user._id, 'update', 'shipping_address', a.id, { label: row.label }, { label });
  },
});

export const setAddressActive = mutation({
  args: { id: v.id('shippingAddresses'), isActive: v.boolean() },
  handler: async (ctx, { id, isActive }) => {
    const row = await ctx.db.get(id);
    if (!row) throw new ConvexError('Alamat pengiriman tidak ditemukan.');
    const { user } = await checkAccess(ctx, row.contactId, 'update');
    await ctx.db.patch(id, { isActive });
    await audit(ctx, user._id, isActive ? 'activate' : 'deactivate', 'shipping_address', id);
  },
});

export const removeAddress = mutation({
  args: { id: v.id('shippingAddresses') },
  handler: async (ctx, { id }) => {
    const row = await ctx.db.get(id);
    if (!row) throw new ConvexError('Alamat pengiriman tidak ditemukan.');
    const { user } = await checkAccess(ctx, row.contactId, 'delete');
    await ctx.db.delete(id);
    await audit(ctx, user._id, 'delete', 'shipping_address', id, { label: row.label });
  },
});

/** Pilihan kontak untuk formulir kontak person/alamat. */
export const contactOptions = query({
  args: {},
  handler: async (ctx) => {
    await requireAnyPermission(ctx, [['penjualan.pelanggan', 'view'], ['pembelian.pemasok', 'view']]);
    return (await ctx.db.query('contacts').collect())
      .filter(c => c.isActive)
      .map(c => ({ id: c._id, code: c.code, name: c.name, type: c.type }))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  },
});
