import { query, mutation, internalMutation } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { Id } from './_generated/dataModel';
import {
  getActiveUserOrNull, loadAccessProfile, requirePermission, requireAdministrator,
  generateActivationCode, sha256Hex, normalizeEmail, isPlausibleEmail,
} from './lib';
import { MutationCtx } from './_generated/server';

const ACTIVATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Profil pengguna yang sedang login + hak aksesnya. null jika belum login. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getActiveUserOrNull(ctx);
    if (!user) return null;
    const profile = await loadAccessProfile(ctx, user);
    const group = user.accessGroupId ? await ctx.db.get(user.accessGroupId) : null;
    const company = await ctx.db.query('companySettings').first();
    return {
      id: user._id, name: user.name ?? user.email ?? 'Pengguna', email: user.email ?? '',
      accessType: user.accessType, accessGroupName: group?.name ?? null,
      modules: profile?.modules ?? [], permissions: profile?.permissions ?? [],
      companyName: company?.name ?? 'NB ERP',
    };
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, 'perusahaan.pengguna', 'view');
    const users = await ctx.db.query('users').collect();
    const groups = new Map((await ctx.db.query('accessGroups').collect()).map(g => [g._id, g.name]));
    return users
      .map(u => ({
        id: u._id, name: u.name ?? '', email: u.email ?? '', accessType: u.accessType,
        accessGroupId: u.accessGroupId ?? null,
        accessGroupName: u.accessGroupId ? groups.get(u.accessGroupId) ?? null : null,
        isActive: u.isActive, status: !u.isActive ? 'nonaktif' : u.activatedAt ? 'aktif' : 'menunggu_aktivasi',
        createdAt: u.createdAt,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  },
});

async function activeAdminCount(ctx: MutationCtx) {
  const admins = await ctx.db.query('users').collect();
  return admins.filter(u => u.accessType === 'administrator' && u.isActive).length;
}

async function revokeAllSessions(ctx: MutationCtx, userId: Id<'users'>) {
  const sessions = await ctx.db.query('authSessions').withIndex('userId', q => q.eq('userId', userId)).collect();
  for (const s of sessions) {
    const tokens = await ctx.db.query('authRefreshTokens').withIndex('sessionId', q => q.eq('sessionId', s._id)).collect();
    for (const t of tokens) await ctx.db.delete(t._id);
    await ctx.db.delete(s._id);
  }
}

async function assertValidGroup(ctx: MutationCtx, accessType: 'administrator' | 'operator', groupId?: Id<'accessGroups'>) {
  if (accessType === 'operator') {
    if (!groupId) throw new ConvexError('Pengguna Operator wajib memiliki Akses Grup.');
    if (!(await ctx.db.get(groupId))) throw new ConvexError('Akses Grup tidak ditemukan.');
  }
}

async function audit(ctx: MutationCtx, actorId: Id<'users'>, action: string, entityId: string, before?: unknown, after?: unknown) {
  await ctx.db.insert('auditLogs', {
    actorId, action, entityType: 'user', entityId,
    beforeJson: before === undefined ? undefined : JSON.stringify(before),
    afterJson: after === undefined ? undefined : JSON.stringify(after), createdAt: Date.now(),
  });
}

/** Mendaftarkan pengguna baru. Kode aktivasi hanya ditampilkan SEKALI. */
export const create = mutation({
  args: {
    name: v.string(), email: v.string(),
    accessType: v.union(v.literal('administrator'), v.literal('operator')),
    accessGroupId: v.optional(v.id('accessGroups')),
  },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, 'perusahaan.pengguna', 'create');
    if (args.accessType === 'administrator' && user.accessType !== 'administrator')
      throw new ConvexError('Hanya administrator yang dapat membuat administrator lain.');
    const name = args.name.trim();
    const email = normalizeEmail(args.email);
    if (!name) throw new ConvexError('Nama wajib diisi.');
    if (!isPlausibleEmail(email)) throw new ConvexError('Format email tidak valid.');
    if (await ctx.db.query('users').withIndex('email', q => q.eq('email', email)).first())
      throw new ConvexError('Email sudah terdaftar.');
    await assertValidGroup(ctx, args.accessType, args.accessGroupId);
    const code = generateActivationCode();
    const now = Date.now();
    const id = await ctx.db.insert('users', {
      name, email, accessType: args.accessType,
      accessGroupId: args.accessType === 'operator' ? args.accessGroupId : undefined,
      isActive: true, activationHash: await sha256Hex(code), activationExpiresAt: now + ACTIVATION_TTL_MS,
      createdBy: user._id, createdAt: now,
    });
    await audit(ctx, user._id, 'create', id, undefined, { email, accessType: args.accessType });
    return { userId: id, activationCode: code, expiresAt: now + ACTIVATION_TTL_MS };
  },
});

