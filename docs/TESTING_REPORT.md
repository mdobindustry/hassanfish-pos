# Testing report

## Phase 1: foundation (3 Dec 2026)
| Suite | Result |
|---|---|
| Unit: money arithmetic (1.75 kg × 800 = 1,400.00; 0.1+0.2; rounding rules; formatting) | 3/3 |
| Unit: permissions and who-may-manage-whom | 5/5 |
| Integration: receipt numbers (50 concurrent transactions → 50 unique consecutive; per-branch sequences; rollback does not consume; inactive branch refused) | 4/4 |
| Browser (`tests/e2e/phase1.mjs`), 11 checks | 11/11 |

The browser checks cover:
- Redirect to login and security headers.
- Generic login error.
- Forced first password change.
- Branch create and duplicate code.
- Users per role.
- Cashier auto-branch and denied from admin.
- Manager scope: own branch, cashiers only.
- Lock after 5 wrong passwords, then unlock.
- Deactivation signs the user out.
- Audit entries.
- No horizontal scroll at 390 px.

Printing has **not** been tested on hardware yet (Phase 3).

## Phase 2: core billing (3 Dec 2026)
| Suite | Result |
|---|---|
| Unit: bill arithmetic (example from the brief → Rs 2,000; 1.75 kg × 800; percent discount, tax after discount, rounding; payments and change; quantity rules) | 6/6 |
| Integration: checkout, 10 cases | 10/10 |
| Browser (`tests/e2e/phase2.mjs`), 13 checks | 13/13 |
| Phase 1 suites re-run | 12/12 + 11/11 |

Checkout integration cases:
- Saved once with line snapshots.
- Same key → one sale, including 3 concurrent calls and a retry.
- Server ignores client prices: branch override > variant > product.
- A later price change does not alter old receipts.
- Open-price items.
- Cashier discount limit; manager override.
- Short payment, card over-payment, bad quantity, other branch and unavailable item are refused.
- A total that differs from the one shown is refused.
- Split payment.
- 20 concurrent checkouts → 20 distinct receipt numbers.

Browser checks:
- Admin creates products (barcode, variant, open price) and a duplicate barcode is refused.
- Barcode scan → 1.75 kg → Rs 1,400.
- Refresh restores the bill.
- Cashier cannot discount.
- **The connection drops after the server saved → the retry returns the same receipt and the DB holds exactly 1 sale.**
- Receipt view.
- Open price + variant.
- A price changed mid-bill is refused, then the till refreshes.
- Offline banner and disabled confirm.
- Split wallet + cash.
- Bill lists by role.
- Phone layout.

Not yet tested: thermal printing (Phase 3), shifts and refunds (Phase 4).

## PWA / mobile / offline (4 Dec 2026, branch `feature/pwa-mobile-app`)
| Suite | Result |
|---|---|
| Unit + integration (Vitest) | **43/43** |
| `tests/e2e/phase1.mjs` (auth, roles, branches, admin) | 11/11 |
| `tests/e2e/phase2.mjs` (till), updated for offline behaviour | 13/13 |
| `tests/e2e/pwa.mjs` (new) | 10/10 |
| Chrome installability (`Page.getInstallabilityErrors`, `Page.getAppManifest`) | no errors |
| Lighthouse 12.6 (mobile), `/login` and `/pos` | Performance 97, Accessibility 100, Best Practices 100 each |

New Vitest coverage (inside the 43):
- Offline sync endpoint, 6 cases: stored once at the time of sale; idempotent under concurrent retries; price differences flagged; archived items accepted; refusals; foreign ids.
- Device queue, 5 cases: oldest first; offline/401/5xx stop; rejected sales kept as "needs attention"; a lost response is retried without a duplicate.
- Thermal receipt layout and ESC/POS bytes: 4.

New browser checks (`pwa.mjs`):
- Manifest, icons, `/sw.js` headers and `assetlinks.json` are public.
- Installable.
- The service worker caches the till and the catalogue.
- No sideways scroll at 380 px.
- **Offline:** the till opens from cache, a sale is kept and survives a reload, and admin pages are not served from cache.
- **Back online:** the sale is sent automatically, once, marked offline.
- HTTP idempotency (two parallel POSTs → one sale) and 401 without a session.
- Sign-out clears the cache.
- "New version available – Reload" appears and activates the new worker.

**Not tested here** (needs real devices):
- Web Bluetooth printing on a physical printer.
- Camera scanning on a phone.
- The APK on Android.
- iPhone "Add to Home Screen".

