# NB ERP — Retur Penjualan & Retur Pembelian (v1.3.0)

Retur Penjualan = nota kredit ke pelanggan. Retur Pembelian = nota debit ke pemasok.
Keduanya **mengacu pada satu faktur berstatus Diposting** dan langsung berstatus Diposting saat disimpan (seperti Penerimaan/Pembayaran). Koreksi dilakukan dengan **pembatalan + jurnal pembalik**.

## Aturan (ditegakkan di server)
- Hanya baris faktur asal yang dapat diretur; jumlah retur kumulatif per baris **tidak boleh melebihi jumlah faktur**. Retur yang sudah dibatalkan tidak dihitung.
- Nilai retur dihitung **proporsional** dari neto dan pajak baris faktur asal. Retur yang menghabiskan sisa jumlah mengambil **seluruh sisa nilai**, jadi total retur bertahap selalu persis sama dengan nilai faktur (tidak ada selisih pembulatan rupiah).
- Tanggal retur tidak boleh sebelum tanggal faktur; periode akuntansi harus terbuka.
- **Efek pada tagihan:** nilai retur mengurangi sisa tagihan faktur (`paidMinor` bertambah, tercatat di `settlementAllocations`) hingga sisa tagihan nol. **Kelebihannya** (mis. faktur sudah lunas) dikembalikan sebagai uang lewat akun Kas/Bank yang wajib dipilih; tanpa akun, retur ditolak.
- Faktur yang punya retur aktif **tidak dapat dibatalkan** sebelum returnya dibatalkan (sisa tagihan menjadi berkurang → aturan "faktur sudah dibayar").

## Jurnal
| Retur Penjualan | Debit | Kredit |
|---|---|---|
| Pendapatan (akun pendapatan barang, atau 4100) | neto | |
| Utang Pajak / PPN Keluaran (2200) | pajak | |
| Piutang Usaha (1200) | | bagian yang mengurangi tagihan |
| Kas/Bank | | bagian yang dikembalikan sebagai uang |
| Persediaan (barang persediaan) | biaya asal | |
| HPP | | biaya asal |

| Retur Pembelian | Debit | Kredit |
|---|---|---|
| Utang Usaha (2100) | bagian yang mengurangi utang | |
| Kas/Bank | uang kembali dari pemasok | |
| Persediaan atau Beban (sesuai barang) | | neto |
| PPN Masukan / Pajak Dibayar di Muka (1400) | | pajak |

## Stok
- **Retur penjualan:** barang kembali ke gudang faktur pada **biaya asal** (bagian proporsional dari nilai yang keluar pada faktur, bukan biaya rata-rata hari ini) sehingga HPP yang tercatat dibalik persis.
- **Retur pembelian:** barang keluar dari gudang faktur pada **harga beli asal** (nilai neto baris). Jika stok sudah terjual/tidak cukup, retur **ditolak** dan tidak meninggalkan jejak (jurnal dan stok atomik dalam satu mutasi). Bila nilai rata-rata saat ini sudah berbeda dari harga beli asal, selisihnya tetap tercermin pada nilai sisa persediaan.
- **Pembatalan retur** membalik stok pada nilai semula. Ditolak jika sudah ada pergerakan stok berikutnya untuk barang/gudang itu (aturan yang sama dengan pembatalan faktur pembelian), atau jika jurnal kas/bank-nya sudah direkonsiliasi.

## Izin
`penjualan.retur` dan `pembelian.retur` (Lihat / Buat / Ubah / Hapus). Buat = menyimpan & posting; **Ubah** = membatalkan. Tidak ada Hapus: dokumen terposting tidak dihapus.

## Belum ada
- **Kredit pelanggan/pemasok** yang disimpan untuk dipakai di faktur berikutnya: retur melebihi tagihan selalu dikembalikan sebagai uang. (Uang muka tersedia sejak v1.4 — lihat `ADVANCES.md` — tetapi retur tidak otomatis menjadi uang muka.)
- Retur tanpa faktur asal; retur lintas faktur dalam satu dokumen; penukaran barang.
- Nota kredit/debit murni nilai (tanpa barang, mis. koreksi harga/diskon).
- Koreksi PPN lintas masa pajak, faktur pajak pengganti/retur (e-Faktur) — validasi dengan konsultan pajak.
- Retur pada faktur yang dibuat sebelum v0.8 tanpa gerakan stok: nilai persediaan asal tidak ada, sehingga biaya kembali = 0.
