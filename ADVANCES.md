# NB ERP — Uang Muka Penjualan & Uang Muka Pembelian (v1.4.0)

**Uang Muka Penjualan** = setoran di muka dari pelanggan (kewajiban kita). **Uang Muka Pembelian** = pembayaran di muka kepada pemasok (hak kita).
Setiap uang muka punya siklus: **Diterima/Dibayar → dipakai ke faktur (satu kali atau bertahap) → sisanya dikembalikan (opsional)**. Semua dokumen langsung berstatus *Diposting*; koreksi lewat **pembatalan + jurnal pembalik** (seperti Penerimaan/Retur).

## Dokumen & nomor
| Dokumen | Penjualan | Pembelian |
|---|---|---|
| Uang muka | `UMJ-0001` (`sales_advance`) | `UMB-0001` (`purchase_advance`) |
| Pemakaian ke faktur | `PUM-0001` (`sales_advance_use`) | `PUB-0001` (`purchase_advance_use`) |
| Pengembalian sisa | `PGU-0001` (`sales_advance_refund`) | `PGB-0001` (`purchase_advance_refund`) |

## Jurnal
| | Penjualan (pelanggan) | Pembelian (pemasok) |
|---|---|---|
| Uang muka | Dr Kas/Bank, **Cr 2400 Uang Muka Pelanggan** (liabilitas) | **Dr 1450 Uang Muka Pemasok** (aset), Cr Kas/Bank |
| Dipakai ke faktur | Dr 2400, **Cr 1200 Piutang Usaha** | **Dr 2100 Utang Usaha**, Cr 1450 |
| Dikembalikan | Dr 2400, Cr Kas/Bank | Dr Kas/Bank, Cr 1450 |

Pemakaian bekerja seperti pelunasan: mencatat alokasi ke faktur (`settlementAllocations`) dan menambah `paidMinor` faktur, sehingga **sisa tagihan, Umur Piutang/Hutang, dan Rincian** otomatis ikut. Pemakaian tidak menyentuh Kas/Bank, jadi tidak muncul di Arus Kas maupun rekonsiliasi.

## Akun baru (penting saat update)
- **2400 Uang Muka Pelanggan** (liabilitas) dan **1450 Uang Muka Pemasok** (aset) ikut di seed Daftar Akun untuk perusahaan **baru**.
- **Perusahaan yang sudah berjalan** (v1.3 atau lebih lama): buka *Uang Muka Penjualan/Pembelian* — jika akun belum ada, muncul banner dan tombol **Siapkan akun uang muka** (butuh izin Buat pada Daftar Akun; idempoten). Tanpa akun, posting ditolak dengan pesan yang menyebut kodenya. Jika perusahaan memakai kode lain untuk akun serupa, buat akun 2400/1450 secara terpisah — kode ini sama dengan konvensi 1200/2100 pada modul lain (belum ada layar pengaturan akun bawaan).

## Aturan (ditegakkan di server)
- Uang muka: pelanggan/pemasok **aktif**, jumlah bilangan bulat rupiah > 0, akun kas/bank aktif (terdaftar di *Akun Kas & Bank* bila master sudah dipakai; bukan 1200/1300/2100/1450/2400), periode terbuka.
- Pemakaian: faktur harus **Diposting**, milik kontak yang sama dengan uang muka, tanggal tidak sebelum tanggal uang muka maupun faktur; jumlah per faktur ≤ sisa tagihan; **total ≤ sisa uang muka**; tidak boleh faktur ganda dalam satu dokumen; boleh beberapa faktur sekaligus dan sebagian.
- Pengembalian: ≤ sisa uang muka; wajib memilih akun kas/bank.
- Pembatalan: uang muka **yang sudah dipakai/dikembalikan tidak bisa dibatalkan** — batalkan pemakaian/pengembaliannya dulu (bisa dari layar *Lihat*). Membatalkan pemakaian memulihkan sisa tagihan faktur dan sisa uang muka. Uang muka dan pengembalian yang sudah **direkonsiliasi bank** tidak bisa dibatalkan (batalkan rekonsiliasi terakhir dulu). Periode tertutup menolak semuanya.
- Faktur yang sudah dibayar dengan uang muka tidak bisa dibatalkan (aturan "sudah ada pembayaran" yang sama); batalkan pemakaiannya dulu.
- **Arus Kas**: uang muka dan pengembaliannya punya kategori sendiri ("Uang muka dari pelanggan", dst.), bukan "Lainnya".

## Izin
`penjualan.uang_muka` dan `pembelian.uang_muka`. **Buat** = mencatat uang muka; **Ubah** = memakai, mengembalikan, dan membatalkan; **Lihat** = melihat daftar & riwayat. Tidak ada Hapus (dokumen terposting tidak dihapus). *Siapkan akun* butuh izin Buat pada *Daftar Akun*.

## Belum ada
- Uang muka **otomatis** terpakai saat faktur diposting (sekarang dipakai manual dari layar Uang Muka), dan pilihan memakai uang muka dari layar Penerimaan/Pembayaran.
- Uang muka terhadap **Pesanan** (PO/SO) tertentu; hubungan ke dokumen pesanan hanya lewat kolom Referensi.
- Kelebihan bayar pada Penerimaan/Pembayaran yang otomatis menjadi uang muka; retur lebih besar dari tagihan menjadi uang muka (tetap uang kembali).
- Uang muka PPN (faktur pajak uang muka) — koreksi/DPP uang muka belum dimodelkan; validasi dengan konsultan pajak.
- Uang muka mata uang asing.
- Saldo uang muka per kontak sebagai laporan tersendiri (saldo ada di daftar dan di Neraca/Neraca Saldo akun 2400/1450).
- Umur Piutang/Hutang tidak menampilkan uang muka sebagai pengurang saldo kontak: laporan menampilkan faktur terbuka saja; uang muka belum terpakai terlihat di daftar Uang Muka.
