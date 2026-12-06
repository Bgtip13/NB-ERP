'use client';
import { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { useCan } from '../me-context';
import { Modal } from '../modal';
import { Plus, Lock, CalendarDays } from 'lucide-react';

const R = 'buku_besar.periode_akuntansi';
const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const today = () => new Date().toLocaleDateString('sv-SE');
type Row = { _id: string; name: string; startDate: string; endDate: string; status: string };

/** Periode Akuntansi: rentang tanggal yang tidak boleh bertumpang tindih; periode tertutup menolak jurnal baru. */
export function PeriodsPage() {
  const { can } = useCan();
  const rows = useQuery(api.periods.list, {}) as Row[] | undefined;
  const create = useMutation(api.periods.create), close = useMutation(api.periods.close);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(''); const [start, setStart] = useState(''); const [end, setEnd] = useState('');
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);

  const year = today().slice(0, 4);
  function openForm() {
    setError(''); setName(`Tahun ${year}`); setStart(`${year}-01-01`); setEnd(`${year}-12-31`); setOpen(true);
  }
  async function save() {
    setError('');
    if (!name.trim()) return setError('Nama periode wajib diisi.');
    if (!valid(start) || !valid(end) || start > end) return setError('Rentang tanggal tidak valid.');
    setBusy(true);
    try { await create({ name, startDate: start, endDate: end }); setOpen(false); setNotice(`Periode ${name} dibuat.`); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  async function doClose(r: Row) {
    setError(''); setNotice('');
    if (!confirm(`Tutup ${r.name} (${r.startDate} s.d. ${r.endDate})? Setelah ditutup, jurnal bertanggal di periode ini ditolak.`)) return;
    try { await close({ id: r._id as any }); setNotice(`${r.name} ditutup.`); }
    catch (e) { setError(errorMessage(e)); }
  }

  return <>
    <div className="page-heading"><div><div className="eyebrow">AKUNTANSI</div><h1>Periode Akuntansi</h1>
      <p>Rentang tanggal pembukuan. Periode tidak boleh bertumpang tindih. Periode <b>tertutup</b> menolak jurnal, dokumen, dan pembatalan bertanggal di dalamnya; buka periode baru untuk transaksi berikutnya.</p></div>
      <div className="heading-actions">{can(R, 'create') && <button className="primary-btn" onClick={openForm}><Plus size={16} /> Periode Baru</button>}</div></div>
    {error && <div className="ac-error" role="alert">{error}</div>}
    {notice && <div className="ac-ok">{notice}</div>}
    <div className="panel table-panel">
      <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th>Nama</th><th>Mulai</th><th>Selesai</th><th>Status</th><th style={{ width: 120 }}>Aksi</th></tr></thead>
        <tbody>
          {rows === undefined && <tr><td colSpan={5} className="ac-muted">Memuat…</td></tr>}
          {rows?.map(r => <tr key={r._id}>
            <td><b>{r.name}</b></td><td>{r.startDate}</td><td>{r.endDate}</td>
            <td><span className={'ac-status st-' + (r.status === 'closed' ? 'void' : 'posted')}>{r.status === 'closed' ? 'Ditutup' : 'Terbuka'}</span></td>
            <td>{r.status === 'open' && can(R, 'update') &&
              <button className="ac-btn" onClick={() => doClose(r)}><Lock size={14} /> Tutup</button>}</td></tr>)}
          {rows && rows.length === 0 && <tr><td colSpan={5} className="ac-muted">Belum ada periode. Buat periode tahun berjalan agar transaksi dapat diposting.</td></tr>}
        </tbody></table></div>
      <div className="ac-pager"><span>{rows ? `${rows.length} periode` : ''}</span></div>
    </div>
    {open && <Modal title="Periode Akuntansi Baru" onClose={() => setOpen(false)}>
      <div className="ac-form">
        <div className="ac-form-grid">
          <label className="full">Nama periode<input value={name} maxLength={80} onChange={e => setName(e.target.value)} placeholder="mis. Tahun 2026" /></label>
          <label>Tanggal mulai<input type="date" value={start} onChange={e => setStart(e.target.value)} /></label>
          <label>Tanggal selesai<input type="date" value={end} min={start} onChange={e => setEnd(e.target.value)} /></label>
        </div>
        <p className="ac-hint"><CalendarDays size={14} /> Periode yang bertumpang tindih dengan periode lain akan ditolak.</p>
        {error && <div className="ac-error" role="alert">{error}</div>}
        <div className="ac-actions"><button type="button" className="ac-btn" onClick={() => setOpen(false)}>Batal</button>
          <button type="button" className="ac-btn primary" disabled={busy} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan'}</button></div>
      </div>
    </Modal>}
  </>;
}
