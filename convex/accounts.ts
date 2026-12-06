import { query, mutation } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission } from './lib';

const ACCOUNT_TYPES = ['asset', 'liability', 'equity', 'income', 'expense'] as const;
const isAccountType = (t: string) => (ACCOUNT_TYPES as readonly string[]).includes(t);
const normalFor = (type: string) => (['asset', 'expense'].includes(type) ? 'debit' : 'credit');

export const list = query({
  args: { search: v.optional(v.string()), activeOnly: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, 'buku_besar.daftar_akun', 'view');
    const rows = await ctx.db.query('accounts').withIndex('by_code').collect();
    const term = (args.search || '').trim().toLowerCase();
    return rows.filter(a => (!args.activeOnly || a.isActive) &&
      (!term || a.code.toLowerCase().includes(term) || a.name.toLowerCase().includes(term)))
      .sort((a, b) => a.code.localeCompare(b.code, 'id'));
  },
});

export const create = mutation({
  args: {
    code: v.string(), name: v.string(),
    type: v.union(v.literal('asset'), v.literal('liability'), v.literal('equity'), v.literal('income'), v.literal('expense')),
    parentId: v.optional(v.id('accounts')), isControl: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, 'buku_besar.daftar_akun', 'create');
    const code = args.code.trim();
    const name = args.name.trim();
    if (!code || !name) throw new ConvexError('Kode dan nama akun wajib diisi.');
    if (!isAccountType(args.type)) throw new ConvexError('Jenis akun tidak valid.');
    const duplicate = await ctx.db.query('accounts').withIndex('by_code', q => q.eq('code', code)).unique();
    if (duplicate) throw new ConvexError('Kode akun sudah digunakan.');
    if (args.parentId) {
      const parent = await ctx.db.get(args.parentId);
      if (!parent || !parent.isActive) throw new ConvexError('Akun induk tidak valid.');
    }
    const id = await ctx.db.insert('accounts', {
      code, name, type: args.type, normalBalance: normalFor(args.type), parentId: args.parentId,
      isControl: args.isControl, isActive: true,
    });
    await ctx.db.insert('auditLogs', {
      actorId: user._id, action: 'create', entityType: 'account',
      entityId: id, afterJson: JSON.stringify({ code, name, type: args.type }), createdAt: Date.now(),
    });
    return id;
  },
});

/** Mengubah kode, nama, induk, jenis, dan status akun kontrol. Jenis terkunci bila akun sudah dipakai jurnal. */
export const update = mutation({
  args: {
    id: v.id('accounts'), code: v.string(), name: v.string(),
    type: v.union(v.literal('asset'), v.literal('liability'), v.literal('equity'), v.literal('income'), v.literal('expense')),
    parentId: v.optional(v.id('accounts')), isControl: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, 'buku_besar.daftar_akun', 'update');
    const account = await ctx.db.get(args.id);
    if (!account) throw new ConvexError('Akun tidak ditemukan.');
    const code = args.code.trim();
    const name = args.name.trim();
    if (!code || !name) throw new ConvexError('Kode dan nama akun wajib diisi.');
    if (!isAccountType(args.type)) throw new ConvexError('Jenis akun tidak valid.');
    const duplicate = await ctx.db.query('accounts').withIndex('by_code', q => q.eq('code', code)).unique();
    if (duplicate && duplicate._id !== args.id) throw new ConvexError('Kode akun sudah digunakan.');
    if (args.parentId) {
      if (args.parentId === args.id) throw new ConvexError('Akun tidak boleh menjadi induk dirinya sendiri.');
      const parent = await ctx.db.get(args.parentId);
      if (!parent || !parent.isActive) throw new ConvexError('Akun induk tidak valid.');
      // Tolak siklus: telusuri rantai induk dari induk baru.
      let cursor: typeof parent | null = parent;
      for (let i = 0; cursor && i < 20; i++) {
        if (cursor._id === args.id) throw new ConvexError('Akun induk membentuk siklus.');
        cursor = cursor.parentId ? await ctx.db.get(cursor.parentId) : null;
      }
    }
    if (args.type !== account.type) {
      const used = await ctx.db.query('journalLines').withIndex('by_account', q => q.eq('accountId', args.id)).first();
      if (used) throw new ConvexError('Jenis akun tidak dapat diubah karena akun sudah dipakai dalam jurnal.');
    }
    await ctx.db.patch(args.id, {
      code, name, type: args.type, parentId: args.parentId, isControl: args.isControl,
      normalBalance: normalFor(args.type),
    });
    await ctx.db.insert('auditLogs', {
      actorId: user._id, action: 'update', entityType: 'account', entityId: args.id,
      beforeJson: JSON.stringify({ code: account.code, name: account.name, type: account.type, parentId: account.parentId, isControl: account.isControl }),
      afterJson: JSON.stringify({ code, name, type: args.type, parentId: args.parentId, isControl: args.isControl }),
      createdAt: Date.now(),
    });
  },
});

