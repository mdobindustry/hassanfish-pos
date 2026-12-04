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
| Printing to a Bluetooth printer that is already connected | Updating prices |

## How offline sales are stored and sent
1. Each bill has a unique id (UUID) created on the device when the bill starts.
2. **Confirm without internet** (or when the server's answer is lost): the sale is saved in the device's IndexedDB. The till shows **"Sale saved on this device"** and the chip **"N not synced"**.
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

## Caching rules (service worker `/sw.js`)
- Build files, icons and manifest: cache-first. They are versioned per deploy, and old versions are removed.
- `/pos` and `/api/pos/catalog`: network-first, with the cached copy used only offline. They are removed on sign-out and on the sign-in page.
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
