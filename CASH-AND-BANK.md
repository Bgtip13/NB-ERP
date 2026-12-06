# NB ERP — Kas & Bank (v1.0)

## Master
- **Akun Kas & Bank** (`bankAccounts`): membungkus satu akun aset buku besar (mis. 1110 Kas Kecil, 1120 Bank) dengan nama, jenis (Kas/Bank), nama bank, dan no. rekening. Satu akun buku besar hanya boleh ditautkan satu kali. Akun 1200, 1300, 2100 (piutang, persediaan, utang usaha) ditolak.
- Setelah ada minimal satu Akun Kas & Bank, **semua** pilihan kas/bank (Penerimaan/Pembayaran Penjualan-Pembelian, Penerimaan, Pembayaran, Transfer, Rekonsiliasi) hanya menerima akun yang terdaftar dan aktif — diperiksa di server. Sebelum ada master, pelunasan v0.9 tetap memakai akun aset aktif (mode kompatibel).
- Akun yang sudah punya transaksi tidak dapat dihapus, hanya dinonaktifkan.

## Dokumen
| Menu | Nomor | Jurnal |
|---|---|---|
| Penerimaan (kas masuk tanpa faktur) | `KM-0001` | Dr Kas/Bank; Cr tiap akun sumber |
| Pembayaran (kas keluar tanpa faktur) | `KK-0001` | Dr tiap akun beban/lawan; Cr Kas/Bank |
| Transfer Bank | `TRF-0001` | Dr akun tujuan; Cr akun asal |

- Langsung **Diposting**; tidak dapat diubah. Koreksi = **Batalkan** dengan alasan → jurnal pembalik `RV-…`.
- Akun lawan tidak boleh akun kendali (1200, 1300, 2100) atau akun kas/bank lain (gunakan Transfer Bank). Jumlah = bilangan bulat rupiah > 0, maksimal 200 baris.
- Periode tertutup menolak posting dan pembatalan.
- Izin: *Penerimaan*, *Pembayaran*, *Transfer Bank* — Buat untuk membuat, **Ubah** untuk membatalkan.

## Rekonsiliasi Bank
1. Pilih akun, tanggal rekening koran, dan saldo akhir rekening koran (boleh negatif untuk cerukan).
2. Centang transaksi yang tampil di rekening koran. Selisih = saldo rekening koran − (saldo ter-rekon sebelumnya + mutasi yang dicentang).
3. **Simpan hanya bila selisih 0** (dicek di layar dan server). Maksimal 1.000 transaksi per rekonsiliasi.
- Tanggal rekonsiliasi tidak boleh lebih awal dari rekonsiliasi terakhir akun itu.
- **Histori Bank** / **Laporan Rekonsiliasi Bank**: daftar dan rincian. Hanya rekonsiliasi **terakhir** yang dapat dibatalkan (izin Ubah).
- Transaksi (termasuk pelunasan faktur v0.9) yang sudah direkonsiliasi **tidak dapat dibatalkan** sebelum rekonsiliasinya dibatalkan.
- Izin: *Rekonsiliasi Bank* — Lihat, Buat (simpan), Ubah (batalkan).

## Laporan
- **Mutasi Rekening**: saldo awal, mutasi berurutan dengan saldo berjalan, total masuk/keluar, tanda ✓ untuk yang sudah direkonsiliasi.
- **Pergerakan Kas & Bank**: saldo awal, masuk, keluar, saldo akhir semua akun. Izin: *Laporan Keuangan & Buku Besar* → Lihat.

## Batasan yang disengaja
- Belum ada: biaya admin transfer otomatis, mata uang asing, cek/giro (Pencairan Cek), Penyesuaian Kas, Kategori Kas & Bank, impor rekening koran, pencocokan otomatis.
- Saldo awal kas/bank yang dicatat lewat Saldo Awal muncul sebagai baris jurnal biasa dan dapat dicentang pada rekonsiliasi pertama.
- Mutasi Rekening membaca seluruh baris jurnal akun (tanpa paginasi); perlu dioptimalkan bila puluhan ribu baris.
- Akun kas/bank yang dinonaktifkan tetap tampil di Pergerakan Kas & Bank tetapi tidak muncul di pemilih transaksi.
