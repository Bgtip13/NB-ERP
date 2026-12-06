# NB ERP — Web Foundation

NB ERP is an Indonesian business ERP and accounting product. The web application is the primary product. Android will be built later with Expo + React Native and EAS Build.

## Deployment model

**One customer/company = one dedicated web deployment + one dedicated Convex deployment.** This is intentionally not a shared multi-tenant database. Deploy the same application code for each customer and provide that installation with its own environment variables and Convex deployment. Business tables therefore do not include `organizationId`.

## Stack

- Next.js App Router, React, TypeScript
- Convex database and server functions
- Tailwind CSS foundation and Lucide icons
- Recharts for financial visualizations
- Android phase: Expo + React Native + EAS Build

## Local development

1. Install Node.js 20.9 or newer.
2. Run `npm install` (verified: 423 packages, ~46 s).
3. Run `npx convex dev` to connect a dedicated Convex development deployment (this also generates `convex/_generated`, which is required to build).
4. Run `npx @convex-dev/auth` once to create the auth keys, then set `SETUP_CODE` — see `DEPLOYMENT.md`.
5. Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_CONVEX_URL`.
6. Run `npm run dev`, open `http://localhost:3000`; the first screen is the one-time company setup.
7. Checks: `npm test` (permission/security unit tests), `npm run typecheck:convex`, `npm run build`.

## Current delivery status

This package is the **web foundation and navigation/catalog milestone**, not a production accounting system. The dashboard currently contains sample figures; module list pages are scaffolds. The schema defines the dedicated-installation data model for company settings, users, access groups, branches, warehouses, chart of accounts, contacts, items, tax codes, fiscal periods, transactions, journal entries, inventory movements, and audit logs. CRUD functions, authentication, posting workflows, tax rules, financial reports, and automated tests are the next implementation milestones.

## Accounting invariants for implementation

- Store monetary values as integer minor units (for IDR, whole rupiah); never use binary floating point for posted monetary calculations.
- A journal can only be posted when total debit equals total credit.
- Posted transactions are immutable; correct them using reversal/adjustment entries.
- Posting must validate the fiscal period, account status, user permission, and source-document state.
- Stock balances must be derived from inventory movements, not edited as arbitrary totals.
- Every material change must create an audit log.
- Document numbering must be unique per document type and installation.

## Product parity approach

The supplied `accurate design.zip` contains 17 mobile screenshots, not a complete product specification or export of every Accurate Online menu. This release expands the initial navigation inventory into operational groups, but the exact full parity checklist must be verified against current product documentation and additional menu/workflow references. NB ERP will implement equivalent business capabilities with its own UI, code, branding, and assets; it will not copy Accurate's proprietary source code or visual assets.

## Before commercial release

Complete authentication and authorization, automated backup/restore, encryption and secret management, security review, migration strategy, monitoring, load tests, Indonesian tax validation, privacy terms, and recovery drills. Confirm current Convex/Vercel/EAS quotas and paid usage before pricing customer plans.

### Milestone v0.4 — Opening balances and period controls

Added backend source for one-time opening-balance journal posting, fiscal-period creation/closing, and general-ledger detail by account/date. Date validation checks actual calendar dates. See `ACCOUNTING-ENGINE.md` for limitations: running balances, opening carry-forward presentation, full year-end closing, authentication UI, and granular role permissions remain incomplete.

### Milestone v0.5 — Authentication, administrators, access rights

Closed-access email/password sign-in (Convex Auth), first-administrator bootstrap guarded by a deployment secret, administrator-managed users with one-time activation codes, Accurate-style Access Groups (module Active + View/Create/Update/Delete per menu), server-side permission enforcement on every existing accounting function, last-administrator protection, session revocation on deactivation/permission change, self-service password change, Accurate-style application shell (icon rail, coloured tile flyouts, work tabs). See `AUTH-AND-PERMISSIONS.md` and `DEPLOYMENT.md`. Not yet verified against a live Convex deployment — run the first-run checklist in `DEPLOYMENT.md`.

### Milestone v0.6 — Data master: Pelanggan, Pemasok, Barang & Jasa, Gudang
Daftar + form (cari, filter status, halaman, tambah/ubah/nonaktifkan/hapus) untuk Pelanggan, Pemasok, Barang & Jasa, Gudang, serta Kategori Pelanggan/Pemasok/Barang dan Satuan Barang. Semua dilindungi izin per menu di server. Lihat `MASTER-DATA.md`. Belum diverifikasi pada Convex hidup — jalankan checklist v0.6 di `DEPLOYMENT.md`.

