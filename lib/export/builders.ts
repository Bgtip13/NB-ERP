// Mengubah data laporan dari server menjadi ReportDoc (murni; dapat diuji). Tidak mengubah angka: semua nilai dari server.
import { ReportDoc, ReportRow, Col } from './report-table';
import { BUCKETS, AgingRow, summarizeAging } from '../../convex/arApMath';

export type Meta = { company: string; printedAt: string; printedBy?: string };
type Acc = { code: string; name: string; amountMinor: number };
const M: Col = { header: 'Jumlah (Rp)', kind: 'money' };
const periode = (a: string, b: string) => `Periode ${a} s/d ${b}`;
const base = (m: Meta, title: string, subtitle: string[], columns: Col[], rows: ReportRow[], notes?: string[]): ReportDoc =>
  ({ company: m.company || 'NB ERP', title, subtitle, columns, rows, notes, printedAt: m.printedAt, printedBy: m.printedBy });
const sec = (t: string, n = 2): ReportRow => ({ cells: [t, ...Array(n - 1).fill(null)], style: 'section' });
const line = (a: Acc): ReportRow => ({ cells: [`${a.code} ${a.name}`, a.amountMinor], indent: 1 });
const tot = (label: string, v: number, style: 'total' | 'subtotal' = 'subtotal'): ReportRow => ({ cells: [label, v], style });
const none = (t = 'Tidak ada data.'): ReportRow => ({ cells: [t, null], indent: 1 });

export function incomeStatementDoc(d: any, m: Meta, start: string, end: string): ReportDoc {
  const list = (a: Acc[]) => (a.length ? a.map(line) : [none()]);
  return base(m, 'Laba Rugi', [periode(start, end)], [{ header: 'Keterangan' }, M], [
    sec('Pendapatan'), ...list(d.revenue), tot('Total Pendapatan', d.revenueMinor),
    sec('Harga Pokok Penjualan'), ...list(d.cogs), tot('Total HPP', d.cogsMinor),
    tot('Laba Kotor', d.grossProfitMinor, 'total'),
    sec('Beban Operasional'), ...list(d.opex), tot('Total Beban', d.opexMinor),
    tot(d.netIncomeMinor >= 0 ? 'Laba Bersih' : 'Rugi Bersih', d.netIncomeMinor, 'total'),
  ]);
}

export function balanceSheetDoc(d: any, m: Meta, asOf: string): ReportDoc {
  const list = (a: Acc[]) => (a.length ? a.map(line) : [none('Belum ada saldo.')]);
  return base(m, 'Neraca', [`Per tanggal ${asOf}`], [{ header: 'Keterangan' }, M], [
    sec('Aset'), ...list(d.assets), tot('Total Aset', d.assetsMinor, 'total'),
    sec('Liabilitas'), ...list(d.liabilities), tot('Total Liabilitas', d.liabilitiesMinor),
    sec('Ekuitas'), ...d.equity.map(line), { cells: ['Laba Tahun Berjalan (belum ditutup)', d.currentEarningsMinor], indent: 1 },
    tot('Total Ekuitas', d.equityMinor), tot('Total Liabilitas + Ekuitas', d.liabilitiesAndEquityMinor, 'total'),
  ], [d.balanced ? 'Seimbang: Aset = Liabilitas + Ekuitas.' : `TIDAK SEIMBANG: selisih Rp ${(d.assetsMinor - d.liabilitiesAndEquityMinor).toLocaleString('id-ID')}.`]);
}

export function equityChangesDoc(d: any, m: Meta, start: string, end: string): ReportDoc {
  return base(m, 'Perubahan Modal', [periode(start, end)], [{ header: 'Keterangan' }, M], [
    tot('Modal Awal', d.openingMinor),
    { cells: [d.netIncomeMinor >= 0 ? 'Laba bersih periode' : 'Rugi bersih periode', d.netIncomeMinor], indent: 1 },
    ...d.movements.map(line), tot('Modal Akhir', d.closingMinor, 'total'),
  ], d.consistent ? undefined : ['Perhitungan tidak konsisten; laporkan ke administrator.']);
}

