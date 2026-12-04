# POS user guide (cashier)

1. **Sign in** at pos.hassanfishstore.com with your username and password. If you work at more than one branch, choose the branch.
2. **Add items**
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
   - Press **Confirm & print bill**. The sale is saved and the bill prints at once. No delivery form appears.
   - If you see *"Not saved — the server could not be reached"*, check the internet and press it again. The same bill is **never saved twice**.
6. **New bill:** press Enter or tap **New bill**.

Good to know:
- An unfinished bill survives a page refresh on the same device.
- Without internet you can keep adding items, but you cannot confirm until the connection is back.
- **Bills** (top bar) lists your bills of today. Search by receipt number to find older ones.
- Keyboard (PC): **F2** search, **F4** discount, **F9** print bill, **F8** deliver order, **Esc** close.

## Printing the bill
- The bill prints automatically after **Confirm & print bill**. It uses the printer set up under **Printer** in the top bar. If no Bluetooth printer is set up, the phone/PC print dialog opens so you can choose a printer or save a PDF.
- **Print again:** prints another copy.
- **Choose printer…:** always opens the print dialog.
- **View bill:** opens the saved bill. You can print it again from there.

## Delivery orders (inDrive / Bykea / Yango)
Delivery starts on the same billing screen, so the items are never typed twice. There is no link to the courier apps: book the ride in the app yourself, then record it here.

1. Add the items and quantities as on any bill.
2. Tap **Deliver order** (F8). The delivery form opens. Fill in:
   - **Customer:**
     - name and phone
     - receiver phone, if someone else receives the order
     - full delivery address
     - Google Maps location link that the customer shared
   - **Rider:**
     - service: inDrive, Bykea, Yango or Other
     - rider name if known
     - rider phone
     - **bike / vehicle number**
   - **Shop pickup:** the shop address and Google Maps link fill in automatically. Change them only if the rider collects from somewhere else.
   - **Payment:**
     - status: Cash on delivery, Paid or Unpaid
     - method
     - optional note
3. **Next: review.** Check every detail. **← Edit** goes back without losing anything.
4. **Confirm & print slip.** The order is saved with a number like `LHR-D00001` and the **rider slip prints at once**. It shows:
   - shop name and pickup location
   - rider name, phone and **bike number**
   - customer name, phones and address
   - QR code and link for the map
   - all items, the total and the amount to collect
5. On the next screen:
   - **Print rider slip** prints the slip again.
   - **Print customer bill** prints a normal invoice for the customer, separate from the slip.
   - **Copy details for rider** copies the details, including the pickup link and bike number, for WhatsApp or the ride app.
   - **View order** opens the order.
6. Later, open the order from **Delivery** in the top bar:
   - **Handed to rider** → **Delivered**, or **Cancel**
   - change the payment to **Paid** when the rider brings the cash
   - add or correct the rider, phone or bike number
   - reprint the slip; the number of prints is recorded

Delivery orders need internet to save. Every order is saved automatically in **Admin → Delivery orders**.

### Shop pickup location (manager)
**Branch** in the top bar → paste the shop's Google Maps link (or tap *Use my current location* while standing in the shop) → **Save**. Riders get this link in the copied details.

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
