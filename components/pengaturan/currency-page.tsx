'use client';
import { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { useCan } from '../me-context';
import { Info } from 'lucide-react';

const R = 'perusahaan.mata_uang';
const COMMON = [
  { code: 'IDR', label: 'IDR — Rupiah Indonesia' },
  { code: 'USD', label: 'USD — Dolar Amerika Serikat' },
  { code: 'SGD', label: 'SGD — Dolar Singapura' },
  { code: 'MYR', label: 'MYR — Ringgit Malaysia' },
  { code: 'EUR', label: 'EUR — Euro' },
  { code: 'AUD', label: 'AUD — Dolar Australia' },
  { code: 'JPY', label: 'JPY — Yen Jepang' },
  { code: 'CNY', label: 'CNY — Yuan Tiongkok' },
];
type Base = { currency: string; hasTransactions: boolean; companyName: string | null };

/** Mata Uang: satu mata uang dasar untuk seluruh pembukuan; hanya dapat diubah sebelum ada transaksi. */
export function CurrencyPage() {
  const data = useQuery(api.currencies.get, {}) as Base | undefined;
  if (data === undefined) return <div className="panel" style={{ padding: 24 }}><p className="ac-muted">Memuat…</p></div>;
  return <CurrencyForm key={data.currency} data={data} />;
}

function CurrencyForm({ data }: { data: Base }) {
  const { can } = useCan();
  const save = useMutation(api.currencies.setBase);
  const [code, setCode] = useState(data.currency);
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
  const readOnly = !can(R, 'update') || data.hasTransactions;
  const options = COMMON.some(c => c.code === data.currency) ? COMMON : [{ code: data.currency, label: data.currency }, ...COMMON];
  const changed = code !== data.currency;

  async function doSave() {
    setError(''); setNotice('');
    if (!/^[A-Z]{3}$/.test(code)) return setError('Mata uang harus 3 huruf, mis. IDR.');
    setBusy(true);
    try { await save({ currency: code }); setNotice(`Mata uang dasar disimpan: ${code}.`); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  return <>
    <div className="page-heading"><div><div className="eyebrow">PENGATURAN</div><h1>Mata Uang</h1>
      <p>Seluruh nilai disimpan sebagai bilangan bulat dalam mata uang dasar ini. Mata uang transaksi asing dan kurs belum tersedia; jangan ubah setelah ada transaksi.</p></div></div>
    {error && <div className="ac-error" role="alert">{error}</div>}
    {notice && <div className="ac-ok">{notice}</div>}
    <div className="panel table-panel">
      <div className="ac-form" style={{ padding: 12 }}>
        <div className="ac-form-grid">
          <label>Mata uang dasar<select value={code} disabled={readOnly} onChange={e => setCode(e.target.value)} aria-label="Mata uang dasar">
            {options.map(c => <option key={c.code} value={c.code}>{c.label}</option>)}</select></label>
        </div>
        {data.hasTransactions
          ? <div className="ac-error"><Info size={14} /> Sudah ada transaksi atau jurnal, jadi mata uang dasar terkunci. Mata uang tidak dikonversi otomatis.</div>
          : !can(R, 'update')
            ? <p className="ac-hint">Anda hanya memiliki izin melihat mata uang dasar.</p>
            : <div className="ac-actions"><button type="button" className="ac-btn primary" disabled={busy || !changed}
              onClick={doSave}>{busy ? 'Menyimpan…' : 'Simpan'}</button></div>}
      </div>
    </div>
  </>;
}
