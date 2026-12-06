# NB ERP — Neraca Saldo, Buku Besar & Jurnal Umum (v1.6.0)

Izin: laporan memakai *Laporan Keuangan & Buku Besar* → Lihat; Jurnal Umum memakai *Jurnal Umum* (Lihat/Buat/Ubah). Semua penjagaan ada di server.

## Neraca Saldo (laporan)
- Per akun: **saldo awal** (semua jurnal sebelum tanggal mulai), **mutasi** (rentang tanggal), **saldo akhir**; masing-masing dalam kolom Debit/Kredit. Akun tanpa angka dilewati; urut kode akun.
- Total Debit harus = total Kredit di ketiga pasang kolom; layar menampilkan *Seimbang* atau peringatan. Jurnal penutupan buku ikut dihitung (setelah tutup buku akun pendapatan/beban bersaldo 0 dan Saldo Laba bertambah).
- Query lama `reports.trialBalance` (hanya mutasi) tetap ada; layar baru memakai `reports.trialBalanceFull`.

## Buku Besar / Riwayat Akun (laporan)
- Pilih satu akun + rentang tanggal: saldo awal, mutasi berurutan (tanggal, nomor), saldo berjalan, total, saldo akhir.
- Saldo mengikuti **sisi normal akun**: aset/beban = debit − kredit; liabilitas/ekuitas/pendapatan = kredit − debit. Saldo negatif = berlawanan dengan sisi normal.
- Akun nonaktif yang masih punya riwayat tetap bisa dipilih. Menu *Riwayat Akun* memakai layar yang sama.

## Laporan Jurnal Umum (laporan)
- Seluruh jurnal Diposting pada rentang tanggal dari **semua sumber** (faktur, kas, retur, uang muka, penutupan, jurnal manual) beserta baris debit/kredit. Maksimal 1.000 jurnal per tampilan (ada catatan bila terpotong — persempit tanggal).

## Jurnal Umum (transaksi, manual)
- Daftar jurnal manual per rentang tanggal (cari nomor/keterangan); **Jurnal Baru**: tanggal, nomor (kosong = otomatis `JU-0001`, dst., melewati nomor yang sudah dipakai), keterangan, dan baris akun dengan debit **atau** kredit. Tombol Simpan aktif hanya saat seimbang; server menghitung ulang dan menolak jurnal tak seimbang, satu baris, baris kosong/ganda sisi, akun nonaktif, dan periode tertutup.
- Jurnal yang sudah diposting **tidak dapat diubah atau dihapus**. Koreksi = **Balik Jurnal** (izin Ubah, alasan wajib, tanggal pembalikan opsional ≥ tanggal jurnal) → jurnal pembalik `RV-<nomor>` (`sourceType manual_void`). Satu jurnal hanya bisa dibalik sekali; jurnal pembalik tidak bisa dibalik lagi.
- Pembalikan ditolak bila periode tanggal pembalikan sudah ditutup atau baris bank-nya sudah direkonsiliasi.
- Jurnal otomatis dari dokumen **tidak** muncul di daftar ini dan tidak bisa dibalik di sini; batalkan dokumen asalnya. Menu *Pembalikan Jurnal* memakai layar yang sama.
- Pilihan akun di form memakai `journals.accountOptions` (cukup izin Buat Jurnal Umum, tidak perlu izin Daftar Akun).

## Ekspor
Ketiga laporan punya tombol Excel/PDF (lihat `EXPORT.md`). Laporan Jurnal Umum mengosongkan tanggal/nomor pada baris ke-2 dst. tiap jurnal.

## Batasan
- Buku Besar satu akun per tampilan (belum "semua akun sekaligus"); belum ada filter departemen/proyek/cabang, mata uang asing, atau drill-down dari baris ke dokumen asal.
- Jurnal manual belum bisa berulang (recurring), dilampiri berkas, atau berstatus draf; belum ada persetujuan bertingkat.
- Pembalikan otomatis pada periode berikutnya (auto-reverse) belum ada; pembalikan dilakukan manual.
- Jurnal manual ke akun kendali (piutang 1200, persediaan 1300, utang 2100) **diizinkan** oleh mesin lama dan dapat membuat saldo buku besar berbeda dari sub-buku; batasi lewat hak akses sampai ada penjagaan khusus.
- Laporan membaca seluruh jurnal sampai tanggal akhir (tanpa paginasi); perlu dioptimalkan pada volume sangat besar.
