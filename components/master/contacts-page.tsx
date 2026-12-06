'use client';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { formatRupiah, parseRupiah } from '@/lib/format';
import { useCan } from '../me-context';
import { MasterCrud, FieldDef, ColumnDef, Values } from './master-crud';

type Contact = {
  _id: string; code: string; name: string; email?: string; phone?: string; taxNumber?: string; address?: string; city?: string;
  shippingAddress?: string; contactPerson?: string; notes?: string; categoryId?: string; categoryName: string | null;
  paymentTermDays: number; paymentTermId?: string; creditLimitMinor?: number; isActive: boolean;
};

export function ContactsPage({ type }: { type: 'customer' | 'supplier' }) {
  const isCustomer = type === 'customer';
  const resource = isCustomer ? 'penjualan.pelanggan' : 'pembelian.pemasok';
  const noun = isCustomer ? 'Pelanggan' : 'Pemasok';
  const { can } = useCan();
  const rows = useQuery(api.contacts.list, { type }) as Contact[] | undefined;
  const cats = useQuery(api.lookups.list, { kind: isCustomer ? 'customer_category' : 'supplier_category', activeOnly: true }) as { _id: string; name: string }[] | undefined;
  const terms = useQuery(api.paymentTerms.options, {}) as { id: string; name: string; days: number; isDefault: boolean }[] | undefined;
  const create = useMutation(api.contacts.create), update = useMutation(api.contacts.update);
  const setActive = useMutation(api.contacts.setActive), remove = useMutation(api.contacts.remove);

  const columns: ColumnDef<Contact>[] = [
    { header: 'Kode', cell: r => <code>{r.code}</code>, width: 100 },
    { header: 'Nama', cell: r => <><b>{r.name}</b>{r.contactPerson && <div className="ac-sub">{r.contactPerson}</div>}</> },
    { header: 'Kontak', cell: r => <>{r.phone || '-'}{r.email && <div className="ac-sub">{r.email}</div>}</> },
    { header: 'Kota', cell: r => r.city || '-' },
    { header: 'Kategori', cell: r => r.categoryName || '-' },
    { header: 'Termin', cell: r => r.paymentTermDays ? `${r.paymentTermDays} hari` : 'Tunai', align: 'right' },
    ...(isCustomer ? [{ header: 'Batas Kredit', cell: (r: Contact) => r.creditLimitMinor ? formatRupiah(r.creditLimitMinor) : '-', align: 'right' as const }] : []),
  ];
  const fields: FieldDef[] = [
    { name: 'code', label: `Kode ${noun}`, hint: 'Kosongkan untuk nomor otomatis. Tidak dapat diubah setelah disimpan.', disabledOnEdit: true, maxLength: 30 },
    { name: 'name', label: `Nama ${noun}`, required: true },
    { name: 'categoryId', label: 'Kategori', kind: 'select', options: cats?.map(c => ({ value: c._id, label: c.name })) },
    { name: 'contactPerson', label: 'Kontak Person', maxLength: 120 },
    { name: 'phone', label: 'Telepon', maxLength: 40 },
    { name: 'email', label: 'Email', maxLength: 254 },
    { name: 'taxNumber', label: 'NPWP', hint: '15 atau 16 digit', maxLength: 30 },
    { name: 'city', label: 'Kota', maxLength: 80 },
    { name: 'address', label: 'Alamat', kind: 'textarea' },
    ...(isCustomer ? [{ name: 'shippingAddress', label: 'Alamat Pengiriman', kind: 'textarea' as const }] : []),
    { name: 'paymentTermId', label: 'Syarat Pembayaran', kind: 'select',
      options: terms?.map(t => ({ value: t.id, label: `${t.name} (${t.days} hari)` })),
      hint: 'Bila dipilih, jumlah hari mengikuti master Syarat Pembayaran.' },
    { name: 'paymentTermDays', label: 'Termin Pembayaran (hari)', kind: 'number', hint: 'Dipakai bila tanpa syarat pembayaran master; 0 = tunai', maxLength: 3 },
    ...(isCustomer ? [{ name: 'creditLimit', label: 'Batas Kredit (Rp)', kind: 'money' as const, maxLength: 16 }] : []),
    { name: 'notes', label: 'Catatan', kind: 'textarea', maxLength: 1000 },
  ];
  const initial = (r: Contact | null): Values => ({
    code: r?.code ?? '', name: r?.name ?? '', categoryId: r?.categoryId ?? '', contactPerson: r?.contactPerson ?? '',
    phone: r?.phone ?? '', email: r?.email ?? '', taxNumber: r?.taxNumber ?? '', city: r?.city ?? '', address: r?.address ?? '',
    shippingAddress: r?.shippingAddress ?? '', paymentTermDays: String(r?.paymentTermDays ?? 0), paymentTermId: r?.paymentTermId ?? '',
    creditLimit: r?.creditLimitMinor ? String(r.creditLimitMinor) : '', notes: r?.notes ?? '',
  });

  async function save(id: string | null, v: Values) {
    const term = Number(v.paymentTermDays || '0');
    if (!Number.isInteger(term)) throw new Error('Termin pembayaran harus bilangan bulat.');
    let creditLimitMinor: number | undefined;
    if (isCustomer && v.creditLimit?.trim()) {
      const n = parseRupiah(v.creditLimit);
      if (n === null) throw new Error('Batas kredit tidak valid.');
      creditLimitMinor = n;
    }
    const body = {
      name: v.name, email: v.email, phone: v.phone, taxNumber: v.taxNumber, address: v.address, city: v.city,
      shippingAddress: isCustomer ? v.shippingAddress : undefined, contactPerson: v.contactPerson, notes: v.notes,
      categoryId: (v.categoryId || undefined) as any, paymentTermDays: term,
      paymentTermId: (v.paymentTermId || undefined) as any, creditLimitMinor,
    };
    if (id) await update({ id: id as any, ...body });
    else await create({ type, code: v.code, ...body });
  }

  return <MasterCrud<Contact>
    eyebrow={isCustomer ? 'Penjualan' : 'Pembelian'} title={noun} noun={noun.toLowerCase()} newLabel={`${noun} Baru`}
    description={isCustomer ? 'Data pelanggan, termin pembayaran, dan batas kredit.' : 'Data pemasok dan termin pembayaran pembelian.'}
    rows={rows} columns={columns} fields={fields} initialValues={initial} rowTitle={r => r.name}
    searchText={r => [r.code, r.name, r.phone, r.email, r.city, r.contactPerson, r.taxNumber].join(' ')}
    perms={{ create: can(resource, 'create'), update: can(resource, 'update'), delete: can(resource, 'delete') }}
    onSave={save} onToggle={r => setActive({ id: r._id as any, isActive: !r.isActive })} onRemove={r => remove({ id: r._id as any })} wide />;
}
