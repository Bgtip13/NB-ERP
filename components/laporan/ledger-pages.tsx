'use client';
import { Fragment, ReactNode, useState } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { formatRupiah } from '@/lib/format';
import { ExportButtons, useExportMeta } from '../export-buttons';
import { trialBalanceDoc, generalLedgerDoc, journalReportDoc } from '@/lib/export/builders';
import { ReportDoc } from '@/lib/export/report-table';

const today = () => new Date().toLocaleDateString('sv-SE');
const yearStart = () => today().slice(0, 4) + '-01-01';
const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const RT = { textAlign: 'right' as const };
const dash = (n: number) => (n ? formatRupiah(n) : '-');

function Shell({ title, desc, toolbar, doc, fileBase, children }: { title: string; desc: string; toolbar: ReactNode; doc: ReportDoc | null; fileBase: string; children: ReactNode }) {
  return <>
    <div className="page-heading"><div><div className="eyebrow">LAPORAN</div><h1>{title}</h1><p>{desc}</p></div></div>
    <div className="panel table-panel"><div className="ac-toolbar" style={{ gap: 12, flexWrap: 'wrap' }}>{toolbar}<ExportButtons doc={doc} fileBase={fileBase} /></div>
      <div className="ac-table-wrap">{children}</div></div></>;
}
const Range = ({ start, end, setStart, setEnd }: { start: string; end: string; setStart: (s: string) => void; setEnd: (s: string) => void }) =>
  <><label>Dari <input type="date" value={start} onChange={e => setStart(e.target.value)} /></label><label>Sampai <input type="date" value={end} onChange={e => setEnd(e.target.value)} /></label></>;

export function TrialBalancePage() {
  const [start, setStart] = useState(yearStart()); const [end, setEnd] = useState(today());
  const d = useQuery(api.reports.trialBalanceFull, valid(start) && valid(end) && start <= end ? { startDate: start, endDate: end } : 'skip') as any;
  const meta = useExportMeta();
  return <Shell title="Neraca Saldo" desc="Saldo awal, mutasi, dan saldo akhir setiap akun. Total debit harus sama dengan total kredit. Jurnal penutupan buku ikut dihitung."
    toolbar={<Range start={start} end={end} setStart={setStart} setEnd={setEnd} />} doc={d ? trialBalanceDoc(d, meta, start, end) : null} fileBase={`neraca-saldo_${start}_${end}`}>
    <table className="ac-table">
      <thead><tr><th rowSpan={2}>Akun</th><th colSpan={2} style={{ textAlign: 'center' }}>Saldo awal</th><th colSpan={2} style={{ textAlign: 'center' }}>Mutasi</th><th colSpan={2} style={{ textAlign: 'center' }}>Saldo akhir</th></tr>
        <tr>{['Debit', 'Kredit', 'Debit', 'Kredit', 'Debit', 'Kredit'].map((h, i) => <th key={i} style={RT}>{h}</th>)}</tr></thead>
      <tbody>
        {!d && <tr><td colSpan={7} className="ac-muted">Memuat…</td></tr>}
        {d?.rows.map((r: any) => <tr key={r.id}><td><code>{r.code}</code> {r.name}</td><td style={RT}>{dash(r.openingDebit)}</td><td style={RT}>{dash(r.openingCredit)}</td>
          <td style={RT}>{dash(r.periodDebit)}</td><td style={RT}>{dash(r.periodCredit)}</td><td style={RT}>{dash(r.closingDebit)}</td><td style={RT}>{dash(r.closingCredit)}</td></tr>)}
        {d && d.rows.length === 0 && <tr><td colSpan={7} className="ac-muted">Belum ada jurnal sampai tanggal ini.</td></tr>}
        {d && d.rows.length > 0 && <tr><td><b>Total</b></td>{[d.totals.openingDebit, d.totals.openingCredit, d.totals.periodDebit, d.totals.periodCredit, d.totals.closingDebit, d.totals.closingCredit].map((n: number, i: number) => <td key={i} style={{ ...RT, fontWeight: 700, borderTop: '1px solid #cfd6e4' }}>{formatRupiah(n)}</td>)}</tr>}
        {d && <tr><td colSpan={7} style={{ color: d.balanced ? '#23771a' : '#a8281b', fontWeight: 700 }}>{d.balanced ? 'Seimbang: total debit = total kredit.' : 'TIDAK SEIMBANG: periksa jurnal saldo awal dan jurnal manual.'}</td></tr>}
      </tbody></table></Shell>;
}

