# HFS POS as an installed app (PWA) and offline billing

## Install
- **Android (Chrome):** open https://pos.hassanfishstore.com, sign in, then tap **Install app** in the till header (or Chrome menu ⋮ → *Install app*). Or install the APK (`ANDROID_APP.md`).
- **iPhone/iPad (Safari):** open the site, tap **Install app** for the steps: **Share → Add to Home Screen → Add**.
- **Windows/Mac (Chrome/Edge):** the install icon in the address bar, or **Install app** in the till.

The app opens directly on the till (`/pos`).

## What works offline
| Works without internet | Needs internet |
|---|---|
| Opening the till (after it was opened once online on this device) | Signing in |
| Searching, scanning, adding items with the last known prices | Admin pages, reports, sales history |
| Finishing a sale (kept on the device) | Receipt numbers (given when the sale reaches the server) |
| Taking a delivery order (kept on the device; slip prints as **PENDING xxxx**) | Delivery order numbers (LHR-D…, given on sync) |
| Printing to a Bluetooth printer that is already connected | Updating prices |
| | Bulk purchases, raw stock, hotel accounts, users, reports (admin pages) |

## How offline sales are stored and sent
1. Each bill has a unique id (UUID) created on the device when the bill starts.
2. **Confirm without internet** (or when the server's answer is lost): the sale is saved in the device's IndexedDB. The till shows **"Sale saved on this device"** and the chip **"N pending sync"**. Status per order: **Pending sync** → (sent) → gone from the device and **✓ All synced**; or **Sync failed** with the reason.
3. When the connection is back, the till sends the sales automatically:
   - on opening the till
   - when the device goes online
   - every 60 seconds
   - or with **Sync now**

   Sales go one at a time, oldest first, to `POST /api/pos/sales`.
4. The server stores each sale **once per id**. A retry after a lost answer returns the existing sale; the tests prove this.
5. Offline sales are stored with the **time of sale**, `offline = true` and `syncedAt`. They get the next receipt number of their branch on arrival.
6. **Prices:** the price the customer paid on the device is kept. If it differs from today's price, the sale's note and the audit log say so (`sale.sync_offline` → `priceMismatches`). Managers should review these.
7. **Rejected sales** (for example a discount above the cashier's limit, or the cashier no longer assigned to the branch) stay on the device as **"need attention"** with the reason. They are not retried automatically; **Sync now** retries them after the problem is fixed.
8. **Sign-out:**
   - The cached till page, the catalogue and the unfinished bill are deleted.
   - Unsent sales stay on the device and are sent the next time **the same user** signs in there; the user is warned before signing out.
   - Sales of another user are never sent with your account.

### Delivery orders without internet (added 6 Dec 2026)
- **Save & Print Order** works offline. The order (same unique key as online) is put in the same device queue as sales, the slip prints with **PENDING xxxx** instead of an order number, and the done screen says **Pending sync**.
- On sync it goes to `POST /api/pos/deliveries`, which creates the order exactly like the online form (prices recomputed, branch stock deducted, number issued), keeping the time it was taken. Same key → never a second order.
- **Prices changed meanwhile?** The server refuses it (nothing saved) and it shows as **Sync failed** with the reason. In the queue, **Send with today's prices** sends it again with the server's prices — tell the rider the new amount, because the printed slip shows the old one. Nothing is changed silently.
- Order-taker tickets ("Waiting orders") still need internet: they are shared between devices.

### Daily menu without internet (added 7 Dec 2026)
- The menu comes with the product list (`/api/pos/catalog`) and is kept on the device with it, so the till shows the **last menu it received**.
- Online, the till asks for a fresh copy every 45 s, when it comes back to the screen, after each sale and when the internet returns.
- "Not available today" marks belong to one date. A menu saved on an earlier day shows a **"Menu saved on …"** chip, and its old marks are ignored.
- An offline sale of an item that was taken off the menu or marked sold out meanwhile is still accepted when it syncs (it already happened). Online bills are checked by the server.

### Limits (honest)
- The device keeps orders until the server confirms them; the **server stays the only real record**. If a phone is lost or its browser data is cleared before it syncs, its unsent orders are lost — sync often (the till does it automatically every minute when online).
- Stock: each branch has its own stock. While offline, the device cannot see other devices' sales, so the server's stock can go below zero after sync; that shows in red on the stock screens and in the stock history (nothing is hidden).
- Newer server data is never overwritten by a device: a device only *adds* new orders (each with its unique key); it never edits existing ones.
- Admin pages (bulk purchase, users, accounts, reports) need internet; they are not cached so nobody sees out-of-date money figures.

## Caching rules (service worker `/sw.js`)
- Build files, icons and manifest: cache-first. They are versioned per deploy, and old versions are removed.
- `/pos` and `/api/pos/catalog`: network-first. The cached copy is used offline, and also when the network is too slow (no answer in 4 s for the till page, 5 s for the catalogue) so the till opens fast on weak mobile data; the fresh answer still updates the cache. They are removed on sign-out and on the sign-in page.
- Everything else (admin, sign-in, APIs, reports): never cached. Offline it shows a generic "No internet" page.
- **Updates:** after a deploy, open apps show **"New version available – Reload"**.

## Branch rules (server-side)
- A user only sells in, and sees prices and sales of, the branches assigned to them. Super Admin sees all.
- This is checked on the server for:
  - the till
  - `/api/pos/catalog` (branch of the session)
  - checkout and offline sync (`pos.sell` for that branch)
  - sales lists and receipts (cashiers: own sales; managers/auditors: their branches)
- **Session:** stays signed in while used; ends after 24 h without use, on sign-out, or when an admin deactivates the user.
