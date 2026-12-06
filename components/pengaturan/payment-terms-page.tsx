'use client';
import { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { useCan } from '../me-context';
import { MasterCrud, FieldDef, ColumnDef, Values } from '../master/master-crud';
import { Database } from 'lucide-react';

type Row = { _id: string; name: string; days: number; isDefault: boolean; usedBy: number; isActive: boolean };
const R = 'perusahaan.syarat_pembayaran';
const YES_NO = [{ value: '1', label: 'Ya' }, { value: '0', label: 'Tidak' }];

/** Syarat Pembayaran: master termin (tunai, NET 30, …) yang dipakai pelanggan dan pemasok. */
export function PaymentTermsPage() {
  const { can } = useCan();
  const rows = useQuery(api.paymentTerms.list, {}) as Row[] | undefined;
  const create = useMutation(api.paymentTerms.create), update = useMutation(api.paymentTerms.update);
  const setActive = useMutation(api.paymentTerms.setActive), remove = useMutation(api.paymentTerms.remove);
  const seed = useMutation(api.paymentTerms.seedDefaults);
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);

  const columns: ColumnDef<Row>[] = [
    { header: 'Nama', cell: r => <><b>{r.name}</b>{r.isDefault && <div className="ac-sub">default formulir</div>}</> },
    { header: 'Hari', cell: r => (r.days === 0 ? 'Tunai' : `${r.days} hari`), align: 'right', width: 100 },
    { header: 'Dipakai', cell: r => (r.usedBy ? `${r.usedBy} kontak` : '-'), width: 110 },
  ];
  const fields: FieldDef[] = [
    { name: 'name', label: 'Nama syarat', required: true, maxLength: 80, placeholder: 'mis. NET 30' },
    { name: 'days', label: 'Jumlah hari', kind: 'number', required: true, maxLength: 3, hint: '0 = tunai; 1–365 hari' },
    { name: 'isDefault', label: 'Jadikan default formulir', kind: 'select', required: true, options: YES_NO,
      hint: 'Hanya satu default; pelanggan/pemasok baru dapat memilihnya.' },
  ];

  async function doSeed() {
    setError(''); setNotice('');
    if (!confirm('Isi syarat pembayaran umum (Tunai, NET 14/30/45/60)? Hanya bisa bila belum ada data.')) return;
    setBusy(true);
    try { const n = await seed({}); setNotice(`${n} syarat pembayaran ditambahkan.`); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  return <>
    {notice && <div className="ac-ok">{notice}</div>}
    {error && !rows && <div className="ac-error" role="alert">{error}</div>}
    <MasterCrud<Row>
      eyebrow="Pengaturan" title="Syarat Pembayaran" noun="syarat pembayaran" newLabel="Syarat Baru"
      description="Master termin pembayaran. Jumlah hari pada faktur mengikuti syarat yang dipilih pada pelanggan/pemasok (dapat diubah per Kontak). Menghapus hanya bila belum dipakai."
      rows={rows} columns={columns} fields={fields} rowTitle={r => r.name}
      initialValues={(r): Values => ({ name: r?.name ?? '', days: String(r?.days ?? 0), isDefault: r ? (r.isDefault ? '1' : '0') : '0' })}
      searchText={r => `${r.name} ${r.days}`}
      perms={{ create: can(R, 'create'), update: can(R, 'update'), delete: can(R, 'delete') }}
      headerExtra={can(R, 'create') && rows && rows.length === 0
        ? <button className="outline-btn" disabled={busy} onClick={doSeed}><Database size={16} /> {busy ? 'Memproses…' : 'Isi syarat umum'}</button>
        : undefined}
      banner={rows && rows.length === 0 ? <div className="ac-ok">Belum ada syarat pembayaran. Tambahkan minimal satu atau isi syarat umum.</div> : undefined}
      onSave={(id, v) => id
        ? update({ id: id as any, name: v.name, days: Number(v.days || '0'), isDefault: v.isDefault === '1' })
        : create({ name: v.name, days: Number(v.days || '0'), isDefault: v.isDefault === '1' })}
      onToggle={r => setActive({ id: r._id as any, isActive: !r.isActive })}
      onRemove={r => remove({ id: r._id as any })} />
  </>;
}
