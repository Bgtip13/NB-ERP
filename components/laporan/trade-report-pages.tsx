'use client';
// Laporan penjualan & pembelian per pelanggan/pemasok dan per barang (v1.9).
import { ReactNode, useState } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { formatRupiah, formatQuantityMilli } from '@/lib/format';
import { ExportButtons, useExportMeta } from '../export-buttons';
import { tradeSummaryDoc } from '@/lib/export/builders';

const today = () => new Date().toLocaleDateString('sv-SE');
const yearStart = () => today().slice(0, 4) + '-01-01';
const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const RT = { textAlign: 'right' as const };

const META = {
  'sales-contact': { title: 'Penjualan per Pelanggan', who: 'Pelanggan', file: 'penjualan-per-pelanggan', desc: 'Penjualan bersih (faktur dikurangi retur) per pelanggan pada rentang tanggal.' },
  'sales-item': { title: 'Penjualan per Barang', who: 'Barang', file: 'penjualan-per-barang', desc: 'Jumlah dan nilai penjualan bersih per barang pada rentang tanggal.' },
  'purchase-contact': { title: 'Pembelian per Pemasok', who: 'Pemasok', file: 'pembelian-per-pemasok', desc: 'Pembelian bersih (faktur dikurangi retur) per pemasok pada rentang tanggal.' },
  'purchase-item': { title: 'Pembelian per Barang', who: 'Barang', file: 'pembelian-per-barang', desc: 'Jumlah dan nilai pembelian bersih per barang pada rentang tanggal.' },
} as const;

export function SalesByContactPage() { return <TradeReport side="sales" by="contact" />; }
export function SalesByItemPage() { return <TradeReport side="sales" by="item" />; }
export function PurchaseByContactPage() { return <TradeReport side="purchase" by="contact" />; }
export function PurchaseByItemPage() { return <TradeReport side="purchase" by="item" />; }

function TradeReport({ side, by }: { side: 'sales' | 'purchase'; by: 'contact' | 'item' }) {
  const m = META[`${side}-${by}`];
  const [start, setStart] = useState(yearStart()); const [end, setEnd] = useState(today());
  const d = useQuery(api.tradeReports.summary, valid(start) && valid(end) ? { side, by, startDate: start, endDate: end } : 'skip') as any;
  const meta = useExportMeta();
  const colCount = by === 'contact' ? 6 : 6;
  return <>
    <div className="page-heading"><div><div className="eyebrow">LAPORAN</div><h1>{m.title}</h1><p>{m.desc}</p></div></div>
    <div className="panel table-panel">
      <div className="ac-toolbar" style={{ gap: 12 }}>
        <label>Dari <input type="date" value={start} onChange={e => setStart(e.target.value)} /></label>
        <label>Sampai <input type="date" value={end} onChange={e => setEnd(e.target.value)} /></label>
        <ExportButtons doc={d ? tradeSummaryDoc(d, meta, side, by, start, end) : null} fileBase={`${m.file}_${start}_${end}`} />
      </div>
      <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr>
          <th>{m.who}</th>
          {by === 'contact' ? <><th style={RT}>Faktur</th><th style={RT}>Retur</th></>
            : <><th style={RT}>Jumlah</th><th>Satuan</th></>}
          <th style={RT}>Neto</th><th style={RT}>Pajak</th><th style={RT}>Total</th>
        </tr></thead>
        <tbody>
          {d === undefined && <tr><td colSpan={colCount} className="ac-muted">Memuat…</td></tr>}
          {d?.rows.map((r: any) => <tr key={r.key}>
            <td><b>{r.label}</b></td>
            {by === 'contact' ? <><td style={RT}>{r.docCount}</td><td style={RT}>{r.returnCount || '-'}</td></>
              : <><td style={RT}>{formatQuantityMilli(r.quantityMilli)}</td><td>{r.unit}</td></>}
            <td style={RT}>{formatRupiah(r.netMinor)}</td><td style={RT}>{formatRupiah(r.taxMinor)}</td><td style={RT}><b>{formatRupiah(r.totalMinor)}</b></td>
          </tr>)}
          {d && d.rows.length === 0 && <tr><td colSpan={colCount} className="ac-muted">Tidak ada dokumen Diposting pada rentang ini.</td></tr>}
          {d && d.rows.length > 0 && <tr>
            <td><b>Total</b></td>
            {by === 'contact' ? <><td style={RT}><b>{d.totals.docCount}</b></td><td style={RT}><b>{d.totals.returnCount}</b></td></>
              : <><td style={RT}><b>{formatQuantityMilli(d.totals.quantityMilli)}</b></td><td /></>}
            <td style={RT}><b>{formatRupiah(d.totals.netMinor)}</b></td><td style={RT}><b>{formatRupiah(d.totals.taxMinor)}</b></td>
            <td style={RT}><b>{formatRupiah(d.totals.totalMinor)}</b></td>
          </tr>}
        </tbody></table></div>
      {d?.truncated && <div className="ac-pager"><span>Sebagian dokumen tidak dihitung karena melebihi batas kueri; persempit rentang tanggal.</span></div>}
    </div></>;
}
