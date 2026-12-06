'use client';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { errorMessage } from '@/lib/errors';
import { ACTION_LABEL, PermissionAction, PermissionEntry, RESOURCES, SECTIONS, normalizePermissions } from '@/convex/permissionCatalog';
import { useCan } from '../me-context';
import { Plus, Save, Trash2 } from 'lucide-react';

type Group = { _id: string; name: string; description?: string; modules: string[]; permissions: PermissionEntry[]; isSystem: boolean; userCount: number };
type Draft = { id: string | null; name: string; description: string; modules: Set<string>; perms: Map<string, PermissionEntry> };
const COLS: PermissionAction[] = ['create', 'update', 'delete', 'view'];  // urutan kolom seperti Accurate
const FLAG = { view: 'canView', create: 'canCreate', update: 'canUpdate', delete: 'canDelete' } as const;
const blank = (resource: string): PermissionEntry => ({ resource, canView: false, canCreate: false, canUpdate: false, canDelete: false });
const toDraft = (g: Group | null): Draft => ({
  id: g?._id ?? null, name: g?.name ?? '', description: g?.description ?? '', modules: new Set(g?.modules ?? []),
  perms: new Map((g?.permissions ?? []).map(p => [p.resource, { ...p }])),
});

export function AccessGroupsPage() {
  const { can } = useCan();
  const groups = useQuery(api.accessGroups.list) as Group[] | undefined;
  const create = useMutation(api.accessGroups.create); const update = useMutation(api.accessGroups.update); const remove = useMutation(api.accessGroups.remove);
  const [draft, setDraft] = useState<Draft>(toDraft(null));
  const [section, setSection] = useState(SECTIONS[0].key);
  const [error, setError] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const canEdit = draft.id ? can('perusahaan.akses_grup', 'update') : can('perusahaan.akses_grup', 'create');

  // Muat grup pertama saat data tiba (hanya bila belum ada yang dipilih / belum diubah).
  useEffect(() => { if (groups && !draft.id && !dirty && groups.length && !draft.name) { setDraft(toDraft(groups[0])); setSection(firstActive(groups[0])); } }, [groups]); // eslint-disable-line

  const rows = useMemo(() => RESOURCES.filter(r => r.section === section), [section]);
  const change = (fn: (d: Draft) => void) => { setDraft(d => { const n: Draft = { ...d, modules: new Set(d.modules), perms: new Map(d.perms) }; fn(n); return n; }); setDirty(true); setOk(''); };
  const entry = (res: string) => draft.perms.get(res) ?? blank(res);
  const toggle = (res: string, a: PermissionAction, value: boolean) => change(d => {
    const e = { ...entry(res), [FLAG[a]]: value } as PermissionEntry;
    if (a === 'view' && !value) { e.canCreate = false; e.canUpdate = false; e.canDelete = false; }
    if (a !== 'view' && value) e.canView = true;
    d.perms.set(res, e);
  });
  const toggleColumn = (a: PermissionAction, value: boolean) => rows.filter(r => r.actions.includes(a)).forEach(r => toggle(r.key, a, value));
  const colAll = (a: PermissionAction) => { const rs = rows.filter(r => r.actions.includes(a)); return rs.length > 0 && rs.every(r => entry(r.key)[FLAG[a]]); };

  async function save() {
    setError(''); setOk(''); setBusy(true);
    try {
      const permissions = normalizePermissions(Array.from(draft.perms.values()));
      const payload = { name: draft.name, description: draft.description || undefined, modules: Array.from(draft.modules), permissions };
      if (draft.id) await update({ id: draft.id as any, ...payload });
      else { const id = await create(payload); setDraft(d => ({ ...d, id: id as string })); }
      setDirty(false); setOk('Akses Grup tersimpan. Perubahan berlaku pada permintaan berikutnya.');
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  async function del() {
    if (!draft.id || !confirm(`Hapus Akses Grup “${draft.name}”?`)) return;
    setError('');
    try { await remove({ id: draft.id as any }); setDraft(toDraft(null)); setDirty(false); } catch (e) { setError(errorMessage(e)); }
  }
  const firstActive = (g: Group | null) => SECTIONS.find(x => g?.modules.includes(x.key))?.key ?? SECTIONS[0].key;
  const select = (id: string) => {
    if (dirty && !confirm('Perubahan belum disimpan. Lanjutkan?')) return;
    const g = groups?.find(x => x._id === id) ?? null; setDraft(toDraft(g)); setSection(firstActive(g)); setDirty(false); setError(''); setOk('');
  };

  return (
    <>
      <div className="page-heading"><div><div className="eyebrow">PENGATURAN</div><h1>Akses Grup</h1>
        <p>Atur modul yang aktif dan hak Lihat, Buat, Ubah, Hapus untuk setiap menu. Pengguna Operator mengikuti satu Akses Grup.</p></div></div>
      <div className="ag-toolbar">
        <select value={draft.id ?? ''} onChange={e => e.target.value ? select(e.target.value) : (setDraft(toDraft(null)), setDirty(false))} aria-label="Pilih Akses Grup">
          <option value="">— Akses Grup baru —</option>
          {groups?.map(g => <option key={g._id} value={g._id}>{g.name} ({g.userCount} pengguna)</option>)}
        </select>
        <button className="ac-btn" onClick={() => { if (!dirty || confirm('Perubahan belum disimpan. Lanjutkan?')) { setDraft(toDraft(null)); setDirty(false); setError(''); setOk(''); } }}><Plus size={14} /> Baru</button>
        <input className="ag-name" placeholder="Nama Akses Grup" value={draft.name} onChange={e => change(d => { d.name = e.target.value; })} maxLength={80} disabled={!canEdit} />
        <input className="ag-name" placeholder="Keterangan (opsional)" value={draft.description} onChange={e => change(d => { d.description = e.target.value; })} maxLength={200} disabled={!canEdit} />
        {canEdit && <button className="ac-btn primary" disabled={busy || !draft.name.trim()} onClick={save}><Save size={14} /> {busy ? 'Menyimpan…' : 'Simpan'}</button>}
        {draft.id && can('perusahaan.akses_grup', 'delete') && <button className="ac-btn danger" onClick={del}><Trash2 size={14} /> Hapus</button>}
      </div>
      {error && <div className="ac-error" role="alert">{error}</div>}{ok && <div className="ac-ok">{ok}</div>}
      <div className="ag-body">
        <nav className="ag-sections" aria-label="Modul">
          {SECTIONS.map(s => (
            <div key={s.key} className={'ag-section' + (section === s.key ? ' active' : '')}>
              <input type="checkbox" title="Aktifkan modul" aria-label={`Aktifkan ${s.label}`} checked={draft.modules.has(s.key)} disabled={!canEdit}
                onChange={e => change(d => { e.target.checked ? d.modules.add(s.key) : d.modules.delete(s.key); })} />
              <button onClick={() => setSection(s.key)}>{s.label}</button>
            </div>))}
        </nav>
        <div className="ag-matrix panel">
          <table className="ac-table">
            <thead><tr><th>Akses Menu</th>
              {COLS.map(a => <th key={a} className="ag-col"><label>{ACTION_LABEL[a]}<br /><input type="checkbox" disabled={!canEdit || !draft.modules.has(section)} checked={colAll(a)} onChange={e => toggleColumn(a, e.target.checked)} aria-label={`Semua ${ACTION_LABEL[a]}`} /></label></th>)}</tr></thead>
            <tbody>
              {!draft.modules.has(section) && <tr><td colSpan={5} className="ac-muted">Modul {SECTIONS.find(s => s.key === section)?.label} belum aktif. Centang kotak di daftar modul untuk mengaktifkannya.</td></tr>}
              {draft.modules.has(section) && rows.map(r => (
                <tr key={r.key}><td>{r.label}</td>
                  {COLS.map(a => <td key={a} className="ag-col">{r.actions.includes(a)
                    ? <input type="checkbox" disabled={!canEdit} checked={entry(r.key)[FLAG[a]]} onChange={e => toggle(r.key, a, e.target.checked)} aria-label={`${r.label} ${ACTION_LABEL[a]}`} /> : null}</td>)}</tr>))}
            </tbody></table>
        </div>
      </div>
    </>
  );
}
