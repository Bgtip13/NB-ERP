// Katalog hak akses NB ERP — murni TypeScript tanpa dependensi Convex,
// sehingga dipakai bersama oleh backend (penegakan) dan web (tampilan menu).
// Struktur mengikuti layar "Akses Grup" Accurate: bagian modul (Aktif) dan
// baris hak akses dengan kolom Buat / Ubah / Hapus / Lihat.

export type PermissionAction = 'view' | 'create' | 'update' | 'delete';
export const ALL_ACTIONS: PermissionAction[] = ['view', 'create', 'update', 'delete'];
export const ACTION_LABEL: Record<PermissionAction, string> = {
  view: 'Lihat', create: 'Buat', update: 'Ubah', delete: 'Hapus',
};

export type PermissionSection = { key: string; label: string };
export type PermissionResource = {
  key: string; label: string; section: string; actions: PermissionAction[];
};

export const SECTIONS: PermissionSection[] = [
  { key: 'perusahaan', label: 'Perusahaan' },
  { key: 'buku_besar', label: 'Buku Besar' },
  { key: 'kas_bank', label: 'Kas & Bank' },
  { key: 'penjualan', label: 'Penjualan' },
  { key: 'pembelian', label: 'Pembelian' },
  { key: 'persediaan', label: 'Persediaan' },
  { key: 'aset_tetap', label: 'Aset Tetap' },
  { key: 'pajak', label: 'Pajak' },
  { key: 'proyek', label: 'Proyek & Anggaran' },
  { key: 'manufaktur', label: 'Manufaktur' },
  { key: 'sdm', label: 'SDM & Penggajian' },
  { key: 'laporan', label: 'Laporan' },
];

const CRUD: PermissionAction[] = ['view', 'create', 'update', 'delete'];
const CRU: PermissionAction[] = ['view', 'create', 'update'];
const VIEW: PermissionAction[] = ['view'];
const VIEW_UPDATE: PermissionAction[] = ['view', 'update'];
const r = (section: string, key: string, label: string, actions: PermissionAction[]): PermissionResource =>
  ({ key: `${section}.${key}`, label, section, actions });

