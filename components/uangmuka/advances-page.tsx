'use client';
import { useMemo, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { formatRupiah, parseRupiah } from '@/lib/format';
import { ADVANCE_KIND_LABEL, ADVANCE_STATUS_LABEL } from '@/convex/advanceMath';
import { useCan } from '../me-context';
import { Modal } from '../modal';
import { Plus, Eye, Ban, Search, FileInput, Undo2 } from 'lucide-react';

type Side = 'sales' | 'purchase';
const META: Record<Side, { resource: string; eyebrow: string; title: string; noun: string; newLabel: string; who: string; invoice: string; bankIn: string; refundBank: string; desc: string }> = {
  sales: { resource: 'penjualan.uang_muka', eyebrow: 'PENJUALAN', title: 'Uang Muka Penjualan', noun: 'uang muka', newLabel: 'Uang Muka Baru', who: 'Pelanggan', invoice: 'faktur penjualan', bankIn: 'Diterima di (kas/bank)', refundBank: 'Dikembalikan dari (kas/bank)',
    desc: 'Setoran di muka dari pelanggan. Jurnal: Kas/Bank (debit) dan Uang Muka Pelanggan (kredit); dipakai melunasi faktur penjualan atau dikembalikan.' },
  purchase: { resource: 'pembelian.uang_muka', eyebrow: 'PEMBELIAN', title: 'Uang Muka Pembelian', noun: 'uang muka', newLabel: 'Uang Muka Baru', who: 'Pemasok', invoice: 'faktur pembelian', bankIn: 'Dibayar dari (kas/bank)', refundBank: 'Dikembalikan ke (kas/bank)',
    desc: 'Pembayaran di muka kepada pemasok. Jurnal: Uang Muka Pemasok (debit) dan Kas/Bank (kredit); dipakai melunasi faktur pembelian atau dikembalikan pemasok.' },
};
type Row = { _id: string; number: string; date: string; status: string; totalMinor: number; contactId: string; contactName: string; accountName: string; reference?: string; consumedMinor: number; remainingMinor: number };
type Modal_ = { kind: 'new' } | { kind: 'view' | 'use' | 'refund'; row: Row };
const today = () => new Date().toLocaleDateString('sv-SE');
const R = { textAlign: 'right' as const };

export function AdvancesPage({ side }: { side: Side }) {
  const m = META[side]; const { can } = useCan();
  const rows = useQuery(api.advances.list, { side }) as Row[] | undefined;
  const opts = useQuery(api.advances.formOptions, { side }) as { ready: boolean; advanceAccount: string } | undefined;
  const ensure = useMutation(api.advances.ensureAccounts), voidDoc = useMutation(api.advances.voidDoc);
  const [modal, setModal] = useState<Modal_ | null>(null);
  const [q, setQ] = useState(''); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const cC = can(m.resource, 'create'), cU = can(m.resource, 'update'), canSetup = can('buku_besar.daftar_akun', 'create');
  const filtered = useMemo(() => (rows ?? []).filter(r => !q.trim() || `${r.number} ${r.contactName} ${r.reference ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())), [rows, q]);

  async function act(fn: () => Promise<unknown>, ok: string) { setError(''); setNotice(''); try { await fn(); setNotice(ok); } catch (e) { setError(errorMessage(e)); } }
  return (<>
    <div className="page-heading"><div><div className="eyebrow">{m.eyebrow}</div><h1>{m.title}</h1><p>{m.desc}</p></div>
      <div className="heading-actions">{cC && <button className="primary-btn" onClick={() => setModal({ kind: 'new' })}><Plus size={16} /> {m.newLabel}</button>}</div></div>
    {opts && !opts.ready && <div className="ac-code-box" style={{ marginBottom: 12 }}><span>Akun {opts.advanceAccount} belum ada di Daftar Akun.</span>
      {canSetup ? <button className="ac-btn primary" onClick={() => act(async () => { await ensure({}); }, 'Akun uang muka disiapkan.')}>Siapkan akun uang muka</button> : <span className="ac-muted">Minta administrator menyiapkannya.</span>}</div>}
    {error && <div className="ac-error" role="alert">{error}</div>}
    {notice && <div className="ac-ok">{notice}</div>}
    <div className="panel table-panel">
      <div className="ac-toolbar"><label className="table-search"><Search size={15} /><input value={q} onChange={e => setQ(e.target.value)} placeholder={`Cari nomor atau ${m.who.toLowerCase()}…`} aria-label={`Cari ${m.noun}`} /></label></div>
      <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th>Nomor</th><th>Tanggal</th><th>{m.who}</th><th>Kas/Bank</th><th style={R}>Jumlah</th><th style={R}>Terpakai/Kembali</th><th style={R}>Sisa</th><th>Status</th><th style={{ width: 130 }}>Aksi</th></tr></thead>
        <tbody>
          {rows === undefined && <tr><td colSpan={9} className="ac-muted">Memuat…</td></tr>}
          {filtered.map(r => <tr key={r._id}>
            <td><code>{r.number}</code>{r.reference && <div className="ac-sub">Ref: {r.reference}</div>}</td><td>{r.date}</td><td><b>{r.contactName}</b></td><td>{r.accountName}</td>
            <td style={R}>{formatRupiah(r.totalMinor)}</td><td style={R}>{formatRupiah(r.consumedMinor)}</td><td style={R}><b>{formatRupiah(r.remainingMinor)}</b></td>
            <td><span className={'ac-status st-' + r.status}>{ADVANCE_STATUS_LABEL[r.status] ?? r.status}</span></td>
            <td className="ac-row-actions">
              <button title="Lihat" aria-label={`Lihat ${r.number}`} onClick={() => setModal({ kind: 'view', row: r })}><Eye size={15} /></button>
              {r.status === 'posted' && r.remainingMinor > 0 && cU && <>
                <button title={`Pakai ke ${m.invoice}`} aria-label={`Pakai ${r.number}`} onClick={() => setModal({ kind: 'use', row: r })}><FileInput size={15} /></button>
                <button title="Kembalikan sisa" aria-label={`Kembalikan ${r.number}`} onClick={() => setModal({ kind: 'refund', row: r })}><Undo2 size={15} /></button></>}
              {r.status === 'posted' && r.consumedMinor === 0 && cU && <button title="Batalkan (jurnal pembalik)" aria-label={`Batalkan ${r.number}`}
                onClick={() => { const why = prompt(`Alasan membatalkan ${r.number}?`); if (why) act(() => voidDoc({ id: r._id as any, reason: why }), `${r.number} dibatalkan dengan jurnal pembalik.`); }}><Ban size={15} /></button>}
            </td></tr>)}
          {rows && filtered.length === 0 && <tr><td colSpan={9} className="ac-muted">{rows.length === 0 ? `Belum ada ${m.noun}.` : `Tidak ada ${m.noun} yang cocok.`}</td></tr>}
        </tbody></table></div>
      <div className="ac-pager"><span>{filtered.length} dokumen{rows && rows.length >= 500 ? ' (500 terbaru)' : ''}</span></div>
    </div>
    {modal && <Modal wide title={modal.kind === 'new' ? m.newLabel : modal.kind === 'use' ? `Pakai ${modal.row.number}` : modal.kind === 'refund' ? `Kembalikan ${modal.row.number}` : modal.row.number} onClose={() => setModal(null)}>
      {modal.kind === 'new' && <NewForm side={side} onClose={() => setModal(null)} onDone={n => { setModal(null); setNotice(`${m.title} ${n} diposting.`); }} />}
      {modal.kind === 'view' && <ViewBody side={side} id={modal.row._id} onClose={() => setModal(null)} onVoided={n => { setNotice(`${n} dibatalkan dengan jurnal pembalik.`); }} />}
      {modal.kind === 'use' && <UseForm side={side} row={modal.row} onClose={() => setModal(null)} onDone={n => { setModal(null); setNotice(`Pemakaian ${n} diposting.`); }} />}
      {modal.kind === 'refund' && <RefundForm side={side} row={modal.row} onClose={() => setModal(null)} onDone={n => { setModal(null); setNotice(`Pengembalian ${n} diposting.`); }} />}
    </Modal>}
  </>);
}

type Opts = { contacts: { id: string; code: string; name: string }[]; accounts: { id: string; code: string; name: string }[]; ready: boolean };
// Utamakan akun kas/bank standar (11xx) bila perusahaan belum memakai master Akun Kas & Bank.
const pickBanks = (a: Opts['accounts']) => { const b = a.filter(x => x.code.startsWith('11')); return b.length ? b : a; };

function NewForm({ side, onClose, onDone }: { side: Side; onClose: () => void; onDone: (n: string) => void }) {
  const m = META[side];
  const opts = useQuery(api.advances.formOptions, { side }) as Opts | undefined;
  const create = useMutation(api.advances.create);
  const [contactId, setContactId] = useState(''); const [accountId, setAccountId] = useState(''); const [date, setDate] = useState(today());
  const [amount, setAmount] = useState(''); const [reference, setReference] = useState(''); const [memo, setMemo] = useState('');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  if (!opts) return <p className="ac-muted">Memuat…</p>;
  async function save() {
    setError('');
    const n = parseRupiah(amount);
    if (!contactId) return setError(`Pilih ${m.who.toLowerCase()}.`);
    if (!accountId) return setError('Pilih akun kas/bank.');
    if (n === null || n <= 0) return setError('Jumlah harus lebih dari 0.');
    setBusy(true);
    try { const r = await create({ side, contactId: contactId as any, accountId: accountId as any, date, amountMinor: n, memo, reference }); onDone(r.number); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  return <div className="ac-form"><div className="ac-form-grid">
    <label className="full">{m.who}<select value={contactId} onChange={e => setContactId(e.target.value)}><option value="">Pilih {m.who.toLowerCase()}…</option>{opts.contacts.map(c => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</select></label>
    <label>Tanggal<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
    <label>Jumlah (Rp)<input value={amount} inputMode="numeric" onChange={e => setAmount(e.target.value)} /></label>
    <label className="full">{m.bankIn}<select value={accountId} onChange={e => setAccountId(e.target.value)}><option value="">Pilih akun…</option>{pickBanks(opts.accounts).map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}</select></label>
    <label className="full">Referensi<input value={reference} maxLength={80} onChange={e => setReference(e.target.value)} placeholder="No. bukti transfer / PO" /></label>
  </div>
  <label>Catatan<textarea rows={2} value={memo} maxLength={500} onChange={e => setMemo(e.target.value)} /></label>
  {error && <div className="ac-error" role="alert">{error}</div>}
  <div className="ac-actions"><button type="button" className="ac-btn" onClick={onClose}>Batal</button><button type="button" className="ac-btn primary" disabled={busy} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan & Posting'}</button></div></div>;
}

function UseForm({ side, row, onClose, onDone }: { side: Side; row: Row; onClose: () => void; onDone: (n: string) => void }) {
  const m = META[side];
  const open = useQuery(api.advances.openInvoices, { side, contactId: row.contactId as any }) as any[] | undefined;
  const applyAdvance = useMutation(api.advances.useAdvance);
  const [date, setDate] = useState(today()); const [memo, setMemo] = useState(''); const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const parsed = (open ?? []).map(i => ({ id: i.id as string, amount: parseRupiah(amounts[i.id] ?? ''), open: i.outstandingMinor as number }));
  const total = parsed.reduce((s, p) => s + (p.amount ?? 0), 0);
  const left = row.remainingMinor - total;
  async function save() {
    setError('');
    const bad = parsed.find(p => p.amount === null || p.amount > p.open);
    if (bad) return setError(bad.amount === null ? 'Ada jumlah yang tidak valid.' : 'Ada jumlah yang melebihi sisa tagihan.');
    if (left < 0) return setError('Total pemakaian melebihi sisa uang muka.');
    const allocations = parsed.filter(p => (p.amount ?? 0) > 0).map(p => ({ invoiceId: p.id as any, amountMinor: p.amount! }));
    if (!allocations.length) return setError(`Isi jumlah pada minimal satu ${m.invoice}.`);
    setBusy(true);
    try { const r = await applyAdvance({ advanceId: row._id as any, date, memo, allocations }); onDone(r.number); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  // "Pakai maksimal": sisa uang muka yang belum dialokasikan, dibatasi sisa tagihan faktur itu.
  const fill = (id: string, outstanding: number) => setAmounts(a => { const others = parsed.filter(p => p.id !== id).reduce((s, p) => s + (p.amount ?? 0), 0); return { ...a, [id]: String(Math.max(0, Math.min(outstanding, row.remainingMinor - others))) }; });
  return <div className="ac-form">
    <div className="ac-form-grid"><div><small>{m.who}</small><div><b>{row.contactName}</b></div></div><label>Tanggal<input type="date" value={date} min={row.date} onChange={e => setDate(e.target.value)} /></label></div>
    <table className="ac-lines"><thead><tr><th>Faktur</th><th>Jatuh tempo</th><th style={R}>Sisa tagihan</th><th style={{ width: 150 }}>Dipakai</th><th style={{ width: 70 }} /></tr></thead>
      <tbody>
        {open === undefined && <tr><td colSpan={5} className="ac-muted">Memuat…</td></tr>}
        {open?.map(i => <tr key={i.id}><td><code>{i.number}</code></td><td>{i.dueDate || '-'}</td><td style={R}>{formatRupiah(i.outstandingMinor)}</td>
          <td><input value={amounts[i.id] ?? ''} inputMode="numeric" aria-label={`Dipakai untuk ${i.number}`} onChange={e => setAmounts(a => ({ ...a, [i.id]: e.target.value }))} /></td>
          <td><button type="button" className="ac-btn" onClick={() => fill(i.id, i.outstandingMinor)}>Maks</button></td></tr>)}
        {open && open.length === 0 && <tr><td colSpan={5} className="ac-muted">Tidak ada {m.invoice} yang belum lunas untuk {m.who.toLowerCase()} ini.</td></tr>}
      </tbody></table>
    <div className="ac-totals"><div><span>Sisa uang muka</span><b>{formatRupiah(row.remainingMinor)}</b></div><div><span>Dipakai</span><b>{formatRupiah(total)}</b></div><div className="grand"><span>Sisa setelahnya</span><b>{formatRupiah(left)}</b></div></div>
    <label>Catatan<textarea rows={2} value={memo} maxLength={500} onChange={e => setMemo(e.target.value)} /></label>
    {error && <div className="ac-error" role="alert">{error}</div>}
    <div className="ac-actions"><button type="button" className="ac-btn" onClick={onClose}>Batal</button><button type="button" className="ac-btn primary" disabled={busy} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan & Posting'}</button></div></div>;
}

function RefundForm({ side, row, onClose, onDone }: { side: Side; row: Row; onClose: () => void; onDone: (n: string) => void }) {
  const m = META[side];
  const opts = useQuery(api.advances.formOptions, { side }) as Opts | undefined;
  const refund = useMutation(api.advances.refund);
  const [date, setDate] = useState(today()); const [accountId, setAccountId] = useState(''); const [amount, setAmount] = useState(String(row.remainingMinor)); const [memo, setMemo] = useState('');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  if (!opts) return <p className="ac-muted">Memuat…</p>;
  async function save() {
    setError('');
    const n = parseRupiah(amount);
    if (!accountId) return setError('Pilih akun kas/bank.');
    if (n === null || n <= 0) return setError('Jumlah harus lebih dari 0.');
    if (n > row.remainingMinor) return setError('Jumlah melebihi sisa uang muka.');
    setBusy(true);
    try { const r = await refund({ advanceId: row._id as any, accountId: accountId as any, date, amountMinor: n, memo }); onDone(r.number); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  return <div className="ac-form"><div className="ac-form-grid">
    <div><small>{m.who}</small><div><b>{row.contactName}</b></div></div><div><small>Sisa uang muka</small><div><b>{formatRupiah(row.remainingMinor)}</b></div></div>
    <label>Tanggal<input type="date" value={date} min={row.date} onChange={e => setDate(e.target.value)} /></label>
    <label>Jumlah (Rp)<input value={amount} inputMode="numeric" onChange={e => setAmount(e.target.value)} /></label>
    <label className="full">{m.refundBank}<select value={accountId} onChange={e => setAccountId(e.target.value)}><option value="">Pilih akun…</option>{pickBanks(opts.accounts).map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}</select></label>
  </div>
  <label>Catatan<textarea rows={2} value={memo} maxLength={500} onChange={e => setMemo(e.target.value)} /></label>
  {error && <div className="ac-error" role="alert">{error}</div>}
  <div className="ac-actions"><button type="button" className="ac-btn" onClick={onClose}>Batal</button><button type="button" className="ac-btn primary" disabled={busy} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan & Posting'}</button></div></div>;
}

function ViewBody({ side, id, onClose, onVoided }: { side: Side; id: string; onClose: () => void; onVoided: (n: string) => void }) {
  const d = useQuery(api.advances.get, { id: id as any }) as any;
  const voidDoc = useMutation(api.advances.voidDoc); const { can } = useCan();
  const [error, setError] = useState('');
  if (d === undefined) return <p className="ac-muted">Memuat…</p>;
  const cU = can(META[side].resource, 'update');
  async function doVoid(h: { id: string; number: string }) {
    setError('');
    const why = prompt(`Alasan membatalkan ${h.number}?`); if (!why) return;
    try { await voidDoc({ id: h.id as any, reason: why }); onVoided(h.number); } catch (e) { setError(errorMessage(e)); }
  }
  return <div className="ac-form">
    <div className="ac-doc-head"><code>{d.number}</code><span className={'ac-status st-' + d.status}>{ADVANCE_STATUS_LABEL[d.status] ?? d.status}</span></div>
    <div className="ac-form-grid">
      <div><small>{META[side].who}</small><div><b>{d.contactName}</b></div></div><div><small>Tanggal</small><div>{d.date}</div></div>
      <div><small>Kas/Bank</small><div>{d.accountName}</div></div><div><small>Referensi</small><div>{d.reference || '-'}</div></div>
    </div>
    <div className="ac-totals"><div><span>Jumlah</span><b>{formatRupiah(d.totalMinor)}</b></div><div><span>Terpakai/kembali</span><b>{formatRupiah(d.consumedMinor)}</b></div><div className="grand"><span>Sisa</span><b>{formatRupiah(d.remainingMinor)}</b></div></div>
    <table className="ac-lines"><thead><tr><th>Riwayat</th><th>Tanggal</th><th>Rincian</th><th style={R}>Jumlah</th><th>Status</th><th style={{ width: 40 }} /></tr></thead>
      <tbody>
        {d.history.map((h: any) => <tr key={h.id}><td><code>{h.number}</code><div className="ac-sub">{ADVANCE_KIND_LABEL[h.kind]}</div></td><td>{h.date}</td>
          <td>{h.invoices.map((i: any) => `${i.number} (${formatRupiah(i.amountMinor)})`).join(', ') || '-'}</td><td style={R}>{formatRupiah(h.totalMinor)}</td>
          <td><span className={'ac-status st-' + h.status}>{ADVANCE_STATUS_LABEL[h.status] ?? h.status}</span></td>
          <td>{h.status === 'posted' && cU && <button type="button" className="ac-x" title="Batalkan" aria-label={`Batalkan ${h.number}`} onClick={() => doVoid(h)}><Ban size={14} /></button>}</td></tr>)}
        {d.history.length === 0 && <tr><td colSpan={6} className="ac-muted">Belum dipakai atau dikembalikan.</td></tr>}
      </tbody></table>
    {d.memo && <p className="ac-sub">Catatan: {d.memo}</p>}
    {error && <div className="ac-error" role="alert">{error}</div>}
    <div className="ac-actions"><button type="button" className="ac-btn" onClick={onClose}>Tutup</button></div>
  </div>;
}
