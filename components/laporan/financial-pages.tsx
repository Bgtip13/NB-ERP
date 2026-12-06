'use client';
import { ReactNode, useState } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { formatRupiah } from '@/lib/format';
import { ExportButtons, useExportMeta } from '../export-buttons';
import { incomeStatementDoc, balanceSheetDoc, equityChangesDoc, cashFlowDoc } from '@/lib/export/builders';
import { ReportDoc } from '@/lib/export/report-table';

type Row = { id: string; code: string; name: string; amountMinor: number };
const today = () => new Date().toLocaleDateString('sv-SE');
const yearStart = () => today().slice(0, 4) + '-01-01';
const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const RT = { textAlign: 'right' as const };

function Shell({ title, desc, children, toolbar, doc, fileBase }: { title: string; desc: string; children: ReactNode; toolbar: ReactNode; doc: ReportDoc | null; fileBase: string }) {
  return <>
    <div className="page-heading"><div><div className="eyebrow">LAPORAN</div><h1>{title}</h1><p>{desc}</p></div></div>
    <div className="panel table-panel"><div className="ac-toolbar" style={{ gap: 12 }}>{toolbar}<ExportButtons doc={doc} fileBase={fileBase} /></div>
      <div className="ac-table-wrap"><table className="ac-table"><tbody>{children}</tbody></table></div></div></>;
}
function Range({ start, end, setStart, setEnd }: { start: string; end: string; setStart: (s: string) => void; setEnd: (s: string) => void }) {
  return <><label>Dari <input type="date" value={start} onChange={e => setStart(e.target.value)} /></label>
    <label>Sampai <input type="date" value={end} onChange={e => setEnd(e.target.value)} /></label></>;
}
const Head = ({ children }: { children: ReactNode }) => <tr><td colSpan={2} style={{ background: '#f3f6fb', fontWeight: 700 }}>{children}</td></tr>;
const Line = ({ r }: { r: Row }) => <tr><td style={{ paddingLeft: 24 }}><code>{r.code}</code> {r.name}</td><td style={RT}>{formatRupiah(r.amountMinor)}</td></tr>;
const Total = ({ label, value, strong }: { label: string; value: number; strong?: boolean }) =>
  <tr><td><b>{label}</b></td><td style={{ ...RT, borderTop: '1px solid #cfd6e4', fontWeight: strong ? 800 : 700 }}>{formatRupiah(value)}</td></tr>;
const Empty = ({ text = 'Tidak ada data pada rentang ini.' }: { text?: string }) => <tr><td colSpan={2} className="ac-muted" style={{ paddingLeft: 24 }}>{text}</td></tr>;
const Loading = () => <tr><td colSpan={2} className="ac-muted">Memuat…</td></tr>;

export function IncomeStatementPage() {
  const [start, setStart] = useState(yearStart()); const [end, setEnd] = useState(today());
  const d = useQuery(api.financialReports.incomeStatement, valid(start) && valid(end) ? { startDate: start, endDate: end } : 'skip') as any;
  const meta = useExportMeta();
  return <Shell doc={d ? incomeStatementDoc(d, meta, start, end) : null} fileBase={`laba-rugi_${start}_${end}`} title="Laba Rugi" desc="Pendapatan, harga pokok, dan beban pada rentang tanggal. Penutupan buku tidak menghapus angka laporan ini." toolbar={<Range start={start} end={end} setStart={setStart} setEnd={setEnd} />}>
    {!d && <Loading />}
    {d && <>
      <Head>Pendapatan</Head>{d.revenue.length ? d.revenue.map((r: Row) => <Line key={r.id} r={r} />) : <Empty />}<Total label="Total Pendapatan" value={d.revenueMinor} />
      <Head>Harga Pokok Penjualan</Head>{d.cogs.length ? d.cogs.map((r: Row) => <Line key={r.id} r={r} />) : <Empty />}<Total label="Total HPP" value={d.cogsMinor} />
      <Total label="Laba Kotor" value={d.grossProfitMinor} strong />
      <Head>Beban Operasional</Head>{d.opex.length ? d.opex.map((r: Row) => <Line key={r.id} r={r} />) : <Empty />}<Total label="Total Beban" value={d.opexMinor} />
      <Total label={d.netIncomeMinor >= 0 ? 'Laba Bersih' : 'Rugi Bersih'} value={d.netIncomeMinor} strong />
    </>}
  </Shell>;
}

