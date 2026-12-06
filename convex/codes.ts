import { MutationCtx } from './_generated/server';
import { formatSequence } from './masterValidation';

/** Kode otomatis berurutan per jenis. Melewati kode yang sudah dipakai (mis. diketik manual). */
export async function nextCode(
  ctx: MutationCtx, key: string, prefix: string,
  exists: (code: string) => Promise<boolean>,
): Promise<string> {
  // Awalan & panjang nomor dapat diubah di Pengaturan → Penomoran; nilai bawaan dipakai bila belum diatur.
  const conf = await ctx.db.query('numbering').withIndex('by_key', q => q.eq('key', key)).unique();
  const usePrefix = conf?.prefix ?? prefix;
  const width = conf?.width ?? 4;
  const row = await ctx.db.query('counters').withIndex('by_key', q => q.eq('key', key)).unique();
  let n = row?.value ?? 0;
  let code = '';
  for (let i = 0; i < 1000; i++) {
    n += 1;
    code = formatSequence(usePrefix, n, width);
    if (!(await exists(code))) break;
  }
  if (row) await ctx.db.patch(row._id, { value: n });
  else await ctx.db.insert('counters', { key, value: n });
  return code;
}

export async function audit(
  ctx: MutationCtx, actorId: any, action: string, entityType: string, entityId: string,
  before?: unknown, after?: unknown,
) {
  await ctx.db.insert('auditLogs', {
    actorId, action, entityType, entityId,
    beforeJson: before === undefined ? undefined : JSON.stringify(before),
    afterJson: after === undefined ? undefined : JSON.stringify(after),
    createdAt: Date.now(),
  });
}
