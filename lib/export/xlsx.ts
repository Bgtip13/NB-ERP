// Penulis .xlsx minimal (OOXML) tanpa dependensi: ZIP tanpa kompresi + CRC32. Angka disimpan sebagai angka sungguhan
// (bisa dijumlah di Excel) dan teks sebagai inlineStr — teks tidak pernah ditafsirkan sebagai rumus.
import { ReportDoc, Col, assertWellFormed, alignOf, numericValue } from './report-table';

const enc = new TextEncoder();
let CRC: Uint32Array | null = null;
export function crc32(data: Uint8Array): number {
  if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
  let c = 0xffffffff; for (let i = 0; i < data.length; i++) c = CRC[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** ZIP "store" (tanpa kompresi), nama berkas UTF-8. */
export function zipStore(files: { name: string; data: Uint8Array }[], when = new Date()): Uint8Array {
  const dosTime = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const dosDate = (Math.max(0, when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const chunks: Uint8Array[] = []; const central: Uint8Array[] = []; let offset = 0;
  const u16 = (v: DataView, o: number, n: number) => v.setUint16(o, n, true), u32 = (v: DataView, o: number, n: number) => v.setUint32(o, n >>> 0, true);
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data);
    const lh = new Uint8Array(30 + name.length), lv = new DataView(lh.buffer);
    u32(lv, 0, 0x04034b50); u16(lv, 4, 20); u16(lv, 6, 0x0800); u16(lv, 8, 0); u16(lv, 10, dosTime); u16(lv, 12, dosDate);
    u32(lv, 14, crc); u32(lv, 18, f.data.length); u32(lv, 22, f.data.length); u16(lv, 26, name.length); u16(lv, 28, 0); lh.set(name, 30);
    const ch = new Uint8Array(46 + name.length), cv = new DataView(ch.buffer);
    u32(cv, 0, 0x02014b50); u16(cv, 4, 20); u16(cv, 6, 20); u16(cv, 8, 0x0800); u16(cv, 10, 0); u16(cv, 12, dosTime); u16(cv, 14, dosDate);
    u32(cv, 16, crc); u32(cv, 20, f.data.length); u32(cv, 24, f.data.length); u16(cv, 28, name.length); u32(cv, 42, offset); ch.set(name, 46);
    chunks.push(lh, f.data); central.push(ch); offset += lh.length + f.data.length;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22), ev = new DataView(end.buffer);
  u32(ev, 0, 0x06054b50); u16(ev, 8, files.length); u16(ev, 10, files.length); u32(ev, 12, cdSize); u32(ev, 16, offset);
  const all = [...chunks, ...central, end]; const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let p = 0; for (const c of all) { out.set(c, p); p += c.length; } return out;
}

const esc = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const colLetter = (i: number) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
export const sheetName = (t: string) => t.replace(/[\[\]:*?\/\\]/g, ' ').trim().slice(0, 31) || 'Laporan';

/** Pendaftar gaya sel: kombinasi unik font/isian/garis/format angka/perataan → indeks cellXfs. */
class Styles {
  xfs: { font: number; fill: number; border: number; numFmt: number; h: string; indent: number }[] = [];
  xf(font: number, fill: number, border: number, numFmt: number, h = 'general', indent = 0): number {
    const i = this.xfs.findIndex(x => x.font === font && x.fill === fill && x.border === border && x.numFmt === numFmt && x.h === h && x.indent === indent);
    if (i >= 0) return i; this.xfs.push({ font, fill, border, numFmt, h, indent }); return this.xfs.length - 1;
  }
  xml(): string {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.###"/></numFmts>` +
      `<fonts count="4"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font><font><i/><sz val="9"/><color rgb="FF666666"/><name val="Calibri"/></font></fonts>` +
      `<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF3F6FB"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDDE5F2"/><bgColor indexed="64"/></patternFill></fill></fills>` +
      `<borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top style="thin"><color rgb="FF8793A8"/></top><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF8793A8"/></bottom><diagonal/></border></borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="${this.xfs.length}">` + this.xfs.map(x => `<xf numFmtId="${x.numFmt}" fontId="${x.font}" fillId="${x.fill}" borderId="${x.border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${x.h}"${x.indent ? ` indent="${x.indent}"` : ''} vertical="top"/></xf>`).join('') + `</cellXfs>` +
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
}

export function buildXlsx(doc: ReportDoc, when = new Date()): Uint8Array {
  assertWellFormed(doc);
  const st = new Styles(); st.xf(0, 0, 0, 0);                                  // xf 0 = baku
  const cols = doc.columns, nC = cols.length;
  const rowsXml: string[] = []; let r = 0; const widths = cols.map(c => c.header.length);
  const str = (c: number, text: string, s: number) => `<c r="${colLetter(c)}${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(text)}</t></is></c>`;
  const push = (cells: string[], ht?: number) => { rowsXml.push(`<row r="${r}"${ht ? ` ht="${ht}" customHeight="1"` : ''}>${cells.join('')}</row>`); };

  r++; push([str(0, doc.company, st.xf(1, 0, 0, 0))]);
  r++; push([str(0, doc.title, st.xf(2, 0, 0, 0))], 20);
  for (const s of doc.subtitle ?? []) { r++; push([str(0, s, st.xf(0, 0, 0, 0))]); }
  r++; rowsXml.push(`<row r="${r}"/>`);
  r++; const headerRow = r;
  push(cols.map((c, i) => str(i, c.header, st.xf(1, 3, 2, 0, alignOf(c) === 'right' ? 'right' : alignOf(c) === 'center' ? 'center' : 'left'))));

  for (const row of doc.rows) {
    r++;
    const style = row.style ?? 'normal';
    const font = style === 'normal' ? 0 : 1, fill = style === 'section' ? 2 : 0, border = style === 'total' || style === 'subtotal' ? 1 : 0;
    const cells: string[] = [];
    row.cells.forEach((v, i) => {
      const c: Col = cols[i]; const h = alignOf(c) === 'right' ? 'right' : alignOf(c) === 'center' ? 'center' : 'left';
      const indent = i === 0 ? row.indent ?? 0 : 0;
      if (typeof v === 'number') {
        const nfmt = c.kind === 'qty' ? 164 : 3;                                // 3 = #,##0
        cells.push(`<c r="${colLetter(i)}${r}" s="${st.xf(font, fill, border, nfmt, h, 0)}"><v>${numericValue(c, v)}</v></c>`);
        widths[i] = Math.max(widths[i], String(Math.abs(v)).length + 3);
      } else if (v !== null && v !== '') {
        cells.push(str(i, v, st.xf(font, fill, border, 0, h, indent)));
        if (!(style === 'section' && i === 0)) widths[i] = Math.max(widths[i], v.length + indent * 2);
      } else if (fill || border) cells.push(`<c r="${colLetter(i)}${r}" s="${st.xf(font, fill, border, 0, h, 0)}"/>`);
    });
    push(cells);
  }
  if (doc.notes?.length || doc.printedAt) {
    r++; rowsXml.push(`<row r="${r}"/>`);
    for (const n of doc.notes ?? []) { r++; push([str(0, n, st.xf(3, 0, 0, 0))]); }
    r++; push([str(0, `Dicetak ${doc.printedAt}${doc.printedBy ? ' oleh ' + doc.printedBy : ''}`, st.xf(3, 0, 0, 0))]);
  }

  const lastCol = colLetter(nC - 1);
  const colsXml = `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.min(60, Math.max(11, Math.ceil(w * 1.15)))}" customWidth="1"/>`).join('')}</cols>`;
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<dimension ref="A1:${lastCol}${r}"/>` +
    `<sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="${headerRow}" topLeftCell="A${headerRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="14"/>${colsXml}<sheetData>${rowsXml.join('')}</sheetData>` +
    `<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${nC > 6 ? 'landscape' : 'portrait'}" fitToHeight="0"/></worksheet>`;
  const files = [
    { name: '[Content_Types].xml', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: '_rels/.rels', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(sheetName(doc.title))}" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', text: st.xml() },
    { name: 'xl/worksheets/sheet1.xml', text: sheet },
  ];
  return zipStore(files.map(f => ({ name: f.name, data: enc.encode(f.text) })), when);
}
