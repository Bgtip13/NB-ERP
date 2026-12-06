'use client';
import { useMemo } from 'react';
import { computeLine } from '@/convex/salesMath';
import { formatRupiah, parseRupiah, parseQuantityMilli, formatQuantityMilli } from '@/lib/format';
import { Plus, Trash2 } from 'lucide-react';

export type EditorItem = { id: string; sku: string; name: string; unit: string; priceMinor: number };
export type EditorLine = { key: number; itemId: string; description: string; qty: string; price: string; discount: string };
let seq = 1;
export const blankLine = (l?: Partial<EditorLine>): EditorLine => ({ key: seq++, itemId: '', description: '', qty: '1', price: '', discount: '', ...l });
export const lineFromSaved = (l: any): EditorLine => ({
  key: seq++, itemId: l.itemId ?? '', description: l.description,
  qty: formatQuantityMilli(l.quantityMilli).replaceAll('.', ''),
  price: String(l.unitPriceMinor), discount: l.discountMinor ? String(l.discountMinor) : '',
});

export function useLineCalc(lines: EditorLine[]) {
  return useMemo(() => lines.map(l => {
    const qty = parseQuantityMilli(l.qty), price = parseRupiah(l.price), disc = parseRupiah(l.discount);
    if (qty === null || price === null || disc === null) return { err: 'Angka tidak valid' };
    try { return { r: computeLine({ quantityMilli: qty, unitPriceMinor: price, discountMinor: disc, taxRateBp: 0 }), qty, price: price!, disc: disc! }; }
    catch (e) { return { err: (e as Error).message }; }
  }), [lines]);
}
export const totalOf = (calc: ReturnType<typeof useLineCalc>) => calc.reduce((s, c) => s + (c.r?.netMinor ?? 0), 0);

export function LineEditor({ items, lines, setLines, readOnly, requireItem, emptyPick = '— Bebas —' }: {
  items: EditorItem[]; lines: EditorLine[]; setLines: (fn: (ls: EditorLine[]) => EditorLine[]) => void;
  readOnly?: boolean; requireItem?: boolean; emptyPick?: string;
}) {
  const calc = useLineCalc(lines);
  const set = (key: number, patch: Partial<EditorLine>) => setLines(ls => ls.map(l => l.key === key ? { ...l, ...patch } : l));
  const pick = (key: number, itemId: string) => {
    const it = items.find(i => i.id === itemId);
    set(key, it ? { itemId, description: it.name, price: String(it.priceMinor) } : { itemId: '' });
  };
  return (
    <>
      <div className="ac-lines-wrap"><table className="ac-lines">
        <thead><tr><th>Barang</th><th>Deskripsi</th><th style={{ width: 80 }}>Jumlah</th><th style={{ width: 110 }}>Harga</th><th style={{ width: 100 }}>Diskon</th><th style={{ width: 120, textAlign: 'right' }}>Jumlah (Rp)</th>{!readOnly && <th style={{ width: 30 }} />}</tr></thead>
        <tbody>{lines.map((l, i) => (
          <tr key={l.key}>
            <td><select value={l.itemId} disabled={readOnly} onChange={e => pick(l.key, e.target.value)} aria-label={`Barang baris ${i + 1}`}>
              <option value="">{emptyPick}</option>{items.map(it => <option key={it.id} value={it.id}>{it.sku} — {it.name}</option>)}</select></td>
            <td><input value={l.description} disabled={readOnly} maxLength={300} onChange={e => set(l.key, { description: e.target.value })} aria-label={`Deskripsi baris ${i + 1}`} /></td>
            <td><input value={l.qty} disabled={readOnly} inputMode="decimal" onChange={e => set(l.key, { qty: e.target.value })} aria-label={`Jumlah baris ${i + 1}`} /></td>
            <td><input value={l.price} disabled={readOnly} inputMode="numeric" onChange={e => set(l.key, { price: e.target.value })} aria-label={`Harga baris ${i + 1}`} /></td>
            <td><input value={l.discount} disabled={readOnly} inputMode="numeric" onChange={e => set(l.key, { discount: e.target.value })} aria-label={`Diskon baris ${i + 1}`} /></td>
            <td style={{ textAlign: 'right' }}>{calc[i].r ? formatRupiah(calc[i].r!.netMinor) : <span className="ac-err-s" title={calc[i].err}>!</span>}</td>
            {!readOnly && <td><button type="button" className="ac-x" disabled={lines.length === 1} onClick={() => setLines(ls => ls.filter(x => x.key !== l.key))} aria-label={`Hapus baris ${i + 1}`}><Trash2 size={14} /></button></td>}
          </tr>))}</tbody></table></div>
      {!readOnly && <div><button type="button" className="ac-btn" onClick={() => setLines(ls => [...ls, blankLine()])}><Plus size={14} /> Tambah baris</button></div>}
      <div className="ac-totals"><div className="grand"><span>Total</span><b>{formatRupiah(totalOf(calc))}</b></div></div>
    </>
  );
}

/** Validasi ringan sebelum kirim: setiap baris harus punya barang (bila wajib) dan angka valid. */
export function linesPayload(lines: EditorLine[], calc: ReturnType<typeof useLineCalc>, requireItem: boolean) {
  const bad = calc.findIndex(c => c.err); if (bad >= 0) throw new Error(`Baris ${bad + 1}: ${calc[bad].err}`);
  if (requireItem && lines.some(l => !l.itemId)) throw new Error('Setiap baris harus memilih barang.');
  return lines.map((l, i) => ({
    itemId: (l.itemId || undefined) as any, description: l.description,
    quantityMilli: calc[i].qty!, unitPriceMinor: calc[i].price!, discountMinor: calc[i].disc!,
  }));
}
