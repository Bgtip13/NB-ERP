# NB ERP — Memperbarui instalasi pelanggan (tanpa build ulang manual)

Satu codebase untuk semua pelanggan; tiap pelanggan = 1 deployment web + 1 deployment Convex. Versi terpasang tampil di menu pengguna (pojok kanan atas): `NB ERP vX.Y.Z`.

## Prosedur update (per pelanggan, ±10 menit)
1. **Backup dulu:** `npx convex export --path backup-<pelanggan>-<tanggal>.zip` (arahkan ke deployment pelanggan).
2. Ambil kode versi baru di cabang rilis; `npm ci`.
3. Jalankan tes: `npm test` (unit) lalu `npx convex codegen && npm run test:integration` (mesin akuntansi).
4. Terapkan backend: `npx convex deploy` ke deployment pelanggan. Perubahan skema divalidasi Convex terhadap data yang ada; bila ditolak, **berhenti** dan jangan lanjut ke langkah 5.
5. Deploy web (host pilihan Anda) dengan `NEXT_PUBLIC_CONVEX_URL` pelanggan itu. Urutan 4 → 5 penting agar web baru tidak memanggil fungsi yang belum ada.
6. Uji cepat (5 menit): login, buka Neraca Saldo, buat & posting 1 faktur uji lalu batalkan, cek Neraca *Seimbang*.
7. Catat versi & tanggal di daftar pelanggan Anda.

## Aturan agar update aman
- Perubahan skema harus **aditif** (kolom opsional / tabel baru). Perubahan yang memutus data lama butuh skrip migrasi tersendiri dan diuji pada salinan backup.
- Jangan pernah mengubah jurnal yang sudah diposting lewat migrasi; koreksi dengan jurnal pembalik.
- Rilis ke pelanggan satu per satu (pilot dulu), bukan serentak.
- Rollback: web = deploy ulang versi sebelumnya; backend = `npx convex deploy` versi sebelumnya (hanya aman bila skema aditif); data = restore dari backup langkah 1 bila terpaksa.
