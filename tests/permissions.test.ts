import { describe, it, expect } from 'vitest';
import {
  RESOURCES, SECTIONS, MENU_RESOURCE, RESOURCE_BY_KEY, hasPermission, canSeeSection,
  normalizePermissions, AccessProfile,
} from '../convex/permissionCatalog';
import { allItems } from '../lib/modules';

const operator = (modules: string[], permissions: NonNullable<AccessProfile>['permissions']): AccessProfile =>
  ({ accessType: 'operator', modules, permissions });
const entry = (resource: string, v = false, c = false, u = false, d = false) =>
  ({ resource, canView: v, canCreate: c, canUpdate: u, canDelete: d });

describe('integritas katalog', () => {
  it('kunci resource unik dan merujuk bagian yang ada', () => {
    const keys = RESOURCES.map(r => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    const sections = new Set(SECTIONS.map(s => s.key));
    for (const r of RESOURCES) {
      expect(sections.has(r.section)).toBe(true);
      expect(r.key.startsWith(r.section + '.')).toBe(true);
      expect(r.actions.length).toBeGreaterThan(0);
    }
  });
  it('setiap peta menu menunjuk resource yang valid dan label menu yang ada', () => {
    const labels = new Set(allItems.map(i => i.label));
    for (const [label, res] of Object.entries(MENU_RESOURCE)) {
      expect(RESOURCE_BY_KEY.has(res), `${label} → ${res}`).toBe(true);
      expect(labels.has(label), `menu tidak ada: ${label}`).toBe(true);
    }
  });
});

describe('hasPermission', () => {
  it('menolak bila tidak ada profil (belum login)', () => {
    expect(hasPermission(null, 'buku_besar.jurnal_umum', 'view')).toBe(false);
  });
  it('administrator boleh semua tindakan pada semua resource', () => {
    const admin: AccessProfile = { accessType: 'administrator', modules: [], permissions: [] };
    for (const r of RESOURCES) for (const a of r.actions) expect(hasPermission(admin, r.key, a)).toBe(true);
  });
  it('operator tanpa grup/izin ditolak (deny by default)', () => {
    const p = operator([], []);
    expect(hasPermission(p, 'buku_besar.jurnal_umum', 'view')).toBe(false);
  });
  it('operator hanya mendapat aksi yang dicentang', () => {
    const p = operator(['buku_besar'], [entry('buku_besar.jurnal_umum', true, true, false, false)]);
    expect(hasPermission(p, 'buku_besar.jurnal_umum', 'view')).toBe(true);
    expect(hasPermission(p, 'buku_besar.jurnal_umum', 'create')).toBe(true);
    expect(hasPermission(p, 'buku_besar.jurnal_umum', 'update')).toBe(false);
    expect(hasPermission(p, 'buku_besar.jurnal_umum', 'delete')).toBe(false);
    expect(hasPermission(p, 'buku_besar.daftar_akun', 'view')).toBe(false);
  });
  it('modul yang tidak "Aktif" menolak walau baris izin ada', () => {
    const p = operator([], [entry('buku_besar.jurnal_umum', true, true, true, true)]);
    expect(hasPermission(p, 'buku_besar.jurnal_umum', 'view')).toBe(false);
  });
  it('aksi yang tidak berlaku pada resource ditolak meski bendera true', () => {
    // Laporan hanya "view"
    const p = operator(['laporan'], [{ ...entry('laporan.laporan_keuangan', true), canDelete: true }]);
    expect(hasPermission(p, 'laporan.laporan_keuangan', 'delete')).toBe(false);
  });
  it('resource tak dikenal ditolak untuk operator', () => {
    const p = operator(['buku_besar'], [entry('buku_besar.tidak_ada', true)]);
    expect(hasPermission(p, 'buku_besar.tidak_ada', 'view')).toBe(false);
  });
});

describe('canSeeSection', () => {
  it('tampil hanya jika ada izin lihat pada bagian itu', () => {
    const p = operator(['penjualan', 'pembelian'], [entry('penjualan.faktur', true)]);
    expect(canSeeSection(p, 'penjualan')).toBe(true);
    expect(canSeeSection(p, 'pembelian')).toBe(false);
    expect(canSeeSection(p, 'laporan')).toBe(false);
  });
});

describe('normalizePermissions', () => {
  it('membuang aksi yang tidak berlaku dan memaksa Lihat bila ada Buat/Ubah/Hapus', () => {
    const out = normalizePermissions([
      { resource: 'laporan.laporan_keuangan', canView: true, canCreate: true, canUpdate: true, canDelete: true },
      entry('buku_besar.jurnal_umum', false, true, false, false),
    ]);
    expect(out[0]).toEqual(entry('laporan.laporan_keuangan', true));
    expect(out[1]).toEqual(entry('buku_besar.jurnal_umum', true, true));
  });
  it('menghilangkan baris kosong', () => {
    expect(normalizePermissions([entry('buku_besar.jurnal_umum')])).toEqual([]);
  });
  it('menolak resource tak dikenal dan duplikat', () => {
    expect(() => normalizePermissions([entry('x.y', true)])).toThrow();
    expect(() => normalizePermissions([entry('buku_besar.jurnal_umum', true), entry('buku_besar.jurnal_umum', true)])).toThrow();
  });
});
