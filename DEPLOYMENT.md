# NB ERP — Panduan deployment per perusahaan

Satu perusahaan = satu deployment web + satu deployment Convex. Kode aplikasi **tidak diubah** per pelanggan; hanya konfigurasi.

## Konfigurasi per pelanggan

| Di mana | Variabel | Fungsi |
|---|---|---|
| Web (host) | `NEXT_PUBLIC_CONVEX_URL` | URL Convex milik pelanggan ini |
| Convex env | `SETUP_CODE` | **Wajib.** Rahasia (≥12 karakter) untuk membuat administrator pertama. Tanpa ini setup ditolak. |
| Convex env | `COMPANY_NAME`, `COMPANY_TIMEZONE` | Opsional; nilai awal identitas perusahaan |
| Convex env | `JWT_PRIVATE_KEY`, `JWKS`, `SITE_URL` | Dibuat oleh `npx @convex-dev/auth` |

## Pelanggan baru (tanpa ubah kode)
1. Buat project/deployment Convex baru untuk pelanggan; `npx convex deploy`.
2. `npx @convex-dev/auth` (kunci JWT), lalu `npx convex env set SETUP_CODE "..."`.
3. Deploy web dengan `NEXT_PUBLIC_CONVEX_URL` pelanggan.
4. Buka web → layar **Setup Awal** → isi nama perusahaan, administrator, `SETUP_CODE`, kata sandi.
5. Serahkan administrator; di **Pengaturan → Akses Grup** dan **Pengguna** daftarkan staf.

## Pemulihan jika administrator terkunci (hanya pemilik deployment)
`npx convex run users:recoverByEmail '{"email":"admin@perusahaan.co.id"}'` → mencetak kode aktivasi baru (kredensial lama dihapus).

## Checklist uji pertama (WAJIB sebelum dipakai nyata — belum diverifikasi pada Convex hidup)
1. Setup awal dengan kode salah → ditolak; kode benar → masuk sebagai Administrator.
2. Setelah ada pengguna, form Setup Awal tidak muncul lagi; daftar bebas dengan email asing → ditolak.
3. Buat Akses Grup "Akuntan" (Buku Besar: Jurnal Umum Lihat+Buat). Buat pengguna Operator di grup itu → dapat kode aktivasi.
4. Aktivasi lewat login (email + kode + sandi); kode kedua kali/kedaluwarsa/salah → ditolak dengan pesan seragam.
5. Operator: menu hanya yang berizin; buka URL `/modul/pengguna` langsung → "Akses ditolak"; panggil `accounts:create` tanpa izin → ditolak server.
6. Ubah grup operator saat ia login → sesinya keluar; nonaktifkan → tidak bisa login.
7. Administrator terakhir tidak bisa dinonaktifkan/diturunkan. Ganti kata sandi → sesi perangkat lain keluar.
8. Percobaan sandi salah berulang → dibatasi (rate limit bawaan Convex Auth).

## Checklist uji v0.6 (data master — belum diverifikasi pada Convex hidup)
1. `npx convex dev` menerapkan skema baru tanpa galat (tabel `lookups`, `counters`; indeks baru).
2. Satuan Barang: klik **Isi satuan umum** → 12 satuan muncul; klik lagi tidak mungkin (tombol hilang).
3. Buat Pelanggan tanpa kode → `PEL-0001`; buat lagi → `PEL-0002`; kode manual duplikat → ditolak. NPWP 12 digit → ditolak.
4. Buat Barang jenis Persediaan dengan akun persediaan; jenis Jasa → kolom stok minimum & akun persediaan tersembunyi.
5. Operator tanpa izin `Pelanggan → Lihat` membuka `/modul/pelanggan` → Akses ditolak; panggil `contacts:create` langsung → ditolak server.
6. Operator dengan Lihat saja: tombol Baru/Ubah/Hapus tidak muncul.
7. Nonaktifkan gudang aktif terakhir → ditolak. Hapus kategori yang dipakai → ditolak dengan pesan jelas.
8. Cek `auditLogs`: setiap aksi di atas tercatat.

