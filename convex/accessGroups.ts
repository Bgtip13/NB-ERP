import { query, mutation } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission } from './lib';
import { SECTION_KEYS, normalizePermissions as normalizeRaw } from './permissionCatalog';

function normalizePermissions(input: Parameters<typeof normalizeRaw>[0]) {
  try { return normalizeRaw(input); } catch (e) { throw new ConvexError((e as Error).message); }
}

const permissionValidator = v.object({
  resource: v.string(), canView: v.boolean(), canCreate: v.boolean(),
  canUpdate: v.boolean(), canDelete: v.boolean(),
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, 'perusahaan.akses_grup', 'view');
    const groups = await ctx.db.query('accessGroups').collect();
    const users = await ctx.db.query('users').collect();
    return groups.map(g => ({ ...g, userCount: users.filter(u => u.accessGroupId === g._id).length }))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  },
});

function cleanModules(modules: string[]) {
  const unique = Array.from(new Set(modules));
  for (const m of unique) if (!SECTION_KEYS.has(m)) throw new ConvexError(`Modul tidak dikenal: ${m}`);
  return unique;
}

export const create = mutation({
  args: { name: v.string(), description: v.optional(v.string()), modules: v.array(v.string()), permissions: v.array(permissionValidator) },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, 'perusahaan.akses_grup', 'create');
    const name = args.name.trim();
    if (!name) throw new ConvexError('Nama Akses Grup wajib diisi.');
    if (await ctx.db.query('accessGroups').withIndex('by_name', q => q.eq('name', name)).first())
      throw new ConvexError('Nama Akses Grup sudah digunakan.');
    const modules = cleanModules(args.modules);
    const permissions = normalizePermissions(args.permissions);
    const id = await ctx.db.insert('accessGroups', {
      name, description: args.description?.trim() || undefined, modules, permissions, isSystem: false, updatedAt: Date.now(),
    });
    await ctx.db.insert('auditLogs', { actorId: user._id, action: 'create', entityType: 'accessGroup', entityId: id, afterJson: JSON.stringify({ name, modules, permissions }), createdAt: Date.now() });
    return id;
  },
});

export const update = mutation({
  args: { id: v.id('accessGroups'), name: v.string(), description: v.optional(v.string()), modules: v.array(v.string()), permissions: v.array(permissionValidator) },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, 'perusahaan.akses_grup', 'update');
    const group = await ctx.db.get(args.id);
    if (!group) throw new ConvexError('Akses Grup tidak ditemukan.');
    const name = args.name.trim();
    if (!name) throw new ConvexError('Nama Akses Grup wajib diisi.');
    const same = await ctx.db.query('accessGroups').withIndex('by_name', q => q.eq('name', name)).first();
    if (same && same._id !== args.id) throw new ConvexError('Nama Akses Grup sudah digunakan.');
    const modules = cleanModules(args.modules);
    const permissions = normalizePermissions(args.permissions);
    await ctx.db.patch(args.id, { name, description: args.description?.trim() || undefined, modules, permissions, updatedAt: Date.now() });
    await ctx.db.insert('auditLogs', {
      actorId: user._id, action: 'update', entityType: 'accessGroup', entityId: args.id,
      beforeJson: JSON.stringify({ name: group.name, modules: group.modules, permissions: group.permissions }),
      afterJson: JSON.stringify({ name, modules, permissions }), createdAt: Date.now(),
    });
  },
});

export const remove = mutation({
  args: { id: v.id('accessGroups') },
  handler: async (ctx, args) => {
    const { user } = await requirePermission(ctx, 'perusahaan.akses_grup', 'delete');
    const group = await ctx.db.get(args.id);
    if (!group) throw new ConvexError('Akses Grup tidak ditemukan.');
    if (group.isSystem) throw new ConvexError('Akses Grup bawaan sistem tidak dapat dihapus.');
    if (await ctx.db.query('users').withIndex('by_accessGroup', q => q.eq('accessGroupId', args.id)).first())
      throw new ConvexError('Akses Grup masih dipakai pengguna. Pindahkan pengguna terlebih dahulu.');
    await ctx.db.delete(args.id);
    await ctx.db.insert('auditLogs', { actorId: user._id, action: 'delete', entityType: 'accessGroup', entityId: args.id, beforeJson: JSON.stringify({ name: group.name }), createdAt: Date.now() });
  },
});
