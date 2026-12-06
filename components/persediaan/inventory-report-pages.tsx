'use client';
import { ReactNode, useState } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { formatRupiah, formatQuantityMilli } from '@/lib/format';
import { ExportButtons, useExportMeta } from '../export-buttons';
import { STOCK_SOURCE_LABEL as SOURCE_LABEL, stockValueDoc, minimumStockDoc, stockCardDoc, inventoryMovementDoc } from '@/lib/export/builders';
const Head = ({ title, desc, bar }: { title: string; desc: string; bar?: ReactNode }) => <div className="page-heading"><div><div className="eyebrow">LAPORAN</div><h1>{title}</h1><p>{desc}</p></div>{bar && <div className="heading-actions">{bar}</div>}</div>;
const sign = (n: number) => (n > 0 ? '+' : '') + formatQuantityMilli(n);

export function StockValuePage() {
  const rows = useQuery(api.inventory.stockOnHand, {}) as any[] | undefined;
  const total = (rows ?? []).reduce((s, r) => s + r.valueMinor, 0);
  const meta = useExportMeta();
  return <>
    <Head title="Nilai Persediaan" desc="Jumlah, biaya rata-rata, dan nilai stok per barang per gudang (metode rata-rata bergerak)." bar={<ExportButtons doc={rows ? stockValueDoc(rows, meta) : null} fileBase="nilai-persediaan" />} />
    <div className="panel table-panel"><div className="ac-table-wrap"><table className="ac-table">
      <thead><tr><th>Kode</th><th>Barang</th><th>Gudang</th><th style={{ textAlign: 'right' }}>Jumlah</th><th style={{ textAlign: 'right' }}>Biaya rata-rata</th><th style={{ textAlign: 'right' }}>Nilai</th></tr></thead>
      <tbody>
        {rows === undefined && <tr><td colSpan={6} className="ac-muted">Memuat…</td></tr>}
        {rows?.map(r => <tr key={r.itemId + r.warehouseId}><td><code>{r.sku}</code></td><td><b>{r.name}</b></td><td>{r.warehouse}</td>
          <td style={{ textAlign: 'right' }}>{formatQuantityMilli(r.quantityMilli)} {r.unit}</td><td style={{ textAlign: 'right' }}>{formatRupiah(r.avgCostMinor)}</td><td style={{ textAlign: 'right' }}>{formatRupiah(r.valueMinor)}</td></tr>)}
        {rows && rows.length === 0 && <tr><td colSpan={6} className="ac-muted">Belum ada stok. Stok bertambah saat Faktur Pembelian diposting.</td></tr>}
        {rows && rows.length > 0 && <tr><td colSpan={5} style={{ textAlign: 'right' }}><b>Total nilai persediaan</b></td><td style={{ textAlign: 'right' }}><b>{formatRupiah(total)}</b></td></tr>}
      </tbody></table></div></div></>;
}

export function MinimumStockPage() {
  const rows = useQuery(api.inventory.minimumStock, {}) as any[] | undefined;
  const meta = useExportMeta();
  return <>
    <Head title="Stok Minimum" desc="Barang persediaan yang total stoknya (semua gudang) di bawah batas minimum." bar={<ExportButtons doc={rows ? minimumStockDoc(rows, meta) : null} fileBase="stok-minimum" />} />
    <div className="panel table-panel"><div className="ac-table-wrap"><table className="ac-table">
      <thead><tr><th>Kode</th><th>Barang</th><th style={{ textAlign: 'right' }}>Stok</th><th style={{ textAlign: 'right' }}>Minimum</th></tr></thead>
      <tbody>
        {rows === undefined && <tr><td colSpan={4} className="ac-muted">Memuat…</td></tr>}
        {rows?.map(r => <tr key={r.itemId}><td><code>{r.sku}</code></td><td><b>{r.name}</b></td>
          <td style={{ textAlign: 'right' }}>{formatQuantityMilli(r.quantityMilli)} {r.unit}</td><td style={{ textAlign: 'right' }}>{formatQuantityMilli(r.minStockMilli)} {r.unit}</td></tr>)}
        {rows && rows.length === 0 && <tr><td colSpan={4} className="ac-muted">Tidak ada barang di bawah stok minimum (atau belum ada batas minimum yang diisi pada barang).</td></tr>}
      </tbody></table></div></div></>;
}

