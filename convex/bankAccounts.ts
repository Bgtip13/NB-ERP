// Master Akun Kas & Bank: menautkan akun aset buku besar dengan nama, jenis, dan nomor rekening.
import { query, mutation } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission, getActiveUserOrNull } from './lib';
import { audit } from './codes';
import { cleanOptional } from './masterValidation';
import { isControlCode } from './cashMath';

const R = 'kas_bank.akun_kas_bank';
const kindV = v.union(v.literal('cash'), v.literal('bank'));

async function balanceOf(ctx: any, accountId: any): Promise<number> {
  const lines = await ctx.db.query('journalLines').withIndex('by_account', (q: any) => q.eq('accountId', accountId)).collect();
  return lines.reduce((s: number, l: any) => s + l.debitMinor - l.creditMinor, 0);
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, R, 'view');
    const rows = await ctx.db.query('bankAccounts').collect();
    const out = [];
    for (const r of rows) {
      const acc = await ctx.db.get(r.accountId);
      out.push({ ...r, accountCode: acc?.code ?? '-', accountName: acc?.name ?? '-', balanceMinor: await balanceOf(ctx, r.accountId) });
    }
    return out.sort((a, b) => a.accountCode.localeCompare(b.accountCode));
  },
});

/** Akun aset aktif yang belum ditautkan — pilihan pada form Akun Kas & Bank baru. */
export const linkableAccounts = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, R, 'create');
    const linked = new Set((await ctx.db.query('bankAccounts').collect()).map(b => b.accountId));
    return (await ctx.db.query('accounts').withIndex('by_code').collect())
      .filter(a => a.isActive && a.type === 'asset' && !isControlCode(a.code) && !linked.has(a._id))
      .map(a => ({ id: a._id, code: a.code, name: a.name }));
  },
});

/** Pemilih akun kas/bank di form transaksi; cukup login + izin salah satu dokumen kas. */
export const options = query({
  args: {},
  handler: async (ctx) => {
    const user = await getActiveUserOrNull(ctx);
    if (!user) throw new ConvexError('Silakan login untuk melanjutkan.');
    let ok = false;
    for (const res of [R, 'kas_bank.penerimaan', 'kas_bank.pembayaran', 'kas_bank.transfer_bank', 'kas_bank.rekonsiliasi', 'laporan.laporan_keuangan']) {
      try { await requirePermission(ctx, res, 'view'); ok = true; break; } catch { /* coba izin berikutnya */ }
    }
    if (!ok) throw new ConvexError('Anda tidak memiliki hak akses untuk tindakan ini.');
    const rows = (await ctx.db.query('bankAccounts').collect()).filter(r => r.isActive);
    const out = [];
    for (const r of rows) { const a = await ctx.db.get(r.accountId); out.push({ id: r.accountId, name: r.name, kind: r.kind, code: a?.code ?? '' }); }
    return out.sort((a, b) => a.code.localeCompare(b.code));
  },
});

function clean(args: { name: string; bankName?: string; accountNumber?: string }) {
  const name = args.name.trim();
  if (!name) throw new ConvexError('Nama akun kas/bank wajib diisi.');
  if (name.length > 80) throw new ConvexError('Nama maksimal 80 karakter.');
  const bankName = cleanOptional(args.bankName, 60), accountNumber = cleanOptional(args.accountNumber, 40);
  return { name, bankName, accountNumber };
}

export const create = mutation({
  args: { accountId: v.id('accounts'), kind: kindV, name: v.string(), bankName: v.optional(v.string()), accountNumber: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, R, 'create');
    const acc = await ctx.db.get(args.accountId);
    if (!acc || !acc.isActive || acc.type !== 'asset') throw new ConvexError('Pilih akun aset yang aktif.');
    if (isControlCode(acc.code)) throw new ConvexError('Akun piutang, persediaan, dan utang usaha tidak dapat dijadikan akun kas/bank.');
    if (await ctx.db.query('bankAccounts').withIndex('by_account', q => q.eq('accountId', args.accountId)).first()) throw new ConvexError('Akun buku besar ini sudah ditautkan sebagai akun kas/bank.');
    const c = clean(args);
    const id = await ctx.db.insert('bankAccounts', { accountId: args.accountId, kind: args.kind, ...c, isActive: true });
    await audit(ctx, user._id, 'create', 'bankAccount', id, undefined, { accountCode: acc.code, ...c, kind: args.kind });
    return id;
  },
});

export const update = mutation({
  args: { id: v.id('bankAccounts'), kind: kindV, name: v.string(), bankName: v.optional(v.string()), accountNumber: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, R, 'update');
    const row = await ctx.db.get(args.id);
    if (!row) throw new ConvexError('Akun kas/bank tidak ditemukan.');
    const c = clean(args);
    await ctx.db.patch(args.id, { kind: args.kind, ...c });
    await audit(ctx, user._id, 'update', 'bankAccount', args.id, { name: row.name, kind: row.kind }, { ...c, kind: args.kind });
  },
});

export const setActive = mutation({
  args: { id: v.id('bankAccounts'), isActive: v.boolean() },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, R, 'update');
    const row = await ctx.db.get(args.id);
    if (!row) throw new ConvexError('Akun kas/bank tidak ditemukan.');
    await ctx.db.patch(args.id, { isActive: args.isActive });
    await audit(ctx, user._id, args.isActive ? 'activate' : 'deactivate', 'bankAccount', args.id, { isActive: row.isActive }, { isActive: args.isActive });
  },
});

export const remove = mutation({
  args: { id: v.id('bankAccounts') },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, R, 'delete');
    const row = await ctx.db.get(args.id);
    if (!row) throw new ConvexError('Akun kas/bank tidak ditemukan.');
    if (await ctx.db.query('journalLines').withIndex('by_account', q => q.eq('accountId', row.accountId)).first())
      throw new ConvexError('Akun ini sudah memiliki transaksi dan tidak dapat dihapus. Nonaktifkan saja.');
    await ctx.db.delete(args.id);
    await audit(ctx, user._id, 'delete', 'bankAccount', args.id, { name: row.name }, undefined);
  },
});
