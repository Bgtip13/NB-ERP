# NB ERP — Ekspor Laporan ke Excel & PDF (v1.5.0, diperluas di v1.6.0)

Setiap layar laporan punya tombol **Excel** dan **PDF** di bar atas tabel. Berkas yang diunduh berisi **persis data yang sedang tampil** (rentang tanggal, akun, barang yang dipilih), lengkap dengan nama perusahaan, judul, periode, waktu cetak, dan nama pengguna.

## Laporan yang bisa diekspor (16 tampilan)
Laba Rugi · Neraca · Perubahan Modal · Arus Kas · Mutasi Rekening · Pergerakan Kas & Bank · Umur Piutang · Rincian Piutang · Umur Hutang · Rincian Hutang · Nilai Persediaan · Stok Minimum · Kartu Stok · **Neraca Saldo · Buku Besar · Laporan Jurnal Umum (v1.6)**.
Tombol nonaktif selama data belum dimuat atau belum dipilih (mis. Mutasi Rekening sebelum akun dipilih, Kartu Stok sebelum barang dipilih).

## Cara kerja
- **Sepenuhnya di browser, tanpa dependensi baru** (tidak ada paket tambahan di `package.json`, tidak ada fungsi server baru). Kode: `lib/export/` (`report-table.ts` model, `xlsx.ts`, `pdf.ts`, `builders.ts`, `download.ts`) dan `components/export-buttons.tsx`.
- **Excel (.xlsx):** satu lembar; angka rupiah disimpan sebagai **angka sungguhan** berformat `#,##0` (bisa dijumlah/di-pivot), jumlah barang berformat `#,##0.###`. Baris judul bagian berlatar, baris total tebal bergaris atas, panel beku di bawah header tabel, lebar kolom otomatis. Teks disimpan sebagai teks literal — isi seperti `=HYPERLINK(...)` **tidak pernah dijalankan sebagai rumus**. Nilai bersifat statis (tidak ada rumus).
- **PDF:** A4, otomatis **lanskap** bila kolom banyak/lebar; kolom teks membungkus baris panjang; angka rata kanan; **header tabel diulang tiap halaman**; footer "Dicetak … oleh …" dan "Halaman x dari n". Memakai huruf standar Helvetica (tanpa huruf tersemat).
- **Izin:** tidak ada izin baru. Ekspor hanya mengubah data yang sudah boleh dilihat pengguna di layar menjadi berkas; server tidak terlibat.

## Batasan yang disengaja
- Karakter di luar Latin-1/WinAnsi (mis. aksara non-Latin, emoji, ✓) tampil sebagai `?` di **PDF** (Excel mendukung Unicode penuh). Nama akun/barang berbahasa Indonesia aman. Kolom "Rekon" Mutasi Rekening memakai "Ya".
- Belum ada: logo perusahaan/kop surat, ukuran kertas lain, kolom yang dapat dipilih, ekspor CSV, ekspor beberapa laporan sekaligus dalam satu berkas, tanda tangan/penandatanganan, penjadwalan/email otomatis.
- Ekspor **tidak dicatat di audit log** (terjadi di browser). Bila kebijakan perusahaan menuntut jejak ekspor, perlu fungsi server tersendiri (usulan terpisah).
- Kartu Stok mengikuti batas layar (2.000 pergerakan per gudang); catatan pemotongan ikut tercetak di berkas.
- Daftar dokumen (faktur, retur, Jurnal Umum manual, dll.) belum punya ekspor; hanya laporan.
- Laporan yang sangat besar dibuat di memori browser; ribuan baris aman, ratusan ribu baris belum diuji.

## Pengujian
`tests/export.test.ts` (23 tes unit: format angka, struktur ZIP/OOXML dengan CRC dibaca ulang secara independen, angka vs teks, anti-rumus, struktur PDF dan tabel xref, paginasi, pembungkusan, lanskap/potret, setiap pembangun laporan) dan `tests/integration/export.test.ts` (laporan dari data server nyata: angka di berkas = angka server; Neraca seimbang; kategori uang muka di Arus Kas; saldo akhir Kartu Stok = Nilai Persediaan). Berkas contoh juga dibuka dengan `openpyxl` dan diperiksa dengan `qpdf`/`pdftotext` serta dirender ke gambar.
