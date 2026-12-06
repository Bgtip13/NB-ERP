// Penulis PDF minimal tanpa dependensi: tabel berpaginasi dengan huruf standar Helvetica (WinAnsi), header tabel diulang
// per halaman, teks dibungkus, angka rata kanan, nomor halaman. Tidak ada gambar/huruf tersemat.
import { ReportDoc, Col, assertWellFormed, alignOf, displayCell } from './report-table';

// Lebar glyph Helvetica / Helvetica-Bold per 1000 em untuk ASCII 32–126 (dari metrik AFM standar).
const W_REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const W_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
const WIN: Record<string, number> = { '—': 0x97, '–': 0x96, '’': 0x92, '‘': 0x91, '“': 0x93, '”': 0x94, '…': 0x85, '•': 0x95, '€': 0x80 };

/** Ubah ke string Latin-1/WinAnsi (kode 0–255); karakter di luar jangkauan menjadi "?". */
export function toWinAnsi(s: string): string {
  let o = '';
  for (const ch of s.normalize('NFC')) {
    const c = ch.codePointAt(0)!;
    if (c === 9 || c === 10 || c === 13) o += ' ';
    else if (c >= 32 && c <= 126) o += ch;
    else if (c >= 160 && c <= 255) o += ch;
    else if (WIN[ch] !== undefined) o += String.fromCharCode(WIN[ch]);
    else o += '?';
  }
  return o;
}
export function textWidth(s: string, bold: boolean, size: number): number {
  const t = bold ? W_BOLD : W_REG; let w = 0;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); w += c >= 32 && c <= 126 ? t[c - 32] : c === 0x97 || c === 0x85 ? 1000 : c === 0x96 ? 556 : 556; }
  return (w * size) / 1000;
}
const pdfStr = (s: string) => '(' + s.replace(/[\\()]/g, m => '\\' + m).replace(/[\x00-\x1f]/g, ' ') + ')';
const num = (n: number) => (Math.round(n * 100) / 100).toString();

function wrap(text: string, maxW: number, bold: boolean, size: number): string[] {
  if (!text) return [''];
  const out: string[] = [];
  for (const para of text.split(/\n/)) {
    let line = '';
    for (const word of para.split(' ')) {
      const trial = line ? line + ' ' + word : word;
      if (textWidth(trial, bold, size) <= maxW) { line = trial; continue; }
      if (line) { out.push(line); line = ''; }
      if (textWidth(word, bold, size) <= maxW) { line = word; continue; }
      let chunk = '';                                                          // kata lebih lebar dari kolom: potong per karakter
      for (const ch of word) { if (textWidth(chunk + ch, bold, size) > maxW && chunk) { out.push(chunk); chunk = ''; } chunk += ch; }
      line = chunk;
    }
    out.push(line);
  }
  return out;
}

type Placed = { lines: string[][]; height: number; style: string; indent: number; raw: (string | number | null)[] };