export function GeneralLedgerPage() {
  const accounts = useQuery(api.reports.accountOptions, {}) as { id: string; code: string; name: string; isActive: boolean }[] | undefined;
  const [accountId, setAccountId] = useState(''); const [start, setStart] = useState(yearStart()); const [end, setEnd] = useState(today());
  const d = useQuery(api.reports.generalLedgerFull, accountId && valid(start) && valid(end) && start <= end ? { accountId: accountId as any, startDate: start, endDate: end } : 'skip') as any;
  const meta = useExportMeta();
  return <Shell title="Buku Besar" desc="Mutasi satu akun dengan saldo berjalan menurut sisi normal akun (aset/beban: debit; liabilitas/ekuitas/pendapatan: kredit)."
    toolbar={<><label>Akun <select value={accountId} onChange={e => setAccountId(e.target.value)}><option value="">Pilih akun…</option>
      {accounts?.map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}{a.isActive ? '' : ' (nonaktif)'}</option>)}</select></label>
      <Range start={start} end={end} setStart={setStart} setEnd={setEnd} /></>}
    doc={d ? generalLedgerDoc(d, meta, start, end) : null} fileBase={`buku-besar_${d?.account.code ?? ''}_${start}_${end}`}>
    <table className="ac-table">
      <thead><tr><th>Tanggal</th><th>Nomor</th><th>Keterangan</th><th style={RT}>Debit</th><th style={RT}>Kredit</th><th style={RT}>Saldo</th></tr></thead>
      <tbody>
        {!accountId && <tr><td colSpan={6} className="ac-muted">Pilih akun.</td></tr>}
        {accountId && !d && <tr><td colSpan={6} className="ac-muted">Memuat…</td></tr>}
        {d && <tr><td colSpan={5}><b>Saldo awal</b></td><td style={RT}><b>{formatRupiah(d.openingMinor)}</b></td></tr>}
        {d?.rows.map((r: any, i: number) => <tr key={i}><td>{r.date}</td><td><code>{r.number}</code></td><td>{r.memo}</td><td style={RT}>{dash(r.debitMinor)}</td><td style={RT}>{dash(r.creditMinor)}</td><td style={RT}>{formatRupiah(r.balanceMinor)}</td></tr>)}
        {d && d.rows.length === 0 && <tr><td colSpan={6} className="ac-muted">Tidak ada mutasi pada rentang ini.</td></tr>}
        {d && <tr><td colSpan={3}><b>Total / Saldo akhir</b></td><td style={{ ...RT, fontWeight: 700 }}>{formatRupiah(d.totalDebit)}</td><td style={{ ...RT, fontWeight: 700 }}>{formatRupiah(d.totalCredit)}</td><td style={{ ...RT, fontWeight: 700 }}>{formatRupiah(d.closingMinor)}</td></tr>}
      </tbody></table></Shell>;
}

export function JournalReportPage() {
  const [start, setStart] = useState(today().slice(0, 8) + '01'); const [end, setEnd] = useState(today());
  const d = useQuery(api.reports.journalReport, valid(start) && valid(end) && start <= end ? { startDate: start, endDate: end } : 'skip') as any;
  const meta = useExportMeta();
  return <Shell title="Laporan Jurnal Umum" desc="Seluruh jurnal berstatus Diposting pada rentang tanggal, dari semua sumber (faktur, kas, retur, penutupan, jurnal manual)."
    toolbar={<Range start={start} end={end} setStart={setStart} setEnd={setEnd} />} doc={d ? journalReportDoc(d, meta, start, end) : null} fileBase={`jurnal-umum_${start}_${end}`}>
    <table className="ac-table">
      <thead><tr><th>Tanggal</th><th>Nomor</th><th>Akun</th><th>Keterangan</th><th style={RT}>Debit</th><th style={RT}>Kredit</th></tr></thead>
      <tbody>
        {!d && <tr><td colSpan={6} className="ac-muted">Memuat…</td></tr>}
        {d?.entries.map((e: any) => <Fragment key={e.id}>{e.lines.map((l: any, i: number) => <tr key={i}>
          <td>{i === 0 ? e.date : ''}</td><td>{i === 0 ? <code>{e.number}</code> : ''}</td><td style={{ paddingLeft: l.creditMinor ? 28 : undefined }}><code>{l.code}</code> {l.name}</td>
          <td>{l.memo || (i === 0 ? e.memo : '')}</td><td style={RT}>{dash(l.debitMinor)}</td><td style={RT}>{dash(l.creditMinor)}</td></tr>)}</Fragment>)}
        {d && d.entries.length === 0 && <tr><td colSpan={6} className="ac-muted">Tidak ada jurnal pada rentang ini.</td></tr>}
        {d?.truncated && <tr><td colSpan={6} style={{ color: '#a8281b' }}>Hanya {d.entries.length} dari {d.totalEntries} jurnal pertama yang ditampilkan; persempit rentang tanggal.</td></tr>}
      </tbody></table></Shell>;
}