Lighthouse's only remark is bf-cache, which is intentional: till pages are `no-store`.
Lighthouse 12 no longer has a PWA category, so installability was checked with Chrome's own API.

## Delivery orders and Print bill (4–5 Dec 2026, branch `feature/delivery-orders`)
| Suite | Result |
|---|---|
| Unit + integration (Vitest) | **52/52** |
| `tsc --noEmit`, `eslint .` | clean |
| `tests/e2e/phase1.mjs` | 11/11 |
| `tests/e2e/phase2.mjs` | 13/13 |
| `tests/e2e/pwa.mjs` | 10/10 |
| `tests/e2e/delivery.mjs` (new) | 10/10 |

New coverage:
- **Integration (7):**
  - server-side prices and an idempotent create
  - per-branch numbering
  - the changed-total check
  - status and payment timestamps; finished orders locked
  - branch isolation
  - pickup location validation
  - audit log entries
- **Unit:** rider slip text and ESC/POS QR bytes.
- **Browser:**
  - a manager saves the pickup location; a cashier is refused
  - after a sale, both **View bill** and **Print bill**
  - delivery order created and stored in the DB
  - slip content: shop, customer, phones, address, clickable link and QR, items, amount to collect
  - rider details copied to the clipboard
  - order page contact and map links, status and payment updates, reprint count
  - another branch's cashier gets 404
  - admin list, filters and overview card
  - 380 px phone layout; saving is blocked offline

In the browser tests `window.print` was replaced by a recorder, which checks what would be printed. **No physical slip or bill was printed** from this environment. Please do one test print on the shop printer.

## One workflow at the counter: Print bill or Deliver order (5 Dec 2026, branch `feature/delivery-from-billing`)
- The billing screen ends in two buttons, **Print bill** and **Deliver order**. The separate "New delivery order" screen was removed; its old link redirects to billing.
- **Print bill** opens payment. **Confirm & print bill** saves the sale and prints the invoice automatically. No delivery form appears.
- **Deliver order** opens the delivery form in two steps:
  1. details: customer, rider including the bike/vehicle number, shop pickup with its map link, and payment
  2. review
  
  **Confirm & print slip** saves the order and prints the rider slip automatically.
- The customer's invoice can be printed separately from the slip.
- **New database columns:** `riderVehicle`, `pickupAddress` and `pickupLocationUrl` on `DeliveryOrder`. The migration is additive.

| Suite | Result |
|---|---|
| Unit + integration (Vitest) | **53/53** |
| `tsc --noEmit`, `eslint` | clean |
| `tests/e2e/phase1.mjs` | 11/11 |
| `tests/e2e/phase2.mjs` (updated button names) | 13/13 |
| `tests/e2e/pwa.mjs` (updated button names) | 10/10 |
| `tests/e2e/delivery.mjs` (rewritten for the new flow) | 10/10 |

The browser tests check:
- both buttons are disabled on an empty bill
- Print bill shows no delivery form, prints automatically and creates no delivery order
- the pickup fields are pre-filled
- validation, the review contents, and that Edit keeps the data
- nothing is saved before Confirm
- the database row holds the bike number and pickup details
- the slip prints automatically and contains the rider, bike number, pickup and customer sections, and the print is counted
- the customer bill is separate from the slip
- the bike number is shown and searchable in admin
- the 380 px layout, and that saving is blocked offline

As before, printing was checked with a print recorder. **No physical printer was used.**

## Branch-wise inventory (5 Dec 2026, branch `feature/branch-inventory`)
- **New tables:**
  - `BranchStock`: current quantity per branch/item, plus a low-stock level.
  - `StockTransfer`: numbered `LHR-T00001`, with an idempotency key so a double click cannot assign twice.
  - `StockMovement`: an append-only ledger with type, signed quantity, stock after, user, reason and reference.
- **New column:** `Branch.transferCounter`. Both migrations are additive.
- **Automatic deduction:** stock is reduced in the same database transaction as the sale, the offline sync or the delivery order.
- **No double deduction:** unique keys on (type, bill/delivery, item) block it. Reprinting or viewing writes nothing.
- **Exactly-once restore:** cancelling an invoice or a delivery uses a conditional status update, so stock comes back once. Returns lock the bill row and are capped at the quantity sold.
- **Permissions:**
  - `stock.view`: own branch for managers and cashiers.
  - `stock.transfer` and `stock.adjust`: Super Admin only.
  - Cancel and return use the existing `sales.void` and `sales.refund`.

