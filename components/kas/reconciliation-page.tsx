'use client';
import { useMemo, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { formatRupiah } from '@/lib/format';
import { parseSignedRupiah, reconciliationSummary } from '@/convex/cashMath';
import { useCan } from '../me-context';
import { Modal } from '../modal';
import { Eye, Undo2 } from 'lucide-react';

type Opt = { id: string; name: string; code: string };
type Line = { lineId: string; date: string; number: string; memo: string; debitMinor: number; creditMinor: number };
const today = () => new Date().toLocaleDateString('sv-SE');
const R = 'kas_bank.rekonsiliasi';
const RT = { textAlign: 'right' as const };

/** Rekonsiliasi Bank: centang transaksi yang tampil di rekening koran sampai selisih 0, lalu simpan. */
export function ReconciliationPage() {
  const { can } = useCan();
  const banks = useQuery(api.bankAccounts.options, {}) as Opt[] | undefined;
  const [accountId, setAccountId] = useState(''); const [date, setDate] = useState(today()); const [balance, setBalance] = useState('');
  const data = useQuery(api.reconciliation.unclearedLines, accountId && /^\d{4}-\d{2}-\d{2}$/.test(date) ? { accountId: accountId as any, statementDate: date } : 'skip') as
    { openingClearedMinor: number; lastStatementDate: string | null; lastStatementBalanceMinor: number | null; rows: Line[] } | undefined;
  const save = useMutation(api.reconciliation.reconcile);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
  const canCreate = can(R, 'create');

  const statement = parseSignedRupiah(balance);
  const sel = useMemo(() => (data?.rows ?? []).filter(r => picked.has(r.lineId)), [data, picked]);
  const sum = data && statement !== null ? reconciliationSummary(data.openingClearedMinor, sel, statement) : null;
  const toggle = (id: string) => setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allOn = !!data && data.rows.length > 0 && data.rows.every(r => picked.has(r.lineId));

  async function submit() {
    setError(''); setNotice('');
    if (statement === null) return setError('Saldo rekening koran tidak valid.');
    setBusy(true);
    try {
      await save({ accountId: accountId as any, statementDate: date, statementBalanceMinor: statement, lineIds: sel.map(r => r.lineId as any) });
      setNotice(`Rekonsiliasi per ${date} disimpan (${sel.length} transaksi).`); setPicked(new Set()); setBalance('');
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  return <>
    <div className="page-heading"><div><div className="eyebrow">KAS &amp; BANK</div><h1>Rekonsiliasi Bank</h1>
      <p>Cocokkan transaksi di buku dengan rekening koran. Centang transaksi yang muncul di rekening koran hingga selisih sama dengan 0.</p></div></div>
    {error && <div className="ac-error" role="alert">{error}</div>}
    {notice && <div className="ac-ok">{notice}</div>}
    <div className="panel table-panel">
      <div className="ac-toolbar" style={{ flexWrap: 'wrap', gap: 12 }}>
        <label>Akun <select value={accountId} onChange={e => { setAccountId(e.target.value); setPicked(new Set()); }}>
          <option value="">Pilih akun kas/bank…</option>{banks?.map(b => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</select></label>
        <label>Tanggal rekening koran <input type="date" value={date} onChange={e => { setDate(e.target.value); setPicked(new Set()); }} /></label>
        <label>Saldo akhir rekening koran <input value={balance} inputMode="numeric" onChange={e => setBalance(e.target.value)} placeholder="mis. 12.500.000" /></label>
      </div>
      {data?.lastStatementDate && <p className="ac-sub" style={{ padding: '0 12px' }}>Rekonsiliasi terakhir: {data.lastStatementDate} (saldo {formatRupiah(data.lastStatementBalanceMinor ?? 0)}). Saldo ter-rekon saat ini {formatRupiah(data.openingClearedMinor)}.</p>}
      <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th style={{ width: 36 }}><input type="checkbox" aria-label="Pilih semua" checked={allOn} disabled={!data || data.rows.length === 0 || !canCreate}
          onChange={() => setPicked(allOn ? new Set() : new Set(data!.rows.map(r => r.lineId)))} /></th>
          <th>Tanggal</th><th>Nomor</th><th>Keterangan</th><th style={RT}>Masuk (debit)</th><th style={RT}>Keluar (kredit)</th></tr></thead>
        <tbody>
          {!accountId && <tr><td colSpan={6} className="ac-muted">Pilih akun kas/bank untuk memulai.</td></tr>}
          {accountId && data === undefined && <tr><td colSpan={6} className="ac-muted">Memuat…</td></tr>}
          {data?.rows.map(r => <tr key={r.lineId}>
            <td><input type="checkbox" aria-label={`Cocokkan ${r.number}`} checked={picked.has(r.lineId)} disabled={!canCreate} onChange={() => toggle(r.lineId)} /></td>
            <td>{r.date}</td><td><code>{r.number}</code></td><td>{r.memo}</td>
            <td style={RT}>{r.debitMinor ? formatRupiah(r.debitMinor) : '-'}</td><td style={RT}>{r.creditMinor ? formatRupiah(r.creditMinor) : '-'}</td></tr>)}
          {data && data.rows.length === 0 && <tr><td colSpan={6} className="ac-muted">Tidak ada transaksi yang belum direkonsiliasi sampai tanggal ini.</td></tr>}
        </tbody></table></div>
      <div className="ac-totals" style={{ padding: 12 }}>
        <div><span>Saldo ter-rekon + transaksi dicentang</span> <b>{sum ? formatRupiah(sum.clearedBalanceMinor) : '-'}</b></div>
        <div><span>Saldo rekening koran</span> <b>{statement === null ? 'tidak valid' : balance.trim() ? formatRupiah(statement) : '-'}</b></div>
        <div className="grand"><span>Selisih</span> <b style={{ color: sum && sum.differenceMinor === 0 ? '#23771a' : '#a8281b' }}>{sum && balance.trim() ? formatRupiah(sum.differenceMinor) : '-'}</b></div>
      </div>
      {canCreate && <div className="ac-actions" style={{ padding: '0 12px 12px' }}>
        <button type="button" className="ac-btn primary" disabled={busy || !sum || !balance.trim() || sel.length === 0 || sum.differenceMinor !== 0} onClick={submit}>{busy ? 'Menyimpan…' : 'Simpan Rekonsiliasi'}</button></div>}
    </div>
  </>;
}

/** Histori Bank / Laporan Rekonsiliasi Bank: daftar rekonsiliasi per akun, rincian transaksi, dan pembatalan yang terakhir. */
export function ReconciliationHistoryPage() {
  const { can } = useCan();
  const banks = useQuery(api.bankAccounts.options, {}) as Opt[] | undefined;
  const [accountId, setAccountId] = useState('');
  const rows = useQuery(api.reconciliation.history, accountId ? { accountId: accountId as any } : 'skip') as any[] | undefined;
  const undo = useMutation(api.reconciliation.undoLast);
  const [open, setOpen] = useState<any | null>(null);
  const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const canUndo = can(R, 'update');

  async function doUndo(r: any) {
    setError(''); setNotice('');
    if (!confirm(`Batalkan rekonsiliasi per ${r.statementDate}? Transaksinya kembali berstatus belum cocok.`)) return;
    try { await undo({ reconciliationId: r._id }); setNotice(`Rekonsiliasi per ${r.statementDate} dibatalkan.`); } catch (e) { setError(errorMessage(e)); }
  }
  return <>
    <div className="page-heading"><div><div className="eyebrow">KAS &amp; BANK</div><h1>Histori Bank</h1>
      <p>Riwayat rekonsiliasi per akun. Hanya rekonsiliasi terakhir yang dapat dibatalkan.</p></div></div>
    {error && <div className="ac-error" role="alert">{error}</div>}
    {notice && <div className="ac-ok">{notice}</div>}
    <div className="panel table-panel">
      <div className="ac-toolbar"><label>Akun <select value={accountId} onChange={e => setAccountId(e.target.value)}>
        <option value="">Pilih akun kas/bank…</option>{banks?.map(b => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</select></label></div>
      <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th>Tanggal rekening koran</th><th style={RT}>Saldo rekening koran</th><th style={RT}>Transaksi</th><th>Dibuat</th><th style={{ width: 90 }}>Aksi</th></tr></thead>
        <tbody>
          {!accountId && <tr><td colSpan={5} className="ac-muted">Pilih akun kas/bank.</td></tr>}
          {accountId && rows === undefined && <tr><td colSpan={5} className="ac-muted">Memuat…</td></tr>}
          {rows?.map(r => <tr key={r._id}><td><b>{r.statementDate}</b></td><td style={RT}>{formatRupiah(r.statementBalanceMinor)}</td><td style={RT}>{r.lineCount}</td>
            <td>{new Date(r.createdAt).toLocaleString('id-ID')}</td>
            <td className="ac-row-actions"><button title="Lihat rincian" aria-label={`Lihat rekonsiliasi ${r.statementDate}`} onClick={() => setOpen(r)}><Eye size={15} /></button>
              {r.isLatest && canUndo && <button title="Batalkan rekonsiliasi terakhir" aria-label={`Batalkan rekonsiliasi ${r.statementDate}`} onClick={() => doUndo(r)}><Undo2 size={15} /></button>}</td></tr>)}
          {rows && rows.length === 0 && <tr><td colSpan={5} className="ac-muted">Belum ada rekonsiliasi untuk akun ini.</td></tr>}
        </tbody></table></div>
    </div>
    {open && <Modal wide title={`Rekonsiliasi per ${open.statementDate}`} onClose={() => setOpen(null)}><DetailBody id={open._id} onClose={() => setOpen(null)} /></Modal>}
  </>;
}

function DetailBody({ id, onClose }: { id: string; onClose: () => void }) {
  const rows = useQuery(api.reconciliation.detail, { reconciliationId: id as any }) as Line[] | undefined;
  return <div className="ac-form">
    <table className="ac-lines"><thead><tr><th>Tanggal</th><th>Nomor</th><th>Keterangan</th><th style={RT}>Masuk</th><th style={RT}>Keluar</th></tr></thead>
      <tbody>
        {rows === undefined && <tr><td colSpan={5} className="ac-muted">Memuat…</td></tr>}
        {rows?.map(r => <tr key={r.lineId}><td>{r.date}</td><td><code>{r.number}</code></td><td>{r.memo}</td>
          <td style={RT}>{r.debitMinor ? formatRupiah(r.debitMinor) : '-'}</td><td style={RT}>{r.creditMinor ? formatRupiah(r.creditMinor) : '-'}</td></tr>)}
      </tbody></table>
    <div className="ac-actions"><button type="button" className="ac-btn" onClick={onClose}>Tutup</button></div>
  </div>;
}