export const RESOURCES: PermissionResource[] = [
  r('perusahaan', 'info_perusahaan', 'Info Perusahaan', VIEW_UPDATE),
  r('perusahaan', 'pengguna', 'Pengguna', CRUD),
  r('perusahaan', 'akses_grup', 'Akses Grup', CRUD),
  r('perusahaan', 'penomoran', 'Penomoran', VIEW_UPDATE),
  r('perusahaan', 'preferensi', 'Preferensi', VIEW_UPDATE),
  r('perusahaan', 'syarat_pembayaran', 'Syarat Pembayaran', CRUD),
  r('perusahaan', 'mata_uang', 'Mata Uang', VIEW_UPDATE),
  r('perusahaan', 'desain_cetakan', 'Desain Cetakan', CRUD),
  r('perusahaan', 'cabang', 'Cabang', CRUD),
  r('perusahaan', 'log_aktivitas', 'Log Aktivitas', VIEW),
  r('perusahaan', 'backup', 'Backup & Pemulihan', ['view', 'create']),
  r('perusahaan', 'impor_ekspor', 'Impor & Ekspor Data', ['view', 'create']),

  r('buku_besar', 'daftar_akun', 'Daftar Akun', CRUD),
  r('buku_besar', 'jurnal_umum', 'Jurnal Umum', CRUD),
  r('buku_besar', 'saldo_awal', 'Saldo Awal', ['view', 'create']),
  r('buku_besar', 'periode_akuntansi', 'Periode Akuntansi', CRU),
  r('buku_besar', 'penutupan_buku', 'Penutupan Buku & Proses Akhir Bulan', ['view', 'create']),
  r('buku_besar', 'anggaran', 'Anggaran', CRUD),

  r('kas_bank', 'akun_kas_bank', 'Akun Kas & Bank', CRUD),
  r('kas_bank', 'penerimaan', 'Penerimaan', CRUD),
  r('kas_bank', 'pembayaran', 'Pembayaran', CRUD),
  r('kas_bank', 'transfer_bank', 'Transfer Bank', CRUD),
  r('kas_bank', 'rekonsiliasi', 'Rekonsiliasi Bank', CRU),

  r('penjualan', 'pelanggan', 'Pelanggan', CRUD),
  r('penjualan', 'penawaran', 'Penawaran Penjualan', CRUD),
  r('penjualan', 'pesanan', 'Pesanan Penjualan', CRUD),
  r('penjualan', 'pengiriman', 'Pengiriman Pesanan', CRUD),
  r('penjualan', 'faktur', 'Faktur Penjualan', CRUD),
  r('penjualan', 'penerimaan', 'Penerimaan Penjualan', CRUD),
  r('penjualan', 'retur', 'Retur Penjualan', CRUD),
  r('penjualan', 'uang_muka', 'Uang Muka Penjualan', CRUD),
  r('penjualan', 'tenaga_penjual', 'Tenaga Penjual & Komisi', CRUD),

  r('pembelian', 'pemasok', 'Pemasok', CRUD),
  r('pembelian', 'permintaan', 'Permintaan Pembelian', CRUD),
  r('pembelian', 'pesanan', 'Pesanan Pembelian', CRUD),
  r('pembelian', 'penerimaan_barang', 'Penerimaan Barang', CRUD),
  r('pembelian', 'faktur', 'Faktur Pembelian', CRUD),
  r('pembelian', 'pembayaran', 'Pembayaran Pembelian', CRUD),
  r('pembelian', 'retur', 'Retur Pembelian', CRUD),
  r('pembelian', 'uang_muka', 'Uang Muka Pembelian', CRUD),

  r('persediaan', 'barang_jasa', 'Barang & Jasa', CRUD),
  r('persediaan', 'gudang', 'Gudang', CRUD),
  r('persediaan', 'kategori_satuan', 'Kategori & Satuan Barang', CRUD),
  r('persediaan', 'penyesuaian', 'Penyesuaian Persediaan', CRUD),
  r('persediaan', 'transfer', 'Transfer Barang', CRUD),
  r('persediaan', 'stok_opname', 'Stok Opname', CRUD),

  r('aset_tetap', 'aset', 'Aset Tetap', CRUD),
  r('aset_tetap', 'penyusutan', 'Penyusutan Aset', ['view', 'create']),
  r('aset_tetap', 'disposisi', 'Disposisi & Revaluasi Aset', ['view', 'create']),

  r('pajak', 'kode_pajak', 'Kode & Tarif Pajak', CRUD),
  r('pajak', 'faktur_pajak', 'Faktur Pajak', CRUD),
  r('pajak', 'bukti_potong', 'Bukti Potong PPh', CRUD),

  r('proyek', 'proyek', 'Proyek', CRUD),
  r('proyek', 'biaya_proyek', 'Biaya & Penagihan Proyek', CRUD),

  r('manufaktur', 'bom', 'Daftar Bahan (BOM)', CRUD),
  r('manufaktur', 'perintah_kerja', 'Perintah Kerja & Produksi', CRUD),

  r('sdm', 'karyawan', 'Karyawan', CRUD),
  r('sdm', 'penggajian', 'Gaji & Tunjangan', CRUD),
  r('sdm', 'slip_gaji', 'Slip Gaji', VIEW),

  r('laporan', 'laporan_keuangan', 'Laporan Keuangan & Buku Besar', VIEW),
  r('laporan', 'laporan_penjualan', 'Laporan Penjualan & Piutang', VIEW),
  r('laporan', 'laporan_pembelian', 'Laporan Pembelian & Hutang', VIEW),
  r('laporan', 'laporan_persediaan', 'Laporan Persediaan', VIEW),
  r('laporan', 'laporan_pajak', 'Laporan Pajak', VIEW),
  r('laporan', 'audit_trail', 'Audit Trail', VIEW),
];

export const RESOURCE_BY_KEY = new Map(RESOURCES.map(x => [x.key, x]));
export const SECTION_KEYS = new Set(SECTIONS.map(s => s.key));

export type PermissionEntry = {
  resource: string; canView: boolean; canCreate: boolean; canUpdate: boolean; canDelete: boolean;
};
export type AccessProfile = {
  accessType: 'administrator' | 'operator';
  modules: string[];
  permissions: PermissionEntry[];
} | null;

const FLAG: Record<PermissionAction, keyof PermissionEntry> = {
  view: 'canView', create: 'canCreate', update: 'canUpdate', delete: 'canDelete',
};

