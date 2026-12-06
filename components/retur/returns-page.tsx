'use client';
import { useMemo, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { formatRupiah, parseQuantityMilli, formatQuantityMilli } from '@/lib/format';
import { returnPortion, splitReturn } from '@/convex/returnMath';
import { useCan } from '../me-context';
import { Modal } from '../modal';
import { Plus, Eye, Ban, Search } from 'lucide-react';

type Kind = 'sales_return' | 'purchase_return';
const META: Record<Kind, { resource: string; eyebrow: string; title: string; noun: string; newLabel: string; who: string; invoice: string; bankLabel: string; desc: string }> = {
  sales_return: { resource: 'penjualan.retur', eyebrow: 'PENJUALAN', title: 'Retur Penjualan', noun: 'retur', newLabel: 'Retur Baru', who: 'Pelanggan', invoice: 'Faktur Penjualan', bankLabel: 'Uang dikembalikan dari (kas/bank)',
    desc: 'Barang dikembalikan pelanggan. Mengurangi piutang faktur (atau mengembalikan uang bila faktur sudah lunas); stok kembali pada biaya asal.' },
  purchase_return: { resource: 'pembelian.retur', eyebrow: 'PEMBELIAN', title: 'Retur Pembelian', noun: 'retur', newLabel: 'Retur Baru', who: 'Pemasok', invoice: 'Faktur Pembelian', bankLabel: 'Uang kembali diterima di (kas/bank)',
    desc: 'Barang dikembalikan ke pemasok. Mengurangi utang faktur (atau uang kembali bila sudah dibayar); stok keluar pada harga beli asal.' },
};
const STATUS: Record<string, string> = { posted: 'Diposting', void: 'Dibatalkan (jurnal dibalik)' };
type Row = { _id: string; number: string; date: string; status: string; totalMinor: number; contactName: string; invoiceNumber: string };
const today = () => new Date().toLocaleDateString('sv-SE');

export function ReturnsPage({ kind }: { kind: Kind }) {
  const m = META[kind]; const { can } = useCan();
  const rows = useQuery(api.returns.list, { type: kind }) as Row[] | undefined;
  const voidDoc = useMutation(api.returns.voidReturn);
  const [editor, setEditor] = useState<{ id: string | null } | null>(null);
  const [q, setQ] = useState(''); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const cC = can(m.resource, 'create'), cU = can(m.resource, 'update');
  const filtered = useMemo(() => (rows ?? []).filter(r => !q.trim() || `${r.number} ${r.contactName} ${r.invoiceNumber}`.toLowerCase().includes(q.trim().toLowerCase())), [rows, q]);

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
      <div className="ac-toolbar"><label className="table-search"><Search size={15} /><input value={q} onChange={e => setQ(e.target.value)} placeholder={`Cari nomor, ${m.who.toLowerCase()}, atau faktur…`} aria-label={`Cari ${m.noun}`} /></label></div>
      <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th>Nomor</th><th>Tanggal</th><th>{m.who}</th><th>Faktur Asal</th><th style={{ textAlign: 'right' }}>Total</th><th>Status</th><th style={{ width: 90 }}>Aksi</th></tr></thead>
        <tbody>
          {rows === undefined && <tr><td colSpan={7} className="ac-muted">Memuat…</td></tr>}
          {filtered.map(r => <tr key={r._id}>
            <td><code>{r.number}</code></td><td>{r.date}</td><td><b>{r.contactName}</b></td><td><code>{r.invoiceNumber}</code></td>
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
      {editor.id ? <ViewBody id={editor.id} who={m.who} onClose={() => setEditor(null)} />
        : <FormBody kind={kind} onClose={() => setEditor(null)} onSaved={n => { setEditor(null); setNotice(`${m.title} ${n} diposting.`); }} />}</Modal>}
  </>);
}

function ViewBody({ id, who, onClose }: { id: string; who: string; onClose: () => void }) {
  const d = useQuery(api.returns.get, { id: id as any }) as any;
  if (d === undefined) return <p className="ac-muted">Memuat…</p>;
  return <div className="ac-form">
    <div className="ac-doc-head"><code>{d.number}</code><span className={'ac-status st-' + d.status}>{STATUS[d.status] ?? d.status}</span></div>
    <div className="ac-form-grid">
      <div><small>{who}</small><div><b>{d.contactName}</b></div></div><div><small>Tanggal</small><div>{d.date}</div></div>
      <div><small>Faktur asal</small><div><code>{d.invoiceNumber}</code></div></div><div><small>Referensi</small><div>{d.reference || '-'}</div></div>
    </div>
    <table className="ac-lines"><thead><tr><th>Deskripsi</th><th style={{ textAlign: 'right' }}>Jumlah</th><th style={{ textAlign: 'right' }}>Neto</th><th style={{ textAlign: 'right' }}>Pajak</th></tr></thead>
      <tbody>{d.lines.map((l: any) => <tr key={l._id}><td>{l.description}</td><td style={{ textAlign: 'right' }}>{formatQuantityMilli(l.quantityMilli)}</td>
        <td style={{ textAlign: 'right' }}>{formatRupiah(l.lineTotalMinor)}</td><td style={{ textAlign: 'right' }}>{formatRupiah(l.taxMinor ?? 0)}</td></tr>)}</tbody></table>
    <div className="ac-totals">
      <div><span>Neto</span><b>{formatRupiah(d.subtotalMinor)}</b></div><div><span>Pajak</span><b>{formatRupiah(d.taxMinor)}</b></div>
      <div className="grand"><span>Total retur</span><b>{formatRupiah(d.totalMinor)}</b></div>
      <div><span>Mengurangi tagihan faktur</span><b>{formatRupiah(d.appliedMinor)}</b></div>
      {d.refundMinor > 0 && <div><span>Uang dikembalikan</span><b>{formatRupiah(d.refundMinor)}</b></div>}
    </div>
    {d.memo && <p className="ac-sub">Catatan: {d.memo}</p>}
    <div className="ac-actions"><button type="button" className="ac-btn" onClick={onClose}>Tutup</button></div>
  </div>;
}

function FormBody({ kind, onClose, onSaved }: { kind: Kind; onClose: () => void; onSaved: (n: string) => void }) {
  const m = META[kind];
  const opts = useQuery(api.returns.formOptions, { type: kind }) as { contacts: { id: string; code: string; name: string }[]; accounts: { id: string; code: string; name: string }[] } | undefined;
  const create = useMutation(api.returns.create);
  const [contactId, setContactId] = useState(''); const [invoiceId, setInvoiceId] = useState(''); const [accountId, setAccountId] = useState('');
  const [date, setDate] = useState(today()); const [memo, setMemo] = useState('');
  const [qty, setQty] = useState<Record<string, string>>({});
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const invoices = useQuery(api.returns.invoicesOf, contactId ? { type: kind, contactId: contactId as any } : 'skip') as any[] | undefined;
  const lines = useQuery(api.returns.returnableLines, invoiceId ? { type: kind, invoiceId: invoiceId as any } : 'skip') as any[] | undefined;
  const invoice = invoices?.find(i => i.id === invoiceId);

  const calc = useMemo(() => (lines ?? []).map(l => {
    const raw = qty[l.lineId] ?? '';
    const q = parseQuantityMilli(raw);
    if (raw.trim() === '' || q === 0) return { l, q: 0 as number | null, net: 0, tax: 0 };
    if (q === null) return { l, q: null, net: 0, tax: 0, err: 'Jumlah tidak valid (maksimal 3 desimal).' };
    try {
      const net = returnPortion({ quantityMilli: l.quantityMilli, valueMinor: l.netMinor }, { quantityMilli: l.returnedMilli, valueMinor: l.returnedNetMinor }, q);
      const tax = returnPortion({ quantityMilli: l.quantityMilli, valueMinor: l.taxMinor }, { quantityMilli: l.returnedMilli, valueMinor: l.returnedTaxMinor }, q);
      return { l, q, net, tax };
    } catch (e) { return { l, q, net: 0, tax: 0, err: (e as Error).message }; }
  }), [lines, qty]);
  const net = calc.reduce((s, c) => s + c.net, 0), tax = calc.reduce((s, c) => s + c.tax, 0), total = net + tax;
  const split = invoice && total > 0 ? splitReturn(total, invoice.outstandingMinor) : { appliedMinor: 0, refundMinor: 0 };
  if (!opts) return <p className="ac-muted">Memuat…</p>;
  const bankLike = opts.accounts.filter(a => a.code.startsWith('11'));
  const accounts = bankLike.length ? bankLike : opts.accounts;

  async function save() {
    setError('');
    if (!contactId) return setError(`Pilih ${m.who.toLowerCase()}.`);
    if (!invoiceId) return setError(`Pilih ${m.invoice.toLowerCase()}.`);
    const bad = calc.find(c => (c as any).err || c.q === null); if (bad) return setError((bad as any).err ?? 'Ada jumlah yang tidak valid.');
    const chosen = calc.filter(c => (c.q ?? 0) > 0);
    if (!chosen.length) return setError('Isi jumlah retur pada minimal satu baris.');
    if (split.refundMinor > 0 && !accountId) return setError(`Pilih akun kas/bank: ${formatRupiah(split.refundMinor)} dikembalikan dalam bentuk uang.`);
    setBusy(true);
    try {
      const r = await create({ type: kind, invoiceId: invoiceId as any, date, memo, accountId: (split.refundMinor > 0 ? accountId : undefined) as any,
        lines: chosen.map(c => ({ lineId: c.l.lineId as any, quantityMilli: c.q as number })) });
      onSaved(r.number);
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  return <div className="ac-form">
    <div className="ac-form-grid">
      <label>{m.who}<select value={contactId} onChange={e => { setContactId(e.target.value); setInvoiceId(''); setQty({}); }}>
        <option value="">Pilih {m.who.toLowerCase()}…</option>{opts.contacts.map(c => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</select></label>
      <label>{m.invoice}<select value={invoiceId} disabled={!contactId} onChange={e => { setInvoiceId(e.target.value); setQty({}); }}>
        <option value="">{contactId ? 'Pilih faktur…' : `Pilih ${m.who.toLowerCase()} dulu`}</option>
        {invoices?.map(i => <option key={i.id} value={i.id}>{i.number} · {i.date} · {formatRupiah(i.totalMinor)}</option>)}</select></label>
      <label>Tanggal retur<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      {invoice && <div><small>Sisa tagihan faktur</small><div><b>{formatRupiah(invoice.outstandingMinor)}</b></div></div>}
    </div>
    <table className="ac-lines"><thead><tr><th>Deskripsi</th><th style={{ textAlign: 'right' }}>Di faktur</th><th style={{ textAlign: 'right' }}>Sudah diretur</th><th style={{ textAlign: 'right' }}>Sisa</th><th style={{ width: 120 }}>Jumlah retur</th><th style={{ width: 60 }} /><th style={{ textAlign: 'right' }}>Nilai (+pajak)</th></tr></thead>
      <tbody>
        {!invoiceId && <tr><td colSpan={7} className="ac-muted">Pilih faktur untuk melihat baris yang dapat diretur.</td></tr>}
        {invoiceId && lines === undefined && <tr><td colSpan={7} className="ac-muted">Memuat…</td></tr>}
        {calc.map(c => <tr key={c.l.lineId}><td>{c.l.description}</td>
          <td style={{ textAlign: 'right' }}>{formatQuantityMilli(c.l.quantityMilli)}</td><td style={{ textAlign: 'right' }}>{formatQuantityMilli(c.l.returnedMilli)}</td>
          <td style={{ textAlign: 'right' }}>{formatQuantityMilli(c.l.remainingMilli)}</td>
          <td><input value={qty[c.l.lineId] ?? ''} inputMode="decimal" disabled={c.l.remainingMilli <= 0} aria-label={`Jumlah retur ${c.l.description}`} onChange={e => setQty(s => ({ ...s, [c.l.lineId]: e.target.value }))} /></td>
          <td><button type="button" className="ac-btn" disabled={c.l.remainingMilli <= 0} onClick={() => setQty(s => ({ ...s, [c.l.lineId]: formatQuantityMilli(c.l.remainingMilli).replaceAll('.', '') }))}>Semua</button></td>
          <td style={{ textAlign: 'right' }}>{(c as any).err ? <span className="ac-err-s" title={(c as any).err}>!</span> : formatRupiah(c.net + c.tax)}</td></tr>)}
      </tbody></table>
    <div className="ac-totals">
      <div><span>Neto</span><b>{formatRupiah(net)}</b></div><div><span>Pajak</span><b>{formatRupiah(tax)}</b></div>
      <div className="grand"><span>Total retur</span><b>{formatRupiah(total)}</b></div>
      <div><span>Mengurangi tagihan faktur</span><b>{formatRupiah(split.appliedMinor)}</b></div>
      {split.refundMinor > 0 && <div><span>Dikembalikan sebagai uang</span><b>{formatRupiah(split.refundMinor)}</b></div>}
    </div>
    {split.refundMinor > 0 && <label>{m.bankLabel}<select value={accountId} onChange={e => setAccountId(e.target.value)}>
      <option value="">Pilih akun…</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}</select></label>}
    <label>Catatan<textarea rows={2} value={memo} maxLength={500} onChange={e => setMemo(e.target.value)} /></label>
    {error && <div className="ac-error" role="alert">{error}</div>}
    <div className="ac-actions"><button type="button" className="ac-btn" onClick={onClose}>Batal</button>
      <button type="button" className="ac-btn primary" disabled={busy} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan & Posting'}</button></div>
  </div>;
}
