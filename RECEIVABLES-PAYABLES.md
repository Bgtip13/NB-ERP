# NB ERP — Piutang & Hutang (v0.9)

## Dokumen
- **Penerimaan Penjualan** (`PNP-0001`): pelanggan membayar satu atau beberapa faktur. Jurnal `JV-PNP-…`: **Dr Kas/Bank, Cr Piutang Usaha (1200)**.
- **Pembayaran Pembelian** (`PBP-0001`): kita membayar faktur pemasok. Jurnal `JV-PBP-…`: **Dr Utang Usaha (2100), Cr Kas/Bank**.
- Dokumen **langsung Diposting** saat disimpan (tanpa tahap draf). Tidak dapat diubah; koreksi = **Batalkan** dengan alasan → jurnal pembalik `RV-…`, status *Dibatalkan*, sisa faktur dipulihkan.

## Aturan di server
- Hanya faktur berstatus **Diposting**, milik pelanggan/pemasok yang dipilih, yang dapat dilunasi. Tanggal pelunasan tidak boleh sebelum tanggal faktur.
- Alokasi per faktur: bilangan bulat rupiah > 0, tidak melebihi sisa, tidak ada faktur ganda, maksimal 100 faktur. **Pelunasan sebagian diperbolehkan.**
- **Jumlah harus habis dialokasikan** (total dokumen = jumlah alokasi). Kelebihan bayar / uang muka belum didukung.
- Akun Kas/Bank: akun aset aktif (bukan 1200, 1300). Layar memprioritaskan kode 11xx; jika perusahaan memakai kode lain, semua akun aset ditampilkan. Sejak v1.0, bila Akun Kas & Bank sudah dibuat, hanya akun terdaftar yang aktif dapat dipilih (lihat `CASH-AND-BANK.md`).
- Periode tertutup menolak posting maupun pembatalan. Saldo faktur: `paidMinor` ditambah saat posting, dikurangi saat pembatalan (ditolak bila tidak konsisten).
- Faktur yang sudah punya pembayaran **tidak dapat dibatalkan** (batalkan dulu pembayarannya).
- Izin: *Penerimaan Penjualan* / *Pembayaran Pembelian* — Buat untuk membuat, **Ubah** untuk membatalkan, Lihat untuk melihat.

## Laporan umur (Umur/Rincian Piutang dan Hutang)
- Per tanggal pilihan (as-of). Sisa = total faktur − alokasi dari dokumen pelunasan **yang masih berlaku** dan bertanggal ≤ tanggal laporan.
- Kelompok: belum jatuh tempo, 1–30, 31–60, 61–90, >90 hari sejak jatuh tempo (jatuh tempo kosong → tanggal faktur).
- Izin: *Laporan Penjualan & Piutang* dan *Laporan Pembelian & Hutang* → Lihat.

## Batasan yang disengaja
- Belum ada: kelebihan bayar/uang muka, diskon pelunasan, selisih kurs, retur & kredit/debit pembelian, pembayaran lewat cek/giro, rekonsiliasi bank, cetak bukti. (Pengingat piutang sudah ada sejak v1.9 — lihat `BUSINESS-REPORTS.md`.)
- Laporan umur: dokumen pelunasan yang dibatalkan **dihapus seluruhnya** dari perhitungan, termasuk untuk tanggal sebelum pembatalan; faktur yang dibatalkan kemudian tidak muncul. Laporan tanggal lampau karenanya dapat berbeda dari yang tercetak saat itu.
- Aging membaca seluruh faktur terposting sampai tanggal laporan (tanpa paginasi); perlu dioptimalkan bila ribuan faktur.
- Piutang/hutang saldo awal (sebelum memakai NB ERP) belum bisa dilunasi lewat sistem karena belum berupa faktur.
