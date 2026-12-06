'use client';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { formatRupiah, parseRupiah, parseQuantityMilli, formatQuantityMilli } from '@/lib/format';
import { ITEM_TYPE_LABEL, ItemType } from '@/convex/masterValidation';
import { useCan } from '../me-context';
import { MasterCrud, FieldDef, ColumnDef, Values } from './master-crud';

type Item = {
  _id: string; sku: string; name: string; itemType: ItemType; unit: string; salesPriceMinor: number; purchasePriceMinor: number;
  incomeAccountId?: string; expenseAccountId?: string; inventoryAccountId?: string; categoryId?: string; categoryName: string | null;
  barcode?: string; description?: string; minStockMilli?: number; isActive: boolean;
};
type Opt = { _id: string; name: string };
type Acc = { _id: string; code: string; name: string; type: string };

export function ItemsPage() {
  const { can } = useCan();
  const R = 'persediaan.barang_jasa';
  const rows = useQuery(api.items.list, {}) as Item[] | undefined;
  const cats = useQuery(api.lookups.list, { kind: 'item_category', activeOnly: true }) as Opt[] | undefined;
  const units = useQuery(api.lookups.list, { kind: 'unit', activeOnly: true }) as Opt[] | undefined;
  // Daftar akun hanya dibaca jika pengguna berhak; selain itu pilihan akun kosong (server tetap memvalidasi).
  const accounts = useQuery(api.accounts.list, can('buku_besar.daftar_akun', 'view') ? { activeOnly: true } : 'skip') as Acc[] | undefined;
  const create = useMutation(api.items.create), update = useMutation(api.items.update);
  const setActive = useMutation(api.items.setActive), remove = useMutation(api.items.remove);

  const accOpts = (type: string) => (accounts ?? []).filter(a => a.type === type).map(a => ({ value: a._id, label: `${a.code} — ${a.name}` }));
  const isStock = (v: Values) => v.itemType === 'inventory';

  const columns: ColumnDef<Item>[] = [
    { header: 'Kode', cell: r => <code>{r.sku}</code>, width: 100 },
    { header: 'Nama Barang', cell: r => <><b>{r.name}</b>{r.barcode && <div className="ac-sub">{r.barcode}</div>}</> },
    { header: 'Jenis', cell: r => ITEM_TYPE_LABEL[r.itemType] ?? r.itemType },
    { header: 'Kategori', cell: r => r.categoryName || '-' },
    { header: 'Satuan', cell: r => r.unit },
    { header: 'Harga Jual', cell: r => formatRupiah(r.salesPriceMinor), align: 'right' },
    { header: 'Harga Beli', cell: r => formatRupiah(r.purchasePriceMinor), align: 'right' },
    { header: 'Stok Min.', cell: r => r.itemType === 'inventory' && r.minStockMilli ? formatQuantityMilli(r.minStockMilli) : '-', align: 'right' },
  ];
  const fields: FieldDef[] = [
    { name: 'sku', label: 'Kode Barang', hint: 'Kosongkan untuk nomor otomatis. Tidak dapat diubah setelah disimpan.', disabledOnEdit: true, maxLength: 30 },
    { name: 'name', label: 'Nama Barang / Jasa', required: true },
    { name: 'itemType', label: 'Jenis', kind: 'select', required: true, options: (Object.keys(ITEM_TYPE_LABEL) as ItemType[]).map(k => ({ value: k, label: ITEM_TYPE_LABEL[k] })),
      hint: 'Hanya jenis Persediaan yang stoknya dilacak.' },
    { name: 'unit', label: 'Satuan', kind: 'select', required: true, options: units?.map(u => ({ value: u.name, label: u.name })),
      hint: units?.length === 0 ? 'Belum ada satuan — tambahkan di Satuan Barang.' : undefined },
    { name: 'categoryId', label: 'Kategori', kind: 'select', options: cats?.map(c => ({ value: c._id, label: c.name })) },
    { name: 'barcode', label: 'Barcode', maxLength: 64 },
    { name: 'salesPrice', label: 'Harga Jual (Rp)', kind: 'money', maxLength: 16 },
    { name: 'purchasePrice', label: 'Harga Beli (Rp)', kind: 'money', maxLength: 16 },
    { name: 'minStock', label: 'Stok Minimum', kind: 'qty', maxLength: 14, hint: 'Maksimal 3 desimal', hidden: v => !isStock(v) },
    { name: 'incomeAccountId', label: 'Akun Pendapatan', kind: 'select', options: accOpts('income') },
    { name: 'expenseAccountId', label: 'Akun Beban / HPP', kind: 'select', options: accOpts('expense') },
    { name: 'inventoryAccountId', label: 'Akun Persediaan', kind: 'select', options: accOpts('asset'), hidden: v => !isStock(v) },
    { name: 'description', label: 'Keterangan', kind: 'textarea', maxLength: 1000 },
  ];
  const initial = (r: Item | null): Values => ({
    sku: r?.sku ?? '', name: r?.name ?? '', itemType: r?.itemType ?? 'inventory', unit: r?.unit ?? '', categoryId: r?.categoryId ?? '',
    barcode: r?.barcode ?? '', salesPrice: r ? String(r.salesPriceMinor) : '', purchasePrice: r ? String(r.purchasePriceMinor) : '',
    minStock: r?.minStockMilli ? formatQuantityMilli(r.minStockMilli).replaceAll('.', '') : '',
    incomeAccountId: r?.incomeAccountId ?? '', expenseAccountId: r?.expenseAccountId ?? '', inventoryAccountId: r?.inventoryAccountId ?? '',
    description: r?.description ?? '',
  });

  async function save(id: string | null, v: Values) {
    const salesPriceMinor = parseRupiah(v.salesPrice ?? ''), purchasePriceMinor = parseRupiah(v.purchasePrice ?? '');
    if (salesPriceMinor === null) throw new Error('Harga jual tidak valid.');
    if (purchasePriceMinor === null) throw new Error('Harga beli tidak valid.');
    let minStockMilli: number | undefined;
    if (isStock(v) && v.minStock?.trim()) {
      const q = parseQuantityMilli(v.minStock);
      if (q === null) throw new Error('Stok minimum tidak valid (maksimal 3 desimal).');
      minStockMilli = q;
    }
    const body = {
      name: v.name, itemType: v.itemType as ItemType, unit: v.unit, salesPriceMinor, purchasePriceMinor,
      incomeAccountId: (v.incomeAccountId || undefined) as any, expenseAccountId: (v.expenseAccountId || undefined) as any,
      inventoryAccountId: (isStock(v) && v.inventoryAccountId ? v.inventoryAccountId : undefined) as any,
      categoryId: (v.categoryId || undefined) as any, barcode: v.barcode, description: v.description, minStockMilli,
    };
    if (id) await update({ id: id as any, ...body });
    else await create({ sku: v.sku, ...body });
  }

  return <MasterCrud<Item>
    eyebrow="Persediaan" title="Barang & Jasa" noun="barang" newLabel="Barang Baru" wide
    description="Daftar barang persediaan, non-persediaan, dan jasa beserta harga dan akun terkait."
    rows={rows} columns={columns} fields={fields} initialValues={initial} rowTitle={r => r.name}
    searchText={r => `${r.sku} ${r.name} ${r.barcode ?? ''} ${r.categoryName ?? ''}`}
    perms={{ create: can(R, 'create'), update: can(R, 'update'), delete: can(R, 'delete') }}
    onSave={save} onToggle={r => setActive({ id: r._id as any, isActive: !r.isActive })} onRemove={r => remove({ id: r._id as any })} />;
}
