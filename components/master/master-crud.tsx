'use client';
import { FormEvent, ReactNode, useMemo, useState } from 'react';
import { errorMessage } from '@/lib/errors';
import { Modal } from '../modal';
import { Plus, Pencil, Power, Trash2, Search, ChevronLeft, ChevronRight } from 'lucide-react';

export type FieldDef = {
  name: string; label: string;
  kind?: 'text' | 'textarea' | 'money' | 'qty' | 'number' | 'select';
  required?: boolean; options?: { value: string; label: string }[];
  hint?: string; full?: boolean; maxLength?: number; placeholder?: string;
  disabledOnEdit?: boolean; hidden?: (values: Values) => boolean;
};
export type Values = Record<string, string>;
export type ColumnDef<R> = { header: string; cell: (r: R) => ReactNode; align?: 'right'; width?: number };
type Row = { _id: string; isActive: boolean };

const PAGE_SIZE = 25;

export function MasterCrud<R extends Row>(p: {
  eyebrow: string; title: string; description: string; newLabel: string; noun: string;
  rows: R[] | undefined; columns: ColumnDef<R>[]; fields: FieldDef[];
  searchText: (r: R) => string; rowTitle: (r: R) => string;
  initialValues: (r: R | null) => Values;
  perms: { create: boolean; update: boolean; delete: boolean };
  onSave: (id: string | null, values: Values) => Promise<unknown>;
  onToggle: (r: R) => Promise<unknown>; onRemove: (r: R) => Promise<unknown>;
  headerExtra?: ReactNode; banner?: ReactNode; wide?: boolean;
}) {
  const [q, setQ] = useState(''); const [status, setStatus] = useState<'aktif' | 'semua' | 'nonaktif'>('aktif');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<R | 'new' | null>(null);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (p.rows ?? []).filter(r =>
      (status === 'semua' || (status === 'aktif') === r.isActive) && (!term || p.searchText(r).toLowerCase().includes(term)));
  }, [p, q, status]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const cur = Math.min(page, pages);
  const shown = filtered.slice((cur - 1) * PAGE_SIZE, cur * PAGE_SIZE);

  async function act(fn: () => Promise<unknown>) { setError(''); try { await fn(); } catch (e) { setError(errorMessage(e)); } }
  const colSpan = p.columns.length + 2;

  return (
    <>
      <div className="page-heading"><div><div className="eyebrow">{p.eyebrow.toUpperCase()}</div><h1>{p.title}</h1><p>{p.description}</p></div>
        <div className="heading-actions">{p.headerExtra}{p.perms.create &&
          <button className="primary-btn" onClick={() => { setError(''); setEditing('new'); }}><Plus size={16} /> {p.newLabel}</button>}</div></div>
      {p.banner}
      {error && !editing && <div className="ac-error" role="alert">{error}</div>}
      <div className="panel table-panel">
        <div className="ac-toolbar">
          <label className="table-search"><Search size={15} /><input value={q} onChange={e => { setQ(e.target.value); setPage(1); }} placeholder={`Cari ${p.noun}…`} aria-label={`Cari ${p.noun}`} /></label>
          <select className="ac-filter" value={status} onChange={e => { setStatus(e.target.value as typeof status); setPage(1); }} aria-label="Filter status">
            <option value="aktif">Aktif</option><option value="nonaktif">Nonaktif</option><option value="semua">Semua</option></select>
        </div>
        <div className="ac-table-wrap"><table className="ac-table">
          <thead><tr>{p.columns.map(c => <th key={c.header} style={{ textAlign: c.align, width: c.width }}>{c.header}</th>)}<th>Status</th><th style={{ width: 120 }}>Aksi</th></tr></thead>
          <tbody>
            {p.rows === undefined && <tr><td colSpan={colSpan} className="ac-muted">Memuat…</td></tr>}
            {shown.map(r => (
              <tr key={r._id}>
                {p.columns.map(c => <td key={c.header} style={{ textAlign: c.align }}>{c.cell(r)}</td>)}
                <td><span className={'ac-status ' + (r.isActive ? 'aktif' : 'nonaktif')}>{r.isActive ? 'Aktif' : 'Nonaktif'}</span></td>
                <td className="ac-row-actions">
                  {p.perms.update && <button title="Ubah" aria-label={`Ubah ${p.rowTitle(r)}`} onClick={() => { setError(''); setEditing(r); }}><Pencil size={15} /></button>}
                  {p.perms.update && <button title={r.isActive ? 'Nonaktifkan' : 'Aktifkan'} aria-label={`${r.isActive ? 'Nonaktifkan' : 'Aktifkan'} ${p.rowTitle(r)}`}
                    onClick={() => act(async () => { if (r.isActive && !confirm(`Nonaktifkan ${p.rowTitle(r)}?`)) return; await p.onToggle(r); })}><Power size={15} /></button>}
                  {p.perms.delete && <button title="Hapus" aria-label={`Hapus ${p.rowTitle(r)}`}
                    onClick={() => act(async () => { if (!confirm(`Hapus ${p.rowTitle(r)} secara permanen?`)) return; await p.onRemove(r); })}><Trash2 size={15} /></button>}
                </td>
              </tr>))}
            {p.rows && filtered.length === 0 && <tr><td colSpan={colSpan} className="ac-muted">{p.rows.length === 0 ? `Belum ada ${p.noun}.` : `Tidak ada ${p.noun} yang cocok.`}</td></tr>}
          </tbody></table></div>
        <div className="ac-pager"><span>{filtered.length} data</span>
          <span><button className="ac-btn" disabled={cur <= 1} onClick={() => setPage(cur - 1)} aria-label="Halaman sebelumnya"><ChevronLeft size={14} /></button>
            <span className="ac-page-no">Halaman {cur} / {pages}</span>
            <button className="ac-btn" disabled={cur >= pages} onClick={() => setPage(cur + 1)} aria-label="Halaman berikutnya"><ChevronRight size={14} /></button></span></div>
      </div>
      {editing && <Modal wide={p.wide} title={editing === 'new' ? p.newLabel : `Ubah ${p.title}`} onClose={() => setEditing(null)}>
        <RecordForm key={editing === 'new' ? 'new' : editing._id} fields={p.fields} isEdit={editing !== 'new'}
          initial={p.initialValues(editing === 'new' ? null : editing)} busy={busy} error={error}
          onCancel={() => setEditing(null)}
          onSubmit={async v => {
            setBusy(true); setError('');
            try { await p.onSave(editing === 'new' ? null : editing._id, v); setEditing(null); }
            catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
          }} /></Modal>}
    </>
  );
}

