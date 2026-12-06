// Model laporan netral untuk ekspor (Excel & PDF). Tanpa dependensi; semua angka rupiah bulat dan jumlah dalam milli.
export type Kind = 'text' | 'money' | 'qty' | 'date';
export type Col = { header: string; kind?: Kind; align?: 'left' | 'right' | 'center' };
export type RowStyle = 'normal' | 'section' | 'subtotal' | 'total';
export type Cell = string | number | null;
export type ReportRow = { cells: Cell[]; style?: RowStyle; indent?: number };
export type ReportDoc = {
  company: string; title: string; subtitle?: string[];
  columns: Col[]; rows: ReportRow[]; notes?: string[];
  printedAt: string; printedBy?: string;
};

export const alignOf = (c: Col): 'left' | 'right' | 'center' => c.align ?? (c.kind === 'money' || c.kind === 'qty' ? 'right' : 'left');

const nf = new Intl.NumberFormat('id-ID');
/** Teks tampilan sel (PDF). Uang: pemisah ribuan titik, negatif dengan minus. Jumlah: milli → desimal koma. */
export function displayCell(col: Col, v: Cell): string {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'string') return v;
  if (col.kind === 'qty') {
    const neg = v < 0, a = Math.abs(v);
    const whole = Math.trunc(a / 1000), frac = String(a % 1000).padStart(3, '0').replace(/0+$/, '');
    return (neg ? '-' : '') + nf.format(whole) + (frac ? ',' + frac : '');
  }
  return nf.format(v);
}

/** Nilai numerik sel untuk Excel (jumlah milli → satuan). */
export function numericValue(col: Col, v: number): number { return col.kind === 'qty' ? v / 1000 : v; }

/** Nama berkas aman: huruf kecil, tanpa spasi/simbol. */
export function safeFileName(...parts: (string | undefined)[]): string {
  return parts.filter(Boolean).join('_').toLowerCase().normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'laporan';
}

/** Validasi bentuk: setiap baris harus sebanyak kolom; angka harus hingga (bukan NaN/Infinity). */
export function assertWellFormed(doc: ReportDoc): void {
  if (doc.columns.length < 1) throw new Error('Laporan tanpa kolom.');
  doc.rows.forEach((r, i) => {
    if (r.cells.length !== doc.columns.length) throw new Error(`Baris ${i + 1} memiliki ${r.cells.length} sel, seharusnya ${doc.columns.length}.`);
    r.cells.forEach(c => { if (typeof c === 'number' && !Number.isFinite(c)) throw new Error(`Baris ${i + 1} memuat angka tidak valid.`); });
  });
}
