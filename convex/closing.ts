// Penutupan Buku: memindahkan saldo pendapatan/beban satu tahun buku ke Saldo Laba (akun 3200) lewat satu jurnal penutupan.
// Pembatalan memakai jurnal pembalik (khusus administrator). Penutupan tidak mengunci periode; kunci periode lewat Periode Akuntansi.
import { query, mutation, QueryCtx } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission, requireAdministrator, isValidISODate } from './lib';
import { audit } from './codes';
import { accountByCode, assertPeriodOpen, postedLinesUpTo } from './ledger';
import { buildClosingJournal, netByAccount } from './financialMath';
import { reverseJournal } from './salesMath';

const R = 'buku_besar.penutupan_buku';
const RETAINED_CODE = '3200';

async function plNets(ctx: QueryCtx, startDate: string, endDate: string) {
  const accs = await ctx.db.query('accounts').withIndex('by_code').collect();
  const pl = new Map(accs.filter(a => a.type === 'income' || a.type === 'expense').map(a => [a._id as string, a]));
  const lines = (await postedLinesUpTo(ctx, endDate)).filter(l => l.date >= startDate && pl.has(l.accountId as string));
  const net = netByAccount(lines.map(l => ({ ...l, accountId: l.accountId as string })));
  return [...net.entries()].filter(([, n]) => n !== 0).map(([id, n]) => ({ accountId: id, netMinor: n, code: pl.get(id)!.code, name: pl.get(id)!.name, type: pl.get(id)!.type }))
    .sort((a, b) => a.code.localeCompare(b.code));
}
function checkRange(start: string, end: string) {
  if (!isValidISODate(start) || !isValidISODate(end)) throw new ConvexError('Tanggal tidak valid.');
  if (start > end) throw new ConvexError('Rentang tanggal tidak valid.');
  if (end.slice(0, 4) !== start.slice(0, 4) && Number(end.slice(0, 4)) - Number(start.slice(0, 4)) > 1) throw new ConvexError('Rentang tahun buku terlalu panjang (maksimal 12–13 bulan).');
}

/** Pratinjau: akun yang akan ditutup dan laba/rugi yang dipindahkan ke Saldo Laba. */
export const preview = query({
  args: { startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { startDate, endDate }) => {
    await requirePermission(ctx, R, 'view'); checkRange(startDate, endDate);
    const rows = await plNets(ctx, startDate, endDate);
    const profit = rows.reduce((s, r) => s - r.netMinor, 0);
    const re = await ctx.db.query('accounts').withIndex('by_code', q => q.eq('code', RETAINED_CODE)).first();
    return { rows: rows.map(r => ({ code: r.code, name: r.name, type: r.type, netMinor: r.netMinor })), netIncomeMinor: profit, retainedEarningsReady: !!re && re.isActive };
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, R, 'view');
    const closings = await ctx.db.query('journalEntries').withIndex('by_source', q => q.eq('sourceType', 'closing')).collect();
    const out = [];
    for (const e of closings) {
      const reversed = !!(await ctx.db.query('journalEntries').withIndex('by_number', q => q.eq('number', `RC-${e.number}`)).first());
      out.push({ id: e._id, number: e.number, date: e.date, memo: e.memo, isReversed: reversed });
    }
    return out.sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
  },
});

export const close = mutation({
  args: { startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { startDate, endDate }) => {
    const { user } = await requirePermission(ctx, R, 'create');
    checkRange(startDate, endDate);
    await assertPeriodOpen(ctx, endDate);
    const re = await accountByCode(ctx, RETAINED_CODE, 'Saldo Laba');
    const rows = await plNets(ctx, startDate, endDate);
    if (rows.length === 0) throw new ConvexError('Tidak ada saldo pendapatan/beban pada rentang ini (mungkin sudah ditutup).');
    const prior = (await ctx.db.query('journalEntries').withIndex('by_source', q => q.eq('sourceType', 'closing')).collect()).filter(e => e.number.startsWith(`CL-${endDate.slice(0, 4)}-`));
    const number = `CL-${endDate.slice(0, 4)}-${String(prior.length + 1).padStart(2, '0')}`;
    if (await ctx.db.query('journalEntries').withIndex('by_number', q => q.eq('number', number)).first()) throw new ConvexError('Nomor jurnal penutupan sudah digunakan.');
    const memo = `Penutupan buku ${startDate} s.d. ${endDate}`;
    let lines;
    try { lines = buildClosingJournal(rows.map(r => ({ accountId: r.accountId, netMinor: r.netMinor })), re._id as string, memo); }
    catch (e) { throw new ConvexError(e instanceof Error ? e.message : 'Jurnal penutupan tidak valid.'); }
    const now = Date.now();
    const id = await ctx.db.insert('journalEntries', { number, date: endDate, memo, sourceType: 'closing', status: 'posted', createdBy: user._id, createdAt: now, postedAt: now });
    for (const l of lines) await ctx.db.insert('journalLines', { journalEntryId: id, accountId: l.accountId as any, memo: l.memo, debitMinor: l.debitMinor, creditMinor: l.creditMinor });
    await audit(ctx, user._id, 'close', 'closing', id, undefined, { number, startDate, endDate, accounts: rows.length, netIncome: rows.reduce((s, r) => s - r.netMinor, 0) });
    return { id, number };
  },
});

export const cancel = mutation({
  args: { id: v.id('journalEntries'), reason: v.string() },
  handler: async (ctx, { id, reason }) => {
    const user = await requireAdministrator(ctx);
    const e = await ctx.db.get(id);
    if (!e || e.sourceType !== 'closing') throw new ConvexError('Jurnal penutupan tidak ditemukan.');
    const why = reason.trim();
    if (!why) throw new ConvexError('Alasan pembatalan wajib diisi.');
    await assertPeriodOpen(ctx, e.date);
    const revNumber = `RC-${e.number}`;
    if (await ctx.db.query('journalEntries').withIndex('by_number', q => q.eq('number', revNumber)).first()) throw new ConvexError('Penutupan ini sudah dibatalkan.');
    const ol = await ctx.db.query('journalLines').withIndex('by_entry', q => q.eq('journalEntryId', id)).collect();
    const rev = reverseJournal(ol.map(l => ({ accountId: l.accountId as string, debitMinor: l.debitMinor, creditMinor: l.creditMinor, memo: `Pembatalan ${e.number}` })));
    const now = Date.now();
    const rid = await ctx.db.insert('journalEntries', { number: revNumber, date: e.date, memo: `Pembatalan penutupan ${e.number}: ${why}`, sourceType: 'closing_void', status: 'posted', createdBy: user._id, createdAt: now, postedAt: now });
    for (const l of rev) await ctx.db.insert('journalLines', { journalEntryId: rid, accountId: l.accountId as any, memo: l.memo, debitMinor: l.debitMinor, creditMinor: l.creditMinor });
    await audit(ctx, user._id, 'cancel', 'closing', id, { number: e.number }, { reversal: revNumber, reason: why });
  },
});
