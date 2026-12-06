'use client';
import { useMemo, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { formatRupiah, parseRupiah } from '@/lib/format';
import { useCan } from '../me-context';
import { Modal } from '../modal';
import { Plus, Eye, Ban, Search, Trash2 } from 'lucide-react';

type Kind = 'cash_in' | 'cash_out' | 'bank_transfer';
const META: Record<Kind, { resource: string; title: string; noun: string; newLabel: string; desc: string; bankLabel: string; lineLabel: string }> = {
  cash_in: { resource: 'kas_bank.penerimaan', title: 'Penerimaan', noun: 'penerimaan', newLabel: 'Penerimaan Baru', bankLabel: 'Diterima di (kas/bank)', lineLabel: 'Sumber penerimaan',
    desc: 'Uang masuk tanpa faktur (bunga bank, pendapatan lain, setoran modal, dll). Jurnal: Kas/Bank (debit) dan akun sumber (kredit). Pelunasan faktur lewat Penerimaan Penjualan.' },
  cash_out: { resource: 'kas_bank.pembayaran', title: 'Pembayaran', noun: 'pembayaran', newLabel: 'Pembayaran Baru', bankLabel: 'Dibayar dari (kas/bank)', lineLabel: 'Dibebankan ke akun',
    desc: 'Uang keluar tanpa faktur (beban, biaya bank, prive, dll). Jurnal: akun beban (debit) dan Kas/Bank (kredit). Pelunasan faktur lewat Pembayaran Pembelian.' },
  bank_transfer: { resource: 'kas_bank.transfer_bank', title: 'Transfer Bank', noun: 'transfer', newLabel: 'Transfer Baru', bankLabel: 'Dari akun', lineLabel: '',
    desc: 'Perpindahan dana antar akun kas/bank milik perusahaan. Jurnal: akun tujuan (debit) dan akun asal (kredit).' },
};
const STATUS: Record<string, string> = { posted: 'Diposting', void: 'Dibatalkan (jurnal dibalik)' };
type Row = { _id: string; number: string; date: string; status: string; totalMinor: number; accountName: string; toAccountName: string; reference?: string; memo?: string };
type Opt = { id: string; name: string; code: string };
const today = () => new Date().toLocaleDateString('sv-SE');

export function CashDocPage({ kind }: { kind: Kind }) {
  const m = META[kind]; const { can } = useCan();
  const rows = useQuery(api.cash.list, { type: kind }) as Row[] | undefined;
  const voidDoc = useMutation(api.cash.voidDoc);
  const [editor, setEditor] = useState<{ id: string | null } | null>(null);
  const [q, setQ] = useState(''); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const cC = can(m.resource, 'create'), cU = can(m.resource, 'update');
  const isT = kind === 'bank_transfer';
  const filtered = useMemo(() => (rows ?? []).filter(r => !q.trim() || `${r.number} ${r.accountName} ${r.toAccountName} ${r.reference ?? ''} ${r.memo ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())), [rows, q]);

  async function doVoid(r: Row) {
    setError(''); setNotice('');
    try {
      const why = prompt(`Alasan membatalkan ${r.number}?`); if (!why) return;
      await voidDoc({ id: r._id as any, reason: why }); setNotice(`${r.number} dibatalkan dengan jurnal pembalik.`);
    } catch (e) { setError(errorMessage(e)); }
  }
  const cols = isT ? 7 : 6;
  return (<>
    <div className="page-heading"><div><div className="eyebrow">KAS &amp; BANK</div><h1>{m.title}</h1><p>{m.desc}</p></div>
      <div className="heading-actions">{cC && <button className="primary-btn" onClick={() => setEditor({ id: null })}><Plus size={16} /> {m.newLabel}</button>}</div></div>
    {error && <div className="ac-error" role="alert">{error}</div>}
    {notice && <div className="ac-ok">{notice}</div>}
    <div className="panel table-panel">
      <div className="ac-toolbar"><label className="table-search"><Search size={15} /><input value={q} onChange={e => setQ(e.target.value)} placeholder={`Cari ${m.noun}…`} aria-label={`Cari ${m.noun}`} /></label></div>
      <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th>Nomor</th><th>Tanggal</th><th>{isT ? 'Dari' : 'Kas/Bank'}</th>{isT && <th>Ke</th>}<th style={{ textAlign: 'right' }}>Jumlah</th><th>Status</th><th style={{ width: 90 }}>Aksi</th></tr></thead>
        <tbody>
          {rows === undefined && <tr><td colSpan={cols} className="ac-muted">Memuat…</td></tr>}
          {filtered.map(r => <tr key={r._id}>
            <td><code>{r.number}</code>{r.reference && <div className="ac-sub">Ref: {r.reference}</div>}</td><td>{r.date}</td><td>{r.accountName}</td>{isT && <td>{r.toAccountName}</td>}
            <td style={{ textAlign: 'right' }}>{formatRupiah(r.totalMinor)}</td><td><span className={'ac-status st-' + r.status}>{STATUS[r.status] ?? r.status}</span></td>
            <td className="ac-row-actions">
              <button title="Lihat" aria-label={`Lihat ${r.number}`} onClick={() => setEditor({ id: r._id })}><Eye size={15} /></button>
              {r.status === 'posted' && cU && <button title="Batalkan (jurnal pembalik)" aria-label={`Batalkan ${r.number}`} onClick={() => doVoid(r)}><Ban size={15} /></button>}
            </td></tr>)}
          {rows && filtered.length === 0 && <tr><td colSpan={cols} className="ac-muted">{rows.length === 0 ? `Belum ada ${m.noun}.` : `Tidak ada ${m.noun} yang cocok.`}</td></tr>}
        </tbody></table></div>
      <div className="ac-pager"><span>{filtered.length} dokumen{rows && rows.length >= 500 ? ' (500 terbaru)' : ''}</span></div>
    </div>
    {editor && <Modal wide title={editor.id ? m.title : m.newLabel} onClose={() => setEditor(null)}>
      {editor.id ? <ViewBody kind={kind} id={editor.id} onClose={() => setEditor(null)} />
        : <FormBody kind={kind} onClose={() => setEditor(null)} onSaved={n => { setEditor(null); setNotice(`${m.title} ${n} diposting.`); }} />}</Modal>}
  </>);
}

function ViewBody({ kind, id, onClose }: { kind: Kind; id: string; onClose: () => void }) {
  const d = useQuery(api.cash.get, { id: id as any }) as any;
  if (d === undefined) return <p className="ac-muted">Memuat…</p>;
  const isT = kind === 'bank_transfer';
  return <div className="ac-form">
    <div className="ac-doc-head"><code>{d.number}</code><span className={'ac-status st-' + d.status}>{STATUS[d.status] ?? d.status}</span></div>
    <div className="ac-form-grid">
      <div><small>{META[kind].bankLabel}</small><div><b>{d.accountName}</b></div></div><div><small>Tanggal</small><div>{d.date}</div></div>
      {isT && <div><small>Ke akun</small><div><b>{d.toAccountName}</b></div></div>}<div><small>Referensi</small><div>{d.reference || '-'}</div></div>
    </div>
    {!isT && <table className="ac-lines"><thead><tr><th>Akun</th><th>Keterangan</th><th style={{ textAlign: 'right' }}>Jumlah</th></tr></thead>
      <tbody>{d.lines.map((l: any, i: number) => <tr key={i}><td>{l.accountName}</td><td>{l.description || '-'}</td><td style={{ textAlign: 'right' }}>{formatRupiah(l.amountMinor)}</td></tr>)}</tbody></table>}
    <div className="ac-totals"><div className="grand"><span>Total</span><b>{formatRupiah(d.totalMinor)}</b></div></div>
    {d.memo && <p className="ac-sub">Catatan: {d.memo}</p>}
    <div className="ac-actions"><button type="button" className="ac-btn" onClick={onClose}>Tutup</button></div>
  </div>;
}

type LineState = { accountId: string; description: string; amount: string };
const blank = (): LineState => ({ accountId: '', description: '', amount: '' });

function FormBody({ kind, onClose, onSaved }: { kind: Kind; onClose: () => void; onSaved: (n: string) => void }) {
  const m = META[kind]; const isT = kind === 'bank_transfer';
  const banks = useQuery(api.bankAccounts.options, {}) as Opt[] | undefined;
  const counters = useQuery(api.cash.counterAccounts, isT ? 'skip' : { type: kind as 'cash_in' | 'cash_out' }) as (Opt & { type: string })[] | undefined;
  const create = useMutation(api.cash.create);
  const [accountId, setAccountId] = useState(''); const [toAccountId, setToAccountId] = useState('');
  const [date, setDate] = useState(today()); const [reference, setReference] = useState(''); const [memo, setMemo] = useState('');
  const [amount, setAmount] = useState(''); const [lines, setLines] = useState<LineState[]>([blank()]);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  if (!banks || (!isT && !counters)) return <p className="ac-muted">Memuat…</p>;
  if (banks.length === 0) return <div className="ac-form"><div className="ac-error">Belum ada Akun Kas &amp; Bank aktif. Buat dulu di menu Akun Kas &amp; Bank.</div>
    <div className="ac-actions"><button type="button" className="ac-btn" onClick={onClose}>Tutup</button></div></div>;

  const parsed = lines.map(l => parseRupiah(l.amount));
  const total = isT ? (parseRupiah(amount) ?? 0) : parsed.reduce<number>((s, p) => s + (p ?? 0), 0);
  const setLine = (i: number, patch: Partial<LineState>) => setLines(ls => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function save() {
    setError('');
    if (!accountId) return setError(`Pilih akun (${m.bankLabel.toLowerCase()}).`);
    setBusy(true);
    try {
      if (isT) {
        const amt = parseRupiah(amount);
        if (!toAccountId) throw new Error('Pilih akun tujuan.');
        if (amt === null || amt <= 0) throw new Error('Jumlah transfer tidak valid.');
        const r = await create({ type: kind, date, accountId: accountId as any, toAccountId: toAccountId as any, amountMinor: amt, memo, reference }); onSaved(r.number);
      } else {
        if (lines.some((l, i) => !l.accountId || parsed[i] === null || parsed[i]! <= 0)) throw new Error('Setiap baris wajib memilih akun dan mengisi jumlah lebih dari 0.');
        const r = await create({ type: kind, date, accountId: accountId as any, memo, reference,
          lines: lines.map((l, i) => ({ accountId: l.accountId as any, description: l.description, amountMinor: parsed[i]! })) }); onSaved(r.number);
      }
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  return <div className="ac-form">
    <div className="ac-form-grid">
      <label>{m.bankLabel}<select value={accountId} onChange={e => setAccountId(e.target.value)}>
        <option value="">Pilih akun…</option>{banks.map(b => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</select></label>
      <label>Tanggal<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      {isT && <label>Ke akun<select value={toAccountId} onChange={e => setToAccountId(e.target.value)}>
        <option value="">Pilih akun tujuan…</option>{banks.filter(b => b.id !== accountId).map(b => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</select></label>}
      {isT && <label>Jumlah<input value={amount} inputMode="numeric" onChange={e => setAmount(e.target.value)} placeholder="mis. 5.000.000" /></label>}
      <label className="full">Referensi<input value={reference} maxLength={80} onChange={e => setReference(e.target.value)} placeholder="No. bukti / slip" /></label>
    </div>
    {!isT && <table className="ac-lines"><thead><tr><th>{m.lineLabel}</th><th>Keterangan</th><th style={{ width: 150 }}>Jumlah</th><th style={{ width: 40 }} /></tr></thead>
      <tbody>
        {lines.map((l, i) => <tr key={i}>
          <td><select aria-label={`Akun baris ${i + 1}`} value={l.accountId} onChange={e => setLine(i, { accountId: e.target.value })}>
            <option value="">Pilih akun…</option>{counters!.map(c => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</select></td>
          <td><input aria-label={`Keterangan baris ${i + 1}`} value={l.description} maxLength={200} onChange={e => setLine(i, { description: e.target.value })} /></td>
          <td><input aria-label={`Jumlah baris ${i + 1}`} value={l.amount} inputMode="numeric" onChange={e => setLine(i, { amount: e.target.value })} /></td>
          <td>{lines.length > 1 && <button type="button" className="ac-btn" aria-label={`Hapus baris ${i + 1}`} onClick={() => setLines(ls => ls.filter((_, j) => j !== i))}><Trash2 size={14} /></button>}</td>
        </tr>)}
        <tr><td colSpan={4}><button type="button" className="ac-btn" disabled={lines.length >= 200} onClick={() => setLines(ls => [...ls, blank()])}><Plus size={14} /> Tambah baris</button></td></tr>
      </tbody></table>}
    <div className="ac-totals"><div className="grand"><span>Total</span><b>{formatRupiah(total)}</b></div></div>
    <label>Catatan<textarea rows={2} value={memo} maxLength={500} onChange={e => setMemo(e.target.value)} /></label>
    {error && <div className="ac-error" role="alert">{error}</div>}
    <div className="ac-actions"><button type="button" className="ac-btn" onClick={onClose}>Batal</button>
      <button type="button" className="ac-btn primary" disabled={busy} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan & Posting'}</button></div>
  </div>;
}