| Suite | Result |
|---|---|
| Unit + integration (Vitest), including 9 new inventory tests | **62/62** |
| `tsc --noEmit`, `eslint` | clean |
| `tests/e2e/phase1.mjs` | passed |
| `tests/e2e/phase2.mjs` | passed |
| `tests/e2e/pwa.mjs` | passed |
| `tests/e2e/delivery.mjs` | passed |
| `tests/e2e/inventory.mjs` (new) | 9/9 |

The inventory browser tests check:
- assigning packets, and kg/g, to two branches
- the numbered transfer note
- the admin overview and compare view
- a till sale deducting stock, and the tile showing what is left
- reprinting and viewing do not deduct again
- My Branch Stock: received 100, sold 5, remaining 95, own branch only
- a cashier cannot assign or correct stock, or open another branch's transfer
- cancelling an invoice restores stock exactly once
- a partial return restores stock and records the refund, and over-returning is refused
- additional stock appears as "first + more"
- a correction requires a reason, and the low-stock level works
- a manager sees only their own branch
- the phone layout fits

## Delivery fare, payment logic and reports (5 Dec 2026, branch `feature/delivery-payments-reports`)
- **Compact buttons:** Print bill and Deliver order are 48 px high (was 64 px).
- **Delivery fare:**
  - New columns `deliveryFare`, `cashOnDelivery` and `collectAmount` on `DeliveryOrder`.
  - New payment methods `EASYPAISA` and `JAZZCASH`. The old combined "mobile wallet" is kept only for older records.
  - The migration is additive. Existing cash-on-delivery orders get `collectAmount = grandTotal`.
- **What the rider collects:**
  - Cash on delivery: order + fare.
  - Paid in advance (bank transfer, EasyPaisa, JazzCash, cash at shop): the fare only.
  - The amount is fixed by the server when the order is saved.
  - An advance-paid order cannot be switched to cash on delivery, so it can never be charged twice.
- **Reports** (`/admin/reports`, permission `reports.view`, branch-scoped):
  - Built with SQL over the recorded bills, payments, refunds, delivery orders and returns.
  - Periods are computed in Pakistan time.

| Suite | Result |
|---|---|
| Unit + integration (Vitest), including new fare and report tests | **73/73** |
| `tsc --noEmit`, `eslint` | clean |
| `tests/e2e/phase1.mjs`, `phase2.mjs`, `pwa.mjs`, `inventory.mjs` | passed |
| `tests/e2e/delivery.mjs`: COD fare and new EasyPaisa advance step | 11/11 |
| `tests/e2e/reports.mjs` (new) | 9/9 |

The report tests seed known transactions:
- bills by cash (with change), EasyPaisa and JazzCash
- a cancelled bill and a refund
- deliveries: cash on delivery (cash received), bank transfer, and one cancelled
- a second branch, plus yesterday's and 40-day-old sales

They then check every figure:
- orders, products sold, sales, paid and unpaid amounts
- each payment method, COD, cancelled and returned orders
- fares, COD collection, and amounts collected by riders
- the date-wise, weekly, monthly and custom periods, and the category filter
- branch scope: managers see their own branch only, and cashiers are denied
- print, the PDF file name, and the thermal-printer summary
- the 390 px layout

Printing was checked with a print recorder. **No physical printer was used.**

## Final review: printing, invoice editing, data management (5 Dec 2026, branch `feature/final-review`)
**Direct thermal printing**
- Bills and slips go straight to the printer as ESC/POS:
  - Bluetooth (Web Bluetooth).
  - **USB (Web Serial)**, which is new.
- The system print dialog is the fallback and the "System printer" option. Each device chooses its printer, paper (58/80 mm) and cut.
- Receipt preview on the printer page. **Preview slip** on delivery orders.

**Invoice and delivery-order editing** (Super Admin)
- Quantities, adding and removing items, discount and payments.
- For delivery orders, also customer, rider and pickup details, payment mode and fare.
- Totals are recalculated on the server.
- Stock moves by the difference only, as `SALE_EDIT` / `DELIVERY_EDIT` movements linked to the edit.
- A version check prevents double or concurrent saves.
- Every edit is kept in `InvoiceEdit`:
  - before and after values;
  - user, time and reason.
- Bills reprint with "(rev N)".

**Data & backup** (`/admin/data`, Super Admin)
- Record counts.
- JSON backup (no password hashes).
- Deletion of selected invoices, a date range, or everything:
  - preview of exact records;
  - backup tick;
  - typed confirmation;
  - password;
  - an extra confirmation for a full clean-up.
- Users, branches, products, prices, settings, current stock and the audit log are never deleted. Each deletion is logged.

