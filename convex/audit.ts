import { query } from './_generated/server';
import { v } from 'convex/values';
import { requireAnyPermission } from './lib';

const ACTION_LABEL: Record<string, string> = {
  create: 'Buat', update: 'Ubah', delete: 'Hapus', activate: 'Aktifkan', deactivate: 'Nonaktifkan',
  post: 'Posting', void: 'Batalkan', close: 'Tutup', seed: 'Isi awal', set: 'Simpan',
  bootstrap: 'Setup awal', login: 'Login', reset: 'Kembalikan', activate_user: 'Aktifkan pengguna',
  deactivate_user: 'Nonaktifkan pengguna', reset_access: 'Reset akses', recover_access: 'Pemulihan akses',
  reconcile: 'Rekonsiliasi', undo: 'Batalkan rekonsiliasi',
};

/** Log Aktivitas (audit trail) untuk menu Pengaturan dan Laporan. */
export const list = query({
  args: {
    from: v.optional(v.string()), to: v.optional(v.string()),
    entityType: v.optional(v.string()), actorId: v.optional(v.id('users')), search: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireAnyPermission(ctx, [['perusahaan.log_aktivitas', 'view'], ['laporan.audit_trail', 'view']]);
    const fromMs = args.from ? Date.parse(`${args.from}T00:00:00Z`) : null;
    const toMs = args.to ? Date.parse(`${args.to}T23:59:59.999Z`) : null;
    const term = (args.search ?? '').trim().toLowerCase();
    const all = await ctx.db.query('auditLogs').withIndex('by_created').order('desc').take(5000);
    const users = new Map((await ctx.db.query('users').collect()).map(u => [u._id, u.name || u.email || '-']));
    const rows = all.filter(r =>
      (fromMs === null || r.createdAt >= fromMs) &&
      (toMs === null || r.createdAt <= toMs) &&
      (!args.entityType || r.entityType === args.entityType) &&
      (!args.actorId || r.actorId === args.actorId) &&
      (!term || `${r.action} ${r.entityType} ${r.entityId} ${r.beforeJson ?? ''} ${r.afterJson ?? ''}`.toLowerCase().includes(term)));
    const entityTypes = Array.from(new Set(all.map(r => r.entityType))).sort();
    const actors = Array.from(new Map(all.filter(r => r.actorId).map(r => [r.actorId!, users.get(r.actorId!) ?? '-'])).entries())
      .map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'id'));
    return {
      rows: rows.slice(0, 300).map(r => ({
        id: r._id, actorName: r.actorId ? users.get(r.actorId) ?? '-' : 'Sistem',
        action: r.action, actionLabel: ACTION_LABEL[r.action] ?? r.action,
        entityType: r.entityType, entityId: r.entityId,
        beforeJson: r.beforeJson ?? null, afterJson: r.afterJson ?? null, createdAt: r.createdAt,
      })),
      total: rows.length, truncated: rows.length > 300, entityTypes, actors,
    };
  },
});
