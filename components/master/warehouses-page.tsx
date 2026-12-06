'use client';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { useCan } from '../me-context';
import { MasterCrud, FieldDef, ColumnDef, Values } from './master-crud';

type Wh = { _id: string; code: string; name: string; address?: string; isActive: boolean };

export function WarehousesPage() {
  const { can } = useCan();
  const rows = useQuery(api.warehouses.list, {}) as Wh[] | undefined;
  const create = useMutation(api.warehouses.create), update = useMutation(api.warehouses.update);
  const setActive = useMutation(api.warehouses.setActive), remove = useMutation(api.warehouses.remove);
  const columns: ColumnDef<Wh>[] = [
    { header: 'Kode', cell: r => <code>{r.code}</code>, width: 110 },
    { header: 'Nama Gudang', cell: r => <b>{r.name}</b> },
    { header: 'Alamat', cell: r => r.address || '-' },
  ];
  const fields: FieldDef[] = [
    { name: 'code', label: 'Kode Gudang', hint: 'Kosongkan untuk nomor otomatis. Tidak dapat diubah setelah disimpan.', disabledOnEdit: true, maxLength: 30 },
    { name: 'name', label: 'Nama Gudang', required: true, maxLength: 100 },
    { name: 'address', label: 'Alamat', kind: 'textarea' },
  ];
  const R = 'persediaan.gudang';
  return <MasterCrud<Wh>
    eyebrow="Persediaan" title="Gudang" noun="gudang" newLabel="Gudang Baru"
    description="Lokasi penyimpanan stok. Pergerakan stok dicatat per gudang."
    rows={rows} columns={columns} fields={fields} rowTitle={r => r.name}
    initialValues={(r): Values => ({ code: r?.code ?? '', name: r?.name ?? '', address: r?.address ?? '' })}
    searchText={r => `${r.code} ${r.name} ${r.address ?? ''}`}
    perms={{ create: can(R, 'create'), update: can(R, 'update'), delete: can(R, 'delete') }}
    onSave={(id, v) => id ? update({ id: id as any, name: v.name, address: v.address }) : create({ code: v.code, name: v.name, address: v.address })}
    onToggle={r => setActive({ id: r._id as any, isActive: !r.isActive })} onRemove={r => remove({ id: r._id as any })} />;
}
