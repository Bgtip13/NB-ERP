'use client';
import { useState } from 'react';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { ReportDoc, safeFileName } from '@/lib/export/report-table';
import { buildXlsx } from '@/lib/export/xlsx';
import { buildPdf } from '@/lib/export/pdf';
import { downloadBytes, MIME } from '@/lib/export/download';
import { useCan } from './me-context';

const stamp = () => new Date().toLocaleString('sv-SE').slice(0, 16);

/** Metadata cetak (nama perusahaan, waktu, pengguna) untuk pembangun laporan. */
export function useExportMeta() {
  const { me } = useCan();
  return { company: me?.companyName ?? '', printedAt: stamp(), printedBy: me?.name };
}

/** Tombol Excel & PDF. `doc` null = data belum siap (tombol nonaktif). Data yang diekspor persis yang sedang tampil di layar. */
export function ExportButtons({ doc, fileBase }: { doc: ReportDoc | null; fileBase: string }) {
  const [error, setError] = useState('');
  function run(kind: 'xlsx' | 'pdf') {
    if (!doc) return; setError('');
    try {
      const now = new Date();
      const bytes = kind === 'xlsx' ? buildXlsx(doc, now) : buildPdf(doc, now);
      downloadBytes(bytes, `${safeFileName(fileBase)}.${kind}`, MIME[kind]);
    } catch (e) { setError(e instanceof Error ? e.message : 'Ekspor gagal.'); }
  }
  return <span className="ac-export" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginLeft: 'auto' }}>
    <button type="button" className="ac-btn" disabled={!doc} onClick={() => run('xlsx')} title="Unduh sebagai Excel (.xlsx)"><FileSpreadsheet size={14} /> Excel</button>
    <button type="button" className="ac-btn" disabled={!doc} onClick={() => run('pdf')} title="Unduh sebagai PDF"><FileText size={14} /> PDF</button>
    {error && <span className="ac-error" role="alert">{error}</span>}
  </span>;
}