export function BalanceSheetPage() {
  const [asOf, setAsOf] = useState(today());
  const d = useQuery(api.financialReports.balanceSheet, valid(asOf) ? { asOf } : 'skip') as any;
  const meta = useExportMeta();
  return <Shell doc={d ? balanceSheetDoc(d, meta, asOf) : null} fileBase={`neraca_${asOf}`} title="Neraca" desc="Posisi aset, liabilitas, dan ekuitas per tanggal." toolbar={<label>Per tanggal <input type="date" value={asOf} onChange={e => setAsOf(e.target.value)} /></label>}>
    {!d && <Loading />}
    {d && <>
      <Head>Aset</Head>{d.assets.length ? d.assets.map((r: Row) => <Line key={r.id} r={r} />) : <Empty text="Belum ada saldo." />}<Total label="Total Aset" value={d.assetsMinor} strong />
      <Head>Liabilitas</Head>{d.liabilities.length ? d.liabilities.map((r: Row) => <Line key={r.id} r={r} />) : <Empty text="Belum ada saldo." />}<Total label="Total Liabilitas" value={d.liabilitiesMinor} />
      <Head>Ekuitas</Head>{d.equity.map((r: Row) => <Line key={r.id} r={r} />)}
      <tr><td style={{ paddingLeft: 24 }}>Laba Tahun Berjalan (belum ditutup)</td><td style={RT}>{formatRupiah(d.currentEarningsMinor)}</td></tr>
      <Total label="Total Ekuitas" value={d.equityMinor} />
      <Total label="Total Liabilitas + Ekuitas" value={d.liabilitiesAndEquityMinor} strong />
      <tr><td colSpan={2} style={{ color: d.balanced ? '#23771a' : '#a8281b', fontWeight: 700 }}>
        {d.balanced ? 'Seimbang: Aset = Liabilitas + Ekuitas.' : `TIDAK SEIMBANG: selisih ${formatRupiah(d.assetsMinor - d.liabilitiesAndEquityMinor)}. Periksa jurnal saldo awal dan akun bertipe salah.`}</td></tr>
    </>}
  </Shell>;
}

export function EquityChangesPage() {
  const [start, setStart] = useState(yearStart()); const [end, setEnd] = useState(today());
  const d = useQuery(api.financialReports.equityChanges, valid(start) && valid(end) ? { startDate: start, endDate: end } : 'skip') as any;
  const meta = useExportMeta();
  return <Shell doc={d ? equityChangesDoc(d, meta, start, end) : null} fileBase={`perubahan-modal_${start}_${end}`} title="Perubahan Modal" desc="Modal awal, laba/rugi bersih, dan mutasi akun ekuitas (setoran, prive) hingga modal akhir." toolbar={<Range start={start} end={end} setStart={setStart} setEnd={setEnd} />}>
    {!d && <Loading />}
    {d && <>
      <Total label="Modal Awal" value={d.openingMinor} />
      <tr><td style={{ paddingLeft: 24 }}>{d.netIncomeMinor >= 0 ? 'Laba bersih periode' : 'Rugi bersih periode'}</td><td style={RT}>{formatRupiah(d.netIncomeMinor)}</td></tr>
      {d.movements.map((r: Row) => <Line key={r.id} r={r} />)}
      <Total label="Modal Akhir" value={d.closingMinor} strong />
      {!d.consistent && <tr><td colSpan={2} style={{ color: '#a8281b', fontWeight: 700 }}>Perhitungan tidak konsisten; laporkan ke administrator.</td></tr>}
    </>}
  </Shell>;
}

export function CashFlowPage() {
  const [start, setStart] = useState(yearStart()); const [end, setEnd] = useState(today());
  const d = useQuery(api.financialReports.cashFlow, valid(start) && valid(end) ? { startDate: start, endDate: end } : 'skip') as any;
  const meta = useExportMeta();
  return <Shell doc={d ? cashFlowDoc(d, meta, start, end) : null} fileBase={`arus-kas_${start}_${end}`} title="Arus Kas" desc="Metode langsung, dari mutasi akun Kas & Bank dikelompokkan menurut jenis transaksi." toolbar={<Range start={start} end={end} setStart={setStart} setEnd={setEnd} />}>
    {!d && <Loading />}
    {d && <>
      <Total label="Saldo Kas & Bank Awal" value={d.openingMinor} />
      {d.categories.length ? d.categories.map((c: any) => <tr key={c.key}><td style={{ paddingLeft: 24 }}>{c.label}</td><td style={RT}>{formatRupiah(c.amountMinor)}</td></tr>) : <Empty />}
      <Total label="Kenaikan (Penurunan) Kas Bersih" value={d.netChangeMinor} />
      <Total label="Saldo Kas & Bank Akhir" value={d.closingMinor} strong />
      {!d.consistent && <tr><td colSpan={2} style={{ color: '#a8281b', fontWeight: 700 }}>Perhitungan tidak konsisten; laporkan ke administrator.</td></tr>}
    </>}
  </Shell>;
}
