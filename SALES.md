# NB ERP — Penjualan (v0.7)

## Alur dokumen
`Penawaran` (Draf → Terkirim → Disetujui) → **Konversi** → `Pesanan` (Draf → Dikonfirmasi) → **Konversi** → `Faktur` (Draf → **Diposting** → Dibatalkan).
Konversi membuat **draf baru** berisi salinan baris; dokumen asal ditandai (Sudah dikonversi / Sudah difakturkan) dan tidak bisa dikonversi dua kali. Penawaran dan Pesanan **tidak** membuat jurnal.

## Aturan yang ditegakkan di server
- Semua angka (baris, diskon, PPN, total) **dihitung ulang di server**; angka dari browser tidak dipercaya. Uang bilangan bulat rupiah, jumlah milli (3 desimal), perkalian BigInt, pembulatan setengah ke atas. PPN dihitung per baris dari nilai neto (setelah diskon).
- Hanya dokumen **Draf** yang bisa diubah/dihapus. Dokumen lain dibatalkan, tidak dihapus.
- Pelanggan harus aktif; barang aktif; kode pajak harus **PPN Keluaran** aktif. Tarif kode pajak yang sudah dipakai dokumen tidak bisa diubah (buat kode baru).
- Nomor otomatis: `PNW-`, `PSN-`, `FKT-` (+4 digit). Jatuh tempo faktur = tanggal + termin pelanggan bila dikosongkan.
- Izin per menu: Penawaran / Pesanan / Faktur Penjualan (Lihat/Buat/Ubah/Hapus). Posting & pembatalan butuh **Ubah**; konversi butuh Ubah di dokumen asal dan Buat di dokumen tujuan.

## Jurnal faktur (saat Posting)
| Akun | Debit | Kredit |
|---|---|---|
| Piutang Usaha (kode **1200**) | total | |
| Pendapatan: Akun Pendapatan barang, atau **4100** bila kosong | | neto per akun |
| Utang Pajak (kode **2200**) | | PPN (hanya bila ada) |

Nomor jurnal `JV-<nomor faktur>`; sumber `sales_invoice`. Posting ditolak jika periode ditutup, total 0, atau akun tidak ada/aktif (pesan menyebut kode akunnya).
**Pembatalan** faktur Diposting membuat jurnal pembalik `RV-<nomor faktur>` pada tanggal faktur (ditolak jika periode ditutup atau sudah ada penerimaan pembayaran); faktur menjadi status "Dibatalkan".

## Batasan yang disengaja (jujur)
- **Stok dan HPP (sejak v0.8):** faktur barang persediaan kini mengurangi stok pada biaya rata-rata dan menjurnal HPP (Dr 5100 / akun beban barang, Cr 1300 / akun persediaan barang) dalam jurnal `JV-` yang sama. Faktur perlu **gudang pengirim**; stok tidak cukup → posting ditolak. **Faktur yang sudah diposting pada v0.7 tidak dikoreksi otomatis** (tanpa pergerakan stok dan tanpa HPP). Pembatalan faktur v0.8 mengembalikan stok pada nilai semula. Lihat `PURCHASING-INVENTORY.md`.
- Akun piutang/pajak/pendapatan bawaan dicari lewat **kode** akun standar (1200/2200/4100). Jika perusahaan memakai kode lain, diperlukan pengaturan akun bawaan (belum ada layar pengaturannya).
- Penerimaan pembayaran & saldo piutang ada sejak v0.9 (`RECEIVABLES-PAYABLES.md`). Belum ada: retur, uang muka, pengiriman pesanan, cetak/PDF, diskon tingkat dokumen, pengurangan sebagian pesanan.
- Daftar dokumen menampilkan 500 terbaru per jenis.
