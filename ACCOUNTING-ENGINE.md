# NB ERP — Accounting engine milestone

## Delivered in this source package

- Account master: list, search, create, activate/deactivate.
- Indonesia-oriented starter chart of accounts (seed runs only on an empty account table).
- Manual journal posting mutation with balanced debit/credit validation.
- Integer rupiah (minor-unit) validation; no floating-point monetary storage.
- Closed-period guard when a matching fiscal period exists.
- Posted journal lines are created atomically with the journal header.
- Trial balance query for a date range.
- Audit log entries for account and journal events.
- All exposed accounting functions require a signed-in, active user AND the specific permission for the menu/action (v0.5: `requirePermission`, deny by default).

## Important current limitation

The initial starter did not yet wire the sign-in UI/provider and generated Convex API files. These functions are backend source and are not live until Convex is initialized, generated, deployed, and the authentication flow is completed. Do not expose the deployment publicly before authentication and role-based authorization are configured.

## Accounting policy

- Amounts are integer IDR.
- One journal line cannot have both debit and credit.
- Empty journal lines are rejected.
- Journals require at least two lines and exact debit/credit equality.
- Posted journals are immutable by design; corrections should be implemented as reversal journals, not edits.
- The trial balance reports movement within the selected date range, not opening balances. Opening balance carry-forward is a separate next milestone.

## Milestone v0.4 additions

- Opening balance journal: one-time, balanced, posted entry; cannot be overwritten after initial posting.
- Fiscal period creation with overlap checks and close operation.
- Closed periods are protected from later journal posting.
- General ledger detail query by account and date range.
- Calendar-date validation checks actual dates, not only string format.

## Milestone v1.7 additions

- Daftar Akun UI: create, edit (code, name, parent, type, control flag), activate/deactivate, and delete. Deleting is refused when the account has journal lines, children, a bank-account link, an item mapping, or cash-document lines; deactivation is refused when the account has journal lines. Account type is locked once the account has journal lines because it drives the normal balance and report placement.
- Parent chains are validated against self-parenting and cycles.
- Opening balance now shows its posted lines, refuses duplicate accounts in one entry, and generates `SA-` numbers when the number is left empty.
- Company info screen: name, legal name, NPWP (15/16 digits), address, phone, email, base currency (ISO-3), timezone, and fiscal-year start month, all audited.
- Fiscal period UI: overlapping periods and double close are rejected server-side and surfaced in the screen.

## Scope boundaries

- Period close currently locks the period after checking posted journal balance. It does not yet run a full year-end closing process or automatically transfer profit/loss to retained earnings.
- Opening balances are recorded as a single opening journal. A dedicated opening-balance import wizard and reconciliation to source books remain future work.
- General ledger and trial balance are currently movement-based for the requested dates; brought-forward balances and running balance presentation are still to be added.
- Authorization is granular at menu level (module active + view/create/update/delete) since v0.5. It is not field-level or branch/warehouse-scoped. Still requires the first-run verification in `DEPLOYMENT.md` before production use.
