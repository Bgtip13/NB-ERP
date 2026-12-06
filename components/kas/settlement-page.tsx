'use client';
import { useMemo, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { formatRupiah, parseRupiah } from '@/lib/format';
import { useCan } from '../me-context';
import { Modal } from '../modal';
import { Plus, Eye, Ban, Search } from 'lucide-react';

type Kind = 'sales_receipt' | 'purchase_payment';
const META: Record<Kind, { resource: string; eyebrow: string; title: string; noun: string; newLabel: string; who: string; bankLabel: string; desc: string }> = {
  sales_receipt: { resource: 'penjualan.penerimaan', eyebrow: 'PENJUALAN', title: 'Penerimaan Penjualan', noun: 'penerimaan', newLabel: 'Penerimaan Baru', who: 'Pelanggan', bankLabel: 'Diterima di (kas/bank)', desc: 'Pelunasan faktur penjualan. Jurnal: Kas/Bank (debit) dan Piutang Usaha (kredit).' },
  purchase_payment: { resource: 'pembelian.pembayaran', eyebrow: 'PEMBELIAN', title: 'Pembayaran Pembelian', noun: 'pembayaran', newLabel: 'Pembayaran Baru', who: 'Pemasok', bankLabel: 'Dibayar dari (kas/bank)', desc: 'Pelunasan faktur pembelian. Jurnal: Utang Usaha (debit) dan Kas/Bank (kredit).' },
};
const STATUS: Record<string, string> = { posted: 'Diposting', void: 'Dibatalkan (jurnal dibalik)' };
type Row = { _id: string; number: string; date: string; status: string; totalMinor: number; contactName: string; accountName: string; reference?: string };
const today = () => new Date().toLocaleDateString('sv-SE');

export function SettlementPage({ kind }: { kind: Kind }) {
  const m = META[kind]; const { can } = useCan();
  const rows = useQuery(api.settlements.list, { type: kind }) as Row[] | undefined;
  const voidDoc = useMutation(api.settlements.voidSettlement);
  const [editor, setEditor] = useState<{ id: string | null } | null>(null);
  const [q, setQ] = useState(''); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const cC = can(m.resource, 'create'), cU = can(m.resource, 'update');
  const filtered = useMemo(() => (rows ?? []).filter(r => !q.trim() || `${r.number} ${r.contactName} ${r.reference ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())), [rows, q]);

  async function doVoid(r: Row) {
    setError(''); setNotice('');
    try {
      const why = prompt(`Alasan membatalkan ${r.number}?`); if (!why) return;
      await voidDoc({ id: r._id as any, reason: why }); setNotice(`${r.number} dibatalkan dengan jurnal pembalik.`);
    } catch (e) { setError(errorMessage(e)); }
  }
  return (<>
    <div className="page-heading"><div><div className="eyebrow">{m.eyebrow}</div><h1>{m.title}</h1><p>{m.desc}</p></div>
      <div className="heading-actions">{cC && <button className="primary-btn" onClick={() => setEditor({ id: null })}><Plus size={16} /> {m.newLabel}</button>}</div></div>
    {error && <div className="ac-error" role="alert">{error}</div>}
    {notice && <div className="ac-ok">{notice}</div>}
    <div className="panel table-panel">
      <div className="ac-toolbar"><label className="table-search"><Search size={15} /><input value={q} onChange={e => setQ(e.target.value)} placeholder={`Cari nomor atau ${m.who.toLowerCase()}…`} aria-label={`Cari ${m.noun}`} /></label></div>
      <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th>Nomor</th><th>Tanggal</th><th>{m.who}</th><th>Kas/Bank</th><th style={{ textAlign: 'right' }}>Jumlah</th><th>Status</th><th style={{ width: 90 }}>Aksi</th></tr></thead>
        <tbody>
          {rows === undefined && <tr><td colSpan={7} className="ac-muted">Memuat…</td></tr>}
          {filtered.map(r => <tr key={r._id}>
            <td><code>{r.number}</code>{r.reference && <div className="ac-sub">Ref: {r.reference}</div>}</td><td>{r.date}</td><td><b>{r.contactName}</b></td><td>{r.accountName}</td>
            <td style={{ textAlign: 'right' }}>{formatRupiah(r.totalMinor)}</td><td><span className={'ac-status st-' + r.status}>{STATUS[r.status] ?? r.status}</span></td>
            <td className="ac-row-actions">
              <button title="Lihat" aria-label={`Lihat ${r.number}`} onClick={() => setEditor({ id: r._id })}><Eye size={15} /></button>
              {r.status === 'posted' && cU && <button title="Batalkan (jurnal pembalik)" aria-label={`Batalkan ${r.number}`} onClick={() => doVoid(r)}><Ban size={15} /></button>}
            </td></tr>)}
          {rows && filtered.length === 0 && <tr><td colSpan={7} className="ac-muted">{rows.length === 0 ? `Belum ada ${m.noun}.` : `Tidak ada ${m.noun} yang cocok.`}</td></tr>}
        </tbody></table></div>
      <div className="ac-pager"><span>{filtered.length} dokumen{rows && rows.length >= 500 ? ' (500 terbaru)' : ''}</span></div>
    </div>
    {editor && <Modal wide title={editor.id ? m.title : m.newLabel} onClose={() => setEditor(null)}>
      {editor.id ? <ViewBody kind={kind} id={editor.id} onClose={() => setEditor(null)} />
        : <FormBody kind={kind} onClose={() => setEditor(null)} onSaved={n => { setEditor(null); setNotice(`${m.title} ${n} diposting.`); }} />}</Modal>}
  </>);
}

function ViewBody({ kind, id, onClose }: { kind: Kind; id: string; onClose: () => void }) {
  const d = useQuery(api.settlements.get, { id: id as any }) as any;
  if (d === undefined) return <p className="ac-muted">Memuat…</p>;
  return <div className="ac-form">
    <div className="ac-doc-head"><code>{d.number}</code><span className={'ac-status st-' + d.status}>{STATUS[d.status] ?? d.status}</span></div>
    <div className="ac-form-grid">
      <div><small>{META[kind].who}</small><div><b>{d.contactName}</b></div></div><div><small>Tanggal</small><div>{d.date}</div></div>
      <div><small>Kas/Bank</small><div>{d.accountName}</div></div><div><small>Referensi</small><div>{d.reference || '-'}</div></div>
    </div>
    <table className="ac-lines"><thead><tr><th>Faktur</th><th style={{ textAlign: 'right' }}>Dialokasikan</th></tr></thead>
      <tbody>{d.allocations.map((a: any) => <tr key={a.invoiceId}><td><code>{a.number}</code></td><td style={{ textAlign: 'right' }}>{formatRupiah(a.amountMinor)}</td></tr>)}</tbody></table>
    <div className="ac-totals"><div className="grand"><span>Total</span><b>{formatRupiah(d.totalMinor)}</b></div></div>
    {d.memo && <p className="ac-sub">Catatan: {d.memo}</p>}
    <div className="ac-actions"><button type="button" className="ac-btn" onClick={onClose}>Tutup</button></div>
  </div>;
}

function FormBody({ kind, onClose, onSaved }: { kind: Kind; onClose: () => void; onSaved: (n: string) => void }) {
  const m = META[kind];
  const opts = useQuery(api.settlements.formOptions, { type: kind }) as { contacts: { id: string; code: string; name: string }[]; accounts: { id: string; code: string; name: string }[] } | undefined;
  const create = useMutation(api.settlements.create);
  const [contactId, setContactId] = useState(''); const [accountId, setAccountId] = useState('');
  const [date, setDate] = useState(today()); const [reference, setReference] = useState(''); const [memo, setMemo] = useState('');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const open = useQuery(api.settlements.openInvoices, contactId ? { type: kind, contactId: contactId as any } : 'skip') as any[] | undefined;
  if (!opts) return <p className="ac-muted">Memuat…</p>;
  // Utamakan akun kas/bank standar (11xx); jika perusahaan memakai kode lain, tampilkan semua akun aset.
  const bankLike = opts.accounts.filter(a => a.code.startsWith('11'));
  const accounts = bankLike.length ? bankLike : opts.accounts;

  const parsed = (open ?? []).map(i => ({ id: i.id as string, amount: parseRupiah(amounts[i.id] ?? ''), open: i.outstandingMinor as number }));
  const total = parsed.reduce((s, p) => s + (p.amount ?? 0), 0);
  async function save() {
    setError('');
    if (!contactId) return setError(`Pilih ${m.who.toLowerCase()}.`);
    if (!accountId) return setError('Pilih akun kas/bank.');
    const bad = parsed.find(p => p.amount === null || p.amount > p.open);
    if (bad) return setError(bad.amount === null ? 'Ada jumlah yang tidak valid.' : 'Ada jumlah yang melebihi sisa tagihan.');
    const allocations = parsed.filter(p => (p.amount ?? 0) > 0).map(p => ({ invoiceId: p.id as any, amountMinor: p.amount! }));
    if (!allocations.length) return setError('Isi jumlah pada minimal satu faktur.');
    setBusy(true);
    try { const r = await create({ type: kind, contactId: contactId as any, accountId: accountId as any, date, memo, reference, allocations }); onSaved(r.number); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  return <div className="ac-form">
    <div className="ac-form-grid">
      <label className="full">{m.who}<select value={contactId} onChange={e => { setContactId(e.target.value); setAmounts({}); }}>
        <option value="">Pilih {m.who.toLowerCase()}…</option>{opts.contacts.map(c => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</select></label>
      <label>Tanggal<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      <label>{m.bankLabel}<select value={accountId} onChange={e => setAccountId(e.target.value)}>
        <option value="">Pilih akun…</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}</select></label>
      <label className="full">Referensi<input value={reference} maxLength={80} onChange={e => setReference(e.target.value)} placeholder="No. bukti transfer / cek" /></label>
    </div>
    <table className="ac-lines"><thead><tr><th>Faktur</th><th>Jatuh tempo</th><th style={{ textAlign: 'right' }}>Total</th><th style={{ textAlign: 'right' }}>Sisa</th><th style={{ width: 150 }}>Dibayar</th><th style={{ width: 60 }} /></tr></thead>
      <tbody>
        {!contactId && <tr><td colSpan={6} className="ac-muted">Pilih {m.who.toLowerCase()} untuk melihat faktur yang belum lunas.</td></tr>}
        {contactId && open === undefined && <tr><td colSpan={6} className="ac-muted">Memuat…</td></tr>}
        {open?.map(i => <tr key={i.id}><td><code>{i.number}</code></td><td>{i.dueDate || '-'}</td>
          <td style={{ textAlign: 'right' }}>{formatRupiah(i.totalMinor)}</td><td style={{ textAlign: 'right' }}>{formatRupiah(i.outstandingMinor)}</td>
          <td><input value={amounts[i.id] ?? ''} inputMode="numeric" aria-label={`Jumlah untuk ${i.number}`} onChange={e => setAmounts(a => ({ ...a, [i.id]: e.target.value }))} /></td>
          <td><button type="button" className="ac-btn" onClick={() => setAmounts(a => ({ ...a, [i.id]: String(i.outstandingMinor) }))}>Lunasi</button></td></tr>)}
        {open && open.length === 0 && <tr><td colSpan={6} className="ac-muted">Tidak ada faktur yang belum lunas.</td></tr>}
      </tbody></table>
    <div className="ac-totals"><div className="grand"><span>Total</span><b>{formatRupiah(total)}</b></div></div>
    <label>Catatan<textarea rows={2} value={memo} maxLength={500} onChange={e => setMemo(e.target.value)} /></label>
    {error && <div className="ac-error" role="alert">{error}</div>}
    <div className="ac-actions"><button type="button" className="ac-btn" onClick={onClose}>Batal</button>
      <button type="button" className="ac-btn primary" disabled={busy} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan & Posting'}</button></div>
  </div>;
}
