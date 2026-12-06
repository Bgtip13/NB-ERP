'use client';
// Pengingat Piutang (v1.9): faktur lewat jatuh tempo + pesan penagihan siap salin.
import { useState } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { formatRupiah } from '@/lib/format';
import { ExportButtons, useExportMeta } from '../export-buttons';
import { receivablesReminderDoc } from '@/lib/export/builders';
import { reminderMessage } from '@/convex/reminderText';
import { useCan } from '../me-context';

const today = () => new Date().toLocaleDateString('sv-SE');
const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const RT = { textAlign: 'right' as const };

export function ReceivablesReminderPage() {
  const { me } = useCan();
  const [asOf, setAsOf] = useState(today());
  const [minDays, setMinDays] = useState(1);
  const [copied, setCopied] = useState('');
  const rows = useQuery(api.aging.reminders, valid(asOf) ? { asOf, minDaysOverdue: minDays } : 'skip') as any[] | undefined;
  const meta = useExportMeta();
  const total = (rows ?? []).reduce((s, r) => s + r.outstandingMinor, 0);

  async function copy(r: any) {
    const text = reminderMessage({
      company: me?.companyName ?? '', contactName: r.contactName, invoiceNumber: r.number,
      dueDate: r.dueDate, daysOverdue: r.daysOverdue, outstandingMinor: r.outstandingMinor,
    });
    try { await navigator.clipboard.writeText(text); setCopied(r.invoiceId); setTimeout(() => setCopied(''), 2000); }
    catch { window.prompt('Salin pesan pengingat:', text); }
  }

  return <>
    <div className="page-heading"><div><div className="eyebrow">PENJUALAN</div><h1>Pengingat Piutang</h1>
      <p>Faktur penjualan yang belum lunas dan sudah lewat jatuh tempo. Salin pesan penagihan untuk dikirim ke pelanggan.</p></div></div>
    <div className="panel table-panel">
      <div className="ac-toolbar" style={{ gap: 12 }}>
        <label>Per tanggal <input type="date" value={asOf} onChange={e => setAsOf(e.target.value)} /></label>
        <label>Lewat minimal <select className="ac-filter" value={minDays} onChange={e => setMinDays(Number(e.target.value))} aria-label="Batas hari lewat">
          <option value={1}>1 hari</option><option value={7}>7 hari</option><option value={14}>14 hari</option>
          <option value={30}>30 hari</option><option value={60}>60 hari</option><option value={0}>Termasuk belum jatuh tempo</option>
        </select></label>
        <ExportButtons doc={rows ? receivablesReminderDoc(rows, meta, asOf, minDays) : null} fileBase={`pengingat-piutang_${asOf}`} />
      </div>
      <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th>Pelanggan</th><th>Faktur</th><th>Jatuh tempo</th><th style={RT}>Lewat</th><th style={RT}>Sisa</th><th>Kontak</th><th /></tr></thead>
        <tbody>
          {rows === undefined && <tr><td colSpan={7} className="ac-muted">Memuat…</td></tr>}
          {rows?.map(r => <tr key={r.invoiceId}>
            <td><b>{r.contactName}</b></td><td><code>{r.number}</code></td><td>{r.dueDate}</td>
            <td style={RT}>{r.daysOverdue > 0 ? `${r.daysOverdue} hari` : '-'}</td>
            <td style={RT}><b>{formatRupiah(r.outstandingMinor)}</b></td>
            <td>{r.contactEmail || r.contactPhone || '-'}</td>
            <td><button type="button" className="ac-btn" onClick={() => copy(r)}>{copied === r.invoiceId ? 'Tersalin' : 'Salin pesan'}</button></td>
          </tr>)}
          {rows && rows.length === 0 && <tr><td colSpan={7} className="ac-muted">Tidak ada faktur yang memenuhi kriteria per tanggal ini.</td></tr>}
          {rows && rows.length > 0 && <tr><td colSpan={4} style={RT}><b>Total</b></td><td style={RT}><b>{formatRupiah(total)}</b></td><td colSpan={2} /></tr>}
        </tbody></table></div>
    </div></>;
}
