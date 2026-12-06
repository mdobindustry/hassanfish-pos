# Database schema

Source of truth: `prisma/schema.prisma`. All tables are in the POS's own PostgreSQL database.

| Area | Models | Notes |
|---|---|---|
| Access | `User`, `UserBranch`, `Session`, `RateLimitBucket` | Username login. Argon2id hashes. Lock after 5 wrong passwords for 15 min. Session stores the chosen branch. |
| Branches | `Branch` | `code` is the receipt prefix and is locked after the first receipt. `receiptCounter` is row-locked per sale. |
| Catalogue | `Category`, `Product`, `ProductVariant`, `ProductBarcode`, `BranchPrice` | Units: KG, GRAM, PIECE, PACKET, BOX, DOZEN, CUSTOM. `allowDecimal` for weight items. Barcodes are globally unique. `BranchPrice.variantKey` is `""` for product-level rows so the unique constraint works. |
| Sales | `Sale`, `SaleItem`, `Payment`, `Refund` | `idempotencyKey` is unique. Totals are stored as `Decimal`. Line items keep the name, unit and price snapshot. Statuses: COMPLETED, PARTIALLY_REFUNDED, REFUNDED, VOIDED (never deleted). |
| Cash | `CashierShift`, `CashMovement` | Opening cash, pay-ins and pay-outs, expected vs counted, difference. |
| Printing | `Printer`, `PrintJob` | Connection: BROWSER, RAWBT or AGENT. Job states: PENDING, SENT, PRINTED, FAILED, CANCELLED. `printedAt` is only set on real confirmation. |
| Roles | `User.role`, `User.grantedPermissions`, `User.revokedPermissions` | Roles: SUPER_ADMIN, BRANCH_MANAGER, CASHIER, ORDER_TAKER, AUDITOR. Per-user grants/revokes are stored relative to the role and only for the adjustable permissions; `can()` applies them on every request. |
| Order tickets | `OrderTicket` | Order taker → cashier. No stock or money. `saleId` / `deliveryOrderId` are set inside the billing transaction (`status` OPEN → BILLED with a conditional update), so a ticket is billed once. |
| Hotel & restaurant accounts | `BusinessAccount`, `AccountOrder`, `AccountOrderItem`, `AccountPayment` | Numbers HR-0001 / AO-000001 / AP-000001. Dates are `@db.Date`. Balance = `openingBalance` + FULFILLED order totals − payments with `voidedAt` null. Orders and payments have unique `idempotencyKey`s. Stock moves as `ACCOUNT_ORDER` / `ACCOUNT_ORDER_CANCEL` / `ACCOUNT_ORDER_EDIT` with `StockMovement.accountOrderId` + `revision`; unique `(type, accountOrderId, productId, variantKey, revision)` makes a double deduction impossible. Never deleted by the data clean-up. |
| Bulk purchase & raw stock | `RawItem`, `BulkPurchase`, `RawIssue`, `RawMovement` | Numbers BP-000001 / RI-000001, unique `idempotencyKey`s. `RawItem.quantity` is in a base unit (kg for Mann/KG/Grams, pcs for PCS/Dozen; 1 Mann = 40 kg) and only changes together with a `RawMovement` (signed quantity + balance after) through a conditional SQL update that never lets it go below zero. Purchases: edits/returns/cancel bump `editCount` (optimistic lock) and are audited with old → new values; cancelled purchases keep `voidedAt`. An issue to a branch adds ready stock through the normal ledger as `RAW_ISSUE` with `StockMovement.rawIssueId`; cancelling an issue reverses both. Nothing here is deleted. |
| Daily menu | `MenuSection`, `MenuItem` | One menu for all tills. `MenuItem` points at a product (and optional variant, unique per `productId`+`variantKey`) in a section, with `sortOrder`, `isEnabled`, an optional card `label`, and `soldOutOn` (Pakistan date "YYYY-MM-DD"; that day the item cannot be sold on new bills). Removing an item deletes only the `MenuItem` row; deleting a product (never done by the app, it archives) would cascade. Seeded sections: Fish, Chicken, Beef, Mutton, Other Products. Included in backups. |
| Users / accounts status | `User.phone`, `User.email`, `User.deletedAt`, `BusinessAccount.archivedAt` | A user with any history is soft-deleted (`deletedAt` + inactive) instead of erased; an account with orders, payments or a balance can only be archived. |
| System | `AuditLog`, `Setting` | Audit entries are append-only from the app. Settings key `pos` holds store and receipt settings. |

Foreign keys from financial records use `onDelete: Restrict`, so branches, users and products that have sales cannot be hard-deleted.
