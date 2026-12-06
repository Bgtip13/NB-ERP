'use client';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { useCan } from '../me-context';
import { MasterCrud, FieldDef, ColumnDef, Values } from '../master/master-crud';
import { Database, Info } from 'lucide-react';
import { useState } from 'react';

type Row = {
  _id: string; code: string; name: string; type: string; normalBalance: string;
  parentId?: string; isControl: boolean; isActive: boolean;
};
const R = 'buku_besar.daftar_akun';
const TYPE_LABEL: Record<string, string> = {
  asset: 'Aset', liability: 'Liabilitas', equity: 'Ekuitas', income: 'Pendapatan', expense: 'Beban',
};
const TYPE_OPTIONS = Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label }));

export function AccountsPage() {
  const { can } = useCan();
  const rows = useQuery(api.accounts.list, {}) as Row[] | undefined;
  const create = useMutation(api.accounts.create), update = useMutation(api.accounts.update);
  const setActive = useMutation(api.accounts.setActive), remove = useMutation(api.accounts.remove);
  const seed = useMutation(api.accounts.seedIndonesiaDefault);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [notice, setNotice] = useState('');

  const byId = new Map((rows ?? []).map(r => [r._id, r]));
  const parentOptions = (rows ?? []).filter(r => r.isActive)
    .map(r => ({ value: r._id, label: `${r.code} — ${r.name}` }));
  const columns: ColumnDef<Row>[] = [
    { header: 'Kode', cell: r => <code>{r.code}</code>, width: 90 },
    { header: 'Nama Akun', cell: r => <b>{r.name}</b> },
    { header: 'Jenis', cell: r => TYPE_LABEL[r.type] ?? r.type, width: 110 },
    { header: 'Saldo Normal', cell: r => (r.normalBalance === 'debit' ? 'Debit' : 'Kredit'), width: 100 },
    { header: 'Akun Induk', cell: r => (r.parentId && byId.get(r.parentId) ? `${byId.get(r.parentId)!.code} — ${byId.get(r.parentId)!.name}` : '-') },
    { header: 'Kontrol', cell: r => (r.isControl ? 'Ya' : '-'), width: 80 },
  ];
  const fields: FieldDef[] = [
    { name: 'code', label: 'Kode Akun', required: true, maxLength: 20, placeholder: 'mis. 1130' },
    { name: 'name', label: 'Nama Akun', required: true, maxLength: 120, placeholder: 'mis. Bank Mandiri' },
    { name: 'type', label: 'Jenis Akun', kind: 'select', required: true, options: TYPE_OPTIONS },
    { name: 'parentId', label: 'Akun Induk', kind: 'select', options: parentOptions },
    { name: 'isControl', label: 'Akun Kontrol', kind: 'select', required: true, options: [{ value: '1', label: 'Ya' }, { value: '0', label: 'Tidak' }],
      hint: 'Akun kontrol dipakai sebagai akun induk ringkasan, bukan akun transaksi.' },
  ];

  async function doSeed() {
    setError(''); setNotice('');
    if (!confirm('Isi daftar akun dengan bagan akun standar Indonesia (29 akun)? Tindakan ini hanya bisa dilakukan bila daftar akun masih kosong.')) return;
    setBusy(true);
    try { const n = await seed({}); setNotice(`${n} akun standar ditambahkan.`); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  return <>
    {notice && <div className="ac-ok">{notice}</div>}
    {error && !rows && <div className="ac-error" role="alert">{error}</div>}
    <MasterCrud<Row>
      eyebrow="Akuntansi" title="Daftar Akun" noun="akun" newLabel="Akun Baru"
      description="Bagan akun perusahaan. Kode akun unik; jenis akun menentukan saldo normal (Aset & Beban = debit, lainnya = kredit). Akun yang sudah dipakai jurnal tidak dapat dihapus atau dinonaktifkan."
      rows={rows} columns={columns} fields={fields} rowTitle={r => `${r.code} — ${r.name}`}
      initialValues={(r): Values => ({
        code: r?.code ?? '', name: r?.name ?? '', type: r?.type ?? 'asset',
        parentId: r?.parentId ?? '', isControl: r ? (r.isControl ? '1' : '0') : '0',
      })}
      searchText={r => `${r.code} ${r.name} ${TYPE_LABEL[r.type] ?? r.type}`}
      perms={{ create: can(R, 'create'), update: can(R, 'update'), delete: can(R, 'delete') }}
      headerExtra={
        <>
          {can(R, 'create') && rows && rows.length === 0 &&
            <button className="outline-btn" disabled={busy} onClick={doSeed}><Database size={16} /> {busy ? 'Memproses…' : 'Isi akun standar'}</button>}
          <span title="Total akun" className="ac-muted" style={{ fontSize: 12, alignSelf: 'center' }}>{rows ? `${rows.length} akun` : ''}</span>
        </>
      }
      banner={rows && rows.length === 0 ? <div className="ac-ok"><Info size={15} /> Daftar akun masih kosong. Gunakan <b>Isi akun standar</b> untuk bagan akun Indonesia, atau tambahkan akun sendiri.</div> : undefined}
      onSave={(id, v) => id
        ? update({
            id: id as any, code: v.code, name: v.name, type: v.type as any,
            parentId: v.parentId ? (v.parentId as any) : undefined, isControl: v.isControl === '1',
          })
        : create({
            code: v.code, name: v.name, type: v.type as any,
            parentId: v.parentId ? (v.parentId as any) : undefined, isControl: v.isControl === '1',
          })}
      onToggle={r => setActive({ id: r._id as any, isActive: !r.isActive })}
      onRemove={r => remove({ id: r._id as any })} />
  </>;
}
