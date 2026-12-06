import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import { authTables } from '@convex-dev/auth/server';

// NB ERP uses one dedicated Convex deployment per customer/company.
// Therefore business tables intentionally do not carry organizationId.
export default defineSchema({
  ...authTables,
  companySettings: defineTable({
    name: v.string(), legalName: v.optional(v.string()), taxNumber: v.optional(v.string()),
    address: v.optional(v.string()), phone: v.optional(v.string()), email: v.optional(v.string()),
    currency: v.string(), timezone: v.string(), fiscalYearStartMonth: v.number(), updatedAt: v.number(),
  }),
  // Tabel `users` dipakai bersama Convex Auth (kolom opsional bawaan) + kolom NB ERP.
  users: defineTable({
    name: v.optional(v.string()), image: v.optional(v.string()),
    email: v.optional(v.string()), emailVerificationTime: v.optional(v.number()),
    phone: v.optional(v.string()), phoneVerificationTime: v.optional(v.number()),
    isAnonymous: v.optional(v.boolean()),
    // --- kolom NB ERP ---
    accessType: v.union(v.literal('administrator'), v.literal('operator')),
    accessGroupId: v.optional(v.id('accessGroups')),
    isActive: v.boolean(),
    activationHash: v.optional(v.string()),   // SHA-256 kode aktivasi sekali pakai
    activationExpiresAt: v.optional(v.number()),
    activatedAt: v.optional(v.number()),
    createdBy: v.optional(v.id('users')),
    createdAt: v.number(),
  }).index('email', ['email']).index('by_accessGroup', ['accessGroupId']),
  accessGroups: defineTable({
    name: v.string(), description: v.optional(v.string()),
    modules: v.array(v.string()),   // bagian modul yang "Aktif"
    permissions: v.array(v.object({
      resource: v.string(), canView: v.boolean(), canCreate: v.boolean(),
      canUpdate: v.boolean(), canDelete: v.boolean(),
    })),
    isSystem: v.boolean(), updatedAt: v.number(),
  }).index('by_name', ['name']),
  branches: defineTable({ name: v.string(), code: v.string(), address: v.optional(v.string()), isActive: v.boolean() })
    .index('by_code', ['code']),
  warehouses: defineTable({ name: v.string(), code: v.string(), branchId: v.optional(v.id('branches')), address: v.optional(v.string()), isActive: v.boolean() })
    .index('by_code', ['code']),
  accounts: defineTable({ code: v.string(), name: v.string(), type: v.string(), normalBalance: v.string(), parentId: v.optional(v.id('accounts')), isControl: v.boolean(), isActive: v.boolean() })
    .index('by_code', ['code']).index('by_parent', ['parentId']),
  // Kamus bersama: kategori pelanggan/pemasok/barang dan satuan barang.
  lookups: defineTable({
    kind: v.union(v.literal('customer_category'), v.literal('supplier_category'), v.literal('item_category'), v.literal('unit')),
    name: v.string(), description: v.optional(v.string()), isActive: v.boolean(),
  }).index('by_kind_name', ['kind', 'name']),
  counters: defineTable({ key: v.string(), value: v.number() }).index('by_key', ['key']),
  // Pengaturan awalan & panjang nomor per jenis dokumen (v1.8).
  numbering: defineTable({ key: v.string(), prefix: v.string(), width: v.number() }).index('by_key', ['key']),
  // Master syarat pembayaran (termin) yang dapat dipakai pelanggan/pemasok (v1.8).
  paymentTerms: defineTable({ name: v.string(), days: v.number(), isDefault: v.boolean(), isActive: v.boolean() })
    .index('by_name', ['name']).index('by_default', ['isDefault']),
  // Preferensi perusahaan (satu baris) — default formulir dokumen (v1.8).
  preferences: defineTable({
    defaultWarehouseId: v.optional(v.id('warehouses')), defaultSalesTaxCodeId: v.optional(v.id('taxCodes')),
    defaultPurchaseTaxCodeId: v.optional(v.id('taxCodes')), updatedAt: v.number(),
  }),
  contacts: defineTable({
    type: v.string(), code: v.string(), name: v.string(), email: v.optional(v.string()), phone: v.optional(v.string()),
    taxNumber: v.optional(v.string()), address: v.optional(v.string()), city: v.optional(v.string()),
    shippingAddress: v.optional(v.string()), contactPerson: v.optional(v.string()), notes: v.optional(v.string()),
    categoryId: v.optional(v.id('lookups')),
    paymentTermDays: v.number(), paymentTermId: v.optional(v.id('paymentTerms')),
    creditLimitMinor: v.optional(v.number()), isActive: v.boolean(),
  }).index('by_code', ['code']).index('by_type_name', ['type', 'name']).index('by_category', ['categoryId']),
  // Kontak person per pelanggan/pemasok (v1.10). Satu kontak dapat punya beberapa orang.
  contactPersons: defineTable({
    contactId: v.id('contacts'), name: v.string(), position: v.optional(v.string()),
    phone: v.optional(v.string()), email: v.optional(v.string()), isPrimary: v.boolean(), isActive: v.boolean(),
  }).index('by_contact', ['contactId']),
  // Alamat pengiriman per pelanggan (v1.10); dipakai sebagai tujuan kirim pada Pengiriman Pesanan.
  shippingAddresses: defineTable({
    contactId: v.id('contacts'), label: v.string(), recipient: v.optional(v.string()),
    phone: v.optional(v.string()), address: v.string(), city: v.optional(v.string()),
    isDefault: v.boolean(), isActive: v.boolean(),
  }).index('by_contact', ['contactId']),
  items: defineTable({
    sku: v.string(), name: v.string(), itemType: v.string(), unit: v.string(),
    salesPriceMinor: v.number(), purchasePriceMinor: v.number(),
    incomeAccountId: v.optional(v.id('accounts')), expenseAccountId: v.optional(v.id('accounts')), inventoryAccountId: v.optional(v.id('accounts')),
    categoryId: v.optional(v.id('lookups')), barcode: v.optional(v.string()), description: v.optional(v.string()),
    minStockMilli: v.optional(v.number()),
    trackInventory: v.boolean(), isActive: v.boolean(),
  }).index('by_sku', ['sku']).index('by_name', ['name']).index('by_category', ['categoryId']),
  taxCodes: defineTable({ code: v.string(), name: v.string(), rateBasisPoints: v.number(), taxType: v.string(), isActive: v.boolean() }).index('by_code', ['code']),
  fiscalPeriods: defineTable({ name: v.string(), startDate: v.string(), endDate: v.string(), status: v.string(), closedAt: v.optional(v.number()), closedBy: v.optional(v.id('users')) })
    .index('by_dates', ['startDate', 'endDate']),
  transactions: defineTable({ number: v.string(), type: v.string(), date: v.string(), status: v.string(), contactId: v.optional(v.id('contacts')), branchId: v.optional(v.id('branches')), warehouseId: v.optional(v.id('warehouses')), subtotalMinor: v.number(), discountMinor: v.number(), taxMinor: v.number(), totalMinor: v.number(), memo: v.optional(v.string()), createdBy: v.id('users'), createdAt: v.number(), postedAt: v.optional(v.number()),
    dueDate: v.optional(v.string()), sourceId: v.optional(v.id('transactions')), paidMinor: v.optional(v.number()), reference: v.optional(v.string()), accountId: v.optional(v.id('accounts')),
    toAccountId: v.optional(v.id('accounts')) })
    .index('by_source', ['sourceId']).index('by_number', ['number']).index('by_type_date', ['type', 'date']).index('by_date', ['date']).index('by_contact', ['contactId']),
  transactionLines: defineTable({ transactionId: v.id('transactions'), itemId: v.optional(v.id('items')), description: v.string(), quantityMilli: v.number(), unitPriceMinor: v.number(), discountMinor: v.number(), taxCodeId: v.optional(v.id('taxCodes')), lineTotalMinor: v.number(), taxMinor: v.optional(v.number()),
    sourceLineId: v.optional(v.id('transactionLines')) })
    .index('by_transaction', ['transactionId']).index('by_item', ['itemId']).index('by_source_line', ['sourceLineId']),
  journalEntries: defineTable({ number: v.string(), date: v.string(), memo: v.string(), sourceType: v.string(), sourceId: v.optional(v.id('transactions')), status: v.string(), createdBy: v.id('users'), createdAt: v.number(), postedAt: v.optional(v.number()) })
    .index('by_number', ['number']).index('by_date', ['date']).index('by_source', ['sourceType', 'sourceId']),
  journalLines: defineTable({ journalEntryId: v.id('journalEntries'), accountId: v.id('accounts'), memo: v.optional(v.string()), debitMinor: v.number(), creditMinor: v.number(), branchId: v.optional(v.id('branches')), contactId: v.optional(v.id('contacts')) })
    .index('by_entry', ['journalEntryId']).index('by_account', ['accountId']).index('by_contact', ['contactId']),
  // Pergerakan stok bertanda: quantityMilli/valueMinor positif = masuk, negatif = keluar. valueMinor = nilai persediaan (rupiah).
  // Alokasi penerimaan/pembayaran ke faktur. Baris tetap ada setelah pembatalan; yang berlaku hanya bila dokumen induknya berstatus posted.
  settlementAllocations: defineTable({ settlementId: v.id('transactions'), invoiceId: v.id('transactions'), amountMinor: v.number() })
    .index('by_settlement', ['settlementId']).index('by_invoice', ['invoiceId']),
  inventoryMovements: defineTable({ date: v.string(), itemId: v.id('items'), warehouseId: v.id('warehouses'), sourceType: v.string(), sourceId: v.optional(v.id('transactions')), quantityMilli: v.number(), unitCostMinor: v.number(), valueMinor: v.optional(v.number()), createdAt: v.number() })
    .index('by_item_warehouse', ['itemId', 'warehouseId']).index('by_warehouse', ['warehouseId']).index('by_date', ['date']).index('by_source', ['sourceId']),
  // Saldo stok berjalan per (barang, gudang): jumlah dan nilai; dijaga bersama inventoryMovements dalam satu mutasi.
  stockBalances: defineTable({ itemId: v.id('items'), warehouseId: v.id('warehouses'), quantityMilli: v.number(), valueMinor: v.number() })
    .index('by_item_warehouse', ['itemId', 'warehouseId']).index('by_warehouse', ['warehouseId']),
  // Master Akun Kas & Bank: membungkus satu akun aset buku besar dengan nama/rekening. Satu akun buku besar hanya boleh satu kali ditautkan.
  bankAccounts: defineTable({ accountId: v.id('accounts'), kind: v.union(v.literal('cash'), v.literal('bank')), name: v.string(), bankName: v.optional(v.string()), accountNumber: v.optional(v.string()), isActive: v.boolean() })
    .index('by_account', ['accountId']).index('by_name', ['name']),
  // Baris lawan untuk Penerimaan/Pembayaran kas langsung (cash_in / cash_out).
  cashLines: defineTable({ transactionId: v.id('transactions'), accountId: v.id('accounts'), description: v.string(), amountMinor: v.number() })
    .index('by_transaction', ['transactionId']),
  // Rekonsiliasi bank: setiap rekonsiliasi menandai baris jurnal akun bank sebagai "sudah cocok dengan rekening koran".
  reconciliations: defineTable({ accountId: v.id('accounts'), statementDate: v.string(), statementBalanceMinor: v.number(), lineCount: v.number(), createdBy: v.id('users'), createdAt: v.number() })
    .index('by_account', ['accountId', 'statementDate']),
  reconciledLines: defineTable({ reconciliationId: v.id('reconciliations'), accountId: v.id('accounts'), journalLineId: v.id('journalLines') })
    .index('by_reconciliation', ['reconciliationId']).index('by_account', ['accountId']).index('by_line', ['journalLineId']),
  auditLogs: defineTable({ actorId: v.optional(v.id('users')), action: v.string(), entityType: v.string(), entityId: v.string(), beforeJson: v.optional(v.string()), afterJson: v.optional(v.string()), createdAt: v.number() })
    .index('by_entity', ['entityType', 'entityId']).index('by_created', ['createdAt']),
});
