'use client';
import { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { useCan } from '../me-context';
import { RotateCcw, Save } from 'lucide-react';

const R = 'perusahaan.penomoran';
type Row = {
  key: string; label: string; group: string; prefix: string; width: number;
  defaultPrefix: string; used: number; isCustom: boolean; nextPreview: string;
};

/** Penomoran: awalan & panjang nomor per jenis dokumen. Urutan nomor yang sudah berjalan tidak direset. */
export function NumberingPage() {
  const { can } = useCan();
  const rows = useQuery(api.numbering.list, {}) as Row[] | undefined;
  const update = useMutation(api.numbering.update), reset = useMutation(api.numbering.reset);
  const [draft, setDraft] = useState<Record<string, { prefix: string; width: string }>>({});
  const [error, setError] = useState(''); const [notice, setNotice] = useState('');   const [busy, setBusy] = useState('');

  if (rows === undefined) return <div className="panel" style={{ padding: 24 }}><p className="ac-muted">Memuat…</p></div>;
  const groups = Array.from(new Set(rows.map(r => r.group)));
  const prefixOf = (r: Row) => (draft[r.key]?.prefix ?? r.prefix).trim().toUpperCase();
  const widthOf = (r: Row) => Number(draft[r.key]?.width ?? r.width);
  const dirty = (r: Row) => prefixOf(r) !== r.prefix || widthOf(r) !== r.width;
  const readOnly = !can(R, 'update');

  async function save(r: Row) {
    setError(''); setNotice(''); setBusy(r.key);
    try {
      await update({ key: r.key, prefix: prefixOf(r), width: widthOf(r) });
      setNotice(`Penomoran ${r.label} disimpan.`);
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(''); }
  }
  async function restore(r: Row) {
    setError(''); setNotice(''); setBusy(r.key);
    try { await reset({ key: r.key }); setNotice(`Penomoran ${r.label} kembali ke bawaan.`); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(''); }
  }

  return <>
    <div className="page-heading"><div><div className="eyebrow">PENGATURAN</div><h1>Penomoran</h1>
      <p>Atur awalan dan panjang nomor tiap jenis dokumen, mis. <code>FKT-0001</code>. Nomor yang sudah terbit tidak berubah; pengaturan berlaku untuk nomor berikutnya. Pratinjau memakai urutan terakhir yang tercatat.</p></div></div>
    {error && <div className="ac-error" role="alert">{error}</div>}
    {notice && <div className="ac-ok">{notice}</div>}
    {groups.map(g => <div className="panel table-panel" key={g} style={{ marginBottom: 16 }}>
      <div className="panel-head" style={{ padding: '10px 12px' }}><h3>{g}</h3></div>
      <div className="ac-table-wrap"><table className="ac-table">
        <thead><tr><th>Jenis dokumen</th><th style={{ width: 120 }}>Awalan</th><th style={{ width: 110 }}>Panjang</th>
          <th>Terakhir</th><th>Nomor berikutnya</th><th style={{ width: 180 }}>Aksi</th></tr></thead>
        <tbody>
          {rows.filter(r => r.group === g).map(r => <tr key={r.key}>
            <td><b>{r.label}</b>{r.isCustom && <div className="ac-sub">disesuaikan</div>}</td>
            <td><input value={prefixOf(r)} maxLength={12} disabled={readOnly}
              onChange={e => setDraft(d => ({ ...d, [r.key]: { prefix: e.target.value, width: String(widthOf(r)) } }))}
              aria-label={`Awalan ${r.label}`} /></td>
            <td><input value={String(widthOf(r))} inputMode="numeric" disabled={readOnly}
              onChange={e => setDraft(d => ({ ...d, [r.key]: { prefix: prefixOf(r), width: e.target.value } }))}
              aria-label={`Panjang nomor ${r.label}`} /></td>
            <td>{r.used}</td>
            <td><code>{dirty(r) ? `${prefixOf(r) || '—'}-${'9'.repeat(Math.max(0, Math.min(8, widthOf(r) || 0)))}` : r.nextPreview}</code></td>
            <td className="ac-row-actions">
              {!readOnly && <>
                <button className="ac-btn" disabled={busy === r.key || !dirty(r)} onClick={() => save(r)} aria-label={`Simpan ${r.label}`}><Save size={14} /> Simpan</button>
                {r.isCustom && <button className="ac-btn" disabled={busy === r.key} onClick={() => restore(r)} aria-label={`Kembalikan ${r.label}`}><RotateCcw size={14} /></button>}
              </>}
            </td></tr>)}
        </tbody></table></div>
    </div>)}
    <div className="development-note"><span>Nomor jurnal otomatis (JV-, RV-) mengikuti nomor dokumen sumbernya, jadi tidak diatur di sini.</span></div>
  </>;
}
