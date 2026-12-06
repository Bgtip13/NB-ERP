# NB ERP — Laporan Penjualan, Pembelian, Persediaan & Pengingat Piutang (v1.9)

## Laporan penjualan & pembelian
Dua sudut pandang untuk tiap sisi, pada rentang tanggal:

| Menu | Isi |
|---|---|
| Penjualan per Pelanggan | Jumlah faktur, jumlah retur, neto, pajak, total per pelanggan |
| Penjualan per Barang | Jumlah barang, neto, pajak, total per barang |
| Pembelian per Pemasok | Jumlah faktur, jumlah retur, neto, pajak, total per pemasok |
| Pembelian per Barang | Jumlah barang, neto, pajak, total per barang |

- Hanya dokumen berstatus **Diposting** yang dihitung; draf dan dokumen dibatalkan diabaikan.
- **Retur mengurangi** angka: neto = neto faktur − neto retur, pajak dan total diperlakukan sama. Kolom *Retur* menampilkan nilai total retur (positif) agar mudah direkonsiliasi.
- Baris tanpa barang memakai deskripsi baris sebagai pengelompoknya (kunci `desc:`).
- Total di layar, Excel, dan PDF berasal dari data server yang sama.
- Batas 2.000 dokumen per jenis per kueri; bila terlampaui muncul catatan agar rentang dipersempit.

## Mutasi Persediaan
Per (barang, gudang) pada satu rentang:

- **Saldo awal** = seluruh pergerakan stok sebelum tanggal awal (jumlah dan nilai).
- **Masuk/Keluar** = pergerakan pada rentang; keluar ditampilkan positif, nilainya nilai keluar menurut biaya rata-rata saat transaksi.
- **Saldo akhir** = saldo awal + masuk − keluar, dalam jumlah dan nilai.
- Filter gudang opsional; total nilai awal/masuk/keluar/akhir ditampilkan di baris bawah.
- Batas 20.000 pergerakan per kueri; bila terlampaui muncul peringatan.

Berbeda dari **Kartu Stok** (satu barang, saldo berjalan per baris), laporan ini meringkas seluruh barang untuk satu periode.

## Pengingat Piutang
- Daftar faktur penjualan Diposting yang belum lunas dan sudah lewat jatuh tempo per tanggal laporan.
- Batas minimal hari lewat: 1, 7, 14, 30, 60 hari, atau 0 untuk ikut menampilkan yang belum jatuh tempo.
- Sisa tagihan dihitung seperti Umur Piutang: total faktur − alokasi pelunasan/retur yang masih berlaku sampai tanggal laporan.
- Kolom kontak memakai email/telepon pelanggan; tombol **Salin pesan** menyalin teks penagihan siap kirim (nama perusahaan, nomor faktur, tanggal jatuh tempo, nominal, dan jumlah hari lewat).
- Ekspor Excel/PDF memuat seluruh baris yang tampil.

## Izin
| Laporan | Resource |
|---|---|
| Penjualan per Pelanggan, Penjualan per Barang, Pengingat Piutang | `laporan.laporan_penjualan` → Lihat |
| Pembelian per Pemasok, Pembelian per Barang | `laporan.laporan_pembelian` → Lihat |
| Mutasi Persediaan | `laporan.laporan_persediaan` → Lihat |

Menu hanya tampil bila pengguna memiliki izin Lihat pada resource terkait; panggilan server langsung tanpa izin ditolak.

## Batasan
- Belum ada drill-down dari baris laporan ke dokumen sumber, pembanding periode sebelumnya, atau filter per tenaga penjual/kategori.
- Laporan menghitung ulang dari dokumen setiap kali dibuka (belum ada tabel ringkasan); untuk data sangat besar, persempit rentang tanggal.
- Pengingat belum mengirim email otomatis; pesan disalin untuk dikirim lewat email/WhatsApp perusahaan.