/** Satu-satunya fungsi keputusan izin. Default menolak (deny by default). */
export function hasPermission(profile: AccessProfile, resource: string, action: PermissionAction): boolean {
  if (!profile) return false;
  if (profile.accessType === 'administrator') return true;
  const def = RESOURCE_BY_KEY.get(resource);
  if (!def || !def.actions.includes(action)) return false;
  if (!profile.modules.includes(def.section)) return false;
  const entry = profile.permissions.find(p => p.resource === resource);
  return !!entry && entry[FLAG[action]] === true;
}

/** Izin "lihat" di salah satu resource pada bagian tertentu → menu bagian tampil. */
export function canSeeSection(profile: AccessProfile, section: string): boolean {
  if (!profile) return false;
  if (profile.accessType === 'administrator') return true;
  return RESOURCES.some(x => x.section === section && hasPermission(profile, x.key, 'view'));
}

/** Membersihkan & memvalidasi matriks dari klien sebelum disimpan. */
export function normalizePermissions(input: PermissionEntry[]): PermissionEntry[] {
  const seen = new Set<string>();
  const out: PermissionEntry[] = [];
  for (const p of input) {
    const def = RESOURCE_BY_KEY.get(p.resource);
    if (!def) throw new Error(`Hak akses tidak dikenal: ${p.resource}`);
    if (seen.has(p.resource)) throw new Error(`Hak akses ganda: ${p.resource}`);
    seen.add(p.resource);
    const has = (a: PermissionAction) => def.actions.includes(a);
    const entry: PermissionEntry = {
      resource: p.resource,
      canView: has('view') && p.canView,
      canCreate: has('create') && p.canCreate,
      canUpdate: has('update') && p.canUpdate,
      canDelete: has('delete') && p.canDelete,
    };
    // Buat/Ubah/Hapus tanpa Lihat tidak masuk akal → paksa Lihat aktif.
    if ((entry.canCreate || entry.canUpdate || entry.canDelete) && has('view')) entry.canView = true;
    if (entry.canView || entry.canCreate || entry.canUpdate || entry.canDelete) out.push(entry);
  }
  return out;
}

