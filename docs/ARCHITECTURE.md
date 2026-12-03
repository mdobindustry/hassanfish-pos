# Architecture

## Separation from the website
| | Website | POS |
|---|---|---|
| Repository | `hassanfishstore` | `hassanfish-pos` |
| Database | website Neon DB | separate Neon DB |
| Vercel project | `hassanfishstore` | separate project |
| Accounts | website admin users | POS users (username + password) |
| Address | www.hassanfishstore.com | pos.hassanfishstore.com |

Nothing is shared at runtime. The POS never reads or writes the website database.

## Layers
- `src/app`: routes.
  - `/login`, `/branch` (choose branch), `/pos` (till), `/admin/*` (dashboard), `/api/*` (health, later the print-agent API).
- `src/features/*`: one folder per business area, containing server actions, queries and components.
- `src/lib`: shared foundations.
  - `auth/`: Argon2id passwords, database sessions.
  - `permissions/`: pure role rules.
  - `security/`: CSP, rate limit.
  - `calculations/money.ts`: decimal.js; never floats.
  - `dates.ts`: Pakistan time.
- `prisma/`: schema, migrations and the first-admin seed.

## Key rules
- **Server-side authorization everywhere.**
  - `requirePermission` / `requireTill` run on every page and action.
  - Branch scope is checked against the user's assignments.
  - Hidden buttons are never the protection.
- **Money:** `Decimal(12,2)`. **Quantities:** `Decimal(12,3)`. All arithmetic uses decimal.js.
  - Example: 1.75 kg × Rs 800 = Rs 1,400.00 exactly.
- **Receipt numbers** are per branch (`LHR-000001`).
  - They are issued inside the sale transaction with a row-locked counter, so they are unique under concurrency.
  - A failed sale does not consume a number.
- **Idempotency:** every checkout carries a key (`Sale.idempotencyKey` is unique). A retry returns the same sale and never creates a second one (Phase 2).
- **Sales are never deleted.** Mistakes are corrected with authorized voids or refunds, each with a reason and an audit entry.
- **Historical prices are immutable.** `SaleItem` stores the name, unit and price at the moment of sale.
- **Printing is decoupled from saving.**
  - The sale commits first; print jobs are separate records (pending, sent, printed, failed).
  - A printer failure can never lose or duplicate a sale (Phase 3).

## Printing strategy (Phase 3)
| Device | Path |
|---|---|
| Windows / desktop | Browser print with 58/80 mm receipt CSS (printer driver). Optional Windows print agent for silent printing, cut and confirmations. |
| Android + Bluetooth mini printer | RawBT app (ESC/POS): the till sends the receipt to RawBT, which prints over Bluetooth. |
| Remote (phone bill → shop printer) | Print agent on the shop PC polls the server with its own token. Printers are never exposed to the internet. |

Urdu on receipts needs raster (image) printing. It will be enabled only after it has been tested on the actual printer.

## Network behaviour (v1)
Finalizing a sale requires a connection to the server. The till shows the connection state. A sale is shown as saved only after the server confirms it. Offline billing is a possible later feature and is not claimed.