## Checklist uji v0.7 (penjualan — belum diverifikasi pada Convex hidup)
Prasyarat: Daftar Akun terisi (**Seed** akun Indonesia: ada 1200, 2200, 4100); satu pelanggan; satu barang.
1. Kode Pajak → **Tambah PPN 11%** → muncul `PPN11`; ubah tarif sebelum dipakai berhasil.
2. Faktur baru: 2 baris, satu pakai PPN11 dan diskon → total di layar sama dengan total tersimpan di daftar (hitung manual: neto × 11%).
3. Posting faktur → status Diposting; di Jurnal Umum ada `JV-FKT-0001` seimbang (Piutang = Pendapatan + PPN). Neraca Saldo bertambah sesuai.
4. Faktur Diposting tidak bisa diubah/dihapus (tombol hilang; panggil `sales:update` langsung → ditolak).
5. Batalkan faktur dengan alasan → ada `RV-FKT-0001` (debit/kredit terbalik), Neraca Saldo kembali nol untuk faktur itu.
6. Tutup periode lalu coba posting faktur bertanggal di periode itu → ditolak.
7. Penawaran: Kirim → Setujui → Konversi → Pesanan draf (referensi = nomor penawaran); konversi kedua kali → ditolak. Pesanan: Konfirmasi → Konversi → Faktur draf.
8. Operator hanya dengan Faktur Penjualan Lihat+Buat: bisa membuat draf tetapi tidak ada tombol Posting; panggil `sales:post` → ditolak.
9. Hapus akun 1200 (nonaktifkan) lalu Posting → pesan jelas menyebut kode 1200.

## Checklist uji v0.8 (pembelian & persediaan — belum diverifikasi pada Convex hidup)
Prasyarat: checklist v0.7 lolos; Daftar Akun berisi 1300, 1400, 2100, 5100, 6900; satu pemasok; satu gudang; satu barang jenis **Persediaan** (harga beli 100.000, harga jual 150.000); `npx convex dev` menerapkan skema baru (tabel `stockBalances`, kolom `valueMinor`, indeks `by_source`) tanpa galat.
1. Kode Pajak → **Tambah PPN Masukan 11%** → muncul `PPNM11`.
2. Pesanan Pembelian: buat (10 unit), Konfirmasi, Konversi → Faktur Pembelian draf berisi salinan baris dan gudang; konversi kedua kali → ditolak.
3. Posting faktur dengan PPN: `JV-FBL-0001` seimbang (Dr Persediaan 1.000.000 + Dr 1400 110.000, Cr 2100 1.110.000). Nilai Persediaan: 10 unit, rata-rata 100.000, nilai 1.000.000.
4. Faktur pembelian kedua 10 unit @200.000 → rata-rata 150.000, nilai 3.000.000.
5. Faktur Penjualan 4 unit tanpa gudang → posting ditolak (minta gudang). Dengan gudang → `JV-FKT-…` memuat Dr 5100 / Cr 1300 sebesar 600.000; stok 16 unit, nilai 2.400.000. Jual 17 unit → ditolak (stok tidak cukup).
6. Batalkan faktur penjualan itu → `RV-…` membalik semua baris termasuk HPP; stok kembali 20 unit, nilai 3.000.000.
7. Batalkan faktur pembelian pertama saat faktur kedua ada → ditolak (ada pergerakan berikutnya). Batalkan yang kedua dulu → berhasil; stok dan Neraca Saldo kembali.
8. Kartu Stok barang itu: urutan masuk/keluar/pembalikan dan saldo berjalan sesuai angka di atas. Stok Minimum: isi minimum 100 pada barang → barang muncul.
9. Operator hanya dengan Faktur Pembelian Lihat+Buat: bisa membuat draf, tidak ada tombol Posting; panggil `purchases:post` langsung → ditolak server. Tanpa izin Laporan Persediaan → `inventory:stockCard` ditolak.

## Checklist uji v0.9 (piutang & hutang — belum diverifikasi pada Convex hidup)
Prasyarat: checklist v0.8 lolos; akun 1100–1120 (Kas/Bank), 1200, 2100 ada; satu faktur penjualan Diposting (total mis. 1.110.000, dikenai PPN) dan satu faktur pembelian Diposting; `npx convex dev` menerapkan skema baru (tabel `settlementAllocations`, kolom `accountId`) tanpa galat.
1. Penerimaan Penjualan baru: pilih pelanggan → hanya faktur belum lunas muncul. Isi 500.000 (sebagian) → `JV-PNP-0001`: Dr Bank 500.000 / Cr 1200 500.000. Daftar Faktur Penjualan: Sisa 610.000.
2. Penerimaan kedua, klik **Lunasi** → sisa 0. Coba isi lebih dari sisa → ditolak (layar dan server). Faktur yang sama dua kali dalam satu dokumen tidak mungkin dari layar; panggil `settlements:create` langsung dengan faktur ganda → ditolak.
3. Batalkan Faktur Penjualan yang sudah ada penerimaannya → ditolak. Batalkan penerimaan kedua dengan alasan → `RV-PNP-0002`, status Dibatalkan, sisa faktur kembali.
4. Pembayaran Pembelian: lunasi sebagian → `JV-PBP-0001`: Dr 2100 / Cr Bank. Neraca Saldo: Piutang/Utang sesuai selisih faktur dikurangi pembayaran.
5. Tutup periode lalu buat/batalkan penerimaan bertanggal di periode itu → ditolak.
6. Umur Piutang per hari ini dan per tanggal 60 hari ke depan: faktur bergeser ke kolom yang tepat; total kolom = total Piutang Usaha di Neraca Saldo (bila tidak ada saldo awal piutang). Rincian Piutang memuat sisa per faktur. Ulangi untuk Hutang.
7. Operator tanpa izin Penerimaan Penjualan → Buat: tombol Baru hilang; panggil `settlements:create` → ditolak. Operator dengan Buat tetapi tanpa Ubah: tidak ada tombol Batalkan; `settlements:voidSettlement` → ditolak. Tanpa izin Laporan Penjualan → `aging:receivables` ditolak.
8. Cek `auditLogs`: setiap pembuatan dan pembatalan tercatat.