### Milestone v0.7 — Penjualan
Penawaran → Pesanan → Faktur dengan konversi, hitung ulang di server, PPN, posting jurnal otomatis dan pembatalan dengan jurnal pembalik; master Kode & Tarif Pajak. Stok/HPP belum terhubung. Lihat `SALES.md`. Belum diverifikasi pada Convex hidup.

### Milestone v0.8 — Pembelian & Persediaan
Pesanan Pembelian → Faktur Pembelian; posting faktur menerima barang ke gudang (stok bertambah, biaya rata-rata bergerak) dan menjurnal Persediaan/Beban, PPN Masukan, Utang Usaha. Faktur Penjualan kini mengurangi stok dan menjurnal HPP. Laporan Kartu Stok, Nilai Persediaan, Stok Minimum. Penerimaan Barang terpisah belum ada. Lihat `PURCHASING-INVENTORY.md`. Belum diverifikasi pada Convex hidup.

### Milestone v0.9 — Piutang & Hutang
Penerimaan Penjualan dan Pembayaran Pembelian dengan alokasi ke faktur (termasuk pelunasan sebagian), jurnal Kas/Bank ↔ Piutang/Utang, pembatalan dengan jurnal pembalik, kolom sisa tagihan pada faktur, serta laporan Umur/Rincian Piutang dan Hutang per tanggal. Lihat `RECEIVABLES-PAYABLES.md`. Belum diverifikasi pada Convex hidup.

### Milestone v1.0 — Kas & Bank
Master Akun Kas & Bank, Penerimaan/Pembayaran kas langsung, Transfer Bank, Rekonsiliasi Bank (simpan hanya bila selisih 0, bisa dibatalkan berurutan), Histori Bank, serta laporan Mutasi Rekening dan Pergerakan Kas & Bank. Pelunasan piutang/hutang (v0.9) kini memakai master ini dan tidak dapat dibatalkan bila sudah direkonsiliasi. Lihat `CASH-AND-BANK.md`. Belum diverifikasi pada Convex hidup.


### Milestone v1.1 — Laporan Keuangan & Penutupan Buku
Laba Rugi, Neraca (dengan pemeriksaan keseimbangan), Perubahan Modal, Arus Kas metode langsung, dan Penutupan Buku tahunan ke Saldo Laba dengan pembatalan lewat jurnal pembalik. Lihat `FINANCIAL-REPORTS.md`. Belum diverifikasi pada Convex hidup.

### Release v1.2.0 — Hardening & verifikasi
Tes integrasi backend (24 tes, `convex-test`) untuk seluruh alur akuntansi dan keamanan; perbaikan: pembatalan faktur pembelian berurutan (dokumen yang sudah dibatalkan penuh tidak lagi memblokir dokumen lama); lint bersih (konfigurasi ESLint ditambahkan, efek React diperbaiki); versi aplikasi tampil di menu pengguna; `UPDATING.md` (prosedur update per pelanggan) dan `GO-LIVE.md` (daftar sebelum dipakai nyata). Perintah: `npm test` (unit), `npm run test:integration` (butuh `npx convex dev` sekali), `npm run test:all`.

### Release v1.3.0 — Retur Penjualan & Retur Pembelian
Nota kredit/debit berbasis faktur: pengurangan tagihan atau pengembalian uang, stok pada biaya asal, jurnal otomatis, pembatalan. 13 tes integrasi baru dan 9 tes unit baru. Lihat `RETURNS.md`. Uang muka belum ada.

### Release v1.4.0 — Uang Muka Penjualan & Pembelian
Uang muka dari pelanggan dan kepada pemasok: dipakai bertahap ke faktur (mengurangi sisa tagihan dan ikut Umur Piutang/Hutang), sisa dapat dikembalikan, semua dengan jurnal otomatis dan pembatalan. Perusahaan lama perlu klik "Siapkan akun uang muka" sekali. Lihat `ADVANCES.md`.

### Release v1.5.0 — Ekspor laporan ke Excel & PDF
Setiap layar laporan (keuangan, kas & bank, umur piutang/hutang, persediaan) dapat diunduh sebagai Excel (.xlsx, angka sungguhan) atau PDF (berpaginasi). Berjalan di browser tanpa dependensi baru. Lihat `EXPORT.md`.