**Migration** `20261206090000_invoice_edits` is additive: a new table, new columns with defaults, and new enum values. No existing data is changed.

| Suite | Result |
|---|---|
| Unit + integration (Vitest), including new `invoice-edit` (6) and `data-cleanup` (6) | **85/85** |
| `tsc --noEmit`, `eslint`, `next build` | clean |
| `tests/e2e/phase1`, `phase2`, `pwa`, `delivery`, `inventory`, `reports` | all passed |
| `tests/e2e/final.mjs` (new) | 7/7 |

`tests/e2e/final.mjs` covers these end-to-end flows:
- **In-store sale and COD delivery** by a cashier, who has no edit access.
- **Invoice edit:**
  - the admin finds the invoice by number and payment filter;
  - quantity 5 → 3 and 1.5 kg fish added: stock 95 / 48.5, total Rs 2,550, no duplicate sale;
  - "(rev 1)" on screen and in print;
  - edit history with before/after;
  - the stock history link.
- **Delivery edit:** COD → JazzCash, the rider collects the fare (Rs 250) only, and stock is adjusted.
- **Data clean-up:**
  - backup download (no hashes);
  - delete one selected invoice: a wrong password deletes nothing; afterwards only that invoice is gone;
  - stock, users and products unchanged;
  - audit entries written;
  - a full clean-up needs **DELETE ALL DATA** plus an extra tick;
  - a manager gets 403.
- **Layout:** 380 px with no sideways scroll.
- **USB direct printing** with a simulated serial port:
  - the test page is sent;
  - a bill reprint sends the receipt bytes and no dialog opens.

Printing was verified with print recorders and a simulated serial port. **No physical printer was used.** Test each printer model once with *Print test*.

## Downloadable apps (5 Dec 2026, branch `feature/apps`)
- **Android APK** `HFS-POS-1.1.0.apk` (535 KB):
  - A TWA built from `android/twa` with Gradle 8.14, AGP 8.7.3, compile/target SDK 35 and min SDK 21.
  - `apksigner verify`: v1 and v2 signatures valid, certificate SHA-256 `17:55:05:B9…94:28`.
  - `aapt2 dump`: package `com.hassanfishstore.pos`, version 1.1.0 (2), launcher `LauncherActivity`, start URL `https://pos.hassanfishstore.com/pos`.
  - `assetlinks.json` serves the same fingerprint.
- **Windows installer** `HFS-POS-Setup-1.1.0.exe` (280 KB):
  - Built with NSIS 3.09. Valid PE32 Nullsoft installer.
  - The archive contents were checked: icon, uninstaller and plugins.
- **Download page** (`/download`, public). `tests/e2e/apps.mjs` passed 2/2:
  - It shows both apps with version, build, date, size, requirements, steps, SHA-256 and update notes. It is linked from the login page, the admin menu and the till header.
  - Both files download with the exact size and checksum, and the file type is correct (APK = zip, EXE = MZ).
  - The stable links `/download/android` and `/download/windows` redirect to the files.
  - **Same data:** a sale made at phone size (Pixel 7, as in the app) appears at once in the admin's web session.
  - Stock was deducted once.
  - No sideways scroll at 380 px.

**Not done here:**
- The container has no Android emulator (no KVM) and Wine crashes in it. So the APK and EXE were **not installed on a real device in this environment**.
- Please install each once on a branch phone and a Windows PC before giving them to staff.

## Mobile redesign (5 Dec 2026, branch `feature/mobile-redesign`, apps 1.2.0)

**What changed**
- **Phone and tablet navigation (below 1024 px):**
  - Admin: top bar with ☰, page title and **+ New sale**; a bottom tab bar (Home, Sales, Delivery, Reports, More); and a slide-in menu with all 17 sections grouped, the signed-in user, Change password and Sign out.
  - Till: compact header with ☰; bottom tabs (Billing, Delivery, Bills, Stock, More); the menu adds stock history, printer, download app, switch branch and admin.
  - The desktop sidebar and till header are unchanged, plus a **New sale** button.
- **Till:**
  - Fixed a 600 px-wide layout on phones.
  - The bill bar now sits in the page flow above the tabs.
  - Bigger **Print bill** and **Deliver order** buttons; 40 px remove buttons.
  - On short (landscape) screens the tab bar and the online pill hide.
