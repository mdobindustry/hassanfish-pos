# POS user guide (cashier)

1. **Sign in** at pos.hassanfishstore.com with your username and password. If you work at more than one branch, choose the branch.
2. **Add items**
   - The till opens on the **Daily menu**: today's main items in rows (Fish, Chicken, Beef, Mutton, Other Products). One tap adds an item. **All products** (next to *Daily menu*) shows everything, with the category tabs.
   - **Scan a barcode**, or type the name, code or barcode in the search box and press Enter, or tap the item.
   - **Weighed items (kg):** a box opens. Type the weight, e.g. `1.75`. The amount shows before you add.
   - Items without a fixed price ask for the **price** too.
   - Tap a line in the bill to change the quantity, or ✕ to remove it.
3. **Discount:** only if your account allows it, up to the limit set by the owner. Managers can give any discount.
4. **Choose how the order goes.** Below the total there are two buttons:
   - **Print bill (F9):** the customer is in the shop.
   - **Deliver order (F8):** a rider takes the order to the customer. See *Delivery orders* below.
5. **Print bill → payment**
   - Choose the method and amount. Quick buttons: Exact, 500, 1000, 5000.
   - **Split payment** adds a second method.
   - The change is shown in large letters.
   - Card, bank and wallet payments are recorded as the customer tells you; they are not checked electronically.
   - Press **Save & Print**. The sale is saved and the bill prints at once. No delivery form appears.
   - If you see *"Not saved — the server could not be reached"*, check the internet and press it again. The same bill is **never saved twice**.
6. **New bill:** press Enter or tap **New bill**.

Good to know:
- An unfinished bill survives a page refresh on the same device.
- Without internet you can keep adding items, but you cannot confirm until the connection is back.
- **Bills** (top bar on a PC, bottom tab on a phone) lists your bills of today. Search by receipt number to find older ones.
- Keyboard (PC): **F2** search, **F4** discount, **F9** print bill, **F8** deliver order, **Esc** close.

## Daily menu (admin / branch manager)
**Admin → Catalogue → Menu management.** Changes reach every till within about a minute (or at once when the till is reopened or **↻** is tapped).
- **Add a product:** type part of the name or code in *Search products*, choose the section, tap **Add**. Only products that are on sale can be added.
- **On menu** (untick): hides the card from the Daily menu. The product can still be sold from **All products**.
- **Available today** (untick): the item cannot be sold anywhere today, on any till (sold out). It comes back by itself tomorrow.
- **↑ / ↓** change the order inside a section; the section list changes the section.
- **Remove** takes it off the menu only. The product, its stock and its sales are **not** deleted.
- **Edit name on card / price:** a short name for the card (bills keep the product name). The price box shows only for users who may edit products; branch prices set in *Branch prices* still win.
- **Menu sections** (bottom): rename, Urdu name, order, hide, add new sections. A section can be deleted only when empty.
- **Settings → Stock at the till → "Do not sell more than the stock left"** (off by default): bills, delivery orders and order tickets are stopped when they ask for more than the branch stock. Items never stocked at the branch are not limited.

## Using a phone or tablet
- **Bottom tabs:** Billing, Delivery, Bills, Stock. **More** (or ☰ at the top) opens the full menu: stock history, printer setup, download app, switch branch, admin panel, change password and **Sign out**.
- On the billing screen, tap items, then tap the red **"N item(s) · View bill"** bar. The bill opens full screen with **Print bill** and **Deliver order**. **← Add more** goes back to the items.
- Admin on a phone: the bottom tabs are **Home, Sales, Delivery, Reports**. **More** / ☰ shows every admin section, grouped. The red **+ New sale** button at the top opens the till.
- Long lists (sales, products, users, stock) show as cards. Tap **Filters** to search or filter.
- With the phone sideways, the bottom tabs hide to make room. Use ☰ at the top instead.

