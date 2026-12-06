// Neraca Saldo & Buku Besar — murni TypeScript tanpa Convex, agar dapat diuji unit.
// net = debit − kredit. Akun aset/beban bersisi normal debit; liabilitas/ekuitas/pendapatan bersisi normal kredit.
export type LAcc = { id: string; code: string; name: string; type: string };
export type LLine = { accountId: string; date: string; debitMinor: number; creditMinor: number };

export const normalSide = (type: string): 'debit' | 'credit' => (type === 'asset' || type === 'expense' ? 'debit' : 'credit');
/** Pecah saldo bersih menjadi kolom debit/kredit (tidak pernah negatif, dan tidak pernah −0). */
export const splitNet = (net: number) => ({ debitMinor: net > 0 ? net : 0, creditMinor: net < 0 ? 0 - net : 0 });

export type TrialRow = {
  id: string; code: string; name: string; type: string;
  openingDebit: number; openingCredit: number; periodDebit: number; periodCredit: number; closingDebit: number; closingCredit: number;
};

/** Neraca Saldo: saldo awal (sebelum tanggal mulai), mutasi periode, dan saldo akhir per akun. Akun tanpa angka dilewati. */
export function buildTrialBalance(accs: LAcc[], linesUpToEnd: LLine[], start: string, end: string) {
  const agg = new Map<string, { open: number; d: number; c: number }>();
  for (const l of linesUpToEnd) {
    if (l.date > end) continue;
    const a = agg.get(l.accountId) ?? { open: 0, d: 0, c: 0 };
    if (l.date < start) a.open += l.debitMinor - l.creditMinor; else { a.d += l.debitMinor; a.c += l.creditMinor; }
    agg.set(l.accountId, a);
  }
  const rows: TrialRow[] = [];
  for (const a of accs) {
    const g = agg.get(a.id); if (!g) continue;
    const closing = g.open + g.d - g.c;
    if (g.open === 0 && g.d === 0 && g.c === 0 && closing === 0) continue;
    const o = splitNet(g.open), cl = splitNet(closing);
    rows.push({ id: a.id, code: a.code, name: a.name, type: a.type, openingDebit: o.debitMinor, openingCredit: o.creditMinor, periodDebit: g.d, periodCredit: g.c, closingDebit: cl.debitMinor, closingCredit: cl.creditMinor });
  }
  rows.sort((x, y) => x.code.localeCompare(y.code));
  const t = rows.reduce((s, r) => ({
    od: s.od + r.openingDebit, oc: s.oc + r.openingCredit, pd: s.pd + r.periodDebit, pc: s.pc + r.periodCredit, cd: s.cd + r.closingDebit, cc: s.cc + r.closingCredit,
  }), { od: 0, oc: 0, pd: 0, pc: 0, cd: 0, cc: 0 });
  const totals = { openingDebit: t.od, openingCredit: t.oc, periodDebit: t.pd, periodCredit: t.pc, closingDebit: t.cd, closingCredit: t.cc };
  return { rows, totals, balanced: t.od === t.oc && t.pd === t.pc && t.cd === t.cc };
}

export type GLRow = { date: string; number: string; memo: string; debitMinor: number; creditMinor: number; sourceType: string };

/**
 * Buku Besar satu akun. Saldo ditampilkan menurut sisi normal akun (aset/beban: debit − kredit; lainnya: kredit − debit),
 * sehingga saldo wajar bernilai positif. `openingNet` = debit − kredit semua baris sebelum tanggal mulai.
 */
export function buildLedger(type: string, openingNet: number, rows: GLRow[]) {
  const sign = normalSide(type) === 'debit' ? 1 : -1;
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
  let net = openingNet, totalDebit = 0, totalCredit = 0;
  const withBalance = sorted.map(r => { net += r.debitMinor - r.creditMinor; totalDebit += r.debitMinor; totalCredit += r.creditMinor; return { ...r, balanceMinor: sign * net }; });
  return { normal: normalSide(type), openingMinor: sign * openingNet, rows: withBalance, totalDebit, totalCredit, closingMinor: sign * net };
}