- **Tables:** below 768 px every data table shows each row as a labelled card (`rtable` + `TableLabels`), with no cut-off columns. This covers sales, deliveries, products, categories, users, branches, audit, stock, prices, the invoice editor and the data clean-up list.
- **Filters:** on phones, filter forms fold behind a **Filters** button with an active-filter count, and fields sit two per row.
- **Touch:**
  - Inputs are 16 px on phones, so iOS does not zoom on focus.
  - Buttons are 44 px; filter controls are 44 px on touch screens.
  - The overview has a quick-actions row (New sale, Deliveries, Bills, Reports) and two-column stat cards.

**Tests**
- `tests/e2e/screens.mjs` (new) passes for every screen at **phone 390×844, phone landscape 844×390, tablet 820×1180 and desktop 1440×900**:
  - 26 admin pages (owner), 9 till pages (cashier, including the open bill sheet and the delivery form), plus login and download.
  - It fails if the page is wider than the screen or any element sticks out.
  - The menu opens with every link, sits fully on screen, has Sign out and closes with Esc. The bottom tabs are visible.
- All earlier suites still pass:
  - phase1, phase2, pwa, delivery, inventory, reports, final, apps;
  - Vitest 85/85;
  - tsc, eslint and the production build.
- Two test steps were updated for the new phone UI:
  - pwa: Sign out is now in the ☰ menu;
  - apps: the version is now 1.2.0.
- **Apps 1.2.0:**
  - APK `HFS-POS-1.2.0.apk` (versionCode 3) is signed with the same key, certificate SHA-256 `17:55:05:B9…94:28`. It has a white navigation bar to match the tabs.
  - Windows `HFS-POS-Setup-1.2.0.exe` built with NSIS.
  - Installed 1.1.0 apps show the new screens without reinstalling, because both load the live site.

**Not done here:** real-device checks of the APK and EXE on a physical phone or PC. There is no emulator or Wine in the container.

## Roles, order taker and hotel & restaurant accounts (6 Dec 2026, branch `feature/roles-accounts`)

**What changed**
- **Roles and permissions**
  - New role **Order Taker**.
  - Per-user permissions: the admin ticks or unticks 17 adjustable permissions per user. They are stored as grants and revokes against the role, and a manager can only grant what they hold.
  - All checks run on the server in `can()`, reloaded from the database on every request. They apply to server actions, pages and `/api/pos/catalog`.
  - Cashiers and order takers start at the till and get `/denied` on `/admin`.
- **Order taker screen**
  - The same fast till in *order mode*: bigger product buttons, + / − quantity buttons, **Send order** and **Delivery order**.
  - Delivery orders require name, phone and address.
  - After sending: a big order number, **Print order slip**, and **My orders** (Waiting, Billed with the receipt number, or Cancelled).
- **Cashier**
  - A **🧾 Waiting orders** counter that refreshes every 15 s.
  - **Open & bill** loads the order (with a yellow banner) into the normal bill or delivery form.
  - The ticket is claimed inside the sale or delivery transaction, so it is billed once only.
- **Hotel & Restaurant Accounts** (admin section)
  - Accounts get numbers HR-0001… and hold every field requested, including a previous balance.
  - **Daily orders:** the stock branch, agreed rates, g → kg entry, extra charges, Delivered now or Pending, and an optional payment.
  - Payments allow several per account; a wrong one is voided, not deleted.
  - Corrections move only the quantity difference in stock; cancelling returns the stock.
  - Ledger with running balance; per-order Paid / Partly paid / Unpaid status (oldest dues are cleared first).
  - Account dashboard with tabs: ledger, orders, payments and products.
  - **Printable statements** (ledger, payment history, outstanding) for any period, with Print and Save as PDF.
  - **Account reports:** consolidated, date-wise, product-wise and payment history, with period and customer filters.
  - An outstanding-balances card on the dashboard.
- **Backup** (format v2) now includes accounts, account orders and items, payments, tickets and users' permission lists. The data clean-up never deletes account records.
- **Database migration** `20261207090000_roles_accounts` is **additive only**: new enum values, new tables, new nullable or defaulted columns, and one new unique index on `StockMovement`. No column or table is dropped or changed.

**Tests**
- **Vitest 105/105** (was 85). New tests:
  - `tests/unit/accounts-ledger.test.ts`: balance, a date-range statement with brought-forward balance, same-day ordering, oldest-first payment status, report presets.
  - `tests/unit/permissions.test.ts`: order-taker limits, home screens, grants and revokes, Super Admin never limited, managers cannot grant what they lack.
  - `tests/integration/roles-accounts.test.ts`, against a real Postgres. Tickets:
    - concurrent duplicate sends make one ticket;
    - no stock moves on a ticket;
    - a cashier sees it, an order taker cannot bill;
    - a second bill of the same ticket is refused.
  - The same file, accounts:
    - only admins create accounts;
    - a delivered order deducts from its own branch once (concurrent retries included);
    - cashiers, order takers and other-branch managers are refused;
    - a pending order moves no stock until delivered, and concurrent delivery deducts once;
    - an edit moves only the difference and a stale edit is refused;
    - payments reduce the balance, retries count once and voiding restores it (admin only);
    - a payment taken with an order is linked;
    - a cancel returns stock once;
    - the consolidated report equals the ledgers.
