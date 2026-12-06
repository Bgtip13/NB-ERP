// Umur piutang dan umur hutang per tanggal laporan (as-of).
import { query, QueryCtx } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission, isValidISODate } from './lib';
import { bucketOf, daysBetween } from './arApMath';

async function aging(ctx: QueryCtx, invoiceType: 'invoice' | 'purchase_invoice', asOf: string) {
  if (!isValidISODate(asOf)) throw new ConvexError('Tanggal laporan tidak valid.');
  const invoices = (await ctx.db.query('transactions').withIndex('by_type_date', q => q.eq('type', invoiceType).lte('date', asOf)).collect())
    .filter(i => i.status === 'posted');
  const names = new Map((await ctx.db.query('contacts').collect()).map(c => [c._id, c.name]));
  const rows = [];
  for (const inv of invoices) {
    // Sisa per tanggal laporan = total − alokasi dari dokumen pelunasan yang masih berlaku dan bertanggal ≤ asOf.
    let paid = 0;
    for (const al of await ctx.db.query('settlementAllocations').withIndex('by_invoice', q => q.eq('invoiceId', inv._id)).collect()) {
      const st = await ctx.db.get(al.settlementId);
      if (st && st.status === 'posted' && st.date <= asOf) paid += al.amountMinor;
    }
    const outstandingMinor = inv.totalMinor - paid;
    if (outstandingMinor <= 0) continue;
    const due = inv.dueDate ?? inv.date;
    const daysOverdue = daysBetween(due, asOf);
    rows.push({
      invoiceId: inv._id, number: inv.number, contactId: inv.contactId ?? '', contactName: inv.contactId ? names.get(inv.contactId) ?? '-' : '-',
      date: inv.date, dueDate: due, totalMinor: inv.totalMinor, paidMinor: paid, outstandingMinor, daysOverdue, bucket: bucketOf(daysOverdue),
    });
  }
  return rows.sort((a, b) => a.contactName.localeCompare(b.contactName) || a.dueDate.localeCompare(b.dueDate));
}

export const receivables = query({
  args: { asOf: v.string() },
  handler: async (ctx, { asOf }) => { await requirePermission(ctx, 'laporan.laporan_penjualan', 'view'); return await aging(ctx, 'invoice', asOf); },
});
export const payables = query({
  args: { asOf: v.string() },
  handler: async (ctx, { asOf }) => { await requirePermission(ctx, 'laporan.laporan_pembelian', 'view'); return await aging(ctx, 'purchase_invoice', asOf); },
});

/** Pengingat piutang: faktur yang sudah lewat jatuh tempo, dengan kontak dan sisa tagihan untuk ditagih. */
export const reminders = query({
  args: { asOf: v.string(), minDaysOverdue: v.optional(v.number()) },
  handler: async (ctx, { asOf, minDaysOverdue }) => {
    await requirePermission(ctx, 'laporan.laporan_penjualan', 'view');
    const min = minDaysOverdue ?? 1;
    if (!Number.isSafeInteger(min) || min < 0 || min > 3650) throw new ConvexError('Batas hari lewat harus 0–3650.');
    const rows = await aging(ctx, 'invoice', asOf);
    const contacts = new Map((await ctx.db.query('contacts').collect()).map(c => [c._id as string, c]));
    return rows.filter(r => r.daysOverdue >= min).map(r => {
      const c = contacts.get(r.contactId);
      return { ...r, contactEmail: c?.email ?? '', contactPhone: c?.phone ?? '', contactCode: c?.code ?? '' };
    });
  },
});
