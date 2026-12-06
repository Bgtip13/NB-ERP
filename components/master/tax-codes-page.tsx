'use client';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { formatPercentBp, parsePercentBp } from '@/lib/format';
import { useState } from 'react';
import { useCan } from '../me-context';
import { MasterCrud, FieldDef, ColumnDef, Values } from './master-crud';

type Tax = { _id: string; code: string; name: string; rateBasisPoints: number; taxType: string; isActive: boolean };
const TYPE_LABEL: Record<string, string> = { ppn_keluaran: 'PPN Keluaran', ppn_masukan: 'PPN Masukan', pph: 'PPh', lainnya: 'Lainnya' };

export function TaxCodesPage() {
  const { can } = useCan(); const R = 'pajak.kode_pajak';
  const rows = useQuery(api.taxCodes.list, {}) as Tax[] | undefined;
  const create = useMutation(api.taxCodes.create), update = useMutation(api.taxCodes.update);
  const setActive = useMutation(api.taxCodes.setActive), remove = useMutation(api.taxCodes.remove), seed = useMutation(api.taxCodes.seedPPN), seedIn = useMutation(api.taxCodes.seedPPNMasukan);
  const [err, setErr] = useState('');
  const columns: ColumnDef<Tax>[] = [
    { header: 'Kode', cell: r => <code>{r.code}</code>, width: 110 },
    { header: 'Nama', cell: r => <b>{r.name}</b> },
    { header: 'Jenis', cell: r => TYPE_LABEL[r.taxType] ?? r.taxType },
    { header: 'Tarif', cell: r => formatPercentBp(r.rateBasisPoints), align: 'right' },
  ];
  const fields: FieldDef[] = [
    { name: 'code', label: 'Kode Pajak', required: true, disabledOnEdit: true, maxLength: 30 },
    { name: 'name', label: 'Nama Pajak', required: true, maxLength: 100 },
    { name: 'taxType', label: 'Jenis', kind: 'select', required: true, disabledOnEdit: true, options: Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label })),
      hint: 'Penjualan memakai PPN Keluaran; pembelian memakai PPN Masukan.' },
    { name: 'rate', label: 'Tarif (%)', required: true, kind: 'number', maxLength: 6, hint: 'Contoh: 11 atau 1,5. Tarif yang sudah dipakai dokumen tidak dapat diubah.' },
  ];
  const canSeed = rows?.length === 0 && can(R, 'create');
  const canSeedIn = !!rows && rows.length > 0 && !rows.some(r => r.taxType === 'ppn_masukan') && can(R, 'create');
  return <MasterCrud<Tax>
    eyebrow="Pajak" title="Kode & Tarif Pajak" noun="kode pajak" newLabel="Kode Pajak Baru"
    description="Kode pajak yang dipilih pada baris dokumen. Tarif disimpan dalam basis poin (11% = 1100)."
    rows={rows} columns={columns} fields={fields} rowTitle={r => r.name}
    initialValues={(r): Values => ({ code: r?.code ?? '', name: r?.name ?? '', taxType: r?.taxType ?? 'ppn_keluaran', rate: r ? String(r.rateBasisPoints / 100).replace('.', ',') : '' })}
    searchText={r => `${r.code} ${r.name}`}
    perms={{ create: can(R, 'create'), update: can(R, 'update'), delete: can(R, 'delete') }}
    banner={canSeed ? <div className="ac-code-box" style={{ marginBottom: 12 }}><span>Belum ada kode pajak. Tambahkan PPN Keluaran 11%?</span>
      <button className="ac-btn primary" onClick={async () => { setErr(''); try { await seed({}); } catch (e) { setErr(errorMessage(e)); } }}>Tambah PPN 11%</button>
      {err && <span className="ac-error">{err}</span>}</div> : canSeedIn ? <div className="ac-code-box" style={{ marginBottom: 12 }}><span>Belum ada PPN Masukan (dipakai Faktur Pembelian). Tambahkan PPN Masukan 11%?</span>
      <button className="ac-btn primary" onClick={async () => { setErr(''); try { await seedIn({}); } catch (e) { setErr(errorMessage(e)); } }}>Tambah PPN Masukan 11%</button>
      {err && <span className="ac-error">{err}</span>}</div> : undefined}
    onSave={async (id, v) => {
      const bp = parsePercentBp(v.rate ?? ''); if (bp === null) throw new Error('Tarif tidak valid (0–100%, maksimal 2 desimal).');
      if (id) await update({ id: id as any, name: v.name, rateBasisPoints: bp });
      else await create({ code: v.code, name: v.name, rateBasisPoints: bp, taxType: v.taxType as any });
    }}
    onToggle={r => setActive({ id: r._id as any, isActive: !r.isActive })} onRemove={r => remove({ id: r._id as any })} />;
}
