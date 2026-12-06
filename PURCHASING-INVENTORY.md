# NB ERP — Pembelian & Persediaan (v0.8)

## Alur dokumen
`Pesanan Pembelian` (Draf → Dikonfirmasi) → **Konversi** → `Faktur Pembelian` (Draf → **Diposting** → Dibatalkan).
Konversi membuat draf faktur berisi salinan baris dan gudang; pesanan asal ditandai *Sudah difakturkan* dan tidak bisa dikonversi dua kali. Pesanan tidak membuat jurnal maupun stok.

> **Keputusan desain (menyimpang dari usulan awal):** *Penerimaan Barang* sebagai dokumen terpisah **belum ada**. Posting Faktur Pembelian sekaligus menerima barang. Dokumen penerimaan terpisah butuh akun "Barang Diterima Belum Ditagih" dan pencocokan selisih harga; itu dijadwalkan terpisah agar akuntansinya benar, bukan setengah jadi. Menu *Penerimaan Barang* masih berupa kerangka.

## Aturan di server
- Semua angka dihitung ulang di server (sama dengan penjualan). Pemasok harus aktif; kode pajak harus **PPN Masukan** aktif (tombol *Tambah PPN Masukan 11%* di Kode Pajak).
- Nomor otomatis: `PO-` dan `FBL-` (+4 digit). Jatuh tempo faktur = tanggal + termin pemasok bila kosong.
- Hanya draf yang bisa diubah/dihapus. Posting dan pembatalan butuh izin **Ubah**; konversi butuh Ubah di pesanan dan Buat di faktur.
- Posting ditolak jika periode ditutup, total 0, akun standar tidak ada, atau ada barang persediaan tanpa gudang.

## Jurnal faktur pembelian (saat Posting)
| Akun | Debit | Kredit |
|---|---|---|
| Persediaan: akun persediaan barang, atau **1300** | neto baris barang persediaan | |
| Beban: akun beban barang/jasa, atau **6900** | neto baris non-persediaan / baris bebas | |
| Pajak Dibayar di Muka (kode **1400**) | PPN Masukan | |
| Utang Usaha (kode **2100**) | | total |

Jurnal `JV-<nomor>`, sumber `purchase_invoice`. PPN Masukan selalu diperlakukan dapat dikreditkan (belum ada pajak tidak dapat dikreditkan).

## Persediaan: biaya rata-rata bergerak
- Saldo per **(barang, gudang)**: jumlah (milli) + nilai (rupiah). Biaya rata-rata = nilai ÷ jumlah.
- Barang masuk menambah jumlah dan nilai (nilai = neto baris, tanpa pajak). Barang keluar dinilai pada biaya rata-rata saat itu (BigInt, setengah ke atas); bila **seluruh** sisa stok keluar, seluruh sisa nilai diambil sehingga tidak ada sisa pembulatan.
- Stok negatif ditolak dengan pesan yang menyebut jumlah tersedia.
- Setiap perubahan menulis `inventoryMovements` (jumlah & nilai bertanda) dan `stockBalances` dalam mutasi yang sama dengan jurnalnya; gagal satu, gagal semua.
- **Faktur penjualan** (posting): stok keluar + jurnal HPP **Dr HPP / Cr Persediaan** dalam jurnal faktur yang sama.

## Pembatalan
- **Faktur penjualan:** jurnal pembalik (termasuk HPP) + stok kembali pada nilai semula.
- **Faktur pembelian:** jurnal pembalik + stok keluar pada nilai semula. **Ditolak** jika sudah ada pergerakan stok lain sesudahnya pada barang/gudang yang sama (rata-rata bergerak bergantung urutan) — batalkan dokumen yang lebih baru lebih dulu — atau jika stok tidak mencukupi.

## Laporan
Kartu Stok (saldo berjalan jumlah & nilai; semua gudang atau satu gudang), Nilai Persediaan (per barang per gudang), Stok Minimum (total semua gudang vs batas minimum barang). Izin: *Laporan Persediaan → Lihat*.

## Batasan yang disengaja
- Belum ada: Penerimaan Barang terpisah, Retur Pembelian, Uang Muka, Permintaan Pembelian, Transfer Barang, Penyesuaian Persediaan, Stok Opname, nomor seri/batch, Mutasi Persediaan.
- Biaya rata-rata dihitung per gudang; belum ada perpindahan antar gudang.
- Faktur penjualan v0.7 yang sudah diposting tidak dikoreksi (tanpa HPP/stok).
- Kartu Stok menampilkan maksimal 2.000 pergerakan per gudang.