### Release v1.10.0 — Dokumen operasional & data kontak
**Permintaan Pembelian** (`PR-`): Draf → Diajukan → Disetujui → konversi ke Pesanan Pembelian, tanpa jurnal. **Penerimaan Barang** (`PB-`) kini terpisah dari faktur: posting menambah stok dan menjurnal Dr Persediaan / Cr 2150 (Barang Diterima Belum Difakturkan); faktur yang dibuat dari penerimaan tidak menambah stok lagi dan mendebit 2150. **Pengiriman Pesanan** (`SJ-`): surat jalan dengan pengurangan stok dan jurnal HPP saat posting; faktur dari pengiriman tidak mengurangi stok dua kali. **Kontak Person** (beberapa orang per pelanggan/pemasok, satu utama) dan **Alamat Pengiriman** (beberapa alamat per pelanggan, dipakai sebagai tujuan kirim). Izin mengikuti master pelanggan/pemasok; semua perubahan tercatat di audit log. 7 tes integrasi baru. Lihat `PURCHASING-INVENTORY.md` dan checklist v1.10 di `DEPLOYMENT.md`.

### Release v1.9.0 — Laporan penjualan/pembelian & pengingat piutang
**Penjualan per Pelanggan**, **Penjualan per Barang**, **Pembelian per Pemasok**, dan **Pembelian per Barang**: hanya dokumen Diposting pada rentang tanggal, retur mengurangi angka faktur, kolom faktur/retur, jumlah barang, neto, pajak, dan total; ekspor Excel/PDF. **Mutasi Persediaan**: saldo awal, masuk, keluar, dan saldo akhir (jumlah & nilai) per barang per gudang, dengan filter gudang dan ekspor. **Pengingat Piutang**: daftar faktur lewat jatuh tempo beserta kontak penagihan, batas hari lewat, dan tombol salin pesan penagihan (bahasa Indonesia, nominal & tanggal terformat). Semua di balik izin laporan masing-masing. Lihat `BUSINESS-REPORTS.md` dan checklist v1.9 di `DEPLOYMENT.md`.

### Release v1.8.0 — Audit trail, penomoran, preferensi, termin, mata uang
**Log Aktivitas** dengan penyaring tanggal/jenis data/pengguna/pencarian dan nama pelaku (dapat dibuka dari Pengaturan → Log Aktivitas maupun Laporan → Audit Trail). **Penomoran** per jenis dokumen: awalan dan panjang nomor dapat diubah (`FKT-`, `INV-`, dst.), berlaku untuk nomor berikutnya tanpa mereset urutan, dengan pratinjau dan tombol kembali ke bawaan. **Syarat Pembayaran** master termin (seed Tunai/NET 14/30/45/60, satu default) yang dipakai pelanggan/pemasok — jumlah hari kontak mengikuti master. **Preferensi** (gudang default dan pajak default formulir; gudang juga dipakai server bila dokumen dibuat tanpa gudang). **Mata Uang dasar** dapat diubah hanya sebelum ada transaksi. Izin baru `perusahaan.syarat_pembayaran` dan `perusahaan.mata_uang`; semua perubahan tercatat di audit log. 11 tes integrasi baru.

### Release v1.7.0 — Fondasi akuntansi di web
Empat layar fondasi yang sebelumnya hanya kerangka kini berfungsi penuh: **Daftar Akun** (tambah/ubah/nonaktifkan/hapus akun, akun induk, akun kontrol, serta isi bagan akun standar Indonesia sekali klik), **Periode Akuntansi** (buat periode tanpa tumpang tindih, tutup periode), **Saldo Awal** (satu jurnal pembukaan seimbang dengan nomor otomatis `SA-`, rincian setelah diposting), dan **Info Perusahaan** (nama, badan hukum, NPWP, alamat, telepon, email, mata uang dasar, zona waktu, bulan awal tahun buku). Semua di balik izin per menu; perubahan tercatat di audit log. 13 tes integrasi baru. Lihat `DEPLOYMENT.md` checklist v1.7.

### Release v1.6.0 — Neraca Saldo, Buku Besar & Jurnal Umum
Tiga halaman akuntansi dasar yang sebelumnya hanya kerangka: **Neraca Saldo** (saldo awal, mutasi, saldo akhir), **Buku Besar** (saldo berjalan menurut sisi normal akun), **Laporan Jurnal Umum** (semua jurnal dari semua sumber), semuanya dengan ekspor Excel/PDF; serta **Jurnal Umum** manual dengan nomor otomatis `JU-`, validasi seimbang, dan **Pembalikan Jurnal** (`RV-`). Lihat `LEDGER.md`. Belum diverifikasi pada Convex hidup.

