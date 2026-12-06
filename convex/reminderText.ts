// Teks pengingat piutang — murni TypeScript agar dapat diuji unit. Format rupiah dan tanggal Indonesia
// tanpa Intl agar hasilnya sama di server, tes, dan browser.

const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

/** "2026-12-02" → "2 Desember 2026". */
export function idDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return `${Number(m[3])} ${BULAN[Number(m[2]) - 1] ?? ''} ${m[1]}`.replace('  ', ' ');
}

/** Rupiah bulat dengan pemisah ribuan titik, negatif di depan. */
export function rupiahText(minor: number): string {
  const neg = minor < 0, s = String(Math.abs(minor)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (neg ? '-Rp ' : 'Rp ') + s;
}

export type ReminderInput = {
  company: string; contactName: string; invoiceNumber: string;
  dueDate: string; daysOverdue: number; outstandingMinor: number;
};

/** Pesan pengingat siap salin/kirim. */
export function reminderMessage(i: ReminderInput): string {
  const late = i.daysOverdue > 0 ? `telah lewat ${i.daysOverdue} hari dari tanggal jatuh tempo` : 'akan segera jatuh tempo';
  return [
    `Yth. ${i.contactName},`,
    '',
    `Kami mengingatkan bahwa faktur ${i.invoiceNumber} dengan jatuh tempo ${idDate(i.dueDate)} sebesar ${rupiahText(i.outstandingMinor)} ${late}.`,
    'Mohon segera melakukan pembayaran. Bila sudah dibayar, mohon abaikan pesan ini dan kirimkan bukti transfer.',
    '',
    'Terima kasih.',
    i.company || 'NB ERP',
  ].join('\n');
}
