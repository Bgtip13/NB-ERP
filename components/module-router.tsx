'use client';
import { allItems } from '@/lib/modules';
import { itemVisible } from '@/lib/menu-access';
import { useCan } from './me-context';
import { ModulePage } from './module-page';
import { UsersPage } from './pengaturan/users-page';
import { AccessGroupsPage } from './pengaturan/access-groups-page';
import { ContactsPage } from './master/contacts-page';
import { ItemsPage } from './master/items-page';
import { WarehousesPage } from './master/warehouses-page';
import { LookupsPage } from './master/lookups-page';
import { TaxCodesPage } from './master/tax-codes-page';
import { SalesDocPage } from './penjualan/sales-doc-page';
import { PurchaseDocPage } from './pembelian/purchase-doc-page';
import { SettlementPage } from './kas/settlement-page';
import { ReturnsPage } from './retur/returns-page';
import { AdvancesPage } from './uangmuka/advances-page';
import { AgingPage } from './kas/aging-page';
import { IncomeStatementPage, BalanceSheetPage, EquityChangesPage, CashFlowPage } from './laporan/financial-pages';
import { TrialBalancePage, GeneralLedgerPage, JournalReportPage } from './laporan/ledger-pages';
import { JournalsPage } from './akuntansi/journals-page';
import { ClosingPage } from './akuntansi/closing-page';
import { BankAccountsPage } from './kas/bank-accounts-page';
import { CashDocPage } from './kas/cash-doc-page';
import { ReconciliationPage, ReconciliationHistoryPage } from './kas/reconciliation-page';
import { BankStatementPage, CashMovementsPage } from './kas/cash-report-pages';
import { StockCardPage, StockValuePage, MinimumStockPage } from './persediaan/inventory-report-pages';

/** Satu pintu masuk semua halaman modul: cek izin dulu, lalu pilih halaman yang sudah diimplementasikan. */
export function ModuleRouter({ label }: { label: string }) {
  const { me, can, isAdmin } = useCan();
  const item = allItems.find(i => i.label === label)!;
  if (me === undefined) return null;
  if (!itemVisible(item, can, isAdmin)) {
    return <div className="panel" style={{ padding: 32, textAlign: 'center' }}>
      <h3 style={{ margin: 0 }}>Akses ditolak</h3>
      <p style={{ color: '#8792a3', fontSize: 12 }}>Anda tidak memiliki hak akses untuk membuka {label}. Hubungi administrator.</p></div>;
  }
  if (label === 'Pengguna') return <UsersPage />;
  if (label === 'Akses Grup' || label === 'Hak Akses') return <AccessGroupsPage />;
  switch (label) {
    case 'Pelanggan': return <ContactsPage type="customer" />;
    case 'Pemasok': return <ContactsPage type="supplier" />;
    case 'Barang & Jasa': return <ItemsPage />;
    case 'Gudang': return <WarehousesPage />;
    case 'Kategori Pelanggan': return <LookupsPage kind="customer_category" />;
    case 'Kategori Pemasok': return <LookupsPage kind="supplier_category" />;
    case 'Kategori Barang': return <LookupsPage kind="item_category" />;
    case 'Satuan Barang': return <LookupsPage kind="unit" />;
    case 'Kode Pajak': case 'Tarif Pajak': return <TaxCodesPage />;
    case 'Penawaran Penjualan': return <SalesDocPage type="quotation" />;
    case 'Pesanan Penjualan': return <SalesDocPage type="order" />;
    case 'Faktur Penjualan': return <SalesDocPage type="invoice" />;
    case 'Pesanan Pembelian': return <PurchaseDocPage type="purchase_order" />;
    case 'Faktur Pembelian': return <PurchaseDocPage type="purchase_invoice" />;
    case 'Penerimaan Penjualan': return <SettlementPage kind="sales_receipt" />;
    case 'Retur Penjualan': return <ReturnsPage kind="sales_return" />;
    case 'Retur Pembelian': return <ReturnsPage kind="purchase_return" />;
    case 'Uang Muka Penjualan': return <AdvancesPage side="sales" />;
    case 'Uang Muka Pembelian': return <AdvancesPage side="purchase" />;
    case 'Pembayaran Pembelian': return <SettlementPage kind="purchase_payment" />;
    case 'Akun Kas & Bank': return <BankAccountsPage />;
    case 'Penerimaan': return <CashDocPage kind="cash_in" />;
    case 'Pembayaran': return <CashDocPage kind="cash_out" />;
    case 'Transfer Bank': return <CashDocPage kind="bank_transfer" />;
    case 'Rekonsiliasi Bank': return <ReconciliationPage />;
    case 'Histori Bank': case 'Laporan Rekonsiliasi Bank': return <ReconciliationHistoryPage />;
    case 'Mutasi Rekening': return <BankStatementPage />;
    case 'Pergerakan Kas & Bank': return <CashMovementsPage />;
    case 'Laba Rugi': return <IncomeStatementPage />;
    case 'Neraca': return <BalanceSheetPage />;
    case 'Perubahan Modal': return <EquityChangesPage />;
    case 'Arus Kas': return <CashFlowPage />;
    case 'Penutupan Buku': return <ClosingPage />;
    case 'Neraca Saldo': return <TrialBalancePage />;
    case 'Buku Besar': case 'Riwayat Akun': return <GeneralLedgerPage />;
    case 'Laporan Jurnal Umum': return <JournalReportPage />;
    case 'Jurnal Umum': case 'Pembalikan Jurnal': return <JournalsPage />;
    case 'Umur Piutang': return <AgingPage kind="ar" detail={false} />;
    case 'Rincian Piutang': return <AgingPage kind="ar" detail />;
    case 'Umur Hutang': return <AgingPage kind="ap" detail={false} />;
    case 'Rincian Hutang': return <AgingPage kind="ap" detail />;
    case 'Kartu Stok': return <StockCardPage />;
    case 'Nilai Persediaan': return <StockValuePage />;
    case 'Stok Minimum': return <MinimumStockPage />;
  }
  return <ModulePage item={item} />;
}
