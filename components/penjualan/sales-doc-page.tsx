'use client';
import { useMemo, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { formatRupiah, parseRupiah, parseQuantityMilli, formatQuantityMilli, formatPercentBp } from '@/lib/format';
import { computeLine, DOC_STATUS_LABEL, DocType } from '@/convex/salesMath';
import { addDays } from '@/convex/salesMath';
import { useCan } from '../me-context';
import { Modal } from '../modal';
import { Plus, Pencil, Trash2, Eye, Send, CheckCircle2, ArrowRightCircle, Ban, FileCheck2, Search } from 'lucide-react';

const META: Record<DocType, { resource: string; title: string; noun: string; newLabel: string; dueLabel: string; desc: string }> = {
  quotation: { resource: 'penjualan.penawaran', title: 'Penawaran Penjualan', noun: 'penawaran', newLabel: 'Penawaran Baru', dueLabel: 'Berlaku sampai', desc: 'Penawaran harga ke pelanggan. Tidak membuat jurnal.' },
  order: { resource: 'penjualan.pesanan', title: 'Pesanan Penjualan', noun: 'pesanan', newLabel: 'Pesanan Baru', dueLabel: 'Tanggal kirim', desc: 'Pesanan dari pelanggan. Tidak membuat jurnal.' },
  invoice: { resource: 'penjualan.faktur', title: 'Faktur Penjualan', noun: 'faktur', newLabel: 'Faktur Baru', dueLabel: 'Jatuh tempo', desc: 'Faktur yang diposting menjadi jurnal otomatis: Piutang, Pendapatan, PPN; barang persediaan juga mengurangi stok dan menjurnal HPP.' },
};
type Doc = { _id: string; number: string; date: string; dueDate?: string; status: string; totalMinor: number; paidMinor?: number; contactName: string; reference?: string };
type Opts = { customers: { id: string; code: string; name: string; paymentTermDays: number }[]; items: { id: string; sku: string; name: string; unit: string; itemType: string; trackInventory: boolean; salesPriceMinor: number }[]; taxCodes: { id: string; code: string; name: string; rateBasisPoints: number }[]; warehouses: { id: string; code: string; name: string }[]; defaults?: { warehouseId: string | null; taxCodeId: string | null } };
const today = () => new Date().toLocaleDateString('sv-SE');

export function SalesDocPage({ type }: { type: DocType }) {
  const m = META[type]; const { can } = useCan();
  const rows = useQuery(api.sales.list, { type }) as Doc[] | undefined;
  const setStatus = useMutation(api.sales.setStatus), convert = useMutation(api.sales.convert);
  const post = useMutation(api.sales.post), voidInv = useMutation(api.sales.voidInvoice), remove = useMutation(api.sales.remove);
  const [editor, setEditor] = useState<{ id: string | null; readOnly: boolean } | null>(null);
  const [q, setQ] = useState(''); const [status, setStatusFilter] = useState('semua');
  const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const cC = can(m.resource, 'create'), cU = can(m.resource, 'update'), cD = can(m.resource, 'delete');
  const nextType = type === 'quotation' ? 'order' : type === 'order' ? 'invoice' : null;
  const canConvert = nextType && cU && can(META[nextType].resource, 'create');

  async function act(fn: () => Promise<unknown>, ok?: (r: any) => string) {
    setError(''); setNotice('');
    try { const r = await fn(); if (ok) setNotice(ok(r)); } catch (e) { setError(errorMessage(e)); }
  }
  const filtered = useMemo(() => (rows ?? []).filter(r =>
    (status === 'semua' || r.status === status) &&
    (!q.trim() || `${r.number} ${r.contactName} ${r.reference ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()))), [rows, q, status]);
  const statuses = Array.from(new Set((rows ?? []).map(r => r.status)));

  return (
    <>
      <div className="page-heading"><div><div className="eyebrow">PENJUALAN</div><h1>{m.title}</h1><p>{m.desc}</p></div>
        <div className="heading-actions">{cC && <button className="primary-btn" onClick={() => setEditor({ id: null, readOnly: false })}><Plus size={16} /> {m.newLabel}</button>}</div></div>
      {error && <div className="ac-error" role="alert">{error}</div>}
      {notice && <div className="ac-ok">{notice}</div>}
      <div className="panel table-panel">
        <div className="ac-toolbar">
          <label className="table-search"><Search size={15} /><input value={q} onChange={e => setQ(e.target.value)} placeholder={`Cari nomor atau pelanggan…`} aria-label={`Cari ${m.noun}`} /></label>
          <select className="ac-filter" value={status} onChange={e => setStatusFilter(e.target.value)} aria-label="Filter status">
            <option value="semua">Semua status</option>{statuses.map(s => <option key={s} value={s}>{DOC_STATUS_LABEL[s] ?? s}</option>)}</select>
        </div>
        <div className="ac-table-wrap"><table className="ac-table">
          <thead><tr><th>Nomor</th><th>Tanggal</th><th>Pelanggan</th><th>{m.dueLabel}</th><th style={{ textAlign: 'right' }}>Total</th>{type === 'invoice' && <th style={{ textAlign: 'right' }}>Sisa</th>}<th>Status</th><th style={{ width: 190 }}>Aksi</th></tr></thead>
          <tbody>
            {rows === undefined && <tr><td colSpan={8} className="ac-muted">Memuat…</td></tr>}
            {filtered.map(r => (
              <tr key={r._id}>
                <td><code>{r.number}</code>{r.reference && <div className="ac-sub">Ref: {r.reference}</div>}</td>
                <td>{r.date}</td><td><b>{r.contactName}</b></td><td>{r.dueDate || '-'}</td>
                <td style={{ textAlign: 'right' }}>{formatRupiah(r.totalMinor)}</td>
                {type === 'invoice' && <td style={{ textAlign: 'right' }}>{r.status === 'posted' ? formatRupiah(r.totalMinor - (r.paidMinor ?? 0)) : '-'}</td>}
                <td><span className={'ac-status st-' + r.status}>{DOC_STATUS_LABEL[r.status] ?? r.status}</span></td>
                <td className="ac-row-actions">
                  <button title="Lihat" aria-label={`Lihat ${r.number}`} onClick={() => setEditor({ id: r._id, readOnly: true })}><Eye size={15} /></button>
                  {r.status === 'draft' && cU && <button title="Ubah" aria-label={`Ubah ${r.number}`} onClick={() => setEditor({ id: r._id, readOnly: false })}><Pencil size={15} /></button>}
                  {type === 'quotation' && r.status === 'draft' && cU && <button title="Tandai terkirim" onClick={() => act(() => setStatus({ id: r._id as any, to: 'sent' }))}><Send size={15} /></button>}
                  {type === 'quotation' && r.status === 'sent' && cU && <button title="Tandai disetujui" onClick={() => act(() => setStatus({ id: r._id as any, to: 'accepted' }))}><CheckCircle2 size={15} /></button>}
                  {type === 'order' && r.status === 'draft' && cU && <button title="Konfirmasi pesanan" onClick={() => act(() => setStatus({ id: r._id as any, to: 'confirmed' }))}><CheckCircle2 size={15} /></button>}
                  {canConvert && ((type === 'quotation' && ['sent', 'accepted'].includes(r.status)) || (type === 'order' && r.status === 'confirmed')) &&
                    <button title={`Buat ${META[nextType!].noun}`} onClick={() => act(() => convert({ id: r._id as any }), x => `${META[nextType!].title} ${x.number} dibuat sebagai draf.`)}><ArrowRightCircle size={15} /></button>}
                  {type === 'invoice' && r.status === 'draft' && cU && <button title="Posting (buat jurnal)" onClick={() => act(async () => { if (!confirm(`Posting ${r.number}? Jurnal akan dibuat dan faktur tidak dapat diubah lagi.`)) return; await post({ id: r._id as any }); }, () => `${r.number} diposting.`)}><FileCheck2 size={15} /></button>}
                  {type === 'invoice' && r.status === 'posted' && cU && <button title="Batalkan (jurnal pembalik)" onClick={() => act(async () => { const why = prompt(`Alasan membatalkan ${r.number}?`); if (!why) return; await voidInv({ id: r._id as any, reason: why }); }, () => `${r.number} dibatalkan dengan jurnal pembalik.`)}><Ban size={15} /></button>}
                  {type !== 'invoice' && ['draft', 'sent', 'accepted', 'confirmed'].includes(r.status) && r.status !== 'draft' && cU && <button title="Batalkan" onClick={() => act(async () => { if (!confirm(`Batalkan ${r.number}?`)) return; await setStatus({ id: r._id as any, to: 'cancelled' }); })}><Ban size={15} /></button>}
                  {r.status === 'draft' && cD && <button title="Hapus draf" aria-label={`Hapus ${r.number}`} onClick={() => act(async () => { if (!confirm(`Hapus draf ${r.number}?`)) return; await remove({ id: r._id as any }); })}><Trash2 size={15} /></button>}
                </td>
              </tr>))}
            {rows && filtered.length === 0 && <tr><td colSpan={8} className="ac-muted">{rows.length === 0 ? `Belum ada ${m.noun}.` : `Tidak ada ${m.noun} yang cocok.`}</td></tr>}
          </tbody></table></div>
        <div className="ac-pager"><span>{filtered.length} dokumen{rows && rows.length >= 500 ? ' (500 terbaru)' : ''}</span></div>
      </div>
      {editor && <Modal wide title={editor.readOnly ? `${m.title}` : editor.id ? `Ubah ${m.title}` : m.newLabel} onClose={() => setEditor(null)}>
        <DocEditor type={type} id={editor.id} readOnly={editor.readOnly} onClose={() => setEditor(null)} onSaved={n => { setEditor(null); setNotice(`${m.title} ${n} disimpan sebagai draf.`); }} /></Modal>}
    </>
  );
}

type L = { key: number; itemId: string; description: string; qty: string; price: string; discount: string; taxCodeId: string };
let seq = 1;
const blank = (taxCodeId = ''): L => ({ key: seq++, itemId: '', description: '', qty: '1', price: '', discount: '', taxCodeId });

function DocEditor({ type, id, readOnly, onClose, onSaved }: { type: DocType; id: string | null; readOnly: boolean; onClose: () => void; onSaved: (n: string) => void }) {
  const m = META[type];
  const opts = useQuery(api.sales.formOptions, { type }) as Opts | undefined;
  const existing = useQuery(api.sales.get, id ? { id: id as any } : 'skip') as any;
  if (!opts || (id && existing === undefined)) return <p className="ac-muted">Memuat…</p>;
  return <EditorBody type={type} id={id} readOnly={readOnly} opts={opts} existing={existing} m={m} onClose={onClose} onSaved={onSaved} />;
}

function EditorBody({ type, id, readOnly, opts, existing, m, onClose, onSaved }: { type: DocType; id: string | null; readOnly: boolean; opts: Opts; existing: any; m: typeof META[DocType]; onClose: () => void; onSaved: (n: string) => void }) {
  const create = useMutation(api.sales.create), update = useMutation(api.sales.update);
  const [contactId, setContactId] = useState<string>(existing?.contactId ?? '');
  const [date, setDate] = useState<string>(existing?.date ?? today());
  const [dueDate, setDueDate] = useState<string>(existing?.dueDate ?? '');
  const [warehouseId, setWarehouseId] = useState<string>(existing?.warehouseId ?? (opts.warehouses.length === 1 ? opts.warehouses[0].id : (opts.defaults?.warehouseId ?? '')));
  const [memo, setMemo] = useState<string>(existing?.memo ?? ''); const [reference, setReference] = useState<string>(existing?.reference ?? '');
  const [lines, setLines] = useState<L[]>(() => existing ? existing.lines.map((l: any): L => ({
    key: seq++, itemId: l.itemId ?? '', description: l.description, qty: formatQuantityMilli(l.quantityMilli).replaceAll('.', ''),
    price: String(l.unitPriceMinor), discount: l.discountMinor ? String(l.discountMinor) : '', taxCodeId: l.taxCodeId ?? '' })) : [blank(opts.defaults?.taxCodeId ?? '')]);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const rate = (tid: string) => opts.taxCodes.find(t => t.id === tid)?.rateBasisPoints ?? 0;
  const ro = readOnly;
  const hasStockLine = lines.some(l => opts.items.find(i => i.id === l.itemId)?.trackInventory);

  const calc = useMemo(() => lines.map(l => {
    const qty = parseQuantityMilli(l.qty), price = parseRupiah(l.price), disc = parseRupiah(l.discount);
    if (qty === null || price === null || disc === null) return { err: 'Angka tidak valid' };
    try { return { r: computeLine({ quantityMilli: qty, unitPriceMinor: price, discountMinor: disc, taxRateBp: opts.taxCodes.find(t => t.id === l.taxCodeId)?.rateBasisPoints ?? 0 }), qty, price, disc }; }
    catch (e) { return { err: (e as Error).message }; }
  }), [lines, opts]);
  const totals = calc.reduce((t, c) => c.r ? { sub: t.sub + c.r.grossMinor, disc: t.disc + (c.disc ?? 0), tax: t.tax + c.r.taxMinor } : t, { sub: 0, disc: 0, tax: 0 });
  const total = totals.sub - totals.disc + totals.tax;

  const setLine = (key: number, patch: Partial<L>) => setLines(ls => ls.map(l => l.key === key ? { ...l, ...patch } : l));
  function pickItem(key: number, itemId: string) {
    const it = opts.items.find(i => i.id === itemId);
    setLine(key, it ? { itemId, description: it.name, price: String(it.salesPriceMinor) } : { itemId: '' });
  }
  function pickContact(cid: string) {
    setContactId(cid);
    if (type === 'invoice' && !dueDate) { const c = opts.customers.find(x => x.id === cid); if (c) setDueDate(addDays(date, c.paymentTermDays)); }
  }

  async function save() {
    setError('');
    if (!contactId) return setError('Pilih pelanggan.');
    const bad = calc.findIndex(c => c.err); if (bad >= 0) return setError(`Baris ${bad + 1}: ${calc[bad].err}`);
    const body = {
      contactId: contactId as any, warehouseId: (warehouseId || undefined) as any, date, dueDate: dueDate || undefined, memo, reference,
      lines: lines.map((l, i) => ({ itemId: (l.itemId || undefined) as any, description: l.description, quantityMilli: calc[i].qty!, unitPriceMinor: calc[i].price!, discountMinor: calc[i].disc!, taxCodeId: (l.taxCodeId || undefined) as any })),
    };
    setBusy(true);
    try {
      if (id) { await update({ id: id as any, ...body }); onSaved(existing.number); }
      else { const r = await create({ type, ...body }); onSaved(r.number); }
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  return (
    <div className="ac-form">
      {existing && <div className="ac-doc-head"><code>{existing.number}</code><span className={'ac-status st-' + existing.status}>{DOC_STATUS_LABEL[existing.status] ?? existing.status}</span></div>}
      <div className="ac-form-grid">
        <label className="full">Pelanggan<select value={contactId} disabled={ro} onChange={e => pickContact(e.target.value)}>
          <option value="">Pilih pelanggan…</option>{opts.customers.map(c => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</select></label>
        <label>Tanggal<input type="date" value={date} disabled={ro} onChange={e => setDate(e.target.value)} /></label>
        <label>{m.dueLabel}<input type="date" value={dueDate} disabled={ro} min={date} onChange={e => setDueDate(e.target.value)} /></label>
        {type !== 'quotation' && <label className="full">Gudang pengirim<select value={warehouseId} disabled={ro} onChange={e => setWarehouseId(e.target.value)}>
          <option value="">— Tidak ada —</option>{opts.warehouses.map(w => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}</select></label>}
        <label className="full">Referensi<input value={reference} disabled={ro} maxLength={80} onChange={e => setReference(e.target.value)} placeholder="No. PO pelanggan, dll." /></label>
      </div>
      {!ro && type !== 'quotation' && hasStockLine && !warehouseId && <p className="ac-hint">Ada barang persediaan. Pilih gudang pengirim agar faktur dapat diposting (stok berkurang dan HPP dijurnal).</p>}
      <div className="ac-lines-wrap"><table className="ac-lines">
        <thead><tr><th>Barang / Jasa</th><th>Deskripsi</th><th style={{ width: 80 }}>Jumlah</th><th style={{ width: 110 }}>Harga</th><th style={{ width: 100 }}>Diskon</th><th style={{ width: 110 }}>Pajak</th><th style={{ width: 120, textAlign: 'right' }}>Jumlah (Rp)</th>{!ro && <th style={{ width: 30 }} />}</tr></thead>
        <tbody>{lines.map((l, i) => (
          <tr key={l.key}>
            <td><select value={l.itemId} disabled={ro} onChange={e => pickItem(l.key, e.target.value)} aria-label={`Barang baris ${i + 1}`}><option value="">— Bebas —</option>{opts.items.map(it => <option key={it.id} value={it.id}>{it.sku} — {it.name}</option>)}</select></td>
            <td><input value={l.description} disabled={ro} maxLength={300} onChange={e => setLine(l.key, { description: e.target.value })} aria-label={`Deskripsi baris ${i + 1}`} /></td>
            <td><input value={l.qty} disabled={ro} inputMode="decimal" onChange={e => setLine(l.key, { qty: e.target.value })} aria-label={`Jumlah baris ${i + 1}`} /></td>
            <td><input value={l.price} disabled={ro} inputMode="numeric" onChange={e => setLine(l.key, { price: e.target.value })} aria-label={`Harga baris ${i + 1}`} /></td>
            <td><input value={l.discount} disabled={ro} inputMode="numeric" onChange={e => setLine(l.key, { discount: e.target.value })} aria-label={`Diskon baris ${i + 1}`} /></td>
            <td><select value={l.taxCodeId} disabled={ro} onChange={e => setLine(l.key, { taxCodeId: e.target.value })} aria-label={`Pajak baris ${i + 1}`}><option value="">Tanpa pajak</option>{opts.taxCodes.map(t => <option key={t.id} value={t.id}>{t.code} ({formatPercentBp(t.rateBasisPoints)})</option>)}</select></td>
            <td style={{ textAlign: 'right' }}>{calc[i].r ? formatRupiah(calc[i].r!.netMinor) : <span className="ac-err-s" title={calc[i].err}>!</span>}</td>
            {!ro && <td><button type="button" className="ac-x" disabled={lines.length === 1} onClick={() => setLines(ls => ls.filter(x => x.key !== l.key))} aria-label={`Hapus baris ${i + 1}`}><Trash2 size={14} /></button></td>}
          </tr>))}</tbody></table></div>
      {!ro && <div><button type="button" className="ac-btn" onClick={() => setLines(ls => [...ls, blank(opts.defaults?.taxCodeId ?? '')])}><Plus size={14} /> Tambah baris</button></div>}
      {opts.taxCodes.length === 0 && !ro && <p className="ac-hint">Belum ada kode PPN Keluaran aktif. Tambahkan di Pajak → Kode Pajak bila transaksi kena pajak.</p>}
      <div className="ac-totals">
        <div><span>Subtotal</span><b>{formatRupiah(totals.sub)}</b></div><div><span>Diskon</span><b>− {formatRupiah(totals.disc)}</b></div>
        <div><span>PPN</span><b>{formatRupiah(totals.tax)}</b></div><div className="grand"><span>Total</span><b>{formatRupiah(total)}</b></div>
      </div>
      <label>Catatan<textarea rows={2} value={memo} disabled={ro} maxLength={500} onChange={e => setMemo(e.target.value)} /></label>
      {error && <div className="ac-error" role="alert">{error}</div>}
      <div className="ac-actions"><button type="button" className="ac-btn" onClick={onClose}>{ro ? 'Tutup' : 'Batal'}</button>
        {!ro && <button type="button" className="ac-btn primary" disabled={busy} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan Draf'}</button>}</div>
    </div>
  );
}
