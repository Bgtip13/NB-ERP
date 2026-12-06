import { convexTest } from 'convex-test';
import schema from '../../convex/schema';

export const modules = import.meta.glob('../../convex/**/*.ts');
export function newBackend() { return convexTest(schema, modules); }

/** Buat administrator langsung di DB (melewati alur login) dan kembalikan klien terautentikasi. */
export async function asAdmin(t: ReturnType<typeof newBackend>) {
  const id = await t.run(async ctx => ctx.db.insert('users', { name: 'Admin Uji', email: 'admin@uji.id', accessType: 'administrator', isActive: true, createdAt: Date.now() }));
  return { id, client: t.withIdentity({ subject: `${id}|sesi-uji` }) };
}
export async function asOperator(t: ReturnType<typeof newBackend>, email: string, groupId?: any) {
  const id = await t.run(async ctx => ctx.db.insert('users', { name: email, email, accessType: 'operator', accessGroupId: groupId, isActive: true, createdAt: Date.now() }));
  return t.withIdentity({ subject: `${id}|sesi-uji` });
}

import { api } from '../../convex/_generated/api';
/** Perusahaan contoh siap pakai: akun, pajak, satuan, gudang, pelanggan, pemasok, 1 barang, kas & bank. */
export async function fixture() {
  const t = newBackend(); const a = await asAdmin(t); const c = a.client;
  await c.mutation(api.accounts.seedIndonesiaDefault, {});
  await c.mutation(api.taxCodes.seedPPN, {}); await c.mutation(api.taxCodes.seedPPNMasukan, {});
  await c.mutation(api.lookups.seedDefaultUnits, {});
  const ids: Record<string, any> = { admin: a.id };
  for (const x of await c.query(api.accounts.list, {})) ids['acc' + x.code] = x._id;
  for (const x of await c.query(api.taxCodes.list, {})) ids['tax' + x.code] = x._id;
  ids.wh = await c.mutation(api.warehouses.create, { name: 'Gudang Utama' });
  ids.cust = await c.mutation(api.contacts.create, { type: 'customer', name: 'PT Pelanggan', paymentTermDays: 30 });
  ids.supp = await c.mutation(api.contacts.create, { type: 'supplier', name: 'PT Pemasok', paymentTermDays: 30 });
  ids.item = await c.mutation(api.items.create, { name: 'Barang A', itemType: 'inventory', unit: 'Pcs', salesPriceMinor: 150000, purchasePriceMinor: 100000 });
  await c.mutation(api.bankAccounts.create, { accountId: ids.acc1110, kind: 'cash', name: 'Kas Kecil' });
  await c.mutation(api.bankAccounts.create, { accountId: ids.acc1120, kind: 'bank', name: 'Bank BCA' });
  const buy = async (date: string, qty: number, price: number, post = true) => {
    const r = await c.mutation(api.purchases.create, { type: 'purchase_invoice', contactId: ids.supp, warehouseId: ids.wh, date, lines: [{ itemId: ids.item, description: 'Barang A', quantityMilli: qty * 1000, unitPriceMinor: price, discountMinor: 0 }] });
    if (post) await c.mutation(api.purchases.post, { id: r.id }); return r.id;
  };
  const sell = async (date: string, qty: number, post = true) => {
    const r = await c.mutation(api.sales.create, { type: 'invoice', contactId: ids.cust, warehouseId: ids.wh, date, lines: [{ itemId: ids.item, description: 'Barang A', quantityMilli: qty * 1000, unitPriceMinor: 150000, discountMinor: 0 }] });
    if (post) await c.mutation(api.sales.post, { id: r.id }); return r.id;
  };
  const stock = async () => (await t.run(async (ctx: any) => ctx.db.query('stockBalances').collect()))[0] ?? { quantityMilli: 0, valueMinor: 0 };
  const trial = async () => { const rows = await c.query(api.reports.trialBalance, { startDate: '2000-01-01', endDate: '2100-12-31' }); return { rows, debit: rows.reduce((s: number, x: any) => s + x.debit, 0), credit: rows.reduce((s: number, x: any) => s + x.credit, 0) }; };
  return { t, c, ids, buy, sell, stock, trial };
}
