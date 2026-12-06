'use client';
import { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { formatRupiah } from '@/lib/format';
import { useCan } from '../me-context';

const R = 'buku_besar.penutupan_buku';
const RT = { textAlign: 'right' as const };
const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Penutupan Buku: pindahkan saldo pendapatan/beban satu tahun buku ke Saldo Laba (3200). */
export function ClosingPage() {
  const { can, isAdmin } = useCan();
  const y = new Date().getFullYear() - 1;
  const [start, setStart] = useState(`${y}-01-01`); const [end, setEnd] = useState(`${y}-12-31`);
  const pv = useQuery(api.closing.preview, valid(start) && valid(end) ? { startDate: start, endDate: end } : 'skip') as any;
  const list = useQuery(api.closing.list, {}) as any[] | undefined;
  const close = useMutation(api.closing.close), cancel = useMutation(api.closing.cancel);
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);

  async function doClose() {
    setError(''); setNotice('');
    if (!confirm(`Tutup buku ${start} s.d. ${end}? Saldo pendapatan/beban dipindahkan ke Saldo Laba.`)) return;
    setBusy(true);
    try { const r = await close({ startDate: start, endDate: end }); setNotice(`Jurnal penutupan ${r.number} diposting.`); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  async function doCancel(r: any) {
    setError(''); setNotice('');
    const why = prompt(`Alasan membatalkan ${r.number}?`); if (!why) return;
    try { await cancel({ id: r.id, reason: why }); setNotice(`${r.number} dibatalkan dengan jurnal pembalik.`); } catch (e) { setError(errorMessage(e)); }
  }
  return <>
    <div className="page-heading"><div><div className="eyebrow">AKUNTANSI</div><h1>Penutupan Buku</h1>
      <p>Memindahkan saldo pendapatan dan beban satu tahun buku ke Saldo Laba (akun 3200) lewat satu jurnal penutupan. Laporan Laba Rugi tetap menampilkan angka tahun itu. Setelah menutup buku, kunci periodenya di Periode Akuntansi.</p></div></div>
    {error && <div className="ac-error" role="alert">{error}</div>}
    {notice && <div className="ac-ok">{notice}</div>}
    <div className="panel table-panel">
      <div className="ac-toolbar" style={{ gap: 12 }}>
        <label>Awal tahun buku <input type="date" value={start} onChange={e => setStart(e.target.value)} /></label>
        <label>Akhir tahun buku <input type="date" value={end} onChange={e => setEnd(e.target.value)} /></label></div>
      <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th>Akun</th><th>Jenis</th><th style={RT}>Saldo (debit − kredit)</th></tr></thead>
        <tbody>
          {!pv && <tr><td colSpan={3} className="ac-muted">Memuat…</td></tr>}
          {pv?.rows.map((r: any) => <tr key={r.code}><td><code>{r.code}</code> {r.name}</td><td>{r.type === 'income' ? 'Pendapatan' : 'Beban'}</td><td style={RT}>{formatRupiah(r.netMinor)}</td></tr>)}
          {pv && pv.rows.length === 0 && <tr><td colSpan={3} className="ac-muted">Tidak ada saldo pendapatan/beban untuk ditutup pada rentang ini.</td></tr>}
          {pv && pv.rows.length > 0 && <tr><td colSpan={2}><b>{pv.netIncomeMinor >= 0 ? 'Laba' : 'Rugi'} yang dipindahkan ke Saldo Laba</b></td><td style={RT}><b>{formatRupiah(pv.netIncomeMinor)}</b></td></tr>}
        </tbody></table></div>
      {pv && !pv.retainedEarningsReady && <div className="ac-error">Akun 3200 (Saldo Laba) belum ada atau tidak aktif. Buat/aktifkan dulu di Daftar Akun.</div>}
      {can(R, 'create') && <div className="ac-actions" style={{ padding: 12 }}>
        <button type="button" className="ac-btn primary" disabled={busy || !pv || pv.rows.length === 0 || !pv.retainedEarningsReady} onClick={doClose}>{busy ? 'Memproses…' : 'Tutup Buku'}</button></div>}
    </div>
    <div className="panel table-panel" style={{ marginTop: 16 }}>
      <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th>Nomor</th><th>Tanggal</th><th>Keterangan</th><th>Status</th><th style={{ width: 90 }}>Aksi</th></tr></thead>
        <tbody>
          {list === undefined && <tr><td colSpan={5} className="ac-muted">Memuat…</td></tr>}
          {list?.map(r => <tr key={r.id}><td><code>{r.number}</code></td><td>{r.date}</td><td>{r.memo}</td>
            <td><span className={'ac-status st-' + (r.isReversed ? 'void' : 'posted')}>{r.isReversed ? 'Dibatalkan' : 'Diposting'}</span></td>
            <td>{!r.isReversed && isAdmin && <button className="ac-btn" onClick={() => doCancel(r)}>Batalkan</button>}</td></tr>)}
          {list && list.length === 0 && <tr><td colSpan={5} className="ac-muted">Belum ada penutupan buku.</td></tr>}
        </tbody></table></div></div>
  </>;
}
