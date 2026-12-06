'use client';
import { useMemo, useState } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { formatRupiah } from '@/lib/format';
import { BUCKETS, summarizeAging } from '@/convex/arApMath';
import { ExportButtons, useExportMeta } from '../export-buttons';
import { agingDoc } from '@/lib/export/builders';

const META = {
  ar: { eyebrow: 'LAPORAN', title: 'Umur Piutang', detailTitle: 'Rincian Piutang', who: 'Pelanggan', desc: 'Piutang usaha yang belum dilunasi, dikelompokkan menurut umur sejak jatuh tempo.' },
  ap: { eyebrow: 'LAPORAN', title: 'Umur Hutang', detailTitle: 'Rincian Hutang', who: 'Pemasok', desc: 'Hutang usaha yang belum dilunasi, dikelompokkan menurut umur sejak jatuh tempo.' },
} as const;
const today = () => new Date().toLocaleDateString('sv-SE');

export function AgingPage({ kind, detail }: { kind: 'ar' | 'ap'; detail: boolean }) {
  const m = META[kind];
  const [asOf, setAsOf] = useState(today());
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(asOf);
  const ar = useQuery(api.aging.receivables, kind === 'ar' && valid ? { asOf } : 'skip') as any[] | undefined;
  const ap = useQuery(api.aging.payables, kind === 'ap' && valid ? { asOf } : 'skip') as any[] | undefined;
  const rows = kind === 'ar' ? ar : ap;
  const sum = useMemo(() => rows ? summarizeAging(rows) : null, [rows]);
  const meta = useExportMeta();
  const R = { textAlign: 'right' as const };
  return <>
    <div className="page-heading"><div><div className="eyebrow">{m.eyebrow}</div><h1>{detail ? m.detailTitle : m.title}</h1><p>{m.desc}</p></div></div>
    <div className="panel table-panel">
      <div className="ac-toolbar"><label>Per tanggal <input type="date" value={asOf} onChange={e => setAsOf(e.target.value)} /></label>
        <ExportButtons doc={rows ? agingDoc(rows, meta, kind, detail, asOf) : null} fileBase={`${detail ? 'rincian' : 'umur'}-${kind === 'ar' ? 'piutang' : 'hutang'}_${asOf}`} /></div>
      <div className="ac-table-wrap">
        {!detail ? <table className="ac-table">
          <thead><tr><th>{m.who}</th>{BUCKETS.map(b => <th key={b.key} style={R}>{b.label}</th>)}<th style={R}>Total</th></tr></thead>
          <tbody>
            {rows === undefined && <tr><td colSpan={7} className="ac-muted">Memuat…</td></tr>}
            {sum?.contacts.map(c => <tr key={c.contactId}><td><b>{c.contactName}</b></td>{BUCKETS.map(b => <td key={b.key} style={R}>{c.buckets[b.key] ? formatRupiah(c.buckets[b.key]) : '-'}</td>)}<td style={R}><b>{formatRupiah(c.totalMinor)}</b></td></tr>)}
            {sum && sum.contacts.length === 0 && <tr><td colSpan={7} className="ac-muted">Tidak ada saldo terutang per tanggal ini.</td></tr>}
            {sum && sum.contacts.length > 0 && <tr><td><b>Total</b></td>{BUCKETS.map(b => <td key={b.key} style={R}><b>{formatRupiah(sum.totals[b.key])}</b></td>)}<td style={R}><b>{formatRupiah(sum.grandTotal)}</b></td></tr>}
          </tbody></table>
        : <table className="ac-table">
          <thead><tr><th>{m.who}</th><th>Faktur</th><th>Tanggal</th><th>Jatuh tempo</th><th style={R}>Total</th><th style={R}>Dibayar</th><th style={R}>Sisa</th><th>Umur</th></tr></thead>
          <tbody>
            {rows === undefined && <tr><td colSpan={8} className="ac-muted">Memuat…</td></tr>}
            {rows?.map(r => <tr key={r.invoiceId}><td><b>{r.contactName}</b></td><td><code>{r.number}</code></td><td>{r.date}</td><td>{r.dueDate}</td>
              <td style={R}>{formatRupiah(r.totalMinor)}</td><td style={R}>{formatRupiah(r.paidMinor)}</td><td style={R}><b>{formatRupiah(r.outstandingMinor)}</b></td>
              <td>{r.daysOverdue > 0 ? `${r.daysOverdue} hari lewat` : 'Belum jatuh tempo'}</td></tr>)}
            {rows && rows.length === 0 && <tr><td colSpan={8} className="ac-muted">Tidak ada saldo terutang per tanggal ini.</td></tr>}
            {sum && rows!.length > 0 && <tr><td colSpan={6} style={R}><b>Total</b></td><td style={R}><b>{formatRupiah(sum.grandTotal)}</b></td><td /></tr>}
          </tbody></table>}
      </div>
    </div></>;
}
