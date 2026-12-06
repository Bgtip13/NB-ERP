import { query } from './_generated/server';
import { v, ConvexError } from 'convex/values';
import { requirePermission, isValidISODate } from './lib';
import { avgCostMinor, runningBalance } from './inventoryMath';
import { summarizeMovements, MovementInput } from './tradeReportMath';

const R = 'laporan.laporan_persediaan';
const MAX_MOVES = 2000;
const MAX_MUTATIONS = 20000;

/** Pilihan barang persediaan dan gudang untuk layar laporan (cukup izin Lihat laporan persediaan). */
export const reportOptions = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, R, 'view');
    const items = (await ctx.db.query('items').withIndex('by_name').collect()).filter(i => i.trackInventory)
      .map(i => ({ id: i._id, sku: i.sku, name: i.name, unit: i.unit }));
    const warehouses = (await ctx.db.query('warehouses').withIndex('by_code').collect()).map(w => ({ id: w._id, code: w.code, name: w.name }));
    return { items, warehouses };
  },
});

/** Nilai persediaan: jumlah, nilai, dan biaya rata-rata per barang per gudang. */
export const stockOnHand = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, R, 'view');
    const items = new Map((await ctx.db.query('items').collect()).map(i => [i._id, i]));
    const whs = new Map((await ctx.db.query('warehouses').collect()).map(w => [w._id, w]));
    const rows = await ctx.db.query('stockBalances').collect();
    return rows.filter(r => r.quantityMilli > 0).map(r => ({
      itemId: r.itemId, sku: items.get(r.itemId)?.sku ?? '-', name: items.get(r.itemId)?.name ?? '-', unit: items.get(r.itemId)?.unit ?? '',
      warehouseId: r.warehouseId, warehouse: whs.get(r.warehouseId)?.name ?? '-',
      quantityMilli: r.quantityMilli, valueMinor: r.valueMinor, avgCostMinor: avgCostMinor(r),
    })).sort((a, b) => a.name.localeCompare(b.name) || a.warehouse.localeCompare(b.warehouse));
  },
});

/** Stok minimum: total stok semua gudang dibanding batas minimum pada barang. */
export const minimumStock = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, R, 'view');
    const balances = await ctx.db.query('stockBalances').collect();
    const total = new Map<string, number>();
    for (const b of balances) total.set(b.itemId, (total.get(b.itemId) ?? 0) + b.quantityMilli);
    const items = (await ctx.db.query('items').withIndex('by_name').collect()).filter(i => i.isActive && i.trackInventory && (i.minStockMilli ?? 0) > 0);
    return items.map(i => ({ itemId: i._id, sku: i.sku, name: i.name, unit: i.unit, minStockMilli: i.minStockMilli ?? 0, quantityMilli: total.get(i._id) ?? 0 }))
      .filter(r => r.quantityMilli < r.minStockMilli);
  },
});

/** Mutasi persediaan: saldo awal, masuk, keluar, dan saldo akhir per barang per gudang pada satu rentang. */
export const movementSummary = query({
  args: { startDate: v.string(), endDate: v.string(), warehouseId: v.optional(v.id('warehouses')) },
  handler: async (ctx, { startDate, endDate, warehouseId }) => {
    await requirePermission(ctx, R, 'view');
    if (!isValidISODate(startDate) || !isValidISODate(endDate)) throw new ConvexError('Tanggal tidak valid.');
    if (startDate > endDate) throw new ConvexError('Rentang tanggal tidak valid.');
    const items = new Map((await ctx.db.query('items').collect()).map(i => [i._id as string, i]));
    const whs = new Map((await ctx.db.query('warehouses').collect()).map(w => [w._id as string, w]));
    // Semua pergerakan sampai akhir rentang (termasuk sebelum tanggal awal untuk saldo awal).
    const all = await ctx.db.query('inventoryMovements').withIndex('by_date', q => q.lte('date', endDate)).take(MAX_MUTATIONS + 1);
    const truncated = all.length > MAX_MUTATIONS;
    if (truncated) all.length = MAX_MUTATIONS;
    const rows: MovementInput[] = [];
    for (const m of all) {
      if (warehouseId && m.warehouseId !== warehouseId) continue;
      const item = items.get(m.itemId as string);
      rows.push({
        key: `${m.itemId}|${m.warehouseId}`, label: item ? `${item.sku} — ${item.name}` : '-', unit: item?.unit ?? '',
        warehouse: whs.get(m.warehouseId as string)?.name ?? '-', date: m.date,
        quantityMilli: m.quantityMilli, valueMinor: m.valueMinor ?? Math.round((m.quantityMilli * m.unitCostMinor) / 1000),
      });
    }
    const result = summarizeMovements(rows, startDate);
    return { ...result, truncated };
  },
});

/** Kartu stok: pergerakan berurutan dengan saldo berjalan (jumlah dan nilai). Gudang kosong = semua gudang. */
export const stockCard = query({
  args: { itemId: v.id('items'), warehouseId: v.optional(v.id('warehouses')) },
  handler: async (ctx, { itemId, warehouseId }) => {
    await requirePermission(ctx, R, 'view');
    const whList = warehouseId ? [warehouseId] : (await ctx.db.query('warehouses').collect()).map(w => w._id);
    const whName = new Map((await ctx.db.query('warehouses').collect()).map(w => [w._id, w.name]));
    let moves: any[] = [], truncated = false;
    for (const w of whList) {
      const rows = await ctx.db.query('inventoryMovements').withIndex('by_item_warehouse', q => q.eq('itemId', itemId).eq('warehouseId', w)).take(MAX_MOVES + 1);
      if (rows.length > MAX_MOVES) { truncated = true; rows.pop(); }
      moves.push(...rows);
    }
    moves.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
    const numbers = new Map<string, string>();
    for (const m of moves) if (m.sourceId && !numbers.has(m.sourceId)) numbers.set(m.sourceId, (await ctx.db.get(m.sourceId) as any)?.number ?? '-');
    const rows = runningBalance(moves.map(m => ({
      date: m.date as string, sourceType: m.sourceType as string, number: m.sourceId ? numbers.get(m.sourceId) ?? '-' : '-',
      warehouse: whName.get(m.warehouseId) ?? '-', quantityMilli: m.quantityMilli as number,
      valueMinor: (m.valueMinor ?? Math.round((m.quantityMilli * m.unitCostMinor) / 1000)) as number,
    })));
    return { rows, truncated };
  },
});
