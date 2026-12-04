# POS user guide (cashier)

1. **Sign in** at pos.hassanfishstore.com with your username and password. If you work at more than one branch, choose the branch.
2. **Add items**
   - **Scan a barcode**, or type the name, code or barcode in the search box and press Enter, or tap the item.
   - **Weighed items (kg):** a box opens. Type the weight, e.g. `1.75`. The amount shows before you add.
   - Items without a fixed price ask for the **price** too.
   - Tap a line in the bill to change the quantity, or ✕ to remove it.
3. **Discount:** only if your account allows it, up to the limit set by the owner. Managers can give any discount.
4. **Pay (F9)**
   - Choose the method and amount. Quick buttons: Exact, 500, 1000, 5000.
   - **Split payment** adds a second method.
   - The change is shown in large letters.
   - Card, bank and wallet payments are recorded as the customer tells you; they are not checked electronically.
5. **Confirm sale.**
   - Wait for **"Sale saved"** and the receipt number.
   - If you see *"Not saved — the server could not be reached"*, check the internet and press Confirm again. The same bill is **never saved twice**.
6. **New bill:** press Enter or tap **New bill**.

Good to know:
- An unfinished bill survives a page refresh on the same device.
- Without internet you can keep adding items, but you cannot confirm until the connection is back.
- **Bills** (top bar) lists your bills of today. Search by receipt number to find older ones.
- Keyboard (PC): **F2** search, **F4** discount, **F9** pay, **Esc** close.

## Printing the bill
After **Confirm sale** you see two buttons:
- **Print bill:** prints straight away on the printer set up under **Printer** in the top bar. If no Bluetooth printer is set up, the phone/PC print dialog opens so you can choose a printer or save a PDF.
- **Choose printer…:** always opens the print dialog.
- **View bill:** opens the saved bill. You can print it again from there.

## Delivery orders (inDrive / Bykea / Yango)
Orders that a rider takes to the customer. There is no link to the courier apps: you book the ride in the app yourself, then record it here.

1. Tap **Delivery** in the top bar, then **New delivery order**.
2. Add the items exactly as on a normal bill (scan, search, weight, discount).
3. Tap **Customer & delivery** and fill in:
   - customer name and phone; receiver phone if someone else will receive it
   - full address and the **Google Maps link** the customer sent on WhatsApp (or tap *Use my current location* only if you are at the customer's place)
   - service: inDrive, Bykea, Yango or Other; rider name and phone if you know them
   - payment: **Paid** (and how), **Cash on delivery**, or **Unpaid**
4. **Save order.** The order gets a number like `LHR-D00001`.
5. **Print rider slip.** It shows the shop name and address, the customer, phones, address, a QR code and link for the map, items, total and what to collect. Give it to the rider.
   **Copy details for rider** copies the same information (with the shop pickup link) to paste in WhatsApp or the ride app.
6. Open the order from **Delivery** to update it later:
   - **Handed to rider** → **Delivered**, or **Cancel**
   - change payment to **Paid** when the rider brings the cash
   - **Print rider slip** again at any time (the number of prints is recorded)

Delivery orders need internet to save. The slip is separate from the customer's bill.

### Shop pickup location (manager)
**Branch** in the top bar → paste the shop's Google Maps link (or tap *Use my current location* while standing in the shop) → **Save**. Riders get this link in the copied details.

### Admin
**Admin → Delivery orders** lists every order with filters for date, branch, service, status and payment, the totals, and how much is not yet paid. Open an order to see the full details or reprint the slip.