export function cashFlowDoc(d: any, m: Meta, start: string, end: string): ReportDoc {
  return base(m, 'Arus Kas', [periode(start, end), 'Metode langsung'], [{ header: 'Keterangan' }, M], [
    tot('Saldo Kas & Bank Awal', d.openingMinor),
    ...(d.categories.length ? d.categories.map((c: any): ReportRow => ({ cells: [c.label, c.amountMinor], indent: 1 })) : [none()]),
    tot('Kenaikan (Penurunan) Kas Bersih', d.netChangeMinor), tot('Saldo Kas & Bank Akhir', d.closingMinor, 'total'),
  ], d.consistent ? undefined : ['Perhitungan tidak konsisten; laporkan ke administrator.']);
}

export function bankStatementDoc(d: any, m: Meta, accountLabel: string, start: string, end: string): ReportDoc {
  const cols: Col[] = [{ header: 'Tanggal', kind: 'date' }, { header: 'Nomor' }, { header: 'Keterangan' }, { header: 'Masuk', kind: 'money' }, { header: 'Keluar', kind: 'money' }, { header: 'Saldo', kind: 'money' }, { header: 'Rekon', align: 'center' }];
  return base(m, 'Mutasi Rekening', [accountLabel, periode(start, end)], cols, [
    { cells: ['Saldo awal', null, null, null, null, d.openingMinor, null], style: 'subtotal' },
    ...d.rows.map((r: any): ReportRow => ({ cells: [r.date, r.number, r.memo ?? '', r.debitMinor || null, r.creditMinor || null, r.balanceMinor, r.cleared ? 'Ya' : ''] })),
    { cells: ['Total / Saldo akhir', null, null, d.totalIn, d.totalOut, d.closingMinor, null], style: 'total' },
  ], ['Kolom Rekon "Ya" = sudah direkonsiliasi.']);
}

export function cashMovementsDoc(rows: any[], m: Meta, start: string, end: string): ReportDoc {
  const cols: Col[] = [{ header: 'Akun' }, { header: 'Jenis' }, { header: 'Saldo awal', kind: 'money' }, { header: 'Masuk', kind: 'money' }, { header: 'Keluar', kind: 'money' }, { header: 'Saldo akhir', kind: 'money' }];
  const t = rows.reduce((s, r) => ({ o: s.o + r.openingMinor, i: s.i + r.inMinor, u: s.u + r.outMinor, c: s.c + r.closingMinor }), { o: 0, i: 0, u: 0, c: 0 });
  return base(m, 'Pergerakan Kas & Bank', [periode(start, end)], cols, [
    ...rows.map((r): ReportRow => ({ cells: [`${r.code} ${r.name}${r.isActive ? '' : ' (nonaktif)'}`, r.kind === 'cash' ? 'Kas' : 'Bank', r.openingMinor, r.inMinor, r.outMinor, r.closingMinor] })),
    ...(rows.length ? [{ cells: ['Total', null, t.o, t.i, t.u, t.c], style: 'total' } as ReportRow] : []),
  ]);
}

/** Umur piutang/hutang. detail=false → ringkasan per kontak × kelompok umur; detail=true → satu baris per faktur. */
export function agingDoc(rows: (AgingRow & Record<string, any>)[], m: Meta, kind: 'ar' | 'ap', detail: boolean, asOf: string): ReportDoc {
  const who = kind === 'ar' ? 'Pelanggan' : 'Pemasok';
  const base0 = kind === 'ar' ? 'Piutang' : 'Hutang';
  const sum = summarizeAging(rows);
  if (!detail) {
    const cols: Col[] = [{ header: who }, ...BUCKETS.map(b => ({ header: b.label, kind: 'money' as const })), { header: 'Total', kind: 'money' }];
    return base(m, `Umur ${base0}`, [`Per tanggal ${asOf}`], cols, [
      ...sum.contacts.map((c): ReportRow => ({ cells: [c.contactName, ...BUCKETS.map(b => c.buckets[b.key]), c.totalMinor] })),
      ...(sum.contacts.length ? [{ cells: ['Total', ...BUCKETS.map(b => sum.totals[b.key]), sum.grandTotal], style: 'total' } as ReportRow] : []),
    ]);
  }
  const cols: Col[] = [{ header: who }, { header: 'Faktur' }, { header: 'Tanggal', kind: 'date' }, { header: 'Jatuh tempo', kind: 'date' }, { header: 'Total', kind: 'money' }, { header: 'Dibayar', kind: 'money' }, { header: 'Sisa', kind: 'money' }, { header: 'Umur' }];
  return base(m, `Rincian ${base0}`, [`Per tanggal ${asOf}`], cols, [
    ...rows.map((r): ReportRow => ({ cells: [r.contactName, r.number, r.date, r.dueDate, r.totalMinor, r.paidMinor, r.outstandingMinor, r.daysOverdue > 0 ? `${r.daysOverdue} hari lewat` : 'Belum jatuh tempo'] })),
    ...(rows.length ? [{ cells: ['Total', null, null, null, null, null, sum.grandTotal, null], style: 'total' } as ReportRow] : []),
  ]);
}

