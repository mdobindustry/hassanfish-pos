# Hassan Fish Store POS

Standalone multi-branch point-of-sale and thermal-receipt software for Hassan Fish Store.
Independent of the public website: own code, database, logins and deployment.

- Live address: https://pos.hassanfishstore.com
- Stack: Next.js 16 (App Router), TypeScript, PostgreSQL, Prisma 7, Tailwind 4
- Docs: [`docs/`](docs). Start with `ARCHITECTURE.md`, then `DEPLOYMENT.md`.
- Installable app and offline billing: `PWA_OFFLINE.md`.
- Download App page: https://pos.hassanfishstore.com/download (Android APK: `ANDROID_APP.md`, Windows installer: `WINDOWS_APP.md`).
- Printers: `PRINTER_SETUP.md`.
- Delivery orders (inDrive / Bykea / Yango) and rider slips: `POS_USER_GUIDE.md`.
- Branch stock (assign, automatic deduction, cancel/return, reports): `POS_USER_GUIDE.md` → *Branch stock*.
- Delivery fare (COD vs paid in advance) and Reports & analytics (print / PDF): `POS_USER_GUIDE.md`.
- Admin invoice / delivery-order editing (stock sync, edit history) and Data & backup (safe deletion): `POS_USER_GUIDE.md`.
- Roles (Admin, Branch Manager, Cashier, Order Taker, Auditor), per-user permissions, order taker → cashier flow, and Hotel & Restaurant Accounts (ledger, payments, statements, reports): `POS_USER_GUIDE.md`.

## Local development
```bash
cp .env.example .env        # fill DATABASE_URL and SESSION_SECRET
npm install
npx prisma migrate dev
SEED_ADMIN_USERNAME=owner SEED_ADMIN_PASSWORD='change-me-12chars' npx prisma db seed
npm run dev -- -p 3200
```

## Tests
```bash
npm test                                   # unit + integration (uses .env.test database)
E2E_DATABASE_URL=… node tests/e2e/phase1.mjs  # browser checks against a running production build (test DB only)
E2E_DATABASE_URL=… node tests/e2e/phase2.mjs  # till
E2E_DATABASE_URL=… node tests/e2e/pwa.mjs     # install/offline/sync
E2E_DATABASE_URL=… node tests/e2e/delivery.mjs  # delivery orders
E2E_DATABASE_URL=… node tests/e2e/inventory.mjs # branch stock
E2E_DATABASE_URL=… node tests/e2e/reports.mjs   # reports & analytics
E2E_DATABASE_URL=… node tests/e2e/final.mjs     # invoice editing + data management
E2E_DATABASE_URL=… node tests/e2e/apps.mjs      # Download App page + app files
E2E_DATABASE_URL=… node tests/e2e/roles-accounts.mjs # roles, order taker → cashier, hotel accounts
E2E_DATABASE_URL=… node tests/e2e/screens.mjs   # every screen at phone / landscape / tablet / desktop
```