- **New browser test `tests/e2e/roles-accounts.mjs`: 13/13 steps pass.** It covers:
  1. The admin creates a cashier (with an extra permission) and an order taker through the UI; the role defaults and the **Custom permissions** badge appear.
  2. The order taker (tablet 820×1180) lands on the order screen with no billing button, and `/admin` and `/admin/accounts` are denied.
  3. The order taker sends an order with + / − buttons, the slip prints (number and items checked) and no stock moves.
  4. The cashier lands on the POS, sees **Waiting orders: 1**, opens and bills it, and the bill prints. Stock moves once, the ticket is linked to the sale, and `/admin` is denied.
  5. The order taker sees the order as billed (LHR-000001).
  6. The admin revokes billing; the cashier's next catalogue request gets **403** from the server. Billing is then restored.
  7. The admin adds a hotel account (HR-0001, previous balance Rs 5,000).
  8. Order: 12,500 g → 12.5 kg at an edited rate of Rs 750, plus 4 packets and Rs 300 charges, totalling **Rs 11,475**. Stock leaves Lahore only (Faisalabad untouched) and the delivery slip prints.
  9. The ledger shows Rs 16,475. A payment of Rs 10,000 by bank transfer brings it to **Rs 6,475**.
  10. A statement for 2–31 Dec shows the previous balance carried forward (Rs 16,475), the payment and a closing balance of Rs 6,475, and prints. The outstanding statement shows Rs 6,475.
  11. The consolidated report and the dashboard card show Rs 6,475 outstanding.
  12. Cancelling the order returns all its stock and the balance becomes an advance.
  13. At phone width (390 px), the accounts list, account page, statement and reports have no sideways scrolling.
- **Earlier suites:**
  - Unchanged and passing: phase2, pwa, delivery, inventory, reports, final, apps.
  - phase1 passes after one expected update: a manager can now add *Cashier* and *Order Taker*.
  - It also caught a regression, which was fixed: admins and managers start at the till again, as before. Only users who cannot sell or take orders (e.g. auditors) start at the dashboard.
- **`tests/e2e/screens.mjs`** covers the new pages at phone, phone-landscape, tablet and desktop sizes: 15 account pages, `/orders` for the cashier, and the order taker's `/pos`, order sheet and `/orders`.
- tsc, eslint and the production build are clean.

**Not tested here**
- Printing on a physical thermal printer or real phone. Printing is checked through the browser print path.
- The production database. It is not reachable from the build container; Vercel applies the additive migration on deploy.

## Simple order workflow: one screen, Save & Print, Reprint (6 Dec 2026)

**What changed**
- **One screen for the order taker.**
  - The Order Taker role now bills and delivers directly. Its defaults are billing & payments, delivery orders, reprint, and own bills.
  - There is no separate cashier login and no second print step.
  - Unticking *Billing & payments* for a person brings back the old "send order to cashier" ticket mode.
- **Delivery form is one short step; the review step is removed.**
  - Required: customer phone and the payment choice.
  - Payment choices: Cash received, Bank transfer received, EasyPaisa / JazzCash received, or Cash on delivery (COD).
  - Service defaults to Bykea. Fare can be left empty (counts as 0).
  - Optional: name, address, Google Maps link, and a collapsible *Rider & extra details* (rider name and phone, bike number, receiver phone, note).
- **Save & Print Order** saves and prints in one click.
  - The same order key is reused on every retry, so a second press or a network retry returns the same order: no new order, no second stock deduction.
  - The next screen has **Reprint slip**.
  - The in-store bill buttons are now **Save & Print** and **Reprint bill**.
- **Shop pickup location in Admin → Settings.**
  - Stored in the existing settings record, so there is no database migration.
  - Printed on every slip.
  - Falls back to the branch name, address and branch link.
- **Slip**
  - Name, address and map QR are printed only when given.
  - COD status reads **COD - UNPAID**.
  - "Product total" is shown, and the boxed amount to collect reads **COLLECT Rs 2,700** (COD) or **COLLECT ONLY Rs 200** (paid in advance).