/** Penjualan/pembelian per kontak atau per barang. Retur mengurangi angka faktur. */
export function tradeSummaryDoc(d: any, m: Meta, side: 'sales' | 'purchase', by: 'contact' | 'item', start: string, end: string): ReportDoc {
  const title = side === 'sales' ? 'Penjualan' : 'Pembelian';
  const who = side === 'sales' ? 'Pelanggan' : 'Pemasok';
  const t = d.totals;
  if (by === 'contact') {
    const cols: Col[] = [{ header: who }, { header: 'Faktur', align: 'right' }, { header: 'Retur', align: 'right' },
      { header: 'Neto', kind: 'money' }, { header: 'Pajak', kind: 'money' }, { header: 'Total', kind: 'money' }];
    return base(m, `${title} per ${who}`, [periode(start, end)], cols, [
      ...d.rows.map((r: any): ReportRow => ({ cells: [r.label, r.docCount, r.returnCount, r.netMinor, r.taxMinor, r.totalMinor] })),
      ...(d.rows.length ? [{ cells: ['Total', t.docCount, t.returnCount, t.netMinor, t.taxMinor, t.totalMinor], style: 'total' } as ReportRow] : []),
    ], d.truncated ? [`Hanya ${d.rows.length} kelompok pertama yang dihitung; persempit rentang tanggal.`] : undefined);
  }
  const cols: Col[] = [{ header: 'Barang' }, { header: 'Jumlah', kind: 'qty' }, { header: 'Satuan' },
    { header: 'Neto', kind: 'money' }, { header: 'Pajak', kind: 'money' }, { header: 'Total', kind: 'money' }];
  return base(m, `${title} per Barang`, [periode(start, end)], cols, [
    ...d.rows.map((r: any): ReportRow => ({ cells: [r.label, r.quantityMilli, r.unit, r.netMinor, r.taxMinor, r.totalMinor] })),
    ...(d.rows.length ? [{ cells: ['Total', t.quantityMilli, null, t.netMinor, t.taxMinor, t.totalMinor], style: 'total' } as ReportRow] : []),
  ], d.truncated ? [`Hanya ${d.rows.length} barang pertama yang dihitung; persempit rentang tanggal.`] : undefined);
}

/** Mutasi persediaan per barang per gudang: saldo awal, masuk, keluar, saldo akhir. */
export function inventoryMovementDoc(d: any, m: Meta, start: string, end: string, warehouseLabel: string): ReportDoc {
  const cols: Col[] = [{ header: 'Barang' }, { header: 'Gudang' }, { header: 'Satuan' },
    { header: 'Awal jumlah', kind: 'qty' }, { header: 'Awal nilai', kind: 'money' },
    { header: 'Masuk jumlah', kind: 'qty' }, { header: 'Masuk nilai', kind: 'money' },
    { header: 'Keluar jumlah', kind: 'qty' }, { header: 'Keluar nilai', kind: 'money' },
    { header: 'Akhir jumlah', kind: 'qty' }, { header: 'Akhir nilai', kind: 'money' }];
  const t = d.totals;
  return base(m, 'Mutasi Persediaan', [periode(start, end), warehouseLabel], cols, [
    ...d.rows.map((r: any): ReportRow => ({ cells: [r.label, r.warehouse, r.unit, r.openingQtyMilli, r.openingValueMinor, r.inQtyMilli, r.inValueMinor, r.outQtyMilli, r.outValueMinor, r.closingQtyMilli, r.closingValueMinor] })),
    ...(d.rows.length ? [{ cells: ['Total', null, null, t.openingQtyMilli, t.openingValueMinor, t.inQtyMilli, t.inValueMinor, t.outQtyMilli, t.outValueMinor, t.closingQtyMilli, t.closingValueMinor], style: 'total' } as ReportRow] : []),
  ], d.truncated ? ['Hanya 20.000 pergerakan pertama yang dihitung; saldo awal/akhir mungkin belum lengkap.'] : undefined);
}

