// Laporan penjualan & pembelian per pelanggan/pemasok dan per barang (v1.9).
// Hanya dokumen Diposting yang dihitung; retur mengurangi nilai faktur sehingga laporan bersih.
import { query, QueryCtx } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission, isValidISODate } from './lib';
import { summarizeTrade, TradeLine } from './tradeReportMath';

const MAX_DOCS = 2000;

const CFG = {
  sales: { resource: 'laporan.laporan_penjualan', doc: 'invoice', ret: 'sales_return', who: 'Pelanggan' },
  purchase: { resource: 'laporan.laporan_pembelian', doc: 'purchase_invoice', ret: 'purchase_return', who: 'Pemasok' },
} as const;

type Side = keyof typeof CFG;
type By = 'contact' | 'item';

function checkRange(startDate: string, endDate: string) {
  if (!isValidISODate(startDate) || !isValidISODate(endDate)) throw new ConvexError('Tanggal tidak valid.');
  if (startDate > endDate) throw new ConvexError('Rentang tanggal tidak valid.');
}

/** Dokumen Diposting pada rentang: faktur dan retur, dibatasi agar satu kueri tidak terlalu besar. */
async function postedDocs(ctx: QueryCtx, types: string[], startDate: string, endDate: string) {
  const docs: any[] = []; let truncated = false;
  for (const type of types) {
    const rows = (await ctx.db.query('transactions')
      .withIndex('by_type_date', q => q.eq('type', type).gte('date', startDate).lte('date', endDate))
      .take(MAX_DOCS + 1));
    if (rows.length > MAX_DOCS) { truncated = true; rows.length = MAX_DOCS; }
    docs.push(...rows.filter(r => r.status === 'posted'));
  }
  return { docs, truncated };
}

/** Penjualan/pembelian per pelanggan/pemasok atau per barang pada rentang tanggal. */
export const summary = query({
  args: {
    side: v.union(v.literal('sales'), v.literal('purchase')),
    by: v.union(v.literal('contact'), v.literal('item')),
    startDate: v.string(), endDate: v.string(),
  },
  handler: async (ctx, { side, by, startDate, endDate }) => {
    const c = CFG[side];
    await requirePermission(ctx, c.resource, 'view');
    checkRange(startDate, endDate);
    const { docs, truncated } = await postedDocs(ctx, [c.doc, c.ret], startDate, endDate);
    const contacts = new Map((await ctx.db.query('contacts').collect()).map(x => [x._id as string, x]));
    const items = new Map((await ctx.db.query('items').collect()).map(x => [x._id as string, x]));

    const lines: TradeLine[] = [];
    for (const d of docs) {
      const kind: TradeLine['kind'] = d.type === c.doc ? 'doc' : 'return';
      if (by === 'contact') {
        const key = (d.contactId as string | undefined) ?? '';
        lines.push({
          key, label: contacts.get(key)?.name ?? '-', kind,
          netMinor: d.subtotalMinor, taxMinor: d.taxMinor, totalMinor: d.totalMinor,
        });
        continue;
      }
      const rows = await ctx.db.query('transactionLines').withIndex('by_transaction', q => q.eq('transactionId', d._id)).collect();
      for (const l of rows) {
        const item = l.itemId ? items.get(l.itemId as string) : null;
        const key = l.itemId ? (l.itemId as string) : `desc:${l.description}`;
        const tax = l.taxMinor ?? 0;
        lines.push({
          key, label: item ? `${item.sku} — ${item.name}` : l.description, unit: item?.unit ?? '',
          kind, netMinor: l.lineTotalMinor, taxMinor: tax, totalMinor: l.lineTotalMinor + tax, quantityMilli: l.quantityMilli,
        });
      }
    }
    const result = summarizeTrade(lines);
    return { ...result, who: c.who, truncated };
  },
});
