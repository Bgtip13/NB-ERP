# NB ERP — Daftar sebelum dipakai nyata (go-live)

Status jujur v1.6.0: logika akuntansi terverifikasi otomatis (lihat *Pengujian*), tetapi **alur login dan tampilan belum diuji pada Convex hidup**. Kerjakan berurutan; jangan input data pelanggan sungguhan sebelum bagian A–C lulus.

## A. Pengujian otomatis (lakukan di mesin Anda)
- `npm ci` · `npm test` → 90 tes unit (hitungan pajak, stok rata-rata, alokasi, laporan, izin).
- `npx convex dev` sekali (menghasilkan `convex/_generated`), lalu `npm run test:integration` → 37 tes yang menjalankan fungsi Convex sungguhan di memori: pembelian→stok→penjualan→HPP→pelunasan→kas→laporan→tutup buku, pembatalan berurutan, periode tertutup, rekonsiliasi, retur penjualan/pembelian, serta keamanan (anonim/tanpa izin/hanya-lihat/modul nonaktif/administrator terakhir) dan pemindaian bahwa **setiap fungsi publik punya penjagaan izin**.
- `npm run typecheck:convex` · `npm run typecheck:tests` · `npm run lint` · `npm run build`.

## B. Uji pada deployment Convex dev (tidak bisa diotomatiskan di memori)
Ikuti checklist **auth v0.5** di `DEPLOYMENT.md` (8 butir: setup awal, aktivasi, sesi dicabut, rate limit) lalu satu putaran cepat tiap modul (v0.6–v1.1). Yang khusus butuh deployment hidup: Convex Auth (JWT/sesi), unggah skema nyata, tampilan semua layar di browser.

## C. Konfigurasi produksi
`SETUP_CODE` unik per pelanggan (≥12 karakter, simpan di pengelola rahasia) · kunci JWT dari `npx @convex-dev/auth` · domain HTTPS · akun Convex berbayar sesuai kuota (cek batas terbaru sebelum menjual paket) · backup terjadwal (`npx convex export`, mis. harian, simpan di luar Convex) dan **latihan restore sekali** · pemantauan galat.

## D. Sebelum data nyata
Isi Daftar Akun (Seed Indonesia atau impor) → Saldo Awal (v0.4) → Periode Akuntansi → Pajak → Master → barulah transaksi. Pastikan akun bawaan ada: 1110, 1120, 1200, 1300, 1400, 2100, 2200, 3200, 4100, 5100.

## E. Batasan yang diketahui (belum ada)
Uang muka & kredit pelanggan, nota kredit/debit murni nilai (tanpa barang) · reset kata sandi via email & 2FA · penerimaan barang terpisah dari faktur · pembatasan data per cabang/gudang · aset tetap, penyusutan, anggaran, proyek, manufaktur, SDM (menu ada, halaman masih kerangka) · impor data massal · aplikasi Android (menyusul setelah web stabil). Pajak: PPN 11% tersedia; PPh, e-Faktur, dan laporan SPT **belum** — validasi dengan konsultan pajak sebelum dijual sebagai fitur pajak.
