'use client';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useConvex } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { formatRupiah } from '@/lib/format';
import { useCan } from '../me-context';
import { Modal } from '../modal';
import { Plus, Pencil, Trash2, Eye, Send, CheckCircle2, ArrowRightCircle, Ban, FileCheck2, Search, Undo2 } from 'lucide-react';
import { LineEditor, EditorLine, blankLine, lineFromSaved, useLineCalc, totalOf } from '../dokumen/line-editor';

const today = () => new Date().toLocaleDateString('sv-SE');

const META = {
  request: {
    title: 'Permintaan Pembelian', resource: 'pembelian.permintaan', prefix: 'PR', noun: 'permintaan',
    api: api.purchaseRequests, desc: 'Permintaan internal ke bagian pembelian. Tidak membuat jurnal; harga hanya perkiraan.',
  },
  receipt: {
    title: 'Penerimaan Barang', resource: 'pembelian.penerimaan_barang', prefix: 'PB', noun: 'penerimaan',
    api: api.goodsReceipts, desc: 'Barang masuk gudang sebelum faktur diterima. Posting: Dr Persediaan / Cr Barang Diterima Belum Difakturkan (2150).',
  },
  delivery: {
    title: 'Pengiriman Pesanan', resource: 'penjualan.pengiriman', prefix: 'SJ', noun: 'pengiriman',
    api: api.deliveries, desc: 'Surat jalan ke pelanggan. Posting: stok keluar dan Dr HPP / Cr Persediaan.',
  },
} as const;
type Kind = keyof typeof META;
const STATUS_LABEL: Record<string, string> = {
  draft: 'Draf', submitted: 'Diajukan', approved: 'Disetujui', converted: 'Sudah dipesan', cancelled: 'Dibatalkan',
  posted: 'Diposting', void: 'Dibatalkan (jurnal dibalik)',
};

type Row = { _id: string; number: string; date: string; status: string; totalMinor: number; contactName: string; reference?: string; warehouseName?: string; invoicedNumber?: string | null };