## Checklist uji v1.0 (kas & bank — belum diverifikasi pada Convex hidup)
Prasyarat: checklist v0.9 lolos; akun 1110 dan 1120 ada, plus satu akun pendapatan lain (4900) dan satu beban (6900); `npx convex dev` menerapkan skema baru (tabel `bankAccounts`, `cashLines`, `reconciliations`, `reconciledLines`; kolom `toAccountId`) tanpa galat.
1. **Akun Kas & Bank** → Baru: tautkan 1110 sebagai *Kas* dan 1120 sebagai *Bank* (isi nama bank & no. rekening). Tautkan 1120 lagi → ditolak. Coba 1200 → ditolak. Saldo tampil sesuai Neraca Saldo.
2. **Pelunasan memakai master**: Penerimaan Penjualan baru → pilihan akun kas/bank hanya 1110 dan 1120. Panggil `settlements:create` dengan akun aset lain (mis. 1500) → ditolak server.
3. **Penerimaan** `KM-0001`: bank 1120, dua baris (4900 Rp 700.000 dan 6900 Rp 300.000). Jurnal `JV-KM-0001`: Dr 1120 1.000.000; Cr 4900 700.000; Cr 6900 300.000. Coba baris dengan akun 1200 atau 1110 → ditolak.
4. **Pembayaran** `KK-0001`: bank 1120, satu baris 6900 Rp 250.000 → Dr 6900 / Cr 1120.
5. **Transfer Bank** `TRF-0001`: 1120 → 1110 Rp 500.000 → Dr 1110 / Cr 1120. Akun asal = tujuan → ditolak. Neraca Saldo: total debit = total kredit.
6. **Batalkan** KM-0001 dengan alasan → `RV-KM-0001`, status Dibatalkan, saldo bank kembali. Tutup periode lalu buat/batalkan dokumen bertanggal di periode itu → ditolak.
7. **Mutasi Rekening** akun 1120: saldo awal, baris urut tanggal, saldo berjalan; saldo akhir = saldo 1120 di Neraca Saldo. **Pergerakan Kas & Bank**: total masuk/keluar cocok dengan Mutasi Rekening.
8. **Rekonsiliasi Bank** 1120: isi saldo rekening koran sengaja salah → tombol Simpan nonaktif; panggil `reconciliation:reconcile` dengan selisih ≠ 0 → ditolak. Isi saldo benar (saldo ter-rekon + transaksi dicentang) → tersimpan. Mutasi Rekening menampilkan ✓.
9. Batalkan dokumen yang sudah direkonsiliasi (mis. KK-0001, atau penerimaan faktur) → ditolak. **Histori Bank**: batalkan rekonsiliasi terakhir → berhasil, ✓ hilang, dokumen kini bisa dibatalkan. Dengan dua rekonsiliasi, membatalkan yang lama → ditolak.
10. Operator tanpa izin *Akun Kas & Bank → Lihat*: menu tersembunyi, `bankAccounts:list` ditolak. Operator dengan Penerimaan *Buat* tetapi tanpa *Ubah*: tidak ada tombol Batalkan; `cash:voidDoc` ditolak. Operator dengan Rekonsiliasi *Lihat* saja: kotak centang nonaktif; `reconciliation:reconcile` dan `undoLast` ditolak. Tanpa izin Laporan Keuangan → `cashReports:statement` ditolak.
11. Cek `auditLogs`: pembuatan akun kas/bank, dokumen, pembatalan, rekonsiliasi, dan pembatalan rekonsiliasi tercatat.