const yearStart = () => new Date().toLocaleDateString('sv-SE').slice(0, 4) + '-01-01';
const today = () => new Date().toLocaleDateString('sv-SE');
const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const RT = { textAlign: 'right' as const };

export function InventoryMovementPage() {
  const opts = useQuery(api.inventory.reportOptions, {}) as { warehouses: { id: string; code: string; name: string }[] } | undefined;
  const [start, setStart] = useState(yearStart()); const [end, setEnd] = useState(today()); const [warehouseId, setWarehouseId] = useState('');
  const d = useQuery(api.inventory.movementSummary, valid(start) && valid(end) ? { startDate: start, endDate: end, warehouseId: (warehouseId || undefined) as any } : 'skip') as any;
  const meta = useExportMeta();
  const wh = opts?.warehouses.find(w => w.id === warehouseId);
  return <>
    <Head title="Mutasi Persediaan" desc="Saldo awal, barang masuk, barang keluar, dan saldo akhir per barang per gudang pada rentang tanggal." />
    <div className="panel table-panel">
      <div className="ac-toolbar" style={{ gap: 12 }}>
        <label>Dari <input type="date" value={start} onChange={e => setStart(e.target.value)} /></label>
        <label>Sampai <input type="date" value={end} onChange={e => setEnd(e.target.value)} /></label>
        <select className="ac-filter" value={warehouseId} onChange={e => setWarehouseId(e.target.value)} aria-label="Gudang"><option value="">Semua gudang</option>{opts?.warehouses.map(w => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}</select>
        <ExportButtons doc={d ? inventoryMovementDoc(d, meta, start, end, wh ? `Gudang ${wh.code} — ${wh.name}` : 'Semua gudang') : null} fileBase={`mutasi-persediaan_${start}_${end}`} />
      </div>
      <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th>Barang</th><th>Gudang</th><th style={RT}>Awal</th><th style={RT}>Masuk</th><th style={RT}>Keluar</th><th style={RT}>Akhir</th></tr></thead>
        <tbody>
          {d === undefined && <tr><td colSpan={6} className="ac-muted">Memuat…</td></tr>}
          {d?.rows.map((r: any) => <tr key={r.key}><td><b>{r.label}</b></td><td>{r.warehouse}</td>
            <td style={RT}>{formatQuantityMilli(r.openingQtyMilli)} {r.unit}<br /><small className="ac-muted">{formatRupiah(r.openingValueMinor)}</small></td>
            <td style={RT}>{formatQuantityMilli(r.inQtyMilli)} {r.unit}<br /><small className="ac-muted">{formatRupiah(r.inValueMinor)}</small></td>
            <td style={RT}>{formatQuantityMilli(r.outQtyMilli)} {r.unit}<br /><small className="ac-muted">{formatRupiah(r.outValueMinor)}</small></td>
            <td style={RT}><b>{formatQuantityMilli(r.closingQtyMilli)} {r.unit}</b><br /><small className="ac-muted">{formatRupiah(r.closingValueMinor)}</small></td></tr>)}
          {d && d.rows.length === 0 && <tr><td colSpan={6} className="ac-muted">Tidak ada pergerakan stok pada rentang ini.</td></tr>}
          {d && d.rows.length > 0 && <tr><td colSpan={2}><b>Total</b></td>
            <td style={RT}><b>{formatRupiah(d.totals.openingValueMinor)}</b></td><td style={RT}><b>{formatRupiah(d.totals.inValueMinor)}</b></td>
            <td style={RT}><b>{formatRupiah(d.totals.outValueMinor)}</b></td><td style={RT}><b>{formatRupiah(d.totals.closingValueMinor)}</b></td></tr>}
        </tbody></table></div>
      {d?.truncated && <div className="ac-pager"><span>Sebagian pergerakan tidak dihitung karena melebihi batas kueri; persempit rentang atau pilih gudang.</span></div>}
    </div></>;
}

export function StockCardPage() {
  const opts = useQuery(api.inventory.reportOptions, {}) as { items: { id: string; sku: string; name: string }[]; warehouses: { id: string; code: string; name: string }[] } | undefined;
  const [itemId, setItemId] = useState(''); const [warehouseId, setWarehouseId] = useState('');
  const card = useQuery(api.inventory.stockCard, itemId ? { itemId: itemId as any, warehouseId: (warehouseId || undefined) as any } : 'skip') as { rows: any[]; truncated: boolean } | undefined;
  const meta = useExportMeta();
  const item = opts?.items.find(i => i.id === itemId), wh = opts?.warehouses.find(w => w.id === warehouseId);
  return <>
    <Head title="Kartu Stok" desc="Riwayat pergerakan stok satu barang dengan saldo jumlah dan nilai berjalan." bar={<ExportButtons doc={card && item ? stockCardDoc(card, meta, `${item.sku} — ${item.name}`, wh ? `Gudang ${wh.code} — ${wh.name}` : 'Semua gudang') : null} fileBase={`kartu-stok_${item?.sku ?? ''}`} />} />
    <div className="panel table-panel">
      <div className="ac-toolbar">
        <select className="ac-filter" value={itemId} onChange={e => setItemId(e.target.value)} aria-label="Barang"><option value="">Pilih barang…</option>{opts?.items.map(i => <option key={i.id} value={i.id}>{i.sku} — {i.name}</option>)}</select>
        <select className="ac-filter" value={warehouseId} onChange={e => setWarehouseId(e.target.value)} aria-label="Gudang"><option value="">Semua gudang</option>{opts?.warehouses.map(w => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}</select>
      </div>
      <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th>Tanggal</th><th>Sumber</th><th>Nomor</th><th>Gudang</th><th style={{ textAlign: 'right' }}>Jumlah</th><th style={{ textAlign: 'right' }}>Nilai</th><th style={{ textAlign: 'right' }}>Saldo jumlah</th><th style={{ textAlign: 'right' }}>Saldo nilai</th></tr></thead>
        <tbody>
          {!itemId && <tr><td colSpan={8} className="ac-muted">Pilih barang untuk melihat kartu stok.</td></tr>}
          {itemId && card === undefined && <tr><td colSpan={8} className="ac-muted">Memuat…</td></tr>}
          {card?.rows.map((r, i) => <tr key={i}><td>{r.date}</td><td>{SOURCE_LABEL[r.sourceType] ?? r.sourceType}</td><td><code>{r.number}</code></td><td>{r.warehouse}</td>
            <td style={{ textAlign: 'right' }}>{sign(r.quantityMilli)}</td><td style={{ textAlign: 'right' }}>{formatRupiah(r.valueMinor)}</td>
            <td style={{ textAlign: 'right' }}>{formatQuantityMilli(r.balanceQtyMilli)}</td><td style={{ textAlign: 'right' }}>{formatRupiah(r.balanceValueMinor)}</td></tr>)}
          {card && card.rows.length === 0 && <tr><td colSpan={8} className="ac-muted">Belum ada pergerakan stok untuk barang ini.</td></tr>}
        </tbody></table></div>
      {card?.truncated && <div className="ac-pager"><span>Menampilkan 2.000 pergerakan pertama per gudang; saldo berjalan belum mencakup riwayat selanjutnya.</span></div>}
    </div></>;
}
