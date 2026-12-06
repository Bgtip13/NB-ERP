# NB ERP — Data master (v0.6)

## Cakupan
| Menu | Resource izin | Fungsi Convex |
|---|---|---|
| Pelanggan | `penjualan.pelanggan` | `contacts.*` (type `customer`) |
| Pemasok | `pembelian.pemasok` | `contacts.*` (type `supplier`) |
| Barang & Jasa | `persediaan.barang_jasa` | `items.*` |
| Gudang | `persediaan.gudang` | `warehouses.*` |
| Kategori Barang, Satuan Barang | `persediaan.kategori_satuan` | `lookups.*` |
| Kategori Pelanggan / Pemasok | `penjualan.pelanggan` / `pembelian.pemasok` | `lookups.*` |

## Aturan yang ditegakkan di server
- Kode (pelanggan `PEL-0001`, pemasok `PSK-0001`, barang `BRG-0001`, gudang `GDG-0001`) otomatis jika dikosongkan; unik; **tidak dapat diubah** setelah dibuat. Kode otomatis melewati kode yang sudah dipakai.
- NPWP 15/16 digit (pemisah titik/strip diabaikan). Termin 0–365 hari. Uang = bilangan bulat rupiah ≥ 0; stok minimum dalam milli (3 desimal) tanpa floating point.
- Barang: jenis Persediaan / Non-persediaan / Jasa; hanya Persediaan yang melacak stok dan boleh punya akun persediaan & stok minimum. Akun harus aktif dan bertipe benar (pendapatan/beban/aset). Barcode unik. Satuan harus ada dan aktif di Satuan Barang.
- Jenis dan satuan barang **dikunci** setelah dipakai di transaksi atau stok.
- Hapus hanya jika belum dipakai; selain itu nonaktifkan. Gudang aktif terakhir tidak bisa dinonaktifkan. Satuan yang dipakai barang tidak bisa diganti namanya.
- Setiap tambah/ubah/aktif/nonaktif/hapus tercatat di `auditLogs`.

## Belum ada
Kontak person & alamat pengiriman berjumlah banyak, daftar harga bertingkat, nomor seri/batch, konversi satuan, impor/ekspor Excel, cabang, saldo awal piutang/hutang/stok. Menu terkait masih berupa kerangka.