/** Pengingat piutang: faktur lewat jatuh tempo beserta kontak penagihan. */
export function receivablesReminderDoc(rows: any[], m: Meta, asOf: string, minDays: number): ReportDoc {
  const cols: Col[] = [{ header: 'Pelanggan' }, { header: 'Faktur' }, { header: 'Jatuh tempo', kind: 'date' },
    { header: 'Lewat (hari)', align: 'right' }, { header: 'Sisa', kind: 'money' }, { header: 'Email' }, { header: 'Telepon' }];
  const total = rows.reduce((s, r) => s + r.outstandingMinor, 0);
  return base(m, 'Pengingat Piutang', [`Per tanggal ${asOf}`, minDays > 0 ? `Lewat jatuh tempo minimal ${minDays} hari` : 'Termasuk yang belum jatuh tempo'], cols, [
    ...rows.map((r): ReportRow => ({ cells: [r.contactName, r.number, r.dueDate, r.daysOverdue > 0 ? r.daysOverdue : 0, r.outstandingMinor, r.contactEmail || null, r.contactPhone || null] })),
    ...(rows.length ? [{ cells: ['Total', null, null, null, total, null, null], style: 'total' } as ReportRow] : []),
  ]);
}

export const STOCK_SOURCE_LABEL: Record<string, string> = {
  purchase_invoice: 'Faktur Pembelian', purchase_invoice_void: 'Pembatalan Faktur Pembelian',
  sales_invoice: 'Faktur Penjualan', sales_invoice_void: 'Pembatalan Faktur Penjualan',
  sales_return: 'Retur Penjualan', sales_return_void: 'Pembatalan Retur Penjualan',
  purchase_return: 'Retur Pembelian', purchase_return_void: 'Pembatalan Retur Pembelian',
};

export function stockValueDoc(rows: any[], m: Meta): ReportDoc {
  const cols: Col[] = [{ header: 'Kode' }, { header: 'Barang' }, { header: 'Gudang' }, { header: 'Jumlah', kind: 'qty' }, { header: 'Satuan' }, { header: 'Biaya rata-rata', kind: 'money' }, { header: 'Nilai', kind: 'money' }];
  const total = rows.reduce((s, r) => s + r.valueMinor, 0);
  return base(m, 'Nilai Persediaan', ['Metode rata-rata bergerak'], cols, [
    ...rows.map((r): ReportRow => ({ cells: [r.sku, r.name, r.warehouse, r.quantityMilli, r.unit, r.avgCostMinor, r.valueMinor] })),
    ...(rows.length ? [{ cells: ['Total nilai persediaan', null, null, null, null, null, total], style: 'total' } as ReportRow] : []),
  ]);
}

export function minimumStockDoc(rows: any[], m: Meta): ReportDoc {
  const cols: Col[] = [{ header: 'Kode' }, { header: 'Barang' }, { header: 'Stok', kind: 'qty' }, { header: 'Minimum', kind: 'qty' }, { header: 'Satuan' }];
  return base(m, 'Stok Minimum', ['Total stok semua gudang di bawah batas minimum'], cols,
    rows.map((r): ReportRow => ({ cells: [r.sku, r.name, r.quantityMilli, r.minStockMilli, r.unit] })));
}

export function stockCardDoc(card: { rows: any[]; truncated: boolean }, m: Meta, itemLabel: string, warehouseLabel: string): ReportDoc {
  const cols: Col[] = [{ header: 'Tanggal', kind: 'date' }, { header: 'Sumber' }, { header: 'Nomor' }, { header: 'Gudang' }, { header: 'Jumlah', kind: 'qty' }, { header: 'Nilai', kind: 'money' }, { header: 'Saldo jumlah', kind: 'qty' }, { header: 'Saldo nilai', kind: 'money' }];
  return base(m, 'Kartu Stok', [itemLabel, warehouseLabel], cols,
    card.rows.map((r): ReportRow => ({ cells: [r.date, STOCK_SOURCE_LABEL[r.sourceType] ?? r.sourceType, r.number, r.warehouse, r.quantityMilli, r.valueMinor, r.balanceQtyMilli, r.balanceValueMinor] })),
    card.truncated ? ['Hanya 2.000 pergerakan pertama per gudang yang ditampilkan; saldo berjalan belum mencakup riwayat selanjutnya.'] : undefined);
}