- Name and address are no longer required on order-taker delivery tickets either.

**Tests**
- Unit:
  - Order-taker permissions: one-screen defaults, ticket-only mode by revoking.
  - Slip payment rows.
  - A phone-only slip has no empty name or address lines.
- Integration (real Postgres):
  - A phone-only delivery is saved.
  - **COD Rs 2,500 + 200 → collect Rs 2,700, unpaid.**
  - **Bank transfer paid → collect Rs 200, paid.**
  - Pressing Save again returns the same order with one stock movement.
  - The order taker bills an in-store sale directly; concurrent retries give one sale and one payment.
- **New browser test `tests/e2e/simple-flow.mjs`: 9/9 steps pass.**
  1. The admin saves the pickup location in Settings; a `javascript:` link is refused.
  2. The order taker sees Print bill / Deliver order, with no send-to-cashier step.
  3. COD phone order: the slip has the pickup from Settings, "Status: COD - UNPAID" and "COLLECT Rs 2,700". Stock goes 100 → 97.5 kg.
  4. Reprint twice: still one order, one stock movement, stock unchanged.
  5. WhatsApp order paid by bank transfer with a map link and no address: "(ALREADY PAID)", "Payment: Bank transfer", "COLLECT ONLY Rs 200", QR present, 2,700 absent.
  6. Phone-only delivery paid by JazzCash with no fare: "NOTHING TO COLLECT", no empty placeholders.
  7. In-store sale paid by EasyPaisa: Save & Print, then Reprint bill. One sale, one payment of Rs 900, stock correct.
  8. Records: the three delivery orders have the right method, status, total, fare and collect amount; 4 stock movements in total, none from reprints.
  9. The tablet (820 px) and phone (390 px) delivery forms have no sideways scrolling, and Save & Print Order is reachable.
- **Earlier suites updated for the new labels:** delivery, final, screens, roles-accounts, apps, inventory, phase2, pwa.
  - roles-accounts now creates its ticket-only order taker by unticking Billing & payments.
- Found and fixed while testing:
  - The phone error was not shown when no payment was chosen yet.
  - `/deliveries/new` (old link) could send a doubled redirect header on the first request after a build; it now renders per request.

**Not tested here**
- Physical thermal printers and real phones; printing is checked through the browser print path.
- The production database (not reachable from the build container). No migration is needed for this change.

## Users, hotel accounts, bulk purchase & raw stock, offline orders (6 Dec 2026, branch `feature/admin-enhancements`)

**Automated results**
- Unit + integration (Vitest): **128 / 128 passed**. New:
  - `tests/integration/admin-enhancements.test.ts`
    - 30 Mann × 8,000 + 2,000 = 242,000 → 1,200 kg raw stock.
    - Retries save once; duplicate warning.
    - Issue 5 Mann → 25 Mann (1,000 kg) remain, Lahore gets 180 kg ready stock; the ready stock can be sold.
    - Over-issue refused.
    - Cancel issue reverses both stocks once.
    - Correction moves the difference, stale edit refused, old values audited.
    - Returns, wastage; cancelling a purchase whose stock was used is refused.
    - Sum of raw movements = stock.
    - User history counts.
    - Account deactivate / archive / restore / delete blockers.
  - `tests/unit/purchase-units.test.ts`: units, totals, formatting, user status.
  - Delivery queue tests added to `tests/unit/offline-queue.test.ts` (endpoint, order numbers, prices-changed → "send with today's prices").
  - Offline delivery sync tests added to `tests/integration/delivery.test.ts` (keeps the time taken, no duplicates, price change refused until confirmed).
- Browser end-to-end (Playwright, production build): every suite passed — phase1, phase2, pwa, delivery, inventory, reports, final, apps, roles-accounts, screens, simple-flow, and the new **enhancements** suite:
  1. User add (phone/email), view, edit (name, contact, role).
  2. Deactivate (sign-in blocked), activate, delete (no history → removed).
  3. User with history → soft-deleted, sale still linked, restore.
  4. Account add / edit / deactivate / archive (balance warning + tick box) / restore; delete refused with a balance.
  5. Bulk purchase 30 Mann; double click → one purchase; same purchase again → "second purchase?" warning.
  6. Issue 5 Mann → 25 Mann remain; branch ready stock 180 kg; stock history shows "Made from bulk stock".
  7. Correction with audit trail; return to supplier; report totals; print; CSV; search by supplier.
  8. Online sale (tablet).
  9. Offline sale + offline delivery order → "2 pending sync", slip "PENDING …", nothing on the server yet.
  10. Back online → "Synced 2 offline order(s)", "All synced", delivery order numbered, stock deducted once; a repeat sync creates nothing.
  11. New screens at 390 / 820 / 1280 px: no sideways scroll, each page under 5 s on the test server.

