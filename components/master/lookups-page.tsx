'use client';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { useState } from 'react';
import { useCan } from '../me-context';
import { MasterCrud, FieldDef, ColumnDef, Values } from './master-crud';

export type LookupKind = 'customer_category' | 'supplier_category' | 'item_category' | 'unit';
type L = { _id: string; name: string; description?: string; isActive: boolean };

const META: Record<LookupKind, { eyebrow: string; title: string; noun: string; resource: string; desc: string }> = {
  customer_category: { eyebrow: 'Penjualan', title: 'Kategori Pelanggan', noun: 'kategori pelanggan', resource: 'penjualan.pelanggan', desc: 'Kelompokkan pelanggan, mis. Grosir, Retail, Pemerintah.' },
  supplier_category: { eyebrow: 'Pembelian', title: 'Kategori Pemasok', noun: 'kategori pemasok', resource: 'pembelian.pemasok', desc: 'Kelompokkan pemasok, mis. Bahan Baku, Jasa, Ekspedisi.' },
  item_category: { eyebrow: 'Persediaan', title: 'Kategori Barang', noun: 'kategori barang', resource: 'persediaan.kategori_satuan', desc: 'Kelompokkan barang dan jasa untuk pencarian dan laporan.' },
  unit: { eyebrow: 'Persediaan', title: 'Satuan Barang', noun: 'satuan', resource: 'persediaan.kategori_satuan', desc: 'Satuan ukur barang: Pcs, Kg, Liter, dan seterusnya.' },
};

export function LookupsPage({ kind }: { kind: LookupKind }) {
  const m = META[kind];
  const { can } = useCan();
  const rows = useQuery(api.lookups.list, { kind }) as L[] | undefined;
  const create = useMutation(api.lookups.create), update = useMutation(api.lookups.update);
  const setActive = useMutation(api.lookups.setActive), remove = useMutation(api.lookups.remove);
  const seed = useMutation(api.lookups.seedDefaultUnits);
  const [seedErr, setSeedErr] = useState('');
  const columns: ColumnDef<L>[] = [
    { header: 'Nama', cell: r => <b>{r.name}</b> },
    { header: 'Keterangan', cell: r => r.description || '-' },
  ];
  const fields: FieldDef[] = [
    { name: 'name', label: 'Nama', required: true, maxLength: 80 },
    { name: 'description', label: 'Keterangan', maxLength: 200 },
  ];
  const canSeed = kind === 'unit' && rows?.length === 0 && can(m.resource, 'create');
  return <MasterCrud<L>
    eyebrow={m.eyebrow} title={m.title} noun={m.noun} newLabel={`${m.title.replace(/^(Kategori|Satuan)/, '$1')} Baru`.replace('Satuan Barang Baru', 'Satuan Baru')}
    description={m.desc} rows={rows} columns={columns} fields={fields} rowTitle={r => r.name}
    initialValues={(r): Values => ({ name: r?.name ?? '', description: r?.description ?? '' })}
    searchText={r => `${r.name} ${r.description ?? ''}`}
    perms={{ create: can(m.resource, 'create'), update: can(m.resource, 'update'), delete: can(m.resource, 'delete') }}
    banner={canSeed ? <div className="ac-code-box" style={{ marginBottom: 12 }}><span>Belum ada satuan. Isi satuan umum (Pcs, Box, Kg, Liter, Meter, dll.) agar bisa langsung membuat barang?</span>
      <button className="ac-btn primary" onClick={async () => { setSeedErr(''); try { await seed({}); } catch (e) { setSeedErr(errorMessage(e)); } }}>Isi satuan umum</button>
      {seedErr && <span className="ac-error">{seedErr}</span>}</div> : undefined}
    onSave={(id, v) => id ? update({ id: id as any, name: v.name, description: v.description }) : create({ kind, name: v.name, description: v.description })}
    onToggle={r => setActive({ id: r._id as any, isActive: !r.isActive })} onRemove={r => remove({ id: r._id as any })} />;
}