export function OperationalDocPage({ kind }: { kind: Kind }) {
  const m = META[kind]; const { can } = useCan();
  const rows = useQuery((m.api as any).list, {}) as Row[] | undefined;
  const [editor, setEditor] = useState<{ id: string | null; readOnly: boolean } | null>(null);
  const [q, setQ] = useState(''); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const cC = can(m.resource, 'create'), cU = can(m.resource, 'update'), cD = can(m.resource, 'delete');
  const setStatus = useMutation((m.api as any).setStatus);
  const convert = useMutation((m.api as any).convert);
  const post = useMutation((m.api as any).post);
  const voidDoc = useMutation(kind === 'receipt' ? (api.goodsReceipts as any).voidReceipt : (api.deliveries as any).voidDelivery);
  const remove = useMutation((m.api as any).remove);

  async function act(fn: () => Promise<unknown>, ok?: (r: any) => string) {
    setError(''); setNotice('');
    try { const r = await fn(); if (ok) setNotice(ok(r)); } catch (e) { setError(errorMessage(e)); }
  }
  const filtered = useMemo(() => (rows ?? []).filter(r => !q.trim() || `${r.number} ${r.contactName} ${r.reference ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())), [rows, q]);

  return (
    <>
      <div className="page-heading"><div><div className="eyebrow">DOKUMEN</div><h1>{m.title}</h1><p>{m.desc}</p></div>
        <div className="heading-actions">{cC && <button className="primary-btn" onClick={() => setEditor({ id: null, readOnly: false })}><Plus size={16} /> {m.title} Baru</button>}</div></div>
      {error && <div className="ac-error" role="alert">{error}</div>}
      {notice && <div className="ac-ok">{notice}</div>}
      <div className="panel table-panel">
        <div className="ac-toolbar">
          <label className="table-search"><Search size={15} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari nomor atau kontak…" aria-label={`Cari ${m.noun}`} /></label>
        </div>
        <div className="ac-table-wrap"><table className="ac-table">
          <thead><tr><th>Nomor</th><th>Tanggal</th><th>{kind === 'delivery' ? 'Pelanggan' : 'Pemasok'}</th><th>Gudang</th><th style={{ textAlign: 'right' }}>Nilai</th><th>Status</th><th style={{ width: 200 }}>Aksi</th></tr></thead>
          <tbody>
            {rows === undefined && <tr><td colSpan={7} className="ac-muted">Memuat…</td></tr>}
            {filtered.map(r => (
              <tr key={r._id}>
                <td><code>{r.number}</code>{r.reference && <div className="ac-sub">Ref: {r.reference}</div>}{r.invoicedNumber && <div className="ac-sub">Faktur: {r.invoicedNumber}</div>}</td>
                <td>{r.date}</td><td><b>{r.contactName}</b></td><td>{r.warehouseName ?? '-'}</td>
                <td style={{ textAlign: 'right' }}>{formatRupiah(r.totalMinor)}</td>
                <td><span className={'ac-status st-' + r.status}>{STATUS_LABEL[r.status] ?? r.status}</span></td>
                <td className="ac-row-actions">
                  <button title="Lihat" aria-label={`Lihat ${r.number}`} onClick={() => setEditor({ id: r._id, readOnly: true })}><Eye size={15} /></button>
                  {r.status === 'draft' && cU && <button title="Ubah" aria-label={`Ubah ${r.number}`} onClick={() => setEditor({ id: r._id, readOnly: false })}><Pencil size={15} /></button>}
                  {kind === 'request' && r.status === 'draft' && cU && <button title="Ajukan" onClick={() => act(() => setStatus({ id: r._id, to: 'submitted' }), () => `${r.number} diajukan.`)}><Send size={15} /></button>}
                  {kind === 'request' && r.status === 'submitted' && cU && <button title="Setujui" onClick={() => act(() => setStatus({ id: r._id, to: 'approved' }), () => `${r.number} disetujui.`)}><CheckCircle2 size={15} /></button>}
                  {kind === 'request' && r.status === 'submitted' && cU && <button title="Kembalikan ke draf" onClick={() => act(() => setStatus({ id: r._id, to: 'draft' }))}><Undo2 size={15} /></button>}
                  {kind === 'request' && r.status === 'approved' && cU && can('pembelian.pesanan', 'create') &&
                    <button title="Buat Pesanan Pembelian" onClick={() => act(() => convert({ id: r._id }), x => `Pesanan ${x.number} dibuat sebagai draf.`)}><ArrowRightCircle size={15} /></button>}
                  {(kind === 'receipt' || kind === 'delivery') && r.status === 'draft' && cU &&
                    <button title="Posting" onClick={() => act(async () => { if (!confirm(`Posting ${r.number}? Stok dan jurnal dibuat.`)) return; await post({ id: r._id }); }, () => `${r.number} diposting.`)}><FileCheck2 size={15} /></button>}
                  {(kind === 'receipt' || kind === 'delivery') && r.status === 'posted' && cU && !r.invoicedNumber &&
                    <button title="Buat Faktur" onClick={() => act(() => convert({ id: r._id }), x => `Faktur ${x.number} dibuat sebagai draf.`)}><ArrowRightCircle size={15} /></button>}
                  {(kind === 'receipt' || kind === 'delivery') && r.status === 'posted' && cU &&
                    <button title="Batalkan (jurnal pembalik)" onClick={() => act(async () => { const why = prompt(`Alasan membatalkan ${r.number}?`); if (!why) return; await voidDoc({ id: r._id, reason: why }); }, () => `${r.number} dibatalkan.`)}><Ban size={15} /></button>}
                  {kind === 'request' && r.status !== 'converted' && r.status !== 'draft' && cU && <button title="Batalkan" onClick={() => act(async () => { if (!confirm(`Batalkan ${r.number}?`)) return; await setStatus({ id: r._id, to: 'cancelled' }); })}><Ban size={15} /></button>}
                  {r.status === 'draft' && cD && <button title="Hapus draf" aria-label={`Hapus ${r.number}`} onClick={() => act(async () => { if (!confirm(`Hapus draf ${r.number}?`)) return; await remove({ id: r._id }); })}><Trash2 size={15} /></button>}
                </td>
              </tr>))}
            {rows && filtered.length === 0 && <tr><td colSpan={7} className="ac-muted">{rows.length === 0 ? `Belum ada ${m.noun}.` : 'Tidak ada yang cocok.'}</td></tr>}
          </tbody></table></div>
      </div>
      {editor && <Modal wide title={`${m.title}`} onClose={() => setEditor(null)}>
        <Editor kind={kind} id={editor.id} readOnly={editor.readOnly} onClose={() => setEditor(null)} onSaved={n => { setEditor(null); setNotice(`${m.title} ${n} disimpan sebagai draf.`); }} />
      </Modal>}
    </>
  );
}

function Editor({ kind, id, readOnly, onClose, onSaved }: { kind: Kind; id: string | null; readOnly: boolean; onClose: () => void; onSaved: (n: string) => void }) {
  const m = META[kind];
  const opts = useQuery((m.api as any).formOptions, {}) as any;
  const existing = useQuery((m.api as any).get, id ? { id } : 'skip') as any;
  if (!opts || (id && existing === undefined)) return <p className="ac-muted">Memuat…</p>;
  return <EditorBody kind={kind} id={id} readOnly={readOnly} opts={opts} existing={existing} onClose={onClose} onSaved={onSaved} />;
}

function EditorBody({ kind, id, readOnly, opts, existing, onClose, onSaved }: { kind: Kind; id: string | null; readOnly: boolean; opts: any; existing: any; onClose: () => void; onSaved: (n: string) => void }) {
  const m = META[kind];
  const create = useMutation((m.api as any).create), update = useMutation((m.api as any).update);
  const convex = useConvex();
  const [contactId, setContactId] = useState<string>(existing?.contactId ?? '');
  const [warehouseId, setWarehouseId] = useState<string>(existing?.warehouseId ?? (opts.warehouses.length === 1 ? opts.warehouses[0].id : ''));
  const [date, setDate] = useState<string>(existing?.date ?? today());
  const [dueDate, setDueDate] = useState<string>(existing?.dueDate ?? '');
  const [reference, setReference] = useState<string>(existing?.reference ?? '');
  const [memo, setMemo] = useState<string>(existing?.memo ?? '');
  const [sourceId, setSourceId] = useState<string>(existing?.sourceId ?? '');
  const [addressId, setAddressId] = useState<string>(existing?.shippingAddressId ?? '');
  const [lines, setLines] = useState<EditorLine[]>(() => existing ? existing.lines.map(lineFromSaved) : [blankLine()]);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const calc = useLineCalc(lines);
  const ro = readOnly;
  const addresses = (opts.addresses ?? []).filter((a: any) => !contactId || a.contactId === contactId);

  // Baris pesanan sumber disalin saat pesanan dipilih, lalu boleh disesuaikan (jumlah diterima/dikirim).
  async function pickOrder(oid: string) {
    setSourceId(oid); setLines([blankLine()]);
    if (!oid) return;
    const o = (opts.orders ?? []).find((x: any) => x.id === oid);
    if (o?.contactId) setContactId(o.contactId);
    if (o?.warehouseId) setWarehouseId(o.warehouseId);
    try {
      const res: any = await convex.query(kind === 'receipt' ? (api.goodsReceipts as any).orderLines : (api.deliveries as any).orderLines, { orderId: oid });
      if (res?.contactId) setContactId(res.contactId);
      if (res?.warehouseId) setWarehouseId(res.warehouseId);
      if (res?.lines?.length) setLines(res.lines.map(lineFromSaved));
    } catch (e) { setError(errorMessage(e)); }
  }

  async function save() {
    setError('');
    if (!contactId) return setError(kind === 'delivery' ? 'Pilih pelanggan.' : 'Pilih pemasok.');
    if (!warehouseId) return setError('Pilih gudang.');
    if (kind === 'request' && !reference.trim()) return setError('Keterangan kebutuhan wajib diisi.');
    const bad = calc.findIndex(c => c.err); if (bad >= 0) return setError(`Baris ${bad + 1}: ${calc[bad].err}`);
    if (kind !== 'request' && lines.some(l => !l.itemId)) return setError('Setiap baris harus memilih barang.');
    const body: any = {
      contactId, warehouseId, date, memo, reference,
      lines: lines.map((l, i) => ({ itemId: (l.itemId || undefined) as any, description: l.description, quantityMilli: calc[i].qty!, unitPriceMinor: calc[i].price!, discountMinor: calc[i].disc! })),
    };
    if (kind === 'request') body.dueDate = dueDate || undefined;
    if (kind === 'delivery') body.shippingAddressId = (addressId || undefined) as any;
    if (kind !== 'request') body.sourceId = (sourceId || undefined) as any;
    setBusy(true);
    try {
      if (id) { await update({ id, ...body }); onSaved(existing.number); }
      else { const r = await create(body); onSaved(r.number); }
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  return (
    <div className="ac-form">
      {existing && <div className="ac-doc-head"><code>{existing.number}</code><span className={'ac-status st-' + existing.status}>{STATUS_LABEL[existing.status] ?? existing.status}</span></div>}
      <div className="ac-form-grid">
        <label className="full">{kind === 'delivery' ? 'Pelanggan' : 'Pemasok'}
          <select value={contactId} disabled={ro} onChange={e => setContactId(e.target.value)}>
            <option value="">Pilih…</option>{opts.contacts.map((c: any) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</select></label>
        <label>Tanggal<input type="date" value={date} disabled={ro} onChange={e => setDate(e.target.value)} /></label>
        <label>Gudang<select value={warehouseId} disabled={ro} onChange={e => setWarehouseId(e.target.value)}>
          <option value="">Pilih…</option>{opts.warehouses.map((w: any) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}</select></label>
        {kind === 'request' && <label>Dibutuhkan tanggal<input type="date" value={dueDate} disabled={ro} min={date} onChange={e => setDueDate(e.target.value)} /></label>}
        {kind !== 'request' && <label className="full">Dari {kind === 'receipt' ? 'Pesanan Pembelian' : 'Pesanan Penjualan'}
          <select value={sourceId} disabled={ro || !!existing} onChange={e => pickOrder(e.target.value)}>
            <option value="">— Tanpa pesanan —</option>{(opts.orders ?? []).map((o: any) => <option key={o.id} value={o.id}>{o.number}</option>)}</select></label>}
        {kind === 'delivery' && <label className="full">Alamat pengiriman
          <select value={addressId} disabled={ro} onChange={e => setAddressId(e.target.value)}>
            <option value="">— Alamat utama pelanggan —</option>{addresses.map((a: any) => <option key={a.id} value={a.id}>{a.label} — {a.city || a.address.slice(0, 40)}</option>)}</select></label>}
        <label className="full">{kind === 'request' ? 'Keterangan kebutuhan' : 'Referensi'}
          <input value={reference} disabled={ro} maxLength={120} onChange={e => setReference(e.target.value)} placeholder={kind === 'request' ? 'mis. Kebutuhan stok Desember' : 'No. surat jalan pemasok, dll.'} /></label>
      </div>
      <LineEditor items={opts.items} lines={lines} setLines={setLines} readOnly={ro} requireItem={kind !== 'request'} />
      <label>Catatan<textarea rows={2} value={memo} disabled={ro} maxLength={500} onChange={e => setMemo(e.target.value)} /></label>
      {!ro && <p className="ac-hint">Total saat ini {formatRupiah(totalOf(calc))}. {kind === 'request' ? 'Harga hanya perkiraan.' : 'Angka dihitung ulang di server saat disimpan.'}</p>}
      {error && <div className="ac-error" role="alert">{error}</div>}
      <div className="ac-actions"><button type="button" className="ac-btn" onClick={onClose}>{ro ? 'Tutup' : 'Batal'}</button>
        {!ro && <button type="button" className="ac-btn primary" disabled={busy} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan Draf'}</button>}</div>
    </div>
  );
}
