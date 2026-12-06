# NB ERP — Laporan Keuangan & Penutupan Buku (v1.1)

Semua laporan dihitung dari jurnal berstatus Diposting. Izin: *Laporan Keuangan & Buku Besar* → Lihat. Penutupan Buku memakai izin *Penutupan Buku & Proses Akhir Bulan* (Lihat/Buat); pembatalannya khusus administrator.

## Laba Rugi
- Pendapatan = akun bertipe Pendapatan. **HPP = akun beban berkode 5xxx**; beban lain = Beban Operasional. Laba Kotor = Pendapatan − HPP; Laba Bersih = Laba Kotor − Beban.
- Jurnal penutupan (`closing`, `closing_void`) **tidak diikutkan**, sehingga angka tahun yang sudah ditutup tetap terbaca.
- Akun yang dipakai harus bertipe benar; akun beban berkode 5xxx yang bukan HPP akan terbaca sebagai HPP.

## Neraca
- Per tanggal: Aset, Liabilitas, Ekuitas dari seluruh jurnal sampai tanggal itu. **Laba Tahun Berjalan** = saldo pendapatan/beban yang belum ditutup (jadi 0 setelah penutupan, saat nilainya pindah ke Saldo Laba 3200).
- Layar menampilkan status Seimbang atau selisihnya; selisih berarti ada jurnal/saldo awal yang tidak seimbang atau akun bertipe salah.

## Perubahan Modal
- Modal Awal + Laba/Rugi Bersih + mutasi akun ekuitas (setoran, prive) = Modal Akhir. Penutupan buku tidak mengubah total sehingga tidak muncul sebagai mutasi. Perhitungan diperiksa konsistensinya.

## Arus Kas (metode langsung)
- Dari mutasi semua Akun Kas & Bank, dikelompokkan menurut jenis dokumen: penerimaan pelanggan, pembayaran pemasok, penerimaan/pengeluaran kas lain-lain, transfer antar kas/bank (net 0), jurnal saldo awal, jurnal umum. Pembatalan menyatu dengan kategori asalnya. Saldo awal + kenaikan = saldo akhir (diperiksa).
- **Belum** dibagi Operasional/Investasi/Pendanaan (belum ada klasifikasi akun untuk itu) dan belum ada metode tidak langsung.

## Penutupan Buku
- Pilih awal dan akhir tahun buku → pratinjau akun yang ditutup dan laba/rugi → **Tutup Buku**. Satu jurnal `CL-<tahun>-NN` bertanggal akhir tahun: membalik saldo tiap akun pendapatan/beban, selisihnya ke **Saldo Laba (3200)** (akun harus ada dan aktif).
- Tidak ada saldo tersisa → ditolak (mencegah penutupan ganda). Periode tertutup menolak penutupan.
- Pembatalan (administrator, alasan wajib): jurnal pembalik `RC-CL-…`; saldo pendapatan/beban kembali dan dapat ditutup ulang.
- Penutupan **tidak** mengunci periode; kunci lewat Periode Akuntansi setelahnya. Transaksi baru bertanggal di tahun yang sudah ditutup akan meninggalkan saldo pendapatan/beban baru yang perlu ditutup lagi.

## Batasan
- Belum ada ekspor/cetak, perbandingan antar periode, drill-down ke jurnal, filter cabang/proyek, dan Laba Rugi bertingkat dengan akun induk.
- Laporan membaca seluruh jurnal sampai tanggal laporan (tanpa paginasi); perlu dioptimalkan pada volume besar.
