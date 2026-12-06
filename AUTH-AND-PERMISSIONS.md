# NB ERP — Autentikasi & hak akses (v0.5)

## Model akses tertutup
- Tidak ada pendaftaran bebas. Administrator **pertama** hanya bisa dibuat dengan `SETUP_CODE` milik pemilik deployment (hanya saat belum ada pengguna).
- Pengguna lain didaftarkan administrator (atau operator berizin `Pengguna → Buat`), mendapat **kode aktivasi sekali pakai** (disimpan sebagai SHA-256, berlaku 7 hari, tampil sekali), lalu mengaktifkan akun sendiri.
- Pesan gagal aktivasi seragam agar email terdaftar tidak bisa ditebak.

## Hak akses (meniru layar Akses Grup Accurate)
- Pengguna: **Administrator** (semua akses) atau **Operator** (satu Akses Grup).
- Akses Grup: daftar modul **Aktif** + per menu: Lihat / Buat / Ubah / Hapus. Katalog: `convex/permissionCatalog.ts` (12 modul, 60+ menu). Aksi yang tak berlaku pada menu tidak bisa diberikan; Buat/Ubah/Hapus otomatis menyertakan Lihat.
- Penegakan: `requirePermission(ctx, resource, action)` di setiap query/mutation akuntansi (deny by default). Menu & halaman di web hanya tampilan; batas keamanan ada di Convex.

## Perlindungan
Administrator terakhir tak bisa dinonaktifkan/diturunkan; tak bisa menonaktifkan diri sendiri; hanya administrator yang mengubah akses administrator; nonaktif / ganti grup mencabut sesi; semua perubahan tercatat di `auditLogs`; sandi min. 10 karakter (huruf+angka); percobaan gagal dibatasi Convex Auth; galat pengguna memakai `ConvexError` (pesan tidak disamarkan di produksi).

## Belum ada (jujur)
Reset sandi via email (sementara: reset oleh administrator), 2FA, pembatasan data per cabang/gudang, izin tingkat kolom, UI Log Aktivitas, wizard Info Perusahaan.
