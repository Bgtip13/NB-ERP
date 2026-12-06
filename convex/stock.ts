// Penulisan stok (saldo + pergerakan) — selalu dipanggil di dalam mutasi dokumen sehingga atomik
// bersama jurnalnya: jika salah satu gagal, seluruh posting dibatalkan.
import { MutationCtx } from './_generated/server';
import { Id } from './_generated/dataModel';
import { ConvexError } from 'convex/values';
import { EMPTY_STOCK, InventoryError, StockState, applyDelta, issueValue } from './inventoryMath';
import { mulDivRound } from './salesMath';

type Base = { date: string; itemId: Id<'items'>; warehouseId: Id<'warehouses'>; sourceType: string; sourceId: Id<'transactions'>; label: string };

async function balanceRow(ctx: MutationCtx, itemId: Id<'items'>, warehouseId: Id<'warehouses'>) {
  return await ctx.db.query('stockBalances').withIndex('by_item_warehouse', q => q.eq('itemId', itemId).eq('warehouseId', warehouseId)).unique();
}

async function move(ctx: MutationCtx, a: Base & { dQty: number; dValue: number }) {
  const row = await balanceRow(ctx, a.itemId, a.warehouseId);
  const cur: StockState = row ? { quantityMilli: row.quantityMilli, valueMinor: row.valueMinor } : EMPTY_STOCK;
  let next: StockState;
  try { next = applyDelta(cur, a.dQty, a.dValue); }
  catch (e) { if (e instanceof InventoryError) throw new ConvexError(`Stok "${a.label}": ${e.message}`); throw e; }
  if (row) await ctx.db.patch(row._id, next); else await ctx.db.insert('stockBalances', { itemId: a.itemId, warehouseId: a.warehouseId, ...next });
  const unitCostMinor = a.dQty !== 0 ? mulDivRound(Math.abs(a.dValue), 1000, Math.abs(a.dQty)) : 0;
  await ctx.db.insert('inventoryMovements', {
    date: a.date, itemId: a.itemId, warehouseId: a.warehouseId, sourceType: a.sourceType, sourceId: a.sourceId,
    quantityMilli: a.dQty, unitCostMinor, valueMinor: a.dValue, createdAt: Date.now(),
  });
}

/** Barang masuk (pembelian). valueMinor = nilai neto baris (tanpa pajak). */
export async function receiveStock(ctx: MutationCtx, a: Base & { quantityMilli: number; valueMinor: number }) {
  await move(ctx, { ...a, dQty: a.quantityMilli, dValue: a.valueMinor });
}

/** Barang keluar (penjualan) pada biaya rata-rata. Mengembalikan nilai HPP. */
export async function issueStock(ctx: MutationCtx, a: Base & { quantityMilli: number }): Promise<number> {
  const row = await balanceRow(ctx, a.itemId, a.warehouseId);
  const cur: StockState = row ? { quantityMilli: row.quantityMilli, valueMinor: row.valueMinor } : EMPTY_STOCK;
  let value: number;
  try { value = issueValue(cur, a.quantityMilli); }
  catch (e) { if (e instanceof InventoryError) throw new ConvexError(`Stok "${a.label}": ${e.message}`); throw e; }
  await move(ctx, { ...a, dQty: -a.quantityMilli, dValue: -value });
  return value;
}

/** Membalik semua pergerakan sebuah dokumen persis (jumlah dan nilai dinegasikan). */
export async function reverseStockFor(ctx: MutationCtx, sourceType: string, sourceId: Id<'transactions'>, voidType: string, date: string) {
  const moves = (await ctx.db.query('inventoryMovements').withIndex('by_source', q => q.eq('sourceId', sourceId)).collect()).filter(m => m.sourceType === sourceType);
  for (const m of moves) {
    const item = await ctx.db.get(m.itemId);
    await move(ctx, {
      date, itemId: m.itemId, warehouseId: m.warehouseId, sourceType: voidType, sourceId, label: item?.name ?? 'barang',
      dQty: -m.quantityMilli, dValue: -(m.valueMinor ?? Math.round((m.quantityMilli * m.unitCostMinor) / 1000)),
    });
  }
}

/**
 * Pembatalan faktur pembelian hanya aman bila belum ada pergerakan stok lain sesudahnya pada barang/gudang yang sama:
 * rata-rata bergerak membuat nilai keluar bergantung pada urutan, jadi urutan tidak boleh disisipi.
 */
export async function assertNoLaterMovements(ctx: MutationCtx, sourceType: string, sourceId: Id<'transactions'>) {
  const own = (await ctx.db.query('inventoryMovements').withIndex('by_source', q => q.eq('sourceId', sourceId)).collect()).filter(m => m.sourceType === sourceType);
  const ownIds = new Set(own.map(m => m._id as string));
  for (const m of own) {
    const later = await ctx.db.query('inventoryMovements').withIndex('by_item_warehouse', q => q.eq('itemId', m.itemId).eq('warehouseId', m.warehouseId)).order('desc').collect();
    // Dokumen yang sudah dibatalkan penuh (masuk + pembalik, nilai netral) tidak lagi menghalangi pembatalan dokumen yang lebih lama.
    const cancelled = new Set(later.filter(x => x.sourceType.endsWith('_void')).map(x => x.sourceId as string));
    for (const x of later) {
      if (ownIds.has(x._id as string)) break;
      if (cancelled.has(x.sourceId as string)) continue;
      const item = await ctx.db.get(m.itemId);
      throw new ConvexError(`Sudah ada pergerakan stok berikutnya untuk "${item?.name ?? 'barang'}". Batalkan dokumen yang lebih baru lebih dulu.`);
    }
  }
}

/** Barang keluar pada nilai TETAP (retur pembelian: dikembalikan pada harga beli asal, bukan rata-rata). */
export async function issueStockAtValue(ctx: MutationCtx, a: Base & { quantityMilli: number; valueMinor: number }) {
  await move(ctx, { ...a, dQty: -a.quantityMilli, dValue: -a.valueMinor });
}
