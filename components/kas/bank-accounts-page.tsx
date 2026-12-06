'use client';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { formatRupiah } from '@/lib/format';
import { useCan } from '../me-context';
import { MasterCrud, FieldDef, ColumnDef, Values } from '../master/master-crud';

type Row = {
  _id: string; accountId: string; accountCode: string; accountName: string; kind: 'cash' | 'bank';
  name: string; bankName?: string; accountNumber?: string; balanceMinor: number; isActive: boolean;
};
const R = 'kas_bank.akun_kas_bank';

export function BankAccountsPage() {
  const { can } = useCan();
  const rows = useQuery(api.bankAccounts.list, {}) as Row[] | undefined;
  // linkableAccounts butuh izin Buat; tanpa itu jangan dipanggil (query yang ditolak akan melempar galat di layar).
  const linkable = useQuery(api.bankAccounts.linkableAccounts, can(R, 'create') ? {} : 'skip') as { id: string; code: string; name: string }[] | undefined;
  const create = useMutation(api.bankAccounts.create), update = useMutation(api.bankAccounts.update);
  const setActive = useMutation(api.bankAccounts.setActive), remove = useMutation(api.bankAccounts.remove);

  const accountOptions = [
    ...(linkable ?? []).map(a => ({ value: a.id, label: `${a.code} — ${a.name}` })),
    ...(rows ?? []).map(r => ({ value: r.accountId, label: `${r.accountCode} — ${r.accountName}` })),
  ];
  const columns: ColumnDef<Row>[] = [
    { header: 'Akun Buku Besar', cell: r => <><code>{r.accountCode}</code> {r.accountName}</>, width: 220 },
    { header: 'Nama', cell: r => <b>{r.name}</b> },
    { header: 'Jenis', cell: r => (r.kind === 'cash' ? 'Kas' : 'Bank'), width: 80 },
    { header: 'Bank / No. Rekening', cell: r => [r.bankName, r.accountNumber].filter(Boolean).join(' · ') || '-' },
    { header: 'Saldo', cell: r => formatRupiah(r.balanceMinor), align: 'right' },
  ];
  const fields: FieldDef[] = [
    { name: 'accountId', label: 'Akun Buku Besar', kind: 'select', required: true, options: accountOptions, disabledOnEdit: true, full: true,
      hint: 'Pilih akun aset (mis. 1110 Kas Kecil, 1120 Bank). Tidak dapat diubah setelah disimpan.' },
    { name: 'kind', label: 'Jenis', kind: 'select', required: true, options: [{ value: 'cash', label: 'Kas' }, { value: 'bank', label: 'Bank' }] },
    { name: 'name', label: 'Nama', required: true, maxLength: 80, placeholder: 'mis. BCA Operasional' },
    { name: 'bankName', label: 'Nama Bank', maxLength: 60, hidden: v => v.kind === 'cash' },
    { name: 'accountNumber', label: 'No. Rekening', maxLength: 40, hidden: v => v.kind === 'cash' },
  ];
  return <MasterCrud<Row>
    eyebrow="Kas & Bank" title="Akun Kas & Bank" noun="akun kas/bank" newLabel="Akun Kas/Bank Baru"
    description="Daftar kas dan rekening bank. Hanya akun di sini yang dapat dipilih pada penerimaan, pembayaran, transfer, dan rekonsiliasi."
    rows={rows} columns={columns} fields={fields} rowTitle={r => r.name}
    initialValues={(r): Values => ({ accountId: r?.accountId ?? '', kind: r?.kind ?? 'bank', name: r?.name ?? '', bankName: r?.bankName ?? '', accountNumber: r?.accountNumber ?? '' })}
    searchText={r => `${r.accountCode} ${r.accountName} ${r.name} ${r.bankName ?? ''} ${r.accountNumber ?? ''}`}
    perms={{ create: can(R, 'create'), update: can(R, 'update'), delete: can(R, 'delete') }}
    banner={rows && rows.length === 0 ? <div className="ac-ok">Belum ada akun kas/bank. Tambahkan minimal satu agar penerimaan dan pembayaran dapat dicatat.</div> : undefined}
    onSave={(id, v) => id
      ? update({ id: id as any, kind: v.kind as any, name: v.name, bankName: v.bankName, accountNumber: v.accountNumber })
      : create({ accountId: v.accountId as any, kind: v.kind as any, name: v.name, bankName: v.bankName, accountNumber: v.accountNumber })}
    onToggle={r => setActive({ id: r._id as any, isActive: !r.isActive })} onRemove={r => remove({ id: r._id as any })} />;
}