## Printing the bill
- The bill prints automatically after **Save & Print**. It uses the printer set up under **Printer** in the top bar: Bluetooth, USB (direct) or the system printer. If the direct printer cannot be reached, the print window opens instead. See `PRINTER_SETUP.md`.
- **Reprint bill:** prints another copy (no new sale, no stock change).
- **Choose printer…:** always opens the print dialog.
- **View bill:** opens the saved bill. You can print it again from there.

## Delivery orders (inDrive / Bykea / Yango)
Delivery starts on the same billing screen, so the items are never typed twice. There is no link to the courier apps: book the ride in the app yourself, then record it here.

1. Add the items and quantities as on any bill.
2. Tap **Deliver order** (F8). One short form opens. Only the **customer phone** and the **payment** must be filled in; everything else is optional:
   - **Customer:** phone; name, address and Google Maps link only if you have them.
   - **Delivery:** service (inDrive, Bykea, Yango or Other) and the **delivery fare** (leave empty for 0).
   - **Payment** (choose one):
     - **Cash received**, **Bank transfer received** or **EasyPaisa / JazzCash received**: the products are already paid, so the rider collects **only the fare**. Example: order Rs 2,500 paid by bank transfer, fare Rs 200 → **Rs 200 to collect**.
     - **Cash on delivery (COD)**: the products are unpaid; the rider collects the order **and** the fare. Example: Rs 2,500 + fare Rs 200 = **Rs 2,700 to collect**.
     - The box under the buttons shows the product total, fare, Paid / COD and the amount the rider collects.
   - **Rider & extra details (optional):** rider name, rider phone, bike number, receiver phone, note.
   - **Pickup:** filled in automatically from **Admin → Settings → Delivery pickup location** (or the branch's address and link).
3. **Save & Print Order.** The order is saved once (pressing it again, or a retry after a network error, never makes a second order or takes stock twice), the stock is deducted and the **rider slip prints at once**. The slip shows:
   - order number, date and time, service
   - shop pickup location (+ map link)
   - customer phone, and name / address / map QR only if given
   - items and quantities, **product total**, delivery fare
   - payment method and status (**PAID** or **COD - UNPAID**)
   - the amount to collect in a box: **COLLECT Rs 2,700** (COD) or **COLLECT ONLY Rs 200** (paid in advance) or **NOTHING TO COLLECT**
4. On the next screen:
   - **Reprint slip** prints another copy. It never creates a new order or changes stock.
   - **Print customer bill** prints a normal invoice for the customer, separate from the slip.
   - **Copy details for rider** copies the details, including the pickup link and bike number, for WhatsApp or the ride app.
   - **View order** opens the order.
5. Later, open the order from **Delivery** in the top bar:
   - **Handed to rider** → **Delivered**, or **Cancel**
   - cash on delivery: tap **Cash received** when the rider hands in the cash. Orders paid in advance cannot be switched to cash on delivery, so the customer is never charged twice.
   - add or correct the rider, phone or bike number
   - reprint the slip; the number of prints is recorded

Delivery orders need internet to save. Every order is saved automatically in **Admin → Delivery orders**.

### Shop pickup location
- **Admin → Settings → Delivery pickup location:** type the shop pickup address and paste the shop's Google Maps link once. Both print on every delivery slip.
- If Settings is left empty, the slip uses the branch name and address, and the branch link that a manager saves under **Branch** in the top bar (paste the link or tap *Use my current location* in the shop).

### Admin
**Admin → Delivery orders** lists every order, with rider and bike number, and filters for date, branch, service, status and payment. The search also finds a bike number. The page also shows the totals, and how much is not yet paid. Open an order to see the full details or reprint the slip.

## Branch stock

Each branch has its own stock. Only the admin (Super Admin) can add stock to a branch. Sales take stock off automatically.

### Admin: giving stock to a branch
**Admin → Assign stock** → choose the branch → type the quantity next to each item (weighed items can be typed in kg or g) → add an optional note (supplier, vehicle, invoice no.) → **Assign stock**.
- Each assignment gets a number such as `LHR-T00001`. Its transfer note can be printed.
- The first assignment is shown as the branch's *first* (opening) stock. Later ones are shown as *more* (additional) stock.
- Stock starts at 0 for every branch until the admin assigns it. Sales made before this feature are not counted.

### Admin: overview and reports
**Admin → Branch stock**:
- **All branches (compare):** a card per branch, plus a table of items × branches.
- Pick a single branch to see:
  - received (first + additional), sold, returns/corrections and remaining, per product and per category
  - a "Needs stock" list
- Filter by period (today, last 7 days, this month or custom dates), category and product. **Print report** prints the page.

**Admin → Stock history** lists every movement with date, branch, item, quantity, stock after, the reference (transfer, bill or delivery), the user and the reason. Movements are: received, sold, delivery, invoice cancelled, delivery cancelled, customer return and correction. Filter by branch, period, category, movement type and product.

**Correct stock** (admin only) adds or removes stock for damage, counting errors and similar. A reason is required. The same page sets an item's *low-stock level*. Without one, an item counts as low at 10% of what the branch received.

### Branch: My branch stock
Managers and cashiers tap **Stock** in the top bar. They see only their own branch:
- received, sold and remaining stock, per product and per category
- the stock received from the admin, and the full history
- the same period filters (daily, weekly, monthly or custom)

They cannot add or correct stock. The billing screen also shows "N left" on each item.

### When stock changes
| Event | Stock |
|---|---|
| Bill saved (online or synced from offline) | goes down |
| Delivery order saved | goes down |
| Reprinting or viewing a bill | no change |
| Delivery order cancelled | back up, once |
| **Cancel invoice** (manager, on the bill page) | back up, once; the bill is marked VOIDED |
| **Return items** (manager, on the bill page) | back up by the returned amount; a refund is recorded and the bill becomes partly or fully refunded. You cannot return more than was sold. |

If a branch sells more than it has, the sale still goes through. The item is then shown as **Short** (below zero), so the admin can correct it or send more stock.

## Reports & analytics

**Admin → Reports & analytics.**
- The admin sees all branches. Branch managers and auditors see only their own branch. Cashiers have no reports.

**1. Choose the report**
- **Daily** (today)
- **Date-wise** (any one day)
- **Weekly** (7 days ending on a date)
- **Monthly** (pick a month)
- **Custom date range** (from → to)

Also choose the branch (all branches combined, or one branch), the product category, and how the sales trend is grouped. Then tap **Generate report**.

**2. What the report shows**

| Section | Contents |
|---|---|
| Sales analytics | orders, products sold, total/paid/unpaid amounts, cash, bank transfer, EasyPaisa and JazzCash payments, cash-on-delivery orders, cancelled and returned orders, delivery orders, in-store sales |
| Financial summary | revenue, amount received, outstanding, delivery charges, COD collection amount, and a payment-method table (in-store, delivery, refunds, received) |
| Product-wise sales | quantity sold, returns, sales amount and share for each product (best sellers first), plus category totals |
| Branch-wise analytics | branch comparison, payment breakdown per branch, daily/weekly/monthly sales per branch, and product sales per branch |
| Delivery & courier | orders per service, total fares, COD vs advance paid, amount collected by riders, amount still with riders, and the full order history |

**How the figures are worked out**
- Cancelled bills and cancelled delivery orders are not counted. Refunds are deducted on the day they were given.
- Delivery fares belong to the rider. They are shown separately and never added to sales.

**3. Print and PDF**
- **Print report** prints the full report on any connected printer. The menu and buttons are left off the paper.
- The printout shows:
  - shop name and report title
  - date range and branch
  - all sections and totals
  - the time the report was generated
- **Save as PDF** opens the same print window. Choose **Save as PDF** as the printer.
- **Receipt printer… → Print summary** prints a short financial summary on the till's 58/80 mm thermal printer.

## Editing an invoice or delivery order (admin)

Only the **Super Admin** can edit a saved bill.

**1. Find it**
- **Admin → Sales:** search by receipt number, or filter by date, branch, status and payment method.
- **Admin → Delivery orders:** search by order number or phone.

**2. Open the editor**
- On the bill, press **Edit invoice**. On a delivery order, press **Edit order**.

**3. What you can change**
- quantities: type the new quantity;
- items: **Remove** an item, or add one with **Add an item**;
- the discount;
- payments: method, amount and reference;
- for delivery orders: customer, phone, address, location, service, rider, bike number, pickup, note, payment mode (COD / paid in advance) and delivery fare.

**4. Save**
- **New totals** shows the new total, the payment or short amount, and what the rider collects.
- Write the **reason**, then press **Save changes**.
- The bill page shows the updated bill. **Print bill** prints it with **(rev 1)**, **(rev 2)** … after the number.

**What happens to stock and history**
- Branch stock changes by the **difference only**. For example, 5 → 3 packets puts 2 packets back. Adding an item takes it out.
- Stock history shows *Invoice edited* with a link to the edit.
- Items already on the bill keep their original price. New items use today's branch price.
- **Edit history** on the bill lists each edit with:
  - the before and after values;
  - the date and time;
  - who made the change;
  - the reason.
- The edit is also in the audit log.
- A bill is never saved twice. If two people edit at the same time, the second is asked to reload.
- Cancelled bills, and bills with returns, cannot be edited. Use **Return items** for those.

## Data & backup (admin)

**Admin → Data & backup** (Super Admin only).

**Stored records** shows how many invoices, payments, returns, delivery orders, edits and stock records are stored.

**Backup**
- **Download full backup** saves a JSON file with every sales, delivery and stock record, plus branches, products, prices, users and settings.
- Passwords are never included.
- **Last 30 days** saves only that period.

**Delete records**
1. Choose what to delete:
   - **Selected invoices:** pick dates, press **Show records**, then tick the invoices and orders.
   - **A date range:** everything between two dates, for one branch or all.
   - **Everything:** a full clean-up. You can also tick *clear the stock history*.
2. Press **Preview deletion**. A warning shows exactly:
   - how many invoices, lines, payments, returns, edits and orders will go;
   - their value and dates;
   - the record numbers.
3. Confirm:
   - download the backup and tick the box;
   - type **DELETE** (or **DELETE ALL DATA** for a full clean-up, plus an extra tick);
   - enter your password.
4. Press **Delete … permanently**.

**Safety rules**
- Never deleted:
  - users, branches, products, categories and prices;
  - settings;
  - current stock levels;
  - the audit log;
  - hotel / restaurant accounts, their orders, payments and ledgers.
- Deleting old bills does **not** change current stock: what was sold stays sold.
- If new bills arrive between the preview and the delete, nothing is deleted and you are asked to preview again.
- Each backup and each deletion is recorded in the audit log, including the record numbers.
- Making a report never deletes anything.

## Roles and permissions (admin)

| Role | Starts at | Can do |
|---|---|---|
| **Super Admin** | Till (or dashboard) | Everything, every branch. |
| **Branch Manager** | Till of their branch | Sell, edit/void bills, stock, reports, hotel accounts (orders and payments) for their branches; add cashiers and order takers. |
| **Cashier** | Till | Bill, take payment (cash/COD), delivery orders, print bills and slips, bill the waiting orders, own recent bills. **No admin dashboard.** |
| **Order Taker** | Till | One-screen workflow: take phone / WhatsApp / counter orders, record the payment, **Save & Print** the bill or delivery slip, reprint, see own bills and delivery orders. **No discounts, cancelling, refunds, admin or accounts.** Untick **Billing & payments** for a person who should only send orders to a cashier (see below). |
| **Auditor / Accountant** | Dashboard | Read-only: sales, reports, stock, accounts. |

**Adding a user:** Admin → Users & cashiers → **Add user**. Choose the role: the **Permissions** list ticks that role's defaults. Tick or untick boxes for this one person (a blue **changed** badge marks a difference from the role). A manager can only give permissions they hold themselves. The user list shows **Custom permissions** for such users.

Permissions are checked by the server on every action and every page, not only by hiding buttons. A change takes effect on the user's next click; there is no need to sign them out.

## Order taker → cashier (optional)

Only for order takers whose **Billing & payments** permission is switched off (Admin → Users → the person → untick the box). By default an order taker bills and prints directly, as above.

**Order taker (phone or tablet):**
1. Sign in. The order screen opens with large product buttons and categories.
2. Tap products; use **+ / −** for packets and pieces, or tap a line to type a weight.
3. Tap **Send order** (customer in the shop) or **Delivery order** (phone required; name and address optional).
4. A big order number appears (e.g. **#0007**). Tap **Print order slip** if needed, then **New order**.
5. **My orders** shows each order as *Waiting*, *Billed* (with the receipt number) or *Cancelled*.

**Cashier:**
1. The **🧾 Waiting orders** button shows how many orders are waiting (it refreshes every 15 seconds).
2. Tap it → **Open & bill #0007**. The items load into the bill with a yellow banner showing who sent it.
3. Check the items, then **Print bill** (or **Deliver order** for delivery orders: the customer details are already filled in).
4. The order is marked billed and linked to the receipt. It cannot be billed twice, even from two tills.

Orders sent by an order taker move no stock and no money; stock is taken only when the cashier bills them.

## Hotel & restaurant accounts (admin)

Admin → **Hotel & restaurant accounts**. Every account gets a number like **HR-0001**.

**Add an account:** name, type, owner/manager, contact and WhatsApp, address, area, Google Maps link, opening date, **previous balance** (what they already owed; use a minus sign for an advance), usual supplying branch, Active/Inactive and notes.

**Daily order:** open the account → **+ New order**.
1. Choose the date and the **supplying branch**: stock is taken from this branch.
2. Tap products. For each line enter the quantity (kg items can be typed in **g**, which is converted to kg) and the **agreed rate**. The branch price is filled in and can be changed.
3. Add extra charges (delivery, cleaning, ice) if any.
4. Choose **Delivered now** (stock is taken at once) or **Pending** (no stock yet; press **Mark delivered** later).
5. Optional: record a payment received with the order.
6. Save. The order page shows a **printable delivery slip/bill**, the stock movements and the history.

**Payments:** **Receive payment** → amount, date, method, reference and notes. Several payments are allowed. A wrong payment is **voided** by an admin, with a reason: it stays in the history but no longer counts.

**Corrections:** **Correct order** changes items, rates, date or charges, with a reason. Only the difference in quantity moves stock. **Cancel order** returns the stock of a delivered order. Both are in the audit log.

**How the balance works:** previous balance + delivered orders − payments. Pending and cancelled orders are not charged. Payments clear the oldest dues first, so each order shows **Paid**, **Partly paid** or **Unpaid**.

**The account page** shows the balance, previous balance, total purchases and payments, contact details, pending deliveries, and tabs for the **ledger** (date range, running balance), **orders**, **payments** and **products** (quantity and amount per product).

**Statements:** **Statement / print** → choose *Ledger statement*, *Payment history* or *Outstanding balance* and a period (this month, last month, this week, today, all, or custom dates). It shows the business name, customer, account ID, period, previous balance, orders, payments and current balance. Press **Print**, or **Save as PDF** (choose "Save as PDF" as the printer).

**Reports:** Admin → **Account reports**: all accounts in one table (opening, purchases, payments, closing, balance today), a date-wise view, product-wise totals and payment history, filtered by period and customer. The dashboard shows the total outstanding and the accounts that owe the most.

**Deactivate, archive, delete (account page → Contact card):**
- **Deactivate:** no new orders; everything stays visible.
- **Archive:** for a closed hotel. It is hidden from the normal list (filter **Archived** shows it) and all orders, payments and statements are kept. If it still owes money you are warned and must tick a box to confirm.
- **Activate / Restore** brings it back.
- **Delete** only works for an account with no orders, no payments and no balance (for example one created by mistake). Otherwise the app explains why and offers **Archive** instead — financial history is never deleted.

## Users (admin)

Admin → **Users & cashiers**. The list shows each user's status: **Active**, **Inactive** (no sign-in for 30 days), **Locked**, **Deactivated** or **Deleted**. Filter by status and search by name, username, phone or email.

- **Add user:** name, username, phone, email, role, password, branches, permissions.
- **View:** click a user — role, phone, email, branches, last sign-in, date added, and how much history they have (sales, deliveries, account orders, purchases…).
- **Edit:** the same page — name, contact details, password reset, branches, role and permissions.
- **Deactivate / Activate:** a deactivated user cannot sign in (any open session ends at once). Their history stays.
- **Delete** (asks for confirmation first):
  - A user with **no history** is removed for good.
  - A user **with history** (sales, orders, purchases, logs) is **not** erased: they are marked *Deleted* and deactivated, and every sale/payment still shows their name. **Restore** undoes it.
- You cannot deactivate or delete yourself or the last Super Admin.

## Bulk purchase & raw stock (admin)

Admin → **Bulk purchase & raw stock**. Raw stock is what you buy in bulk from the mandi/supplier, before it is cleaned or sent to a branch. It is kept separate from branch (ready) stock. 1 Mann = 40 kg; Dozen = 12 pcs.

**Record purchase** (`+ Record purchase`): item (pick or type a new one), date & time, supplier/Mandi, quantity + unit (Mann, KG, Grams, PCS, Dozen), rate per unit, additional expenses (transport, labour, ice), notes. Totals are worked out as you type — e.g. 30 Mann × Rs 8,000 = Rs 240,000 + Rs 2,000 = **Rs 242,000** — and 1,200 kg is added to raw stock. Each purchase gets a number (**BP-000001**). Pressing Save twice saves it once; a purchase identical to one saved in the last 30 minutes asks *"Is this a second purchase?"* first.

**Raw stock** (the main page): for every item — purchased, issued/used, **remaining**, total cost and average rate. Click an item for its full movement history (every purchase, issue, return and correction with the balance after it), plus **Correction / wastage** (spoiled or re-weighed stock, with a reason) and **Edit item**.

**Issue / convert** (`Issue / convert stock`): choose the raw item, quantity issued, date, and where it goes:
- **Ready stock at a branch:** choose the branch and the product made (e.g. Rahu Fish (cleaned)) and enter the **ready quantity you actually got** (often less than issued). That amount is added to the branch's stock, shown as *Made from bulk stock* in Stock history.
- **Processing / cleaning only:** raw stock goes out, no branch stock is added.
Example: 30 Mann bought, 5 Mann issued → **25 Mann remain**. You cannot issue more than is left. Each issue gets a number (**RI-000001**); **Cancel this issue** (with a reason) puts the raw stock back and takes the ready stock off the branch.

**Purchase page:** details and totals, **Correct details** (with a reason; raw stock changes by the difference; old → new values are kept in the history), **Return to supplier** (quantity + money back), **Cancel purchase** (entered by mistake; kept on record as Cancelled). Nothing is ever deleted.

**History & reports:** **Purchase history** — search by purchase number, item or supplier; filter by item, supplier, day, week, month or custom dates; totals for goods, expenses and net spent. **Reports & print** — the same filters, totals by item (bought, cost, average rate, issued, remaining), all purchases and issues, **Print report**, **Save as PDF** (choose "Save as PDF" as the printer), **Export CSV (Excel)**, and a short summary for the receipt printer.

Permissions: *Bulk purchases: view* / *manage* (Super Admin has both; Auditor can view). They can be granted per user.

## Working without internet (till)

The till keeps working on weak or no internet: sales **and delivery orders** are saved on the device and sent automatically when the internet is back. The chip shows **N pending sync**, **N sync failed** (tap it for the reason) or **✓ All synced**. Offline delivery slips print **PENDING xxxx**; the real order number comes on sync. Each order has a unique key, so nothing is ever saved twice. See `PWA_OFFLINE.md` for the details and limits.
