'use client';
import { useMemo, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { formatRupiah, parseRupiah } from '@/lib/format';
import { useCan } from '../me-context';
import { Modal } from '../modal';
import { Plus, Eye, Undo2, Search, Trash2 } from 'lucide-react';

const R = 'buku_besar.jurnal_umum';
const RT = { textAlign: 'right' as const };
const today = () => new Date().toLocaleDateString('sv-SE');
const monthStart = () => today().slice(0, 8) + '01';
const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
type Row = { id: string; number: string; date: string; memo: string; isReversal: boolean; isReversed: boolean; totalMinor: number };

/** Jurnal Umum (manual): daftar per rentang tanggal, jurnal baru yang harus seimbang, dan pembalikan. Jurnal otomatis dari dokumen tampil di Laporan Jurnal Umum. */
export function JournalsPage() {
  const { can } = useCan();
  const [start, setStart] = useState(monthStart()); const [end, setEnd] = useState(today());
  const rows = useQuery(api.journals.search, valid(start) && valid(end) && start <= end ? { startDate: start, endDate: end } : 'skip') as Row[] | undefined;
  const [editor, setEditor] = useState<{ id: string | null } | null>(null);
  const [q, setQ] = useState(''); const [notice, setNotice] = useState('');
  const filtered = useMemo(() => (rows ?? []).filter(r => !q.trim() || `${r.number} ${r.memo}`.toLowerCase().includes(q.trim().toLowerCase())), [rows, q]);
  return <>
    <div className="page-heading"><div><div className="eyebrow">AKUNTANSI</div><h1>Jurnal Umum</h1>
      <p>Jurnal manual (penyesuaian, koreksi, saldo lain). Jurnal dari faktur, kas, dan dokumen lain dibuat otomatis dan dapat dilihat di Laporan Jurnal Umum. Jurnal yang sudah diposting tidak dapat diubah; koreksi dengan membalik.</p></div>
      <div className="heading-actions">{can(R, 'create') && <button className="primary-btn" onClick={() => setEditor({ id: null })}><Plus size={16} /> Jurnal Baru</button>}</div></div>
    {notice && <div className="ac-ok">{notice}</div>}
    <div className="panel table-panel">
      <div className="ac-toolbar" style={{ gap: 12, flexWrap: 'wrap' }}>
        <label>Dari <input type="date" value={start} onChange={e => setStart(e.target.value)} /></label>
        <label>Sampai <input type="date" value={end} onChange={e => setEnd(e.target.value)} /></label>
        <label className="table-search"><Search size={15} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari nomor/keterangan…" aria-label="Cari jurnal" /></label></div>
      <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th>Nomor</th><th>Tanggal</th><th>Keterangan</th><th style={RT}>Total</th><th>Status</th><th style={{ width: 90 }}>Aksi</th></tr></thead>
        <tbody>
          {rows === undefined && <tr><td colSpan={6} className="ac-muted">Memuat…</td></tr>}
          {filtered.map(r => <tr key={r.id}><td><code>{r.number}</code></td><td>{r.date}</td><td>{r.memo}</td><td style={RT}>{formatRupiah(r.totalMinor)}</td>
            <td><span className={'ac-status st-' + (r.isReversed ? 'void' : 'posted')}>{r.isReversal ? 'Jurnal pembalik' : r.isReversed ? 'Sudah dibalik' : 'Diposting'}</span></td>
            <td className="ac-row-actions"><button title="Lihat" aria-label={`Lihat ${r.number}`} onClick={() => setEditor({ id: r.id })}><Eye size={15} /></button></td></tr>)}
          {rows && filtered.length === 0 && <tr><td colSpan={6} className="ac-muted">{rows.length === 0 ? 'Belum ada jurnal manual pada rentang ini.' : 'Tidak ada jurnal yang cocok.'}</td></tr>}
        </tbody></table></div>
      <div className="ac-pager"><span>{filtered.length} jurnal{rows && rows.length >= 500 ? ' (500 terbaru)' : ''}</span></div>
    </div>
    {editor && <Modal wide title={editor.id ? 'Jurnal' : 'Jurnal Baru'} onClose={() => setEditor(null)}>
      {editor.id ? <ViewBody id={editor.id} onClose={() => setEditor(null)} onDone={m => { setEditor(null); setNotice(m); }} />
        : <FormBody onClose={() => setEditor(null)} onSaved={n => { setEditor(null); setNotice(n ? `Jurnal ${n} diposting.` : 'Jurnal diposting dengan nomor otomatis.'); }} />}</Modal>}
  </>;
}

function ViewBody({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: (m: string) => void }) {
  const { can } = useCan();
  const d = useQuery(api.journals.get, { id: id as any }) as any;
  const reverse = useMutation(api.journals.reverse);
  const [reason, setReason] = useState(''); const [date, setDate] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  if (d === undefined) return <p className="ac-muted">Memuat…</p>;
  const dt = d.lines.reduce((s: number, l: any) => s + l.debitMinor, 0), ct = d.lines.reduce((s: number, l: any) => s + l.creditMinor, 0);
  async function doReverse() {
    setError(''); setBusy(true);
    try { const r = await reverse({ id: id as any, reason, date: date || undefined }); onDone(`Jurnal pembalik ${r.number} diposting.`); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  return <div className="ac-form">
    <div className="ac-doc-head"><code>{d.number}</code><span>{d.date}</span></div>
    <p>{d.memo}</p>
    <table className="ac-lines"><thead><tr><th>Akun</th><th>Keterangan</th><th style={RT}>Debit</th><th style={RT}>Kredit</th></tr></thead>
      <tbody>{d.lines.map((l: any, i: number) => <tr key={i}><td>{l.account}</td><td>{l.memo || '-'}</td><td style={RT}>{l.debitMinor ? formatRupiah(l.debitMinor) : '-'}</td><td style={RT}>{l.creditMinor ? formatRupiah(l.creditMinor) : '-'}</td></tr>)}
        <tr><td colSpan={2}><b>Total</b></td><td style={RT}><b>{formatRupiah(dt)}</b></td><td style={RT}><b>{formatRupiah(ct)}</b></td></tr></tbody></table>
    {!d.isReversal && !d.isReversed && can(R, 'update') && <div className="ac-form-grid" style={{ marginTop: 12 }}>
      <label className="full">Alasan pembalikan<input value={reason} maxLength={300} onChange={e => setReason(e.target.value)} placeholder="Wajib diisi" /></label>
      <label>Tanggal pembalikan (opsional)<input type="date" value={date} min={d.date} onChange={e => setDate(e.target.value)} /></label></div>}
    {d.isReversed && <div className="ac-ok">Jurnal ini sudah dibalik (RV-{d.number}).</div>}
    {error && <div className="ac-error" role="alert">{error}</div>}
    <div className="ac-actions"><button type="button" className="ac-btn" onClick={onClose}>Tutup</button>
      {!d.isReversal && !d.isReversed && can(R, 'update') && <button type="button" className="ac-btn primary" disabled={busy || !reason.trim()} onClick={doReverse}><Undo2 size={14} /> {busy ? 'Memproses…' : 'Balik Jurnal'}</button>}</div>
  </div>;
}

type L = { accountId: string; memo: string; debit: string; credit: string };
const blank = (): L => ({ accountId: '', memo: '', debit: '', credit: '' });

function FormBody({ onClose, onSaved }: { onClose: () => void; onSaved: (n: string) => void }) {
  const accounts = useQuery(api.journals.accountOptions, {}) as { id: string; code: string; name: string }[] | undefined;
  const post = useMutation(api.journals.createAndPost);
  const [date, setDate] = useState(today()); const [number, setNumber] = useState(''); const [memo, setMemo] = useState('');
  const [lines, setLines] = useState<L[]>([blank(), blank()]);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  if (!accounts) return <p className="ac-muted">Memuat…</p>;
  const pd = lines.map(l => parseRupiah(l.debit)), pc = lines.map(l => parseRupiah(l.credit));
  const td = pd.reduce<number>((s, x) => s + (x ?? 0), 0), tc = pc.reduce<number>((s, x) => s + (x ?? 0), 0);
  const diff = td - tc;
  const set = (i: number, p: Partial<L>) => setLines(ls => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));
  async function save() {
    setError('');
    if (!memo.trim()) return setError('Keterangan jurnal wajib diisi.');
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].accountId) return setError(`Baris ${i + 1}: pilih akun.`);
      if (pd[i] === null || pc[i] === null) return setError(`Baris ${i + 1}: angka tidak valid.`);
      if ((pd[i]! > 0) === (pc[i]! > 0)) return setError(`Baris ${i + 1}: isi salah satu, debit atau kredit.`);
    }
    if (diff !== 0) return setError('Jurnal belum seimbang.');
    setBusy(true);
    try {
      const id = await post({ number: number.trim() || undefined, date, memo, lines: lines.map((l, i) => ({ accountId: l.accountId as any, memo: l.memo || undefined, debitMinor: pd[i]!, creditMinor: pc[i]! })) });
      void id; onSaved(number.trim());
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  return <div className="ac-form">
    <div className="ac-form-grid">
      <label>Tanggal<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      <label>Nomor<input value={number} maxLength={40} onChange={e => setNumber(e.target.value)} placeholder="Kosong = otomatis (JU-0001)" /></label>
      <label className="full">Keterangan<input value={memo} maxLength={500} onChange={e => setMemo(e.target.value)} /></label></div>
    <table className="ac-lines"><thead><tr><th>Akun</th><th>Keterangan baris</th><th style={{ width: 140 }}>Debit</th><th style={{ width: 140 }}>Kredit</th><th style={{ width: 40 }} /></tr></thead>
      <tbody>
        {lines.map((l, i) => <tr key={i}>
          <td><select aria-label={`Akun baris ${i + 1}`} value={l.accountId} onChange={e => set(i, { accountId: e.target.value })}><option value="">Pilih akun…</option>
            {accounts.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}</select></td>
          <td><input aria-label={`Keterangan baris ${i + 1}`} value={l.memo} maxLength={200} onChange={e => set(i, { memo: e.target.value })} /></td>
          <td><input aria-label={`Debit baris ${i + 1}`} value={l.debit} inputMode="numeric" onChange={e => set(i, { debit: e.target.value })} /></td>
          <td><input aria-label={`Kredit baris ${i + 1}`} value={l.credit} inputMode="numeric" onChange={e => set(i, { credit: e.target.value })} /></td>
          <td>{lines.length > 2 && <button type="button" className="ac-btn" aria-label={`Hapus baris ${i + 1}`} onClick={() => setLines(ls => ls.filter((_, j) => j !== i))}><Trash2 size={14} /></button>}</td></tr>)}
        <tr><td colSpan={5}><button type="button" className="ac-btn" disabled={lines.length >= 100} onClick={() => setLines(ls => [...ls, blank()])}><Plus size={14} /> Tambah baris</button></td></tr>
        <tr><td colSpan={2}><b>Total</b></td><td style={RT}><b>{formatRupiah(td)}</b></td><td style={RT}><b>{formatRupiah(tc)}</b></td><td /></tr>
      </tbody></table>
    <div style={{ color: diff === 0 ? '#23771a' : '#a8281b', fontWeight: 700, margin: '8px 0' }}>{diff === 0 ? 'Seimbang.' : `Selisih ${formatRupiah(Math.abs(diff))} (${diff > 0 ? 'debit lebih besar' : 'kredit lebih besar'}).`}</div>
    {error && <div className="ac-error" role="alert">{error}</div>}
    <div className="ac-actions"><button type="button" className="ac-btn" onClick={onClose}>Batal</button>
      <button type="button" className="ac-btn primary" disabled={busy || diff !== 0} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan & Posting'}</button></div>
  </div>;
}