## Checklist uji v1.1 (laporan keuangan & penutupan buku — belum diverifikasi pada Convex hidup)
Prasyarat: checklist v1.0 lolos; Daftar Akun memuat 3200 Saldo Laba, 4100, 5100, 6xxx; ada faktur penjualan terposting, pembayaran/penerimaan kas, dan setidaknya satu Akun Kas & Bank.
1. **Laba Rugi** rentang tahun ini: Pendapatan = total penjualan neto (tanpa PPN); HPP = jurnal 5100; Laba Bersih = Pendapatan − HPP − Beban (hitung manual dari Neraca Saldo).
2. **Neraca** per hari ini: pesan *Seimbang*. Laba Tahun Berjalan = Laba Bersih dari langkah 1 (bila semua transaksi tahun ini). Bila *tidak seimbang*, kirim selisihnya ke saya.
3. **Perubahan Modal**: Modal Awal + Laba + mutasi = Modal Akhir, tanpa peringatan tidak konsisten; Modal Akhir sama dengan Total Ekuitas di Neraca.
4. **Arus Kas** rentang yang sama: Saldo Awal + Kenaikan = Saldo Akhir; Saldo Akhir sama dengan total saldo akun kas/bank di Pergerakan Kas & Bank. Transfer Bank muncul bernilai 0. Batalkan satu Penerimaan lalu muat ulang: kategorinya berkurang.
5. **Penutupan Buku**: isi awal-akhir tahun yang berisi transaksi → pratinjau menampilkan semua akun pendapatan/beban dan laba. Tutup Buku → `CL-<tahun>-01` di Jurnal Umum, seimbang, akun 3200 bertambah sebesar laba.
6. Sesudah penutupan: Laba Rugi tahun itu **tidak berubah**; Neraca per akhir tahun tetap seimbang dengan Laba Tahun Berjalan 0 dan Saldo Laba bertambah; Perubahan Modal tetap konsisten. Tutup Buku lagi dengan rentang sama → ditolak (tidak ada saldo).
7. **Batalkan** penutupan sebagai administrator dengan alasan → `RC-CL-<tahun>-01`, status Dibatalkan, Laba Tahun Berjalan kembali; bisa ditutup ulang (`-02`). Operator non-admin tidak melihat tombol Batalkan; panggil `closing:cancel` → ditolak.
8. Nonaktifkan akun 3200 → Tutup Buku ditolak dengan pesan menyebut kode 3200 (tombol nonaktif di layar).
9. Tutup periode yang memuat tanggal akhir tahun lalu coba Tutup Buku → ditolak.
10. Operator tanpa izin Laporan Keuangan → keempat laporan ditolak (`financialReports:*`); operator dengan Penutupan Buku Lihat saja: tidak ada tombol Tutup Buku, `closing:close` ditolak.
11. Cek `auditLogs`: penutupan dan pembatalan tercatat.

## Pengujian otomatis (v1.2)
Sebagian besar checklist v0.6–v1.1 di atas kini tercakup tes otomatis (`npm run test:integration`): jurnal seimbang, rata-rata stok, HPP, alokasi pelunasan, pembatalan, periode tertutup, rekonsiliasi, penutupan buku, dan izin. Checklist manual tetap diperlukan untuk: alur login/aktivasi (Convex Auth), tampilan layar, dan kasus nyata pelanggan. Lihat `GO-LIVE.md`.

## Checklist uji v1.3 (Retur — logika sudah dites otomatis; ini untuk layar di browser)
Prasyarat: satu faktur penjualan Diposting dan satu faktur pembelian Diposting berisi barang persediaan.
1. Retur Penjualan → Retur Baru → pilih pelanggan, faktur, isi jumlah (atau klik **Semua**): total & "mengurangi tagihan faktur" tampil benar; simpan → status Diposting.
2. Penerimaan/Aging: sisa tagihan faktur berkurang sebesar retur; Kartu Stok: ada baris masuk pada biaya asal.
3. Faktur yang sudah dilunasi: retur memunculkan pilihan akun kas/bank; tanpa pilihan, tombol simpan menolak dengan pesan jelas.
4. Coba retur melebihi sisa jumlah → pesan "melebihi sisa"; kolom jumlah baris yang sudah habis diretur terkunci.
5. Batalkan retur dengan alasan → tagihan dan stok pulih; Neraca Saldo tetap seimbang.
6. Retur Pembelian: sama; pada barang yang sudah terjual seluruhnya, retur ditolak dengan pesan stok tidak cukup.
7. Operator tanpa izin Retur: menu tersembunyi; panggilan langsung ditolak.