export const update = mutation({
  args: {
    id: v.id('users'), name: v.string(),
    accessType: v.union(v.literal('administrator'), v.literal('operator')),
    accessGroupId: v.optional(v.id('accessGroups')),
  },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, 'perusahaan.pengguna', 'update');
    const target = await ctx.db.get(args.id);
    if (!target) throw new ConvexError('Pengguna tidak ditemukan.');
    const touchesAdmin = target.accessType === 'administrator' || args.accessType === 'administrator';
    if (touchesAdmin && user.accessType !== 'administrator')
      throw new ConvexError('Hanya administrator yang dapat mengubah akses administrator.');
    const name = args.name.trim();
    if (!name) throw new ConvexError('Nama wajib diisi.');
    await assertValidGroup(ctx, args.accessType, args.accessGroupId);
    if (target.accessType === 'administrator' && args.accessType !== 'administrator' && target.isActive
        && (await activeAdminCount(ctx)) <= 1)
      throw new ConvexError('Tidak dapat menurunkan administrator terakhir.');
    await ctx.db.patch(args.id, {
      name, accessType: args.accessType,
      accessGroupId: args.accessType === 'operator' ? args.accessGroupId : undefined,
    });
    // Hak akses berubah → paksa login ulang agar efektif seketika di sisi klien.
    if (target.accessType !== args.accessType || target.accessGroupId !== args.accessGroupId)
      await revokeAllSessions(ctx, args.id);
    await audit(ctx, user._id, 'update', args.id,
      { name: target.name, accessType: target.accessType, accessGroupId: target.accessGroupId },
      { name, accessType: args.accessType, accessGroupId: args.accessGroupId });
  },
});

export const setActive = mutation({
  args: { id: v.id('users'), isActive: v.boolean() },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, 'perusahaan.pengguna', 'update');
    const target = await ctx.db.get(args.id);
    if (!target) throw new ConvexError('Pengguna tidak ditemukan.');
    if (target._id === user._id && !args.isActive) throw new ConvexError('Anda tidak dapat menonaktifkan akun sendiri.');
    if (target.accessType === 'administrator' && user.accessType !== 'administrator')
      throw new ConvexError('Hanya administrator yang dapat mengubah status administrator.');
    if (!args.isActive && target.accessType === 'administrator' && target.isActive && (await activeAdminCount(ctx)) <= 1)
      throw new ConvexError('Tidak dapat menonaktifkan administrator terakhir.');
    await ctx.db.patch(args.id, { isActive: args.isActive });
    if (!args.isActive) await revokeAllSessions(ctx, args.id);
    await audit(ctx, user._id, args.isActive ? 'activate_user' : 'deactivate_user', args.id,
      { isActive: target.isActive }, { isActive: args.isActive });
  },
});

/** Reset akses: hapus kredensial lama, terbitkan kode aktivasi baru (admin saja). */
export const resetAccess = mutation({
  args: { id: v.id('users') },
  handler: async (ctx, args) => {
    const admin = await requireAdministrator(ctx);
    const target = await ctx.db.get(args.id);
    if (!target) throw new ConvexError('Pengguna tidak ditemukan.');
    if (target._id === admin._id) throw new ConvexError('Gunakan menu Ganti Kata Sandi untuk akun sendiri.');
    const out = await issueActivation(ctx, args.id);
    await audit(ctx, admin._id, 'reset_access', args.id);
    return out;
  },
});

async function issueActivation(ctx: MutationCtx, userId: Id<'users'>) {
  const accounts = await ctx.db.query('authAccounts').withIndex('userIdAndProvider', q => q.eq('userId', userId)).collect();
  for (const a of accounts) await ctx.db.delete(a._id);
  await revokeAllSessions(ctx, userId);
  const code = generateActivationCode();
  const expiresAt = Date.now() + ACTIVATION_TTL_MS;
  await ctx.db.patch(userId, {
    activatedAt: undefined, activationHash: await sha256Hex(code), activationExpiresAt: expiresAt,
  });
  return { userId, activationCode: code, expiresAt };
}

/**
 * Pemulihan oleh PEMILIK deployment (bukan dapat dipanggil dari web/klien):
 *   npx convex run users:recoverByEmail '{"email":"admin@perusahaan.co.id"}'
 * Dipakai bila satu-satunya administrator kehilangan akses.
 */
export const recoverByEmail = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const email = normalizeEmail(args.email);
    const target = await ctx.db.query('users').withIndex('email', q => q.eq('email', email)).unique();
    if (!target) throw new ConvexError('Email tidak ditemukan.');
    if (!target.isActive) await ctx.db.patch(target._id, { isActive: true });
    const out = await issueActivation(ctx, target._id);
    await ctx.db.insert('auditLogs', { actorId: target._id, action: 'recover_access', entityType: 'user', entityId: target._id, createdAt: Date.now() });
    return out;
  },
});
