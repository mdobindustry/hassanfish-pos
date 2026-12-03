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
| System | `AuditLog`, `Setting` | Audit entries are append-only from the app. Settings key `pos` holds store and receipt settings. |

Foreign keys from financial records use `onDelete: Restrict`, so branches, users and products that have sales cannot be hard-deleted.