export function buildPdf(doc: ReportDoc, when = new Date()): Uint8Array {
  assertWellFormed(doc);
  const cols = doc.columns, size = 8.5, lh = 10.8, padX = 3.5, padY = 2.6, margin = 36;
  const indentPt = 12;
  // Teks sudah dalam WinAnsi sejak awal agar pengukuran = yang digambar.
  const cell = (c: Col, v: string | number | null) => toWinAnsi(displayCell(c, v));
  const preferred = cols.map((c, i) => {
    let w = textWidth(toWinAnsi(c.header), true, size);
    for (const r of doc.rows) {
      const bold = (r.style ?? 'normal') !== 'normal';
      if ((r.style === 'section') && i === 0) continue;                         // judul seksi boleh melebar ke kolom lain
      w = Math.max(w, textWidth(cell(c, r.cells[i]), bold, size) + (i === 0 ? (r.indent ?? 0) * indentPt : 0));
    }
    return w + padX * 2;
  });
  const sumPref = preferred.reduce((a, b) => a + b, 0);
  const landscape = cols.length > 6 || sumPref > 595.28 - margin * 2;
  const PW = landscape ? 841.89 : 595.28, PH = landscape ? 595.28 : 841.89;
  const avail = PW - margin * 2;

  // Lebar kolom: kolom angka/tanggal ikut kebutuhan; kolom teks berbagi sisa dan boleh membungkus.
  const isText = cols.map(c => (c.kind ?? 'text') === 'text');
  const widths = preferred.slice();
  if (sumPref <= avail) {
    const extra = avail - sumPref, flex = widths.map((_, i): number => (isText[i] ? 1 : 0)), nFlex = flex.reduce((a, b) => a + b, 0);
    widths.forEach((_, i) => { widths[i] += nFlex ? (flex[i] / nFlex) * extra : (i === 0 ? extra : 0); });
  } else {
    const fixed = widths.reduce((s, w, i) => s + (isText[i] ? 0 : w), 0), textPref = widths.reduce((s, w, i) => s + (isText[i] ? w : 0), 0);
    const room = avail - fixed;
    if (textPref > 0 && room >= 40 * isText.filter(Boolean).length) widths.forEach((w, i) => { if (isText[i]) widths[i] = (w / textPref) * room; });
    else { const k = avail / sumPref; widths.forEach((w, i) => { widths[i] = w * k; }); }
  }
  const xs: number[] = []; widths.reduce((x, w, i) => { xs[i] = x; return x + w; }, margin);

  const place = (raw: (string | number | null)[], style: string, indent: number): Placed => {
    const bold = style !== 'normal';
    const lines = raw.map((v, i) => {
      const c = cols[i];
      if (style === 'section' && i === 0) return [toWinAnsi(String(v ?? ''))];  // judul seksi tidak dibungkus
      const avW = widths[i] - padX * 2 - (i === 0 ? indent * indentPt : 0);
      return wrap(cell(c, v), Math.max(10, avW), bold, size);
    });
    return { lines, height: Math.max(...lines.map(l => l.length)) * lh + padY * 2, style, indent, raw };
  };
  const header = place(cols.map(c => c.header), 'header', 0);
  const body = doc.rows.map(r => place(r.cells, r.style ?? 'normal', r.indent ?? 0));

  // Blok judul halaman pertama.
  const titleLines: { t: string; bold: boolean; size: number }[] = [
    { t: doc.company, bold: true, size: 11 }, { t: doc.title, bold: true, size: 15 }, ...(doc.subtitle ?? []).map(t => ({ t, bold: false, size: 9 })),
  ];
  const titleH = titleLines.reduce((s, l) => s + l.size * 1.5, 0) + 8;
  const footerH = 26, topY = PH - margin;
  const pages: { items: { p: Placed; y: number }[]; first: boolean }[] = [];
  let cur = { items: [] as { p: Placed; y: number }[], first: true };
  let y = topY - titleH - header.height;
  pages.push(cur);
  const limit = margin + footerH;
  for (const p of body) {
    if (y - p.height < limit && cur.items.length) {
      cur = { items: [], first: false }; pages.push(cur); y = topY - 14 - header.height;
    }
    y -= p.height; cur.items.push({ p, y });
  }
  const noteLines = [...(doc.notes ?? [])].flatMap(n => wrap(toWinAnsi(n), avail, false, 8));
  const noteNeeded = noteLines.length * 10 + 8;
  if (noteLines.length && y - noteNeeded < limit) { cur = { items: [], first: false }; pages.push(cur); y = topY - 14 - header.height; }
  const noteY = y - 8;

  // Pembangunan konten tiap halaman.
  const fontOf = (bold: boolean) => (bold ? '/F2' : '/F1');
  const txt = (x: number, yy: number, s: string, bold: boolean, sz: number, gray = false) =>
    `BT ${gray ? '0.4 g' : '0 g'} ${fontOf(bold)} ${num(sz)} Tf ${num(x)} ${num(yy)} Td ${pdfStr(s)} Tj ET\n`;
  const drawRow = (p: Placed, yBottom: number): string => {
    let out = ''; const bold = p.style !== 'normal';
    const top = yBottom + p.height;
    if (p.style === 'header') out += `0.87 0.9 0.95 rg ${num(margin)} ${num(yBottom)} ${num(avail)} ${num(p.height)} re f\n`;
    else if (p.style === 'section') out += `0.953 0.965 0.984 rg ${num(margin)} ${num(yBottom)} ${num(avail)} ${num(p.height)} re f\n`;
    if (p.style === 'total' || p.style === 'subtotal') out += `0.45 0.5 0.6 RG 0.7 w ${num(margin)} ${num(top)} m ${num(margin + avail)} ${num(top)} l S\n`;
    else out += `0.86 G 0.4 w ${num(margin)} ${num(yBottom)} m ${num(margin + avail)} ${num(yBottom)} l S\n`;
    p.lines.forEach((ls, i) => {
      const al = p.style === 'header' && alignOf(cols[i]) === 'left' ? 'left' : alignOf(cols[i]);
      ls.forEach((line, k) => {
        if (!line) return;
        const base = top - padY - lh * (k + 1) + (lh - size) / 2 + 1.5;
        const w = textWidth(line, bold, size); const ind = i === 0 ? p.indent * indentPt : 0;
        const x = al === 'right' ? xs[i] + widths[i] - padX - w : al === 'center' ? xs[i] + (widths[i] - w) / 2 : xs[i] + padX + ind;
        out += txt(x, base, line, bold, size);
      });
    });
    return out;
  };

  const total = pages.length;
  const stamp = toWinAnsi(`Dicetak ${doc.printedAt}${doc.printedBy ? ' oleh ' + doc.printedBy : ''}`);
  const streams = pages.map((pg, idx) => {
    let s = '';
    let yy = topY;
    if (pg.first) { for (const l of titleLines) { yy -= l.size * 1.5; s += txt(margin, yy, toWinAnsi(l.t), l.bold, l.size); } yy -= 8; }
    else { s += txt(margin, topY - 9, toWinAnsi(`${doc.title} (lanjutan)`), true, 9, true); yy = topY - 14; }
    s += drawRow(header, yy - header.height);
    for (const it of pg.items) s += drawRow(it.p, it.y);
    if (idx === total - 1) noteLines.forEach((n, k) => { s += txt(margin, noteY - 8 - k * 10, n, false, 8, true); });
    s += `0.8 G 0.5 w ${num(margin)} ${num(margin + 14)} m ${num(margin + avail)} ${num(margin + 14)} l S\n`;
    s += txt(margin, margin + 4, stamp, false, 7.5, true);
    const pn = `Halaman ${idx + 1} dari ${total}`; s += txt(margin + avail - textWidth(pn, false, 7.5), margin + 4, pn, false, 7.5, true);
    return s;
  });

  // Susun objek PDF.
  const objs: string[] = [];
  const add = (body: string) => { objs.push(body); return objs.length; };
  add('<< /Type /Catalog /Pages 2 0 R >>');                                     // 1
  add('');                                                                      // 2 (diisi setelah halaman diketahui)
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');       // 3
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');  // 4
  const d = (n: number) => String(n).padStart(2, '0');
  const cd = `D:${when.getFullYear()}${d(when.getMonth() + 1)}${d(when.getDate())}${d(when.getHours())}${d(when.getMinutes())}${d(when.getSeconds())}`;
  add(`<< /Title ${pdfStr(toWinAnsi(doc.title))} /Author ${pdfStr(toWinAnsi(doc.company))} /Producer (NB ERP) /CreationDate (${cd}) >>`); // 5
  const pageIds: number[] = [];
  streams.forEach(s => {
    const pid = objs.length + 1, cid = pid + 1;
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(PW)} ${num(PH)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${cid} 0 R >>`);
    add(`<< /Length ${s.length} >>\nstream\n${s}endstream`);
    pageIds.push(pid);
  });
  objs[1] = `<< /Type /Pages /Kids [${pageIds.map(i => i + ' 0 R').join(' ')}] /Count ${pageIds.length} >>`;

  let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'; const offsets: number[] = [];
  objs.forEach((b, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${b}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length); for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}
