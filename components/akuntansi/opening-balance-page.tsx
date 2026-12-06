'use client';
import { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { formatRupiah, parseRupiah } from '@/lib/format';
import { useCan } from '../me-context';
import { Plus, Trash2, Info } from 'lucide-react';

const R = 'buku_besar.saldo_awal';
const RT = { textAlign: 'right' as const };
const today = () => new Date().toLocaleDateString('sv-SE');
type Acc = { id: string; code: string; name: string; type: string };
type Line = { accountId: string; debit: string; credit: string };
const blank = (): Line => ({ accountId: '', debit: '', credit: '' });

/** Saldo Awal: satu kali pencatatan neraca awal (debit = kredit). Koreksi setelahnya lewat Jurnal Umum. */
export function OpeningBalancePage() {
  const { can } = useCan();
  const detail = useQuery(api.openingBalances.detail, {}) as {
    isSet: boolean; entry: { number: string; date: string; memo: string } | null;
    lines: { code: string; name: string; debitMinor: number; creditMinor: number }[];
  } | undefined;
  if (detail === undefined) return <div className="panel" style={{ padding: 24 }}><p className="ac-muted">Memuat…</p></div>;
  return detail.isSet ? <Posted detail={detail} /> : <Editor can={can(R, 'create')} />;
}

function Posted({ detail }: { detail: { entry: { number: string; date: string; memo: string } | null; lines: { code: string; name: string; debitMinor: number; creditMinor: number }[] } }) {
  const e = detail.entry!;
  const debit = detail.lines.reduce((s, l) => s + l.debitMinor, 0);
  const credit = detail.lines.reduce((s, l) => s + l.creditMinor, 0);
  return <>
    <div className="page-heading"><div><div className="eyebrow">AKUNTANSI</div><h1>Saldo Awal</h1>
      <p>Saldo awal sudah dicatat sebagai satu jurnal pembukaan. Untuk koreksi, buat jurnal penyesuaian di Jurnal Umum (jurnal pembukaan tidak dapat ditimpa).</p></div></div>
    <div className="panel table-panel">
      <div className="ac-doc-head"><code>{e.number}</code><span>{e.date}</span></div>
      <p style={{ padding: '0 12px' }}>{e.memo}</p>
      <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th>Akun</th><th style={RT}>Debit</th><th style={RT}>Kredit</th></tr></thead>
        <tbody>
          {detail.lines.map((l, i) => <tr key={i}><td><code>{l.code}</code> {l.name}</td>
            <td style={RT}>{l.debitMinor ? formatRupiah(l.debitMinor) : '-'}</td>
            <td style={RT}>{l.creditMinor ? formatRupiah(l.creditMinor) : '-'}</td></tr>)}
          <tr><td><b>Total</b></td><td style={RT}><b>{formatRupiah(debit)}</b></td><td style={RT}><b>{formatRupiah(credit)}</b></td></tr>
        </tbody></table></div>
    </div>
  </>;
}

function Editor({ can }: { can: boolean }) {
  const accounts = useQuery(api.openingBalances.accountOptions, {}) as Acc[] | undefined;
  const set = useMutation(api.openingBalances.set);
  const [date, setDate] = useState(today()); const [number, setNumber] = useState(''); const [memo, setMemo] = useState('Saldo awal perusahaan');
  const [lines, setLines] = useState<Line[]>([blank(), blank(), blank()]);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);

  if (!accounts) return <div className="panel" style={{ padding: 24 }}><p className="ac-muted">Memuat daftar akun…</p></div>;
  const pd = lines.map(l => parseRupiah(l.debit)), pc = lines.map(l => parseRupiah(l.credit));
  const td = pd.reduce<number>((s, x) => s + (x ?? 0), 0), tc = pc.reduce<number>((s, x) => s + (x ?? 0), 0);
  const diff = td - tc;
  const setLine = (i: number, p: Partial<Line>) => setLines(ls => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));

  async function save() {
    setError('');
    if (!accounts) return;
    const used = lines.map((l, i) => ({ l, i, d: pd[i], c: pc[i] })).filter(x => x.l.accountId || x.d || x.c);
    if (used.length < 2) return setError('Isi minimal dua akun.');
    for (const x of used) {
      if (!x.l.accountId) return setError(`Baris ${x.i + 1}: pilih akun.`);
      if (x.d === null || x.c === null) return setError(`Baris ${x.i + 1}: angka tidak valid.`);
      if ((x.d > 0) === (x.c > 0)) return setError(`Baris ${x.i + 1}: isi salah satu, debit atau kredit.`);
    }
    if (diff !== 0) return setError('Total debit dan kredit harus sama.');
    if (!accounts.some(a => used.some(x => x.l.accountId === a.id))) return setError('Akun tidak valid.');
    setBusy(true);
    try {
      await set({
        date, number: number.trim() || undefined, memo,
        lines: used.map(x => ({ accountId: x.l.accountId as any, debitMinor: x.d!, creditMinor: x.c! })),
      });
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  return <>
    <div className="page-heading"><div><div className="eyebrow">AKUNTANSI</div><h1>Saldo Awal</h1>
      <p>Neraca awal perusahaan sebagai satu jurnal pembukaan: total debit harus sama dengan kredit. Cukup sekali; koreksi berikutnya lewat Jurnal Umum.</p></div></div>
    {!can && <div className="ac-error">Anda tidak memiliki izin mencatat saldo awal.</div>}
    <div className="panel table-panel">
      <div className="ac-form" style={{ padding: 12 }}>
        <div className="ac-form-grid">
          <label>Tanggal<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
          <label>Nomor<input value={number} maxLength={40} onChange={e => setNumber(e.target.value)} placeholder="Kosong = otomatis (SA-0001)" /></label>
          <label className="full">Keterangan<input value={memo} maxLength={500} onChange={e => setMemo(e.target.value)} /></label>
        </div>
        <table className="ac-lines">
          <thead><tr><th>Akun</th><th style={{ width: 150 }}>Debit</th><th style={{ width: 150 }}>Kredit</th><th style={{ width: 40 }} /></tr></thead>
          <tbody>
            {lines.map((l, i) => <tr key={i}>
              <td><select aria-label={`Akun baris ${i + 1}`} value={l.accountId} onChange={e => setLine(i, { accountId: e.target.value })}>
                <option value="">Pilih akun…</option>
                {accounts.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}</select></td>
              <td><input aria-label={`Debit baris ${i + 1}`} inputMode="numeric" value={l.debit} onChange={e => setLine(i, { debit: e.target.value })} /></td>
              <td><input aria-label={`Kredit baris ${i + 1}`} inputMode="numeric" value={l.credit} onChange={e => setLine(i, { credit: e.target.value })} /></td>
              <td>{lines.length > 2 && <button type="button" className="ac-btn" aria-label={`Hapus baris ${i + 1}`}
                onClick={() => setLines(ls => ls.filter((_, j) => j !== i))}><Trash2 size={14} /></button>}</td></tr>)}
            <tr><td colSpan={4}><button type="button" className="ac-btn" disabled={lines.length >= 60}
              onClick={() => setLines(ls => [...ls, blank()])}><Plus size={14} /> Tambah baris</button></td></tr>
            <tr><td><b>Total</b></td><td style={RT}><b>{formatRupiah(td)}</b></td><td style={RT}><b>{formatRupiah(tc)}</b></td><td /></tr>
          </tbody></table>
        <div style={{ color: diff === 0 ? '#23771a' : '#a8281b', fontWeight: 700, margin: '8px 0' }}>
          {diff === 0 ? 'Seimbang.' : `Selisih ${formatRupiah(Math.abs(diff))} (${diff > 0 ? 'debit lebih besar' : 'kredit lebih besar'}).`}</div>
        <p className="ac-hint"><Info size={14} /> Setelah disimpan, Saldo Awal terkunci. Gunakan Jurnal Umum untuk jurnal penyesuaian.</p>
        {error && <div className="ac-error" role="alert">{error}</div>}
        <div className="ac-actions"><button type="button" className="ac-btn primary" disabled={busy || !can || diff !== 0}
          onClick={save}>{busy ? 'Menyimpan…' : 'Simpan Saldo Awal'}</button></div>
      </div>
    </div>
  </>;
}
