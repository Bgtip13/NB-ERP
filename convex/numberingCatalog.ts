// Katalog jenis dokumen yang nomornya dapat dikonfigurasi (Pengaturan → Penomoran).
// Kunci harus sama dengan `key` pada counters/nextCode agar urutan yang sudah berjalan tidak terputus.
export type NumberingDoc = { key: string; label: string; group: string; prefix: string };

export const NUMBERING_DOCS: NumberingDoc[] = [
  { key: 'sales_quotation', label: 'Penawaran Penjualan', group: 'Penjualan', prefix: 'PNW-' },
  { key: 'sales_order', label: 'Pesanan Penjualan', group: 'Penjualan', prefix: 'PSN-' },
  { key: 'sales_invoice', label: 'Faktur Penjualan', group: 'Penjualan', prefix: 'FKT-' },
  { key: 'sales_delivery', label: 'Pengiriman Pesanan', group: 'Penjualan', prefix: 'SJ-' },
  { key: 'sales_receipt', label: 'Penerimaan Penjualan', group: 'Penjualan', prefix: 'PNP-' },
  { key: 'sales_return', label: 'Retur Penjualan', group: 'Penjualan', prefix: 'RTJ-' },
  { key: 'sales_advance', label: 'Uang Muka Penjualan', group: 'Penjualan', prefix: 'UMJ-' },
  { key: 'sales_advance_use', label: 'Pemakaian Uang Muka Penjualan', group: 'Penjualan', prefix: 'PUM-' },
  { key: 'sales_advance_refund', label: 'Pengembalian Uang Muka Penjualan', group: 'Penjualan', prefix: 'PGU-' },

  { key: 'purchase_request', label: 'Permintaan Pembelian', group: 'Pembelian', prefix: 'PR-' },
  { key: 'purchase_order', label: 'Pesanan Pembelian', group: 'Pembelian', prefix: 'PO-' },
  { key: 'purchase_receipt', label: 'Penerimaan Barang', group: 'Pembelian', prefix: 'PB-' },
  { key: 'purchase_invoice', label: 'Faktur Pembelian', group: 'Pembelian', prefix: 'FBL-' },
  { key: 'purchase_payment', label: 'Pembayaran Pembelian', group: 'Pembelian', prefix: 'PBP-' },
  { key: 'purchase_return', label: 'Retur Pembelian', group: 'Pembelian', prefix: 'RTB-' },
  { key: 'purchase_advance', label: 'Uang Muka Pembelian', group: 'Pembelian', prefix: 'UMB-' },
  { key: 'purchase_advance_use', label: 'Pemakaian Uang Muka Pembelian', group: 'Pembelian', prefix: 'PUB-' },
  { key: 'purchase_advance_refund', label: 'Pengembalian Uang Muka Pembelian', group: 'Pembelian', prefix: 'PGB-' },

  { key: 'cash_in', label: 'Penerimaan Kas', group: 'Kas & Bank', prefix: 'KM-' },
  { key: 'cash_out', label: 'Pembayaran Kas', group: 'Kas & Bank', prefix: 'KK-' },
  { key: 'bank_transfer', label: 'Transfer Bank', group: 'Kas & Bank', prefix: 'TRF-' },

  { key: 'manual_journal', label: 'Jurnal Umum', group: 'Akuntansi', prefix: 'JU-' },
  { key: 'journal_opening_balance', label: 'Saldo Awal', group: 'Akuntansi', prefix: 'SA-' },

  { key: 'customer', label: 'Pelanggan', group: 'Data Master', prefix: 'PEL-' },
  { key: 'supplier', label: 'Pemasok', group: 'Data Master', prefix: 'PSK-' },
  { key: 'item', label: 'Barang & Jasa', group: 'Data Master', prefix: 'BRG-' },
  { key: 'warehouse', label: 'Gudang', group: 'Data Master', prefix: 'GDG-' },
];

export const NUMBERING_BY_KEY = new Map(NUMBERING_DOCS.map(d => [d.key, d]));
export const NUMBERING_GROUPS = Array.from(new Set(NUMBERING_DOCS.map(d => d.group)));

/** Validasi awalan nomor: huruf/angka/titik/garis, maksimal 12 karakter. */
export function isValidPrefix(prefix: string): boolean {
  return /^[A-Z0-9][A-Z0-9._/-]{0,11}$/.test(prefix);
}
