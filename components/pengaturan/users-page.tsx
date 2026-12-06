'use client';
import { FormEvent, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { useCan } from '../me-context';
import { Modal } from '../modal';
import { Plus, Pencil, Power, RotateCcw, Copy, ShieldAlert } from 'lucide-react';

type Row = { id: string; name: string; email: string; accessType: 'administrator' | 'operator'; accessGroupId: string | null; accessGroupName: string | null; isActive: boolean; status: 'aktif' | 'menunggu_aktivasi' | 'nonaktif' };
const STATUS: Record<Row['status'], string> = { aktif: 'Aktif', menunggu_aktivasi: 'Menunggu aktivasi', nonaktif: 'Nonaktif' };

export function UsersPage() {
  const { can, isAdmin, me } = useCan();
  const users = useQuery(api.users.list) as Row[] | undefined;
  const groups = useQuery(api.accessGroups.list, can('perusahaan.akses_grup', 'view') || isAdmin ? {} : 'skip') as any[] | undefined;
  const create = useMutation(api.users.create); const update = useMutation(api.users.update);
  const setActive = useMutation(api.users.setActive); const resetAccess = useMutation(api.users.resetAccess);
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const [code, setCode] = useState<{ email: string; code: string; expiresAt: number } | null>(null);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  async function run(fn: () => Promise<void>) { setError(''); setNotice(''); try { await fn(); } catch (e) { setError(errorMessage(e)); } }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const fd = new FormData(e.currentTarget);
    const accessType = String(fd.get('accessType')) as 'administrator' | 'operator';
    const accessGroupId = (String(fd.get('accessGroupId') || '') || undefined) as any;
    setBusy(true); setError('');
    try {
      if (editing === 'new') {
        const email = String(fd.get('email'));
        const r = await create({ name: String(fd.get('name')), email, accessType, accessGroupId });
        setEditing(null); setCode({ email, code: r.activationCode, expiresAt: r.expiresAt });
      } else if (editing) {
        await update({ id: editing.id as any, name: String(fd.get('name')), accessType, accessGroupId });
        setEditing(null);
      }
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }

  const canCreate = can('perusahaan.pengguna', 'create'), canUpdate = can('perusahaan.pengguna', 'update');
  return (
    <>
      <div className="page-heading"><div><div className="eyebrow">PENGATURAN</div><h1>Pengguna</h1>
        <p>Daftarkan orang yang boleh mengakses database ini. Pengguna mengaktifkan akun sendiri dengan kode aktivasi sekali pakai.</p></div>
        <div className="heading-actions">{canCreate && <button className="primary-btn" onClick={() => { setError(''); setEditing('new'); }}><Plus size={16} /> Pengguna Baru</button>}</div></div>
      {error && !editing && <div className="ac-error" role="alert">{error}</div>}
      {notice && <div className="ac-ok">{notice}</div>}
      <div className="panel table-panel"><div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th>Nama</th><th>Email</th><th>Jenis Akses</th><th>Akses Grup</th><th>Status</th><th style={{ width: 150 }}>Aksi</th></tr></thead>
        <tbody>
          {users === undefined && <tr><td colSpan={6} className="ac-muted">Memuat…</td></tr>}
          {users?.map(u => (
            <tr key={u.id}>
              <td><b>{u.name || '-'}</b>{me?.id === u.id && <span className="ac-chip">Anda</span>}</td><td>{u.email}</td>
              <td>{u.accessType === 'administrator' ? 'Administrator' : 'Operator'}</td><td>{u.accessType === 'administrator' ? 'Semua akses' : (u.accessGroupName || '-')}</td>
              <td><span className={'ac-status ' + u.status}>{STATUS[u.status]}</span></td>
              <td className="ac-row-actions">
                {canUpdate && <button title="Ubah" onClick={() => { setError(''); setEditing(u); }}><Pencil size={15} /></button>}
                {canUpdate && me?.id !== u.id && <button title={u.isActive ? 'Nonaktifkan' : 'Aktifkan'} onClick={() => run(async () => { if (u.isActive && !confirm(`Nonaktifkan ${u.name}? Sesi login akan dikeluarkan.`)) return; await setActive({ id: u.id as any, isActive: !u.isActive }); })}><Power size={15} /></button>}
                {isAdmin && me?.id !== u.id && <button title="Reset akses (kode aktivasi baru)" onClick={() => run(async () => { if (!confirm(`Reset akses ${u.name}? Kata sandi lama dihapus dan pengguna harus aktivasi ulang.`)) return; const r = await resetAccess({ id: u.id as any }); setCode({ email: u.email, code: r.activationCode, expiresAt: r.expiresAt }); })}><RotateCcw size={15} /></button>}
              </td>
            </tr>))}
          {users?.length === 0 && <tr><td colSpan={6} className="ac-muted">Belum ada pengguna.</td></tr>}
        </tbody></table></div></div>

      {editing && <Modal title={editing === 'new' ? 'Pengguna Baru' : 'Ubah Pengguna'} onClose={() => setEditing(null)}>
        <UserForm key={editing === 'new' ? 'new' : editing.id} initial={editing === 'new' ? null : editing} groups={groups ?? []} isAdmin={!!isAdmin} busy={busy} error={error} onSubmit={save} onCancel={() => setEditing(null)} /></Modal>}
      {code && <Modal title="Kode Aktivasi" onClose={() => setCode(null)}>
        <div className="ac-code-box"><ShieldAlert size={18} /><span>Kode ini hanya ditampilkan <b>sekali</b>. Berikan ke <b>{code.email}</b> melalui saluran yang aman.</span></div>
        <div className="ac-code">{code.code}</div>
        <p className="ac-hint">Berlaku sampai {new Date(code.expiresAt).toLocaleString('id-ID')}. Pengguna membuka halaman login → “Aktivasi akun”, lalu memasukkan email, kode ini, dan kata sandi baru.</p>
        <div className="ac-actions"><button className="ac-btn" onClick={() => navigator.clipboard?.writeText(code.code)}><Copy size={14} /> Salin</button><button className="ac-btn primary" onClick={() => setCode(null)}>Selesai</button></div></Modal>}
    </>
  );
}

function UserForm({ initial, groups, isAdmin, busy, error, onSubmit, onCancel }: { initial: Row | null; groups: any[]; isAdmin: boolean; busy: boolean; error: string; onSubmit: (e: FormEvent<HTMLFormElement>) => void; onCancel: () => void }) {
  const [type, setType] = useState<'administrator' | 'operator'>(initial?.accessType ?? 'operator');
  return (
    <form onSubmit={onSubmit} className="ac-form">
      <label>Nama<input name="name" required defaultValue={initial?.name} maxLength={120} /></label>
      <label>Email<input name="email" type="email" required defaultValue={initial?.email} disabled={!!initial} /></label>
      <fieldset><legend>Jenis Akses</legend>
        <label className="ac-radio"><input type="radio" name="accessType" value="operator" checked={type === 'operator'} onChange={() => setType('operator')} /> Operator <small>— hanya sesuai Akses Grup</small></label>
        <label className="ac-radio"><input type="radio" name="accessType" value="administrator" checked={type === 'administrator'} disabled={!isAdmin} onChange={() => setType('administrator')} /> Administrator <small>— seluruh akses</small></label>
      </fieldset>
      {type === 'operator' && <label>Akses Grup<select name="accessGroupId" required defaultValue={initial?.accessGroupId ?? ''}>
        <option value="" disabled>Pilih Akses Grup…</option>{groups.map(g => <option key={g._id} value={g._id}>{g.name}</option>)}</select></label>}
      {error && <div className="ac-error" role="alert">{error}</div>}
      <div className="ac-actions"><button type="button" className="ac-btn" onClick={onCancel}>Batal</button><button className="ac-btn primary" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</button></div>
    </form>
  );
}