function RecordForm({ fields, initial, isEdit, busy, error, onSubmit, onCancel }: {
  fields: FieldDef[]; initial: Values; isEdit: boolean; busy: boolean; error: string;
  onSubmit: (v: Values) => void; onCancel: () => void;
}) {
  const [v, setV] = useState<Values>(initial);
  const set = (k: string, val: string) => setV(prev => ({ ...prev, [k]: val }));
  function submit(e: FormEvent) { e.preventDefault(); onSubmit(v); }
  return (
    <form onSubmit={submit} className="ac-form">
      <div className="ac-form-grid">
        {fields.filter(f => !f.hidden || !f.hidden(v)).map(f => {
          const id = 'f-' + f.name; const dis = isEdit && f.disabledOnEdit;
          return (
            <label key={f.name} htmlFor={id} className={f.full || f.kind === 'textarea' ? 'full' : ''}>
              {f.label}{f.required && <em aria-hidden> *</em>}
              {f.kind === 'select'
                ? <select id={id} value={v[f.name] ?? ''} required={f.required} disabled={dis} onChange={e => set(f.name, e.target.value)}>
                    <option value="">{f.required ? 'Pilih…' : '— Tidak ada —'}</option>
                    {f.options?.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
                : f.kind === 'textarea'
                  ? <textarea id={id} rows={2} value={v[f.name] ?? ''} maxLength={f.maxLength ?? 500} onChange={e => set(f.name, e.target.value)} />
                  : <input id={id} value={v[f.name] ?? ''} required={f.required} disabled={dis} maxLength={f.maxLength ?? 150} placeholder={f.placeholder}
                      inputMode={f.kind === 'money' || f.kind === 'number' ? 'numeric' : f.kind === 'qty' ? 'decimal' : undefined}
                      onChange={e => set(f.name, e.target.value)} />}
              {f.hint && <small className="ac-hint">{f.hint}</small>}
            </label>);
        })}
      </div>
      {error && <div className="ac-error" role="alert">{error}</div>}
      <div className="ac-actions"><button type="button" className="ac-btn" onClick={onCancel}>Batal</button>
        <button className="ac-btn primary" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</button></div>
    </form>
  );
}
