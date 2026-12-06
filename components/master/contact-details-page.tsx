'use client';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { useCan } from '../me-context';
import { MasterCrud, FieldDef, ColumnDef, Values } from './master-crud';

type Person = { _id: string; contactId: string; contactName: string; contactCode: string; name: string; position?: string; phone?: string; email?: string; isPrimary: boolean; isActive: boolean };
type Address = { _id: string; contactId: string; contactName: string; label: string; recipient?: string; phone?: string; address: string; city?: string; isDefault: boolean; isActive: boolean };

/** Kontak Person & Alamat Pengiriman per pelanggan/pemasok (v1.10). */
export function ContactDetailsPage({ kind }: { kind: 'person' | 'address' }) {
  const { can } = useCan();
  const contacts = useQuery(api.contactDetails.contactOptions, {}) as { id: string; code: string; name: string; type: string }[] | undefined;
  const persons = useQuery(api.contactDetails.listPersons, {}) as Person[] | undefined;
  const addresses = useQuery(api.contactDetails.listAddresses, {}) as Address[] | undefined;
  const createP = useMutation(api.contactDetails.createPerson), updateP = useMutation(api.contactDetails.updatePerson);
  const setP = useMutation(api.contactDetails.setPersonActive), removeP = useMutation(api.contactDetails.removePerson);
  const createA = useMutation(api.contactDetails.createAddress), updateA = useMutation(api.contactDetails.updateAddress);
  const setA = useMutation(api.contactDetails.setAddressActive), removeA = useMutation(api.contactDetails.removeAddress);
  const isPerson = kind === 'person';
  const options = contacts?.map(c => ({ value: c.id, label: `${c.code} — ${c.name}` }));
  // Izin mengikuti master pelanggan & pemasok; tombol tampil bila salah satu punya hak.
  const perms = {
    create: can('penjualan.pelanggan', 'create') || can('pembelian.pemasok', 'create'),
    update: can('penjualan.pelanggan', 'update') || can('pembelian.pemasok', 'update'),
    delete: can('penjualan.pelanggan', 'delete') || can('pembelian.pemasok', 'delete'),
  };

  if (isPerson) {
    const fields: FieldDef[] = [
      { name: 'contactId', label: 'Pelanggan / Pemasok', kind: 'select', options, required: true, disabledOnEdit: true },
      { name: 'name', label: 'Nama', required: true, maxLength: 120 },
      { name: 'position', label: 'Jabatan', maxLength: 80 },
      { name: 'phone', label: 'Telepon', maxLength: 40 },
      { name: 'email', label: 'Email', maxLength: 254 },
      { name: 'isPrimary', label: 'Kontak utama', kind: 'select', options: [{ value: 'ya', label: 'Ya' }, { value: 'tidak', label: 'Tidak' }] },
    ];
    const columns: ColumnDef<Person>[] = [
      { header: 'Kontak', cell: r => <><b>{r.contactName}</b><div className="ac-sub">{r.contactCode}</div></> },
      { header: 'Nama', cell: r => <>{r.name}{r.isPrimary && <span className="ac-status aktif" style={{ marginLeft: 6 }}>Utama</span>}</> },
      { header: 'Jabatan', cell: r => r.position || '-' },
      { header: 'Telepon', cell: r => r.phone || '-' },
      { header: 'Email', cell: r => r.email || '-' },
    ];
    return <MasterCrud<Person>
      eyebrow="Penjualan & Pembelian" title="Kontak Person" noun="kontak person" newLabel="Kontak Person Baru"
      description="Orang yang dapat dihubungi pada pelanggan/pemasok. Satu kontak boleh punya beberapa orang; satu ditandai utama."
      rows={persons} columns={columns} fields={fields} rowTitle={r => r.name}
      initialValues={(r): Values => ({ contactId: r?.contactId ?? '', name: r?.name ?? '', position: r?.position ?? '', phone: r?.phone ?? '', email: r?.email ?? '', isPrimary: r?.isPrimary ? 'ya' : 'tidak' })}
      searchText={r => `${r.contactName} ${r.name} ${r.position ?? ''} ${r.phone ?? ''} ${r.email ?? ''}`}
      perms={perms}
      onSave={(id, v) => id
        ? updateP({ id: id as any, name: v.name, position: v.position, phone: v.phone, email: v.email, isPrimary: v.isPrimary === 'ya' })
        : createP({ contactId: v.contactId as any, name: v.name, position: v.position, phone: v.phone, email: v.email, isPrimary: v.isPrimary === 'ya' })}
      onToggle={r => setP({ id: r._id as any, isActive: !r.isActive })} onRemove={r => removeP({ id: r._id as any })} />;
  }

  const fields: FieldDef[] = [
    { name: 'contactId', label: 'Pelanggan', kind: 'select', options: options?.filter((_, i) => !!contacts?.[i] && contacts[i].type === 'customer'), required: true, disabledOnEdit: true },
    { name: 'label', label: 'Label', required: true, maxLength: 80, hint: 'mis. Kantor Pusat, Gudang Bandung' },
    { name: 'recipient', label: 'Penerima', maxLength: 120 },
    { name: 'phone', label: 'Telepon', maxLength: 40 },
    { name: 'city', label: 'Kota', maxLength: 80 },
    { name: 'address', label: 'Alamat', kind: 'textarea', required: true, maxLength: 500 },
    { name: 'isDefault', label: 'Alamat utama', kind: 'select', options: [{ value: 'ya', label: 'Ya' }, { value: 'tidak', label: 'Tidak' }] },
  ];
  const columns: ColumnDef<Address>[] = [
    { header: 'Pelanggan', cell: r => <b>{r.contactName}</b> },
    { header: 'Label', cell: r => <>{r.label}{r.isDefault && <span className="ac-status aktif" style={{ marginLeft: 6 }}>Utama</span>}</> },
    { header: 'Alamat', cell: r => <>{r.address}{r.city && <div className="ac-sub">{r.city}</div>}</> },
    { header: 'Penerima', cell: r => r.recipient || '-' },
    { header: 'Telepon', cell: r => r.phone || '-' },
  ];
  return <MasterCrud<Address>
    eyebrow="Penjualan" title="Alamat Pengiriman" noun="alamat pengiriman" newLabel="Alamat Baru"
    description="Daftar alamat kirim per pelanggan. Pilih pada Pengiriman Pesanan sebagai tujuan pengiriman."
    rows={addresses} columns={columns} fields={fields} rowTitle={r => `${r.contactName} — ${r.label}`}
    initialValues={(r): Values => ({ contactId: r?.contactId ?? '', label: r?.label ?? '', recipient: r?.recipient ?? '', phone: r?.phone ?? '', city: r?.city ?? '', address: r?.address ?? '', isDefault: r?.isDefault ? 'ya' : 'tidak' })}
    searchText={r => `${r.contactName} ${r.label} ${r.address} ${r.city ?? ''} ${r.recipient ?? ''}`}
    perms={perms}
    onSave={(id, v) => id
      ? updateA({ id: id as any, label: v.label, recipient: v.recipient, phone: v.phone, city: v.city, address: v.address, isDefault: v.isDefault === 'ya' })
      : createA({ contactId: v.contactId as any, label: v.label, recipient: v.recipient, phone: v.phone, city: v.city, address: v.address, isDefault: v.isDefault === 'ya' })}
    onToggle={r => setA({ id: r._id as any, isActive: !r.isActive })} onRemove={r => removeA({ id: r._id as any })} wide />;
}
