'use client';
import { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { useCan } from '../me-context';

const R = 'perusahaan.info_perusahaan';
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const ZONES = ['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'];

type Company = {
  id: string; name: string; legalName: string; taxNumber: string; address: string; phone: string;
  email: string; currency: string; timezone: string; fiscalYearStartMonth: number;
};

/** Info Perusahaan: identitas yang tampil pada kop faktur, laporan, dan cetakan lain. */
export function CompanyPage() {
  const data = useQuery(api.company.get, {}) as Company | null | undefined;
  if (data === undefined) return <div className="panel" style={{ padding: 24 }}><p className="ac-muted">Memuat…</p></div>;
  if (data === null) return <div className="panel" style={{ padding: 24 }}><p className="ac-muted">Info perusahaan belum dibuat. Jalankan setup awal terlebih dahulu.</p></div>;
  return <CompanyForm key={data.id} data={data} />;
}

function CompanyForm({ data }: { data: Company }) {
  const { can } = useCan();
  const update = useMutation(api.company.update);
  const [f, setF] = useState<Omit<Company, 'id'>>(data);
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
  const readOnly = !can(R, 'update');

  const set = (k: keyof typeof f, v: string | number) => setF(prev => ({ ...prev, [k]: v }));

  async function save() {
    setError(''); setNotice('');
    if (!f.name.trim()) return setError('Nama perusahaan wajib diisi.');
    setBusy(true);
    try {
      await update({
        name: f.name, legalName: f.legalName, taxNumber: f.taxNumber, address: f.address,
        phone: f.phone, email: f.email, currency: f.currency, timezone: f.timezone,
        fiscalYearStartMonth: f.fiscalYearStartMonth,
      });
      setNotice('Info perusahaan disimpan.');
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  return <>
    <div className="page-heading"><div><div className="eyebrow">PENGATURAN</div><h1>Info Perusahaan</h1>
      <p>Identitas perusahaan untuk kop faktur, laporan, dan cetakan. NPWP 15 atau 16 digit. Ubah mata uang dasar dan bulan awal tahun buku sebelum ada transaksi.</p></div></div>
    {error && <div className="ac-error" role="alert">{error}</div>}
    {notice && <div className="ac-ok">{notice}</div>}
    <div className="panel table-panel">
      <div className="ac-form" style={{ padding: 12 }}>
        <div className="ac-form-grid">
          <label>Nama perusahaan<em aria-hidden> *</em><input value={f.name} maxLength={160} disabled={readOnly} onChange={e => set('name', e.target.value)} /></label>
          <label>Nama badan hukum<input value={f.legalName} maxLength={160} disabled={readOnly} onChange={e => set('legalName', e.target.value)} placeholder="mis. PT Nusantara Berkah" /></label>
          <label>NPWP<input value={f.taxNumber} maxLength={20} disabled={readOnly} inputMode="numeric" onChange={e => set('taxNumber', e.target.value)} placeholder="15 atau 16 digit" /></label>
          <label>Telepon<input value={f.phone} maxLength={60} disabled={readOnly} onChange={e => set('phone', e.target.value)} /></label>
          <label>Email<input value={f.email} maxLength={254} disabled={readOnly} onChange={e => set('email', e.target.value)} /></label>
          <label>Mata uang dasar<input value={f.currency} maxLength={3} disabled={readOnly} onChange={e => set('currency', e.target.value.toUpperCase())} placeholder="IDR" /></label>
          <label>Zona waktu<select value={f.timezone} disabled={readOnly} onChange={e => set('timezone', e.target.value)}>
            {ZONES.map(z => <option key={z} value={z}>{z}</option>)}
            {!ZONES.includes(f.timezone) && <option value={f.timezone}>{f.timezone}</option>}</select></label>
          <label>Bulan awal tahun buku<select value={String(f.fiscalYearStartMonth)} disabled={readOnly}
            onChange={e => set('fiscalYearStartMonth', Number(e.target.value))}>
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></label>
          <label className="full">Alamat<textarea rows={3} value={f.address} maxLength={500} disabled={readOnly} onChange={e => set('address', e.target.value)} /></label>
        </div>
        {readOnly ? <p className="ac-hint">Anda hanya memiliki izin melihat info perusahaan.</p> : <div className="ac-actions">
          <button type="button" className="ac-btn primary" disabled={busy} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan'}</button></div>}
      </div>
    </div>
  </>;
}
