'use client';
import { useState } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { Search, ChevronLeft, ChevronRight } from 'lucide-react';

const PAGE_SIZE = 100;
const today = () => new Date().toLocaleDateString('sv-SE');
const monthStart = () => today().slice(0, 8) + '01';
const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
type Row = {
  id: string; actorName: string; action: string; actionLabel: string; entityType: string;
  entityId: string; beforeJson: string | null; afterJson: string | null; createdAt: number;
};

/** Log Aktivitas: semua perubahan material yang tercatat server, dengan penyaring. */
export function AuditPage() {
  const [from, setFrom] = useState(monthStart()); const [to, setTo] = useState(today());
  const [entityType, setEntityType] = useState(''); const [actorId, setActorId] = useState('');
  const [q, setQ] = useState(''); const [page, setPage] = useState(1);
  const res = useQuery(api.audit.list, valid(from) && valid(to) && from <= to
    ? { from, to, entityType: entityType || undefined, actorId: (actorId || undefined) as any, search: q || undefined }
    : 'skip') as { rows: Row[]; total: number; truncated: boolean; entityTypes: string[]; actors: { id: string; name: string }[] } | undefined;
  const pages = Math.max(1, Math.ceil((res?.rows.length ?? 0) / PAGE_SIZE));
  const cur = Math.min(page, pages);
  const shown = (res?.rows ?? []).slice((cur - 1) * PAGE_SIZE, cur * PAGE_SIZE);
  const stamp = (ms: number) => new Date(ms).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'medium' });

  return <>
    <div className="page-heading"><div><div className="eyebrow">PENGATURAN</div><h1>Log Aktivitas</h1>
      <p>Jejak audit setiap perubahan material: siapa, kapan, tindakan apa, dan data sebelum/sesudah. Jurnal yang sudah diposting tidak diubah — pembatalan tercatat sebagai tindakan baru.</p></div></div>
    <div className="panel table-panel">
      <div className="ac-toolbar" style={{ gap: 12, flexWrap: 'wrap' }}>
        <label>Dari <input type="date" value={from} onChange={e => { setFrom(e.target.value); setPage(1); }} /></label>
        <label>Sampai <input type="date" value={to} min={from} onChange={e => { setTo(e.target.value); setPage(1); }} /></label>
        <select className="ac-filter" value={entityType} onChange={e => { setEntityType(e.target.value); setPage(1); }} aria-label="Filter jenis data">
          <option value="">Semua jenis data</option>
          {res?.entityTypes.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
        <select className="ac-filter" value={actorId} onChange={e => { setActorId(e.target.value); setPage(1); }} aria-label="Filter pengguna">
          <option value="">Semua pengguna</option>
          {res?.actors.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <label className="table-search"><Search size={15} /><input value={q} onChange={e => { setQ(e.target.value); setPage(1); }} placeholder="Cari tindakan/data…" aria-label="Cari log" /></label>
      </div>
      {res?.truncated && <div className="ac-hint" style={{ padding: '0 12px' }}>Menampilkan 300 aktivitas terbaru dari {res.total}. Persempit rentang tanggal atau penyaring.</div>}
      <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th>Waktu</th><th>Pengguna</th><th>Tindakan</th><th>Jenis data</th><th>Rujukan</th><th>Perubahan</th></tr></thead>
        <tbody>
          {res === undefined && <tr><td colSpan={6} className="ac-muted">Memuat…</td></tr>}
          {shown.map(r => <tr key={r.id}>
            <td style={{ whiteSpace: 'nowrap' }}>{stamp(r.createdAt)}</td>
            <td>{r.actorName}</td>
            <td><span className="ac-status st-posted">{r.actionLabel}</span></td>
            <td>{r.entityType}</td>
            <td><code title={r.entityId}>{r.entityId.length > 12 ? r.entityId.slice(0, 12) + '…' : r.entityId}</code></td>
            <td className="ac-sub" style={{ maxWidth: 340, whiteSpace: 'normal' }}>
              {r.afterJson ? r.afterJson.slice(0, 160) : r.beforeJson ? `dihapus: ${r.beforeJson.slice(0, 140)}` : '-'}
            </td></tr>)}
          {res && res.rows.length === 0 && <tr><td colSpan={6} className="ac-muted">Tidak ada aktivitas pada rentang dan penyaring ini.</td></tr>}
        </tbody></table></div>
      <div className="ac-pager"><span>{res ? `${res.rows.length} aktivitas` : ''}</span>
        <span><button className="ac-btn" disabled={cur <= 1} onClick={() => setPage(cur - 1)} aria-label="Halaman sebelumnya"><ChevronLeft size={14} /></button>
          <span className="ac-page-no">Halaman {cur} / {pages}</span>
          <button className="ac-btn" disabled={cur >= pages} onClick={() => setPage(cur + 1)} aria-label="Halaman berikutnya"><ChevronRight size={14} /></button></span></div>
    </div>
  </>;
}
