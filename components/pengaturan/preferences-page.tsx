'use client';
import { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { useCan } from '../me-context';

const R = 'perusahaan.preferensi';
type Pref = { defaultWarehouseId: string | null; defaultSalesTaxCodeId: string | null; defaultPurchaseTaxCodeId: string | null; updatedAt: number | null };
type Opts = {
  warehouses: { id: string; code: string; name: string }[];
  taxCodes: { id: string; code: string; name: string; taxType: string }[];
};

/** Preferensi: nilai awal formulir dokumen. Berlaku untuk dokumen baru; dokumen lama tidak berubah. */
export function PreferencesPage() {
  const data = useQuery(api.preferences.get, {}) as Pref | undefined;
  const opts = useQuery(api.preferences.options, {}) as Opts | undefined;
  if (data === undefined || opts === undefined) return <div className="panel" style={{ padding: 24 }}><p className="ac-muted">Memuat…</p></div>;
  return <PreferencesForm key={String(data.updatedAt)} data={data} opts={opts} />;
}

function PreferencesForm({ data, opts }: { data: Pref; opts: Opts }) {
  const { can } = useCan();
  const update = useMutation(api.preferences.update);
  const [f, setF] = useState({
    defaultWarehouseId: data.defaultWarehouseId ?? '',
    defaultSalesTaxCodeId: data.defaultSalesTaxCodeId ?? '',
    defaultPurchaseTaxCodeId: data.defaultPurchaseTaxCodeId ?? '',
  });
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
  const readOnly = !can(R, 'update');
  const set = (k: keyof typeof f, v: string) => setF(prev => ({ ...prev, [k]: v }));
  const salesTax = opts.taxCodes.filter(t => t.taxType === 'ppn_keluaran');
  const purchaseTax = opts.taxCodes.filter(t => t.taxType === 'ppn_masukan');

  async function save() {
    setError(''); setNotice(''); setBusy(true);
    try {
      await update({
        defaultWarehouseId: (f.defaultWarehouseId || undefined) as any,
        defaultSalesTaxCodeId: (f.defaultSalesTaxCodeId || undefined) as any,
        defaultPurchaseTaxCodeId: (f.defaultPurchaseTaxCodeId || undefined) as any,
      });
      setNotice('Preferensi disimpan. Formulir dokumen baru akan memakai nilai ini.');
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  return <>
    <div className="page-heading"><div><div className="eyebrow">PENGATURAN</div><h1>Preferensi</h1>
      <p>Nilai awal untuk dokumen baru: gudang pengirim dan kode pajak pada baris barang. Formulir tetap dapat mengubahnya per dokumen, dan dokumen yang sudah dibuat tidak terpengaruh.</p></div></div>
    {error && <div className="ac-error" role="alert">{error}</div>}
    {notice && <div className="ac-ok">{notice}</div>}
    <div className="panel table-panel">
      <div className="ac-form" style={{ padding: 12 }}>
        <div className="ac-form-grid">
          <label>Gudang default<select value={f.defaultWarehouseId} disabled={readOnly} onChange={e => set('defaultWarehouseId', e.target.value)}>
            <option value="">— Tidak ada —</option>
            {opts.warehouses.map(w => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}</select></label>
          <label>Pajak default faktur penjualan<select value={f.defaultSalesTaxCodeId} disabled={readOnly} onChange={e => set('defaultSalesTaxCodeId', e.target.value)}>
            <option value="">Tanpa pajak</option>
            {salesTax.map(t => <option key={t.id} value={t.id}>{t.code} — {t.name}</option>)}</select></label>
          <label>Pajak default faktur pembelian<select value={f.defaultPurchaseTaxCodeId} disabled={readOnly} onChange={e => set('defaultPurchaseTaxCodeId', e.target.value)}>
            <option value="">Tanpa pajak</option>
            {purchaseTax.map(t => <option key={t.id} value={t.id}>{t.code} — {t.name}</option>)}</select></label>
        </div>
        <p className="ac-hint">Gudang default juga dipakai server bila dokumen dibuat tanpa gudang (mis. lewat API). Pajak default hanya mengisi baris baru di formulir.</p>
        {readOnly ? <p className="ac-hint">Anda hanya memiliki izin melihat preferensi.</p> : <div className="ac-actions">
          <button type="button" className="ac-btn primary" disabled={busy} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan'}</button></div>}
      </div>
    </div>
  </>;
}
