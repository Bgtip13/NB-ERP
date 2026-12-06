# NB ERP — Pengaturan perusahaan (v1.8)

Lima layar Pengaturan yang mengatur perilaku seluruh modul. Semuanya memakai izin per menu dan menulis audit log.

## Info Perusahaan (v1.7)
Identitas untuk kop faktur/laporan: nama, badan hukum, NPWP (15/16 digit), alamat, telepon, email, mata uang dasar, zona waktu, bulan awal tahun buku.

## Penomoran
- Katalog jenis dokumen ada di `convex/numberingCatalog.ts`; kunci harus sama dengan `key` pada `counters` agar urutan yang sudah berjalan tidak terputus.
- Semua nomor otomatis lewat `nextCode` (`convex/codes.ts`), yang membaca tabel `numbering` (awalan + panjang) lalu `counters` (urutan).
- Mengubah awalan/panjang tidak mereset urutan. Tombol **Kembalikan** menghapus pengaturan khusus satu jenis dokumen.
- Nomor jurnal turunan (`JV-FKT-…`, `RV-…`) mengikuti nomor dokumen sumber dan tidak diatur di sini.

## Syarat Pembayaran
- Master `paymentTerms` (nama, hari, default, aktif). Satu default; membuat default baru menurunkan yang lama.
- Pelanggan/Pemasok menyimpan `paymentTermId`; saat dipilih, `paymentTermDays` kontak disalin dari master sehingga jatuh tempo faktur mengikuti.
- Menghapus hanya bila belum dipakai kontak; selain itu nonaktifkan.

## Preferensi
- `preferences` satu baris: gudang default, pajak default penjualan (PPN Keluaran), pajak default pembelian (PPN Masukan).
- Gudang default dipakai server saat dokumen penjualan/pembelian dibuat tanpa gudang; pajak default hanya mengisi baris baru di formulir (`sales.formOptions`/`purchases.formOptions`).

## Mata Uang
- Satu mata uang dasar (`companySettings.currency`), nilai disimpan sebagai bilangan bulat.
- Dapat diubah hanya sebelum ada transaksi/jurnal; setelah itu `currencies.setBase` dan `company.update` menolaknya.
- Belum ada transaksi mata uang asing, kurs, atau revaluasi — direncanakan pada tahap berikutnya.