/** Peta menu (label di lib/modules.ts) → resource izin. Menu tak terpetakan = hanya administrator. */
export const MENU_RESOURCE: Record<string, string> = {
  'Info Perusahaan': 'perusahaan.info_perusahaan', 'Pengguna': 'perusahaan.pengguna',
  'Akses Grup': 'perusahaan.akses_grup', 'Hak Akses': 'perusahaan.akses_grup',
  'Penomoran': 'perusahaan.penomoran', 'Preferensi': 'perusahaan.preferensi',
  'Syarat Pembayaran': 'perusahaan.syarat_pembayaran', 'Mata Uang': 'perusahaan.mata_uang',
  'Desain Cetakan': 'perusahaan.desain_cetakan', 'Cabang': 'perusahaan.cabang',
  'Log Aktivitas': 'perusahaan.log_aktivitas', 'Backup & Pemulihan': 'perusahaan.backup',
  'Impor Data': 'perusahaan.impor_ekspor', 'Ekspor Data': 'perusahaan.impor_ekspor',
  'Daftar Akun': 'buku_besar.daftar_akun', 'Jurnal Umum': 'buku_besar.jurnal_umum', 'Pembalikan Jurnal': 'buku_besar.jurnal_umum',
  'Saldo Awal': 'buku_besar.saldo_awal', 'Periode Akuntansi': 'buku_besar.periode_akuntansi',
  'Penutupan Periode': 'buku_besar.penutupan_buku', 'Penutupan Buku': 'buku_besar.penutupan_buku',
  'Proses Akhir Bulan': 'buku_besar.penutupan_buku', 'Anggaran': 'buku_besar.anggaran',
  'Akun Kas & Bank': 'kas_bank.akun_kas_bank', 'Penerimaan': 'kas_bank.penerimaan',
  'Pembayaran': 'kas_bank.pembayaran', 'Transfer Bank': 'kas_bank.transfer_bank',
  'Rekonsiliasi Bank': 'kas_bank.rekonsiliasi', 'Histori Bank': 'kas_bank.rekonsiliasi',
  'Laporan Rekonsiliasi Bank': 'kas_bank.rekonsiliasi', 'Kategori Kas & Bank': 'kas_bank.akun_kas_bank',
  'Mutasi Rekening': 'laporan.laporan_keuangan', 'Pergerakan Kas & Bank': 'laporan.laporan_keuangan',
  'Pelanggan': 'penjualan.pelanggan', 'Kontak Person': 'penjualan.pelanggan',
  'Alamat Pengiriman': 'penjualan.pelanggan', 'Kontak Pemasok': 'pembelian.pemasok',
  'Penawaran Penjualan': 'penjualan.penawaran',
  'Pesanan Penjualan': 'penjualan.pesanan', 'Pengiriman Pesanan': 'penjualan.pengiriman',
  'Faktur Penjualan': 'penjualan.faktur', 'Penerimaan Penjualan': 'penjualan.penerimaan',
  'Retur Penjualan': 'penjualan.retur', 'Uang Muka Penjualan': 'penjualan.uang_muka',
  'Pemasok': 'pembelian.pemasok', 'Permintaan Pembelian': 'pembelian.permintaan',
  'Pesanan Pembelian': 'pembelian.pesanan', 'Penerimaan Barang': 'pembelian.penerimaan_barang',
  'Faktur Pembelian': 'pembelian.faktur', 'Pembayaran Pembelian': 'pembelian.pembayaran',
  'Retur Pembelian': 'pembelian.retur', 'Uang Muka Pembelian': 'pembelian.uang_muka',
  'Barang & Jasa': 'persediaan.barang_jasa', 'Gudang': 'persediaan.gudang',
  'Kategori Barang': 'persediaan.kategori_satuan', 'Satuan Barang': 'persediaan.kategori_satuan',
  'Penyesuaian Persediaan': 'persediaan.penyesuaian', 'Transfer Barang': 'persediaan.transfer',
  'Stok Opname': 'persediaan.stok_opname',
  'Aset Tetap': 'aset_tetap.aset', 'Penyusutan Aset': 'aset_tetap.penyusutan',
  'Kode Pajak': 'pajak.kode_pajak', 'Tarif Pajak': 'pajak.kode_pajak',
  'Faktur Pajak Keluaran': 'pajak.faktur_pajak', 'Faktur Pajak Masukan': 'pajak.faktur_pajak',
  'Bukti Potong': 'pajak.bukti_potong',
  'Daftar Proyek': 'proyek.proyek', 'Biaya Proyek': 'proyek.biaya_proyek',
  'Daftar Bahan (BOM)': 'manufaktur.bom', 'Perintah Kerja': 'manufaktur.perintah_kerja',
  'Karyawan': 'sdm.karyawan', 'Gaji & Tunjangan': 'sdm.penggajian', 'Slip Gaji': 'sdm.slip_gaji',
  'Laporan Keuangan': 'laporan.laporan_keuangan', 'Neraca': 'laporan.laporan_keuangan',
  'Laba Rugi': 'laporan.laporan_keuangan', 'Arus Kas': 'laporan.laporan_keuangan', 'Perubahan Modal': 'laporan.laporan_keuangan',
  'Buku Besar': 'laporan.laporan_keuangan', 'Neraca Saldo': 'laporan.laporan_keuangan',
  'Laporan Jurnal Umum': 'laporan.laporan_keuangan', 'Riwayat Akun': 'laporan.laporan_keuangan',
  'Audit Trail': 'laporan.audit_trail',
  'Kategori Pelanggan': 'penjualan.pelanggan', 'Kategori Pemasok': 'pembelian.pemasok',
  'Umur Piutang': 'laporan.laporan_penjualan', 'Rincian Piutang': 'laporan.laporan_penjualan',
  'Umur Hutang': 'laporan.laporan_pembelian', 'Rincian Hutang': 'laporan.laporan_pembelian',
  'Kartu Stok': 'laporan.laporan_persediaan', 'Nilai Persediaan': 'laporan.laporan_persediaan', 'Stok Minimum': 'laporan.laporan_persediaan',
  'Penjualan per Pelanggan': 'laporan.laporan_penjualan', 'Penjualan per Barang': 'laporan.laporan_penjualan',
  'Pembelian per Pemasok': 'laporan.laporan_pembelian', 'Pembelian per Barang': 'laporan.laporan_pembelian',
  'Mutasi Persediaan': 'laporan.laporan_persediaan', 'Pengingat Piutang': 'laporan.laporan_penjualan',
};