/** Neraca Saldo: saldo awal, mutasi, saldo akhir per akun (kolom debit/kredit; nol dikosongkan agar terbaca). */
export function trialBalanceDoc(d: any, m: Meta, start: string, end: string): ReportDoc {
  const cols: Col[] = [{ header: 'Akun' },
    { header: 'Saldo awal Debit', kind: 'money' }, { header: 'Saldo awal Kredit', kind: 'money' },
    { header: 'Mutasi Debit', kind: 'money' }, { header: 'Mutasi Kredit', kind: 'money' },
    { header: 'Saldo akhir Debit', kind: 'money' }, { header: 'Saldo akhir Kredit', kind: 'money' }];
  const z = (n: number) => (n === 0 ? null : n);
  const t = d.totals;
  return base(m, 'Neraca Saldo', [periode(start, end)], cols, [
    ...d.rows.map((r: any): ReportRow => ({ cells: [`${r.code} ${r.name}`, z(r.openingDebit), z(r.openingCredit), z(r.periodDebit), z(r.periodCredit), z(r.closingDebit), z(r.closingCredit)] })),
    ...(d.rows.length ? [{ cells: ['Total', t.openingDebit, t.openingCredit, t.periodDebit, t.periodCredit, t.closingDebit, t.closingCredit], style: 'total' } as ReportRow] : []),
  ], [d.balanced ? 'Seimbang: total debit = total kredit pada saldo awal, mutasi, dan saldo akhir.' : 'TIDAK SEIMBANG: periksa jurnal saldo awal.']);
}

/** Buku Besar satu akun. Saldo menurut sisi normal akun. */
export function generalLedgerDoc(d: any, m: Meta, start: string, end: string): ReportDoc {
  const cols: Col[] = [{ header: 'Tanggal', kind: 'date' }, { header: 'Nomor' }, { header: 'Keterangan' }, { header: 'Debit', kind: 'money' }, { header: 'Kredit', kind: 'money' }, { header: 'Saldo', kind: 'money' }];
  const side = d.normal === 'debit' ? 'Debit' : 'Kredit';
  return base(m, 'Buku Besar', [`${d.account.code} ${d.account.name}`, periode(start, end)], cols, [
    { cells: ['Saldo awal', null, null, null, null, d.openingMinor], style: 'subtotal' },
    ...d.rows.map((r: any): ReportRow => ({ cells: [r.date, r.number, r.memo ?? '', r.debitMinor || null, r.creditMinor || null, r.balanceMinor] })),
    { cells: ['Total / Saldo akhir', null, null, d.totalDebit, d.totalCredit, d.closingMinor], style: 'total' },
  ], [`Saldo dihitung menurut sisi normal akun (${side}); saldo negatif berarti berlawanan dengan sisi normal.`]);
}

/** Laporan Jurnal Umum: setiap jurnal beserta barisnya; nomor & tanggal hanya pada baris pertama tiap jurnal. */
export function journalReportDoc(d: { entries: any[]; truncated: boolean; totalEntries: number }, m: Meta, start: string, end: string): ReportDoc {
  const cols: Col[] = [{ header: 'Tanggal', kind: 'date' }, { header: 'Nomor' }, { header: 'Akun' }, { header: 'Keterangan' }, { header: 'Debit', kind: 'money' }, { header: 'Kredit', kind: 'money' }];
  const rows: ReportRow[] = []; let td = 0, tc = 0;
  for (const e of d.entries) {
    e.lines.forEach((l: any, i: number) => {
      td += l.debitMinor; tc += l.creditMinor;
      rows.push({ cells: [i === 0 ? e.date : '', i === 0 ? e.number : '', `${l.code} ${l.name}`, l.memo || (i === 0 ? e.memo : ''), l.debitMinor || null, l.creditMinor || null], indent: l.creditMinor ? 1 : 0 });
    });
  }
  if (rows.length) rows.push({ cells: ['Total', null, null, null, td, tc], style: 'total' });
  return base(m, 'Laporan Jurnal Umum', [periode(start, end), `${d.entries.length} jurnal`], cols, rows,
    d.truncated ? [`Hanya ${d.entries.length} dari ${d.totalEntries} jurnal pertama yang ditampilkan; persempit rentang tanggal.`] : undefined);
}