**Not tested:** real phones and tablets on real mobile data, real thermal printers, and the live database. The live site gets the two additive migrations (`20261208090000_admin_bulk_purchase`, `20261208091000_perf_indexes`) on deploy.

## Daily Menu and final integration check (7 Dec 2026, same branch `feature/admin-enhancements`)

**What changed**
- New **Admin → Menu management** (`/admin/menu`, permission `menu.manage`: Super Admin and Branch Manager, adjustable per user). It covers:
  - add products from the catalogue search into sections;
  - on/off;
  - "available today";
  - move up/down or to another section;
  - short card name;
  - quick price (only for users who can edit products);
  - remove (keeps the product);
  - manage sections.
- POS opens on the **Daily menu**, laid out section by section. **All products** tab with the category chips; search always covers every product.
- Items marked not available today:
  - are hidden from the menu and disabled in All products;
  - are refused by the server for new bills, delivery orders and order tickets;
  - in offline sales that already happened, are still accepted when they sync.
- Optional setting **"Do not sell more than the stock left"** (off by default):
  - checked on the till, with the message "Only 5 pkt … left";
  - enforced on the server, counting several lines of the same item together.
- The till refreshes menu/prices/stock every 45 s, when brought back to the screen, after a sale and when the internet returns. Offline it uses the last saved menu. A menu saved on an earlier day shows a chip and its old "not available today" marks are ignored.
- Menu tables are included in backups. Migration `20261208092000_daily_menu` is additive (2 new tables + 5 starting sections).
- **Bug fixed during the integration check:** on a double click / retry, the bulk-purchase form could answer "Is this a second purchase?" instead of returning the same purchase. Same-form retries are now recognised.

**Automated results**
- Vitest: **134 / 134 passed** (5 runs in a row). New `tests/integration/daily-menu.test.ts`:
  - sections;
  - add/duplicate/variant rules and permissions;
  - ordering, moving, hiding;
  - remove keeps the product;
  - audit;
  - "not available today" for bills/tickets vs offline sync, and expiry the next day;
  - stock limit, including the combined lines and never-stocked items;
  - price edit rights;
  - sections.
- Playwright on the production build: **all 13 suites passed** (phase1, phase2, pwa, delivery, inventory, reports, final, apps, roles-accounts, screens, simple-flow, enhancements, and the new **menu** suite):
  1. The POS opens on the Daily menu (cashier, desktop).
  2. Items are grouped Fish / Chicken / Beef / Mutton / Other Products in order.
  3. All products shows the full catalogue with categories, and search finds items that are not on the menu.
  4. Admin removes an item; the product is kept and the removal is audited.
  5. The removed item disappears on the employee's till after sync and is still in All products.
  6. Admin adds a new product by search and moves it to the top.
  7. The new product appears in the right section, in the right place.
  8. A "not available today" item cannot be selected (card disabled; the server says so too); a hidden item is still sellable.
  9. One tap adds; + and − work; the 1.5 kg weighed item, totals (Rs 3,000), the stock deduction and the stock limit are all correct.
  10. Android phone (Pixel 7, order taker), tablet portrait and landscape, and admin on a phone: no sideways scroll, and the bill works.
  11. Offline, the till keeps the last menu and an offline sale is saved. Back online, the sale syncs once and the menu change made meanwhile arrives.

**Not tested:**
- real devices;
- real printers;
- the live database.

## Phone fixes: pop-ups and list cards (7 Dec 2026, branch `fix/mobile-popups`)
- **"Receipt printer…" pop-up** (Reports & analytics, Bulk purchase report) went off the left edge of the phone. It now opens inside the page at full width on phones. On wider screens it opens towards the side that has room.
- **List cards on phones:** cells with several lines (customer name / phone / address, order number / date) were squeezed side by side and broke words ("Ayesh a Khan"). Each line now gets its own row.
- **Screens suite strengthened:**
  - checks the left edge as well as the right;
  - opens every pop-up / fold-out panel before checking;
  - covers 16 more pages (Menu management, all Bulk purchase pages, user details, product import, new branch, new delivery order, rider location, All products tab, denied page).
  - Shown to catch the original bug: the old pop-up measured −126 px on a 360 px phone.
- **Results:**
  - Screens suite: 302 checks pass.
  - Full regression: all 13 Playwright suites pass.
  - Vitest: 134 / 134.