## Checklist uji v1.4 (Uang Muka — logika sudah dites otomatis; ini untuk layar di browser)
Prasyarat: satu pelanggan dan satu pemasok, akun Kas/Bank, satu faktur penjualan dan satu faktur pembelian Diposting. **Perusahaan lama:** buka Uang Muka Penjualan → klik **Siapkan akun uang muka** (membuat 2400 dan 1450).
1. Uang Muka Penjualan → Uang Muka Baru (Rp 500.000) → `UMJ-0001` Diposting; di Neraca Saldo: Bank +500.000, 2400 kredit 500.000. Akun non-kas (mis. Aset Tetap) tidak muncul di pilihan kas/bank.
2. Pada baris tadi klik **Pakai** → hanya faktur pelanggan itu yang muncul; tombol **Maks** mengisi sisa terkecil antara sisa tagihan dan sisa uang muka; total "Sisa setelahnya" tampil benar; simpan → `PUM-0001`. Faktur: sisa tagihan berkurang; Umur Piutang ikut berubah.
3. Isi jumlah melebihi sisa tagihan atau sisa uang muka → pesan jelas, tidak tersimpan.
4. **Kembalikan** sisa → `PGU-0001`; kolom Sisa menjadi 0 dan tombol Pakai/Kembalikan hilang. Arus Kas: baris "Uang muka dari pelanggan" dan "Pengembalian uang muka pelanggan".
5. **Lihat** uang muka → riwayat memuat pemakaian & pengembalian beserta faktur; batalkan pemakaian dari sana → sisa tagihan dan sisa uang muka pulih. Batalkan uang muka yang masih ada pemakaian → ditolak; setelah semua riwayat dibatalkan → bisa dibatalkan.
6. Uang Muka Pembelian: ulangi 1–5 (jurnal kebalikannya: 1450 debit, Utang Usaha turun saat dipakai; pengembalian = uang masuk).
7. Rekonsiliasi bank atas transaksi uang muka lalu coba batalkan → ditolak. Tutup periode lalu coba posting/batalkan → ditolak.
8. Operator hanya izin Lihat: tombol Baru/Pakai/Kembalikan/Batalkan tidak tampil; panggilan langsung ke server ditolak.

### Release v1.4.0 — Uang Muka Penjualan & Pembelian
Setoran di muka (terima/bayar → pakai ke faktur → kembalikan sisa), jurnal otomatis ke akun 2400/1450, pembatalan, kategori Arus Kas, tombol penyiapan akun untuk perusahaan lama. 10 tes unit dan 13 tes integrasi baru. Lihat `ADVANCES.md`.

## Checklist uji v1.5 (Ekspor — logika dan format berkas sudah dites otomatis; ini untuk browser)
1. Laba Rugi → isi rentang → klik **Excel**: berkas `laba-rugi_<dari>_<sampai>.xlsx` terunduh; buka di Excel/LibreOffice: nama perusahaan di atas, angka rata kanan berformat ribuan, sel angka bisa dijumlah (pilih beberapa sel → status bar menampilkan Sum), baris total tebal, header tabel tetap terlihat saat menggulir. Klik **PDF**: terunduh dan terbuka di penampil PDF bawaan; header, nomor halaman, dan nama pencetak benar.
2. Bandingkan angka di berkas dengan layar untuk: Neraca (Aset = Liabilitas + Ekuitas, catatan "Seimbang"), Arus Kas (ada baris Uang muka bila ada transaksinya), Umur Piutang vs Rincian Piutang (total sama).
3. Mutasi Rekening dan Kartu Stok: tombol nonaktif sebelum akun/barang dipilih; sesudah dipilih, berkas memuat nama akun/barang di bawah judul. Ubah rentang tanggal → berkas mengikuti.
4. Nama pelanggan/barang dengan tanda kutip, `&`, atau diawali `=` diekspor apa adanya (Excel tidak menjalankannya sebagai rumus).
5. Laporan panjang (mis. Kartu Stok >100 baris): PDF berpaginasi, header diulang, "Halaman x dari n" benar. Umur Piutang (banyak kolom) otomatis lanskap.
6. Uji di Chrome dan Safari/iOS (unduhan Blob), serta pemblokir pop-up/unduhan perusahaan bila ada.

### Release v1.5.0 — Ekspor laporan ke Excel & PDF
Tombol Excel/PDF pada 13 tampilan laporan, tanpa dependensi baru. 23 tes unit dan 2 tes integrasi baru. Lihat `EXPORT.md`.

