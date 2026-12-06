// Agregasi laporan penjualan/pembelian per pelanggan/pemasok dan per barang — murni TypeScript, dapat diuji unit.
// Nilai dari server: neto (setelah diskon baris, tanpa pajak), pajak, dan total (neto + pajak).
// Retur mengurangi angka faktur, sehingga laporan menunjukkan penjualan/pembelian bersih.

export class TradeReportError extends Error {}

export type TradeLine = {
  key: string; label: string; unit?: string;
  kind: 'doc' | 'return';
  netMinor: number; taxMinor: number; totalMinor: number;
  quantityMilli?: number;
};

export type TradeAgg = {
  key: string; label: string; unit: string;
  docCount: number; returnCount: number; quantityMilli: number;
  netMinor: number; returnMinor: number; taxMinor: number; totalMinor: number;
};

export type TradeSummary = { rows: TradeAgg[]; totals: TradeAgg };

const empty = (key: string, label: string, unit = ''): TradeAgg =>
  ({ key, label, unit, docCount: 0, returnCount: 0, quantityMilli: 0, netMinor: 0, returnMinor: 0, taxMinor: 0, totalMinor: 0 });

const safe = (n: number, field: string) => {
  if (!Number.isSafeInteger(n)) throw new TradeReportError(`${field} bukan bilangan bulat yang valid.`);
};

/** Ringkasan per kelompok (kontak atau barang), urut total menurun. */
export function summarizeTrade(lines: TradeLine[]): TradeSummary {
  const by = new Map<string, TradeAgg>();
  const totals = empty('', 'Total');
  for (const l of lines) {
    safe(l.netMinor, 'Neto'); safe(l.taxMinor, 'Pajak'); safe(l.totalMinor, 'Total');
    const qty = l.quantityMilli ?? 0; safe(qty, 'Jumlah');
    const a = by.get(l.key) ?? empty(l.key, l.label, l.unit ?? '');
    if (l.kind === 'doc') {
      a.docCount += 1; a.netMinor += l.netMinor; a.taxMinor += l.taxMinor; a.totalMinor += l.totalMinor; a.quantityMilli += qty;
    } else {
      a.returnCount += 1; a.netMinor -= l.netMinor; a.taxMinor -= l.taxMinor; a.totalMinor -= l.totalMinor; a.quantityMilli -= qty;
      a.returnMinor += l.totalMinor;
    }
    by.set(l.key, a);
  }
  for (const a of by.values()) {
    totals.docCount += a.docCount; totals.returnCount += a.returnCount; totals.quantityMilli += a.quantityMilli;
    totals.netMinor += a.netMinor; totals.returnMinor += a.returnMinor; totals.taxMinor += a.taxMinor; totals.totalMinor += a.totalMinor;
  }
  const rows = [...by.values()].sort((x, y) => y.totalMinor - x.totalMinor || x.label.localeCompare(y.label));
  return { rows, totals };
}

export type MovementInput = {
  key: string; label: string; warehouse: string; unit?: string;
  date: string; quantityMilli: number; valueMinor: number;
};

export type MovementAgg = {
  key: string; label: string; warehouse: string; unit: string;
  openingQtyMilli: number; openingValueMinor: number;
  inQtyMilli: number; inValueMinor: number;
  outQtyMilli: number; outValueMinor: number;
  closingQtyMilli: number; closingValueMinor: number;
};

export type MovementSummary = {
  rows: MovementAgg[];
  totals: Omit<MovementAgg, 'key' | 'label' | 'warehouse' | 'unit'>;
};

const blankMove = (key: string, label: string, warehouse: string, unit = ''): MovementAgg =>
  ({ key, label, warehouse, unit, openingQtyMilli: 0, openingValueMinor: 0, inQtyMilli: 0, inValueMinor: 0, outQtyMilli: 0, outValueMinor: 0, closingQtyMilli: 0, closingValueMinor: 0 });

/**
 * Mutasi persediaan per (barang, gudang): saldo awal (semua pergerakan sebelum tanggal awal),
 * masuk/keluar pada rentang, dan saldo akhir. Jumlah keluar ditampilkan positif.
 */
export function summarizeMovements(rows: MovementInput[], startDate: string): MovementSummary {
  const by = new Map<string, MovementAgg>();
  for (const r of rows) {
    safe(r.quantityMilli, 'Jumlah'); safe(r.valueMinor, 'Nilai');
    const a = by.get(r.key) ?? blankMove(r.key, r.label, r.warehouse, r.unit ?? '');
    if (r.date < startDate) {
      a.openingQtyMilli += r.quantityMilli; a.openingValueMinor += r.valueMinor;
    } else if (r.quantityMilli >= 0) {
      a.inQtyMilli += r.quantityMilli; a.inValueMinor += r.valueMinor;
    } else {
      a.outQtyMilli += -r.quantityMilli; a.outValueMinor += -r.valueMinor;
    }
    by.set(r.key, a);
  }
  for (const a of by.values()) {
    a.closingQtyMilli = a.openingQtyMilli + a.inQtyMilli - a.outQtyMilli;
    a.closingValueMinor = a.openingValueMinor + a.inValueMinor - a.outValueMinor;
  }
  const list = [...by.values()].filter(a =>
    a.openingQtyMilli !== 0 || a.inQtyMilli !== 0 || a.outQtyMilli !== 0 || a.closingQtyMilli !== 0 || a.closingValueMinor !== 0);
  list.sort((x, y) => x.label.localeCompare(y.label) || x.warehouse.localeCompare(y.warehouse));
  const totals = list.reduce((t, a) => ({
    openingQtyMilli: t.openingQtyMilli + a.openingQtyMilli, openingValueMinor: t.openingValueMinor + a.openingValueMinor,
    inQtyMilli: t.inQtyMilli + a.inQtyMilli, inValueMinor: t.inValueMinor + a.inValueMinor,
    outQtyMilli: t.outQtyMilli + a.outQtyMilli, outValueMinor: t.outValueMinor + a.outValueMinor,
    closingQtyMilli: t.closingQtyMilli + a.closingQtyMilli, closingValueMinor: t.closingValueMinor + a.closingValueMinor,
  }), { openingQtyMilli: 0, openingValueMinor: 0, inQtyMilli: 0, inValueMinor: 0, outQtyMilli: 0, outValueMinor: 0, closingQtyMilli: 0, closingValueMinor: 0 });
  return { rows: list, totals };
}
