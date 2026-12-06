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
| System | `AuditLog`, `Setting` | Audit entries are append-only from the app. Settings key `pos` holds store and receipt settings. |

Foreign keys from financial records use `onDelete: Restrict`, so branches, users and products that have sales cannot be hard-deleted.