## Checklist uji v1.6 (Neraca Saldo, Buku Besar, Jurnal Umum — logika diuji otomatis; ini untuk tampilan & data hidup)
Prasyarat: checklist v1.0–v1.5 lolos dan ada transaksi (faktur, kas, bank) di satu bulan.
1. **Neraca Saldo** (rentang bulan itu): pesan *Seimbang*; saldo awal = saldo akhir bulan sebelumnya; saldo akhir akun bank = saldo di Akun Kas & Bank dan di Neraca. Ubah rentang → angka berubah. Klik **Excel/PDF**: total sama dengan layar.
2. **Buku Besar**: pilih akun 1120 → saldo awal, baris urut tanggal, saldo berjalan; saldo akhir = baris akun 1120 di Neraca Saldo. Pilih akun 3200 atau 4100 (kredit-normal): saldo positif bila kredit lebih besar. Tombol Excel/PDF nonaktif sebelum akun dipilih.
3. **Laporan Jurnal Umum**: memuat jurnal faktur, kas, dan jurnal manual; total debit = total kredit; tanggal/nomor hanya di baris pertama tiap jurnal. Rentang sangat panjang (>1.000 jurnal) menampilkan catatan terpotong.
4. **Jurnal Umum → Jurnal Baru**: dua baris (Bank 1120 debit, 3200 kredit) → indikator *Seimbang*, nomor kosong → `JU-0001`; ubah satu angka → tombol Simpan nonaktif dan selisih tampil. Posting; muncul di daftar dan di Laporan Jurnal Umum.
5. **Balik Jurnal** pada jurnal itu dengan alasan → `RV-JU-0001` berstatus *Jurnal pembalik*, jurnal asal *Sudah dibalik*; saldo akun kembali. Coba balik lagi → tombol hilang/ditolak. Isi tanggal pembalikan sebelum tanggal jurnal → ditolak.
6. Coba balik jurnal yang baris banknya sudah direkonsiliasi → ditolak (Histori Bank → batalkan rekonsiliasi dulu). Tutup periode lalu balik jurnal bertanggal di periode itu → ditolak.
7. Operator dengan Jurnal Umum *Lihat* saja: daftar tampil, tidak ada tombol Jurnal Baru/Balik Jurnal. Operator dengan *Buat* tanpa izin Laporan Keuangan: bisa membuat jurnal (daftar akun terisi) tetapi menu Neraca Saldo/Buku Besar tersembunyi dan terkunci di server.
8. Tampilan: Neraca Saldo (7 kolom) terbaca di layar laptop dan tidak merusak tata letak di tablet; berkas PDF-nya otomatis lanskap.


## Checklist uji v1.7 (Daftar Akun, Periode Akuntansi, Saldo Awal, Info Perusahaan — logika sudah dites otomatis; ini untuk layar di browser)
Prasyarat: deployment Convex baru atau perusahaan baru; `npx convex dev` menerapkan skema (tanpa tabel baru) tanpa galat.
1. **Daftar Akun** kosong → tombol **Isi akun standar** muncul; klik → 29 akun muncul terurut kode. Klik lagi tidak mungkin (tombol hilang). Tambah akun manual dengan kode yang sudah ada → ditolak; ubah kode/nama/induk berhasil; jadikan akun induk dirinya sendiri → ditolak.
2. Coba ubah jenis akun 1300 setelah ada faktur pembelian → ditolak dengan pesan "sudah dipakai dalam jurnal"; ubah jenis akun yang belum dipakai → berhasil dan Saldo Normal ikut berubah.
3. Coba hapus akun yang sudah dipakai jurnal, akun yang ditautkan Akun Kas & Bank, dan akun yang dipakai Barang & Jasa → masing-masing ditolak dengan pesan jelas. Hapus akun baru yang belum dipakai → berhasil. Nonaktifkan akun terpakai → ditolak.
4. **Periode Akuntansi** → Periode Baru (Tahun berjalan) → tersimpan Terbuka. Buat periode yang bertumpang tindih → ditolak. Klik **Tutup** → status Ditutup; coba posting faktur bertanggal di periode itu → ditolak; klik Tutup lagi tidak muncul.
5. **Saldo Awal** → isi dua baris (Bank debit, Modal kredit) nominal sama → indikator *Seimbang*; Simpan → nomor otomatis `SA-0001`, tampilan rincian dengan total debit = kredit. Muat ulang: formulir tidak muncul lagi (terkunci). Neraca Saldo periode berikutnya memuat saldo awal itu.
6. Saldo Awal dengan nominal tidak seimbang → tombol Simpan nonaktif dan selisih tampil; panggil `openingBalances:set` langsung dengan selisih → ditolak. Akun yang sama dipakai dua baris → ditolak.
7. **Info Perusahaan** → ubah nama, NPWP 15/16 digit, alamat, telepon, email, mata uang `IDR`, zona waktu, bulan awal tahun buku → Simpan; muat ulang nilai bertahan; nama baru tampil di menu pengguna/kop. NPWP 12 digit, email salah, mata uang bukan 3 huruf, zona waktu asal → ditolak.
8. Operator hanya izin *Info Perusahaan Lihat*: field nonaktif, tidak ada tombol Simpan; panggil `company:update` → ditolak. Operator tanpa izin Daftar Akun: menu tersembunyi, `accounts:list` ditolak. Operator dengan izin *Saldo Awal Lihat+Buat* tetapi tanpa Daftar Akun: formulir Saldo Awal tetap bisa memuat pilihan akun.
9. Cek `auditLogs`: pembuatan/ubahan/hapus akun, pembuatan/penutupan periode, pencatatan saldo awal, dan perubahan info perusahaan tercatat.

