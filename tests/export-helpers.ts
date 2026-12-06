// Pembaca ZIP "store" dan CRC32 independen untuk memverifikasi berkas ekspor (tidak memakai kode penulis).
export function crc32Ref(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; }
  return (c ^ 0xffffffff) >>> 0;
}
export function readZip(bytes: Uint8Array): Record<string, { text: string; crcOk: boolean }> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); const out: Record<string, { text: string; crcOk: boolean }> = {};
  // Telusuri direktori pusat dari EOCD (22 byte terakhir, tanpa komentar).
  const eocd = bytes.length - 22;
  if (v.getUint32(eocd, true) !== 0x06054b50) throw new Error('EOCD tidak ditemukan');
  const n = v.getUint16(eocd + 10, true); let p = v.getUint32(eocd + 16, true);
  for (let i = 0; i < n; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('direktori pusat rusak');
    const crc = v.getUint32(p + 16, true), size = v.getUint32(p + 24, true), nl = v.getUint16(p + 28, true), off = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nl));
    const ln = v.getUint16(off + 26, true), le = v.getUint16(off + 28, true), start = off + 30 + ln + le;
    const data = bytes.subarray(start, start + size);
    out[name] = { text: new TextDecoder().decode(data), crcOk: crc32Ref(data) === crc && v.getUint32(off + 14, true) === crc };
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}
/** Teks mentah dari isi PDF (aliran konten) — cukup untuk memeriksa bahwa angka/teks tertulis. */
export const pdfText = (bytes: Uint8Array) => Array.from(bytes, b => String.fromCharCode(b)).join('');
export const pdfPages = (t: string) => (t.match(/\/Type \/Page /g) ?? []).length;