export const remove = mutation({
  args: { id: v.id('accounts') },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, 'buku_besar.daftar_akun', 'delete');
    const account = await ctx.db.get(args.id);
    if (!account) throw new ConvexError('Akun tidak ditemukan.');
    if (await ctx.db.query('journalLines').withIndex('by_account', q => q.eq('accountId', args.id)).first())
      throw new ConvexError('Akun sudah dipakai dalam jurnal. Nonaktifkan saja agar riwayat tetap utuh.');
    if (await ctx.db.query('accounts').withIndex('by_parent', q => q.eq('parentId', args.id)).first())
      throw new ConvexError('Akun masih menjadi induk akun lain.');
    if (await ctx.db.query('bankAccounts').withIndex('by_account', q => q.eq('accountId', args.id)).first())
      throw new ConvexError('Akun ditautkan sebagai Akun Kas & Bank. Lepaskan tautannya terlebih dahulu.');
    const items = await ctx.db.query('items').collect();
    if (items.some(i => i.incomeAccountId === args.id || i.expenseAccountId === args.id || i.inventoryAccountId === args.id))
      throw new ConvexError('Akun dipakai oleh Barang & Jasa. Ganti akun pada barang tersebut terlebih dahulu.');
    const cashLines = await ctx.db.query('cashLines').collect();
    if (cashLines.some(l => l.accountId === args.id))
      throw new ConvexError('Akun dipakai pada dokumen penerimaan/pembayaran. Nonaktifkan saja.');
    await ctx.db.delete(args.id);
    await ctx.db.insert('auditLogs', {
      actorId: user._id, action: 'delete', entityType: 'account', entityId: args.id,
      beforeJson: JSON.stringify({ code: account.code, name: account.name, type: account.type }), createdAt: Date.now(),
    });
  },
});

export const setActive = mutation({
  args: { id: v.id('accounts'), isActive: v.boolean() },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, 'buku_besar.daftar_akun', 'update');
    const account = await ctx.db.get(args.id);
    if (!account) throw new ConvexError('Akun tidak ditemukan.');
    const used = await ctx.db.query('journalLines').withIndex('by_account', q => q.eq('accountId', args.id)).first();
    if (!args.isActive && used) throw new ConvexError('Akun sudah digunakan dalam jurnal dan tidak dapat dinonaktifkan.');
    await ctx.db.patch(args.id, { isActive: args.isActive });
    await ctx.db.insert('auditLogs', {
      actorId: user._id, action: args.isActive ? 'activate' : 'deactivate',
      entityType: 'account', entityId: args.id, beforeJson: JSON.stringify({ isActive: account.isActive }),
      afterJson: JSON.stringify({ isActive: args.isActive }), createdAt: Date.now(),
    });
  },
});

export const seedIndonesiaDefault = mutation({
  args: {},
  handler: async (ctx) => {
    const { user } = await requirePermission(ctx, 'buku_besar.daftar_akun', 'create');
    const existing = await ctx.db.query('accounts').first();
    if (existing) throw new ConvexError('Daftar akun sudah berisi data. Seed hanya dapat dijalankan pada perusahaan baru.');
    const defaults = [
      ['1000', 'ASET', 'asset'], ['1100', 'Kas dan Setara Kas', 'asset'], ['1110', 'Kas Kecil', 'asset'], ['1120', 'Bank', 'asset'],
      ['1200', 'Piutang Usaha', 'asset'], ['1300', 'Persediaan Barang Dagang', 'asset'], ['1400', 'Pajak Dibayar di Muka', 'asset'], ['1450', 'Uang Muka Pemasok', 'asset'],
      ['1500', 'Aset Tetap', 'asset'], ['1590', 'Akumulasi Penyusutan', 'asset'],
      ['2000', 'LIABILITAS', 'liability'],       ['2100', 'Utang Usaha', 'liability'], ['2150', 'Barang Diterima Belum Difakturkan', 'liability'], ['2200', 'Utang Pajak', 'liability'], ['2300', 'Beban Akrual', 'liability'], ['2400', 'Uang Muka Pelanggan', 'liability'],
      ['3000', 'EKUITAS', 'equity'], ['3100', 'Modal Pemilik', 'equity'], ['3200', 'Saldo Laba', 'equity'],
      ['4000', 'PENDAPATAN', 'income'], ['4100', 'Penjualan', 'income'], ['4200', 'Pendapatan Jasa', 'income'], ['4900', 'Pendapatan Lain-lain', 'income'],
      ['5000', 'HARGA POKOK PENJUALAN', 'expense'], ['5100', 'Harga Pokok Penjualan', 'expense'],
      ['6000', 'BEBAN OPERASIONAL', 'expense'], ['6100', 'Beban Gaji', 'expense'], ['6200', 'Beban Sewa', 'expense'], ['6300', 'Beban Utilitas', 'expense'], ['6400', 'Beban Penyusutan', 'expense'], ['6900', 'Beban Lain-lain', 'expense'],
    ] as const;
    const now = Date.now();
    for (const [code, name, type] of defaults) {
      const id = await ctx.db.insert('accounts', {
        code, name, type, normalBalance: normalFor(type), isControl: false, isActive: true,
      });
      await ctx.db.insert('auditLogs', {
        actorId: user._id, action: 'seed', entityType: 'account', entityId: id,
        afterJson: JSON.stringify({ code, name, type }), createdAt: now,
      });
    }
    return defaults.length;
  },
});