## Checklist uji v1.8 (Log Aktivitas, Penomoran, Preferensi, Syarat Pembayaran, Mata Uang — logika sudah dites otomatis; ini untuk layar di browser)
Prasyarat: `npx convex dev` menerapkan skema baru (tabel `numbering`, `paymentTerms`, `preferences`; kolom `contacts.paymentTermId`) tanpa galat.
1. **Penomoran** → ubah Faktur Penjualan menjadi `INV-` panjang 5 → pratinjau `INV-00001`. Buat faktur baru → nomor `INV-00001`; faktur berikutnya `INV-00002`. Klik **Kembalikan** → faktur berikutnya kembali `FKT-0002` (urutan tidak direset). Awalan `A B` atau panjang 2 → ditolak.
2. **Syarat Pembayaran** kosong → **Isi syarat umum** → 5 baris, Tunai default. Jadikan NET 90 default → hanya satu default. Buat Pelanggan dengan syarat NET 90 → kolom Termin menampilkan 90 hari; faktur pelanggan itu jatuh tempo +90 hari. Hapus NET 90 → ditolak karena dipakai.
3. **Preferensi** → pilih gudang default, PPN Keluaran default penjualan, PPN Masukan default pembelian → Simpan. Faktur Penjualan baru: baris baru langsung memakai PPN default dan gudang default terpilih; dokumen lama tidak berubah.
4. **Log Aktivitas** (Pengaturan) dan **Audit Trail** (Laporan): filter tanggal/jenis/pengguna/pencarian bekerja; perubahan dari langkah 1–3 muncul dengan nama pengguna. Operator tanpa izin → menu tersembunyi dan `audit:list` ditolak; operator dengan izin Audit Trail saja bisa membukanya.
5. **Mata Uang**: pada perusahaan tanpa transaksi, ubah IDR → USD → tersimpan. Setelah ada faktur, menu menampilkan peringatan dan `currencies:setBase`/`company:update` menolak perubahan mata uang.
6. Operator tanpa izin Syarat Pembayaran/Preferensi/Mata Uang/Penomoran: menu tersembunyi, panggilan server ditolak. Pelanggan/Pemasok tetap bisa memilih syarat pembayaran (izin kontak cukup).
7. Cek `auditLogs`: perubahan penomoran, syarat pembayaran (termasuk seed), preferensi, dan mata uang tercatat.

