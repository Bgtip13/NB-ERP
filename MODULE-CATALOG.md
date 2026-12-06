# NB ERP — Module Catalog (initial inventory)

This inventory is an initial functional scope map based on the 17 supplied Accurate Online screenshots plus standard ERP/accounting workflow analysis. It is not a claim that all listed modules are implemented yet, nor a complete verified export of Accurate Online's current menu tree.

## Navigation groups
- Ringkasan
- Penjualan
- Pembelian
- Kas & Bank
- Persediaan
- Akuntansi
- Pajak
- Proyek & Anggaran
- Manufaktur
- SDM & Penggajian
- Laporan
- Pengaturan

The current navigation catalog contains 170 individual menu entries. Each module must be implemented with its own list, create/edit/detail workflows, validation, permissions, audit events, and accounting/inventory side effects where applicable. Report modules require filters, drill-down, and export.

## Release gate
A module is only marked production-ready after backend persistence, permission checks, validation, audit trail, accounting or stock integration (if applicable), and automated tests are complete. A visible navigation item alone is not feature completion.
