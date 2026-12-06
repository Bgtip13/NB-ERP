'use client';
import { useState } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { formatRupiah } from '@/lib/format';
import { ExportButtons, useExportMeta } from '../export-buttons';
import { bankStatementDoc, cashMovementsDoc } from '@/lib/export/builders';

type Opt = { id: string; name: string; code: string };
const today = () => new Date().toLocaleDateString('sv-SE');
const monthStart = () => today().slice(0, 8) + '01';
const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const R = { textAlign: 'right' as const };

/** Mutasi Rekening: rekening koran buku per akun dengan saldo berjalan dan tanda sudah direkonsiliasi. */
export function BankStatementPage() {
  const banks = useQuery(api.bankAccounts.options, {}) as Opt[] | undefined;
  const [accountId, setAccountId] = useState(''); const [start, setStart] = useState(monthStart()); const [end, setEnd] = useState(today());
  const d = useQuery(api.cashReports.statement, accountId && valid(start) && valid(end) ? { accountId: accountId as any, startDate: start, endDate: end } : 'skip') as any;
  const meta = useExportMeta(); const bank = banks?.find(b => b.id === accountId);
  return <>
    <div className="page-heading"><div><div className="eyebrow">LAPORAN</div><h1>Mutasi Rekening</h1><p>Transaksi akun kas/bank dengan saldo berjalan. Tanda ✓ berarti sudah direkonsiliasi.</p></div></div>
    <div className="panel table-panel">
      <div className="ac-toolbar" style={{ flexWrap: 'wrap', gap: 12 }}>
        <label>Akun <select value={accountId} onChange={e => setAccountId(e.target.value)}><option value="">Pilih akun kas/bank…</option>
          {banks?.map(b => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</select></label>
        <label>Dari <input type="date" value={start} onChange={e => setStart(e.target.value)} /></label>
        <label>Sampai <input type="date" value={end} onChange={e => setEnd(e.target.value)} /></label>
        <ExportButtons doc={d && bank ? bankStatementDoc(d, meta, `${bank.code} — ${bank.name}`, start, end) : null} fileBase={`mutasi-rekening_${bank?.code ?? ''}_${start}_${end}`} />
      </div>
      <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th style={{ width: 36 }} /><th>Tanggal</th><th>Nomor</th><th>Keterangan</th><th style={R}>Masuk</th><th style={R}>Keluar</th><th style={R}>Saldo</th></tr></thead>
        <tbody>
          {!accountId && <tr><td colSpan={7} className="ac-muted">Pilih akun kas/bank.</td></tr>}
          {accountId && d === undefined && <tr><td colSpan={7} className="ac-muted">Memuat…</td></tr>}
          {d && <tr><td /><td colSpan={5}><b>Saldo awal</b></td><td style={R}><b>{formatRupiah(d.openingMinor)}</b></td></tr>}
          {d?.rows.map((r: any) => <tr key={r.lineId}><td title={r.cleared ? 'Sudah direkonsiliasi' : ''}>{r.cleared ? '✓' : ''}</td><td>{r.date}</td><td><code>{r.number}</code></td><td>{r.memo}</td>
            <td style={R}>{r.debitMinor ? formatRupiah(r.debitMinor) : '-'}</td><td style={R}>{r.creditMinor ? formatRupiah(r.creditMinor) : '-'}</td><td style={R}>{formatRupiah(r.balanceMinor)}</td></tr>)}
          {d && d.rows.length === 0 && <tr><td colSpan={7} className="ac-muted">Tidak ada transaksi pada rentang ini.</td></tr>}
          {d && <tr><td /><td colSpan={3}><b>Total / Saldo akhir</b></td><td style={R}><b>{formatRupiah(d.totalIn)}</b></td><td style={R}><b>{formatRupiah(d.totalOut)}</b></td><td style={R}><b>{formatRupiah(d.closingMinor)}</b></td></tr>}
        </tbody></table></div>
    </div></>;
}

/** Pergerakan Kas & Bank: saldo awal, masuk, keluar, dan saldo akhir semua akun kas/bank pada rentang tanggal. */
export function CashMovementsPage() {
  const [start, setStart] = useState(monthStart()); const [end, setEnd] = useState(today());
  const rows = useQuery(api.cashReports.movements, valid(start) && valid(end) ? { startDate: start, endDate: end } : 'skip') as any[] | undefined;
  const meta = useExportMeta();
  const t = (rows ?? []).reduce((s, r) => ({ o: s.o + r.openingMinor, i: s.i + r.inMinor, u: s.u + r.outMinor, c: s.c + r.closingMinor }), { o: 0, i: 0, u: 0, c: 0 });
  return <>
    <div className="page-heading"><div><div className="eyebrow">LAPORAN</div><h1>Pergerakan Kas &amp; Bank</h1><p>Ringkasan arus masuk dan keluar tiap akun kas/bank.</p></div></div>
    <div className="panel table-panel">
      <div className="ac-toolbar" style={{ gap: 12 }}><label>Dari <input type="date" value={start} onChange={e => setStart(e.target.value)} /></label>
        <label>Sampai <input type="date" value={end} onChange={e => setEnd(e.target.value)} /></label>
        <ExportButtons doc={rows ? cashMovementsDoc(rows, meta, start, end) : null} fileBase={`pergerakan-kas-bank_${start}_${end}`} /></div>
      <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th>Akun</th><th>Jenis</th><th style={R}>Saldo awal</th><th style={R}>Masuk</th><th style={R}>Keluar</th><th style={R}>Saldo akhir</th></tr></thead>
        <tbody>
          {rows === undefined && <tr><td colSpan={6} className="ac-muted">Memuat…</td></tr>}
          {rows?.map(r => <tr key={r.accountId}><td><code>{r.code}</code> <b>{r.name}</b>{!r.isActive && <span className="ac-sub"> (nonaktif)</span>}</td><td>{r.kind === 'cash' ? 'Kas' : 'Bank'}</td>
            <td style={R}>{formatRupiah(r.openingMinor)}</td><td style={R}>{formatRupiah(r.inMinor)}</td><td style={R}>{formatRupiah(r.outMinor)}</td><td style={R}><b>{formatRupiah(r.closingMinor)}</b></td></tr>)}
          {rows && rows.length === 0 && <tr><td colSpan={6} className="ac-muted">Belum ada Akun Kas &amp; Bank.</td></tr>}
          {rows && rows.length > 0 && <tr><td colSpan={2}><b>Total</b></td><td style={R}><b>{formatRupiah(t.o)}</b></td><td style={R}><b>{formatRupiah(t.i)}</b></td><td style={R}><b>{formatRupiah(t.u)}</b></td><td style={R}><b>{formatRupiah(t.c)}</b></td></tr>}
        </tbody></table></div>
    </div></>;
}