## Checklist uji v1.9 (laporan penjualan/pembelian, mutasi persediaan, pengingat piutang — logika sudah dites otomatis; ini untuk layar di browser)
Prasyarat: satu pelanggan dan satu pemasok; satu barang persediaan; satu faktur penjualan dan satu faktur pembelian Diposting; satu retur penjualan Diposting. `npx convex dev` menerapkan kode baru (tanpa tabel/index baru) tanpa galat.
1. **Penjualan per Pelanggan** rentang bulan berjalan: baris pelanggan menampilkan jumlah faktur, jumlah retur, neto, pajak, total. Hitung manual: total = total di daftar Faktur Penjualan dikurangi total Retur Penjualan pada bulan itu. Klik **Excel/PDF**: angka sama dengan layar.
2. **Penjualan per Barang**: jumlah barang = jumlah terjual − jumlah diretur; neto sesuai nilai baris. Baris tanpa barang (jasa/deskripsi bebas) memakai deskripsi sebagai nama.
3. **Pembelian per Pemasok** dan **Pembelian per Barang**: sama, hanya faktur pembelian Diposting dan retur pembelian; draf tidak ikut.
4. Ubah rentang tanggal → angka berubah; rentang terbalik ditolak di server. Rentang tanpa transaksi menampilkan "Tidak ada dokumen Diposting".
5. **Mutasi Persediaan**: saldo awal bulan = saldo akhir bulan sebelumnya; masuk − keluar = saldo akhir − saldo awal (jumlah dan nilai); saldo akhir jumlah/nilai sama dengan **Nilai Persediaan** (bila tanpa filter gudang). Pilih satu gudang → hanya gudang itu. Ekspor Excel/PDF berisi 11 kolom (lanskap).
6. **Pengingat Piutang**: faktur lewat jatuh tempo muncul dengan hari lewat dan sisa; ubah batas hari (7/30/60) → baris berkurang; batas 0 menampilkan juga yang belum jatuh tempo. Klik **Salin pesan** → tempel ke editor: teks memuat nama perusahaan, nomor faktur, tanggal jatuh tempo bahasa Indonesia, dan nominal `Rp`.
7. Operator tanpa izin *Laporan Penjualan & Piutang*: menu Pengingat Piutang dan laporan penjualan tersembunyi; `tradeReports:summary` dan `aging:reminders` ditolak. Tanpa izin *Laporan Persediaan*: menu Mutasi Persediaan tersembunyi; `inventory:movementSummary` ditolak.
8. Operator dengan izin Laporan Pembelian saja: menu Pembelian per Pemasok/Barang tampil, laporan penjualan tidak tampil dan panggilan servernya ditolak.

## Checklist uji v1.10 (Permintaan Pembelian, Penerimaan Barang, Pengiriman Pesanan, Kontak Person, Alamat Pengiriman — logika sudah dites otomatis; ini untuk layar di browser)
Prasyarat: satu pelanggan, satu pemasok, satu barang **Persediaan** dengan stok awal, satu gudang. `npx convex dev` menerapkan skema baru (tabel `contactPersons`, `shippingAddresses`) dan menambahkan akun **2150** (jalankan **Isi bagan akun standar** pada perusahaan lama, atau buat akun 2150 manual bertipe liabilitas).
1. **Kontak Person**: buat dua orang untuk satu pelanggan, tandai yang kedua *utama* → yang pertama otomatis tidak utama. Email tidak valid ditolak. Nonaktifkan satu → hilang dari daftar aktif.
2. **Alamat Pengiriman**: buat dua alamat untuk pelanggan; alamat utama tunggal. Alamat pelanggan lain tidak muncul di pilihan Pengiriman Pesanan pelanggan ini.
3. **Permintaan Pembelian**: buat tanpa keterangan → ditolak. Isi keterangan → `PR-0001` Draf. Klik **Ajukan** lalu **Setujui**; **Buat Pesanan Pembelian** → `PO-0001` Draf berisi salinan baris, permintaan menjadi *Sudah dipesan*; konversi kedua kali ditolak.
4. **Penerimaan Barang**: buat dari Pesanan Pembelian terkonfirmasi → baris terisi otomatis. Posting `PB-0001` → stok bertambah, jurnal `JV-PB-0001`: **Dr 1300, Cr 2150**. Neraca Saldo seimbang.
5. Klik **Buat Faktur** pada penerimaan → `FBL-0001` Draf. Posting faktur → **tidak ada penambahan stok kedua**; jurnal `JV-FBL-0001`: **Dr 2150 + Dr 1400 (PPN), Cr 2100**. Saldo 2150 kembali 0.
6. Batalkan penerimaan yang sudah difakturkan → ditolak dengan pesan menyebut nomor faktur. Batalkan fakturnya dulu, lalu batalkan penerimaan → stok berkurang kembali dan `RV-PB-0001` dibuat.
7. **Pengiriman Pesanan**: buat dari Pesanan Penjualan terkonfirmasi, pilih alamat kirim → posting `SJ-0001` mengurangi stok dan menjurnal **Dr 5100, Cr 1300**. Stok kurang dari jumlah kirim → ditolak dengan pesan stok.
8. Klik **Buat Faktur** pada pengiriman → faktur draf; posting → pendapatan/PPN/piutang dijurnal, **stok tidak berkurang lagi dan HPP tidak dobel**.
9. Operator tanpa izin **Permintaan Pembelian / Penerimaan Barang / Pengiriman Pesanan**: menu dan tombolnya tidak tampil; panggilan `purchaseRequests:create`, `goodsReceipts:post`, `deliveries:post` ditolak server.
