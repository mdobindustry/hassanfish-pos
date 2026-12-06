// PWA / offline checks against a production build (next build && next start) whose DATABASE_URL is
// E2E_DATABASE_URL (a throwaway test database — this script TRUNCATEs it).
//   E2E_BASE_URL=http://localhost:3200 E2E_DATABASE_URL=postgres://…/hfs_pos_test node tests/e2e/pwa.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");
const { hash } = require("@node-rs/argon2");

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3200";
const DBURL = process.env.E2E_DATABASE_URL;
if (!DBURL || !/test/.test(DBURL)) throw new Error("E2E_DATABASE_URL must point at a test database");
let fail = 0;
const step = async (name, fn) => {
  try {
    await fn();
    console.log(`PASS  ${name}`);
  } catch (e) {
    fail++;
    console.log(`FAIL  ${name}  ${String(e.message).split("\n")[0]}`);
  }
};
const ok = (c, m) => { if (!c) throw new Error(m); };
const sql = async (q, p = []) => { const c = new pg.Client({ connectionString: DBURL }); await c.connect(); const r = await c.query(q, p); await c.end(); return r.rows; };

// ── Data: one branch, one cashier, two products ──
await sql(`TRUNCATE "User","Branch","AuditLog","RateLimitBucket","Setting","Category","Product" CASCADE`);
const pw = await hash("Cashier-pass-1", { memoryCost: 19456, timeCost: 2, parallelism: 1 });
const [{ id: branchId }] = await sql(`INSERT INTO "Branch"(id,code,name,city,"updatedAt") VALUES ('b_lhr','LHR','Lahore Main','Lahore',now()) RETURNING id`);
await sql(`INSERT INTO "User"(id,username,name,"passwordHash",role,"updatedAt") VALUES ('u_ali','ali','Ali',$1,'CASHIER',now())`, [pw]);
await sql(`INSERT INTO "UserBranch"("userId","branchId") VALUES ('u_ali',$1)`, [branchId]);
await sql(`INSERT INTO "Product"(id,code,name,unit,price,"allowDecimal","updatedAt") VALUES ('p_nug','NUG','Chicken Nuggets','PACKET',450,false,now()),('p_fish','RAHU','Rahu Fish','KG',800,true,now())`);

const b = await chromium.launch();

await step("manifest, icons, service worker and asset links are served publicly", async () => {
  const m = await (await fetch(`${BASE}/manifest.webmanifest`)).json();
  ok(m.name === "HFS POS" && m.short_name === "HFS POS" && m.start_url === "/pos" && m.display === "standalone" && m.scope === "/", JSON.stringify(m));
  ok(m.icons.some((i) => i.sizes === "512x512" && i.purpose === "maskable"), "maskable icon");
  for (const i of [...m.icons.map((x) => x.src), "/icons/apple-touch-icon.png"]) ok((await fetch(BASE + i)).status === 200, i);
  const sw = await fetch(`${BASE}/sw.js`);
  ok(sw.status === 200 && sw.headers.get("content-type").includes("javascript") && sw.headers.get("cache-control").includes("no-cache"), "sw headers");
  const al = await (await fetch(`${BASE}/.well-known/assetlinks.json`)).json();
  ok(al[0].target.package_name === "com.hassanfishstore.pos", "assetlinks");
  ok((await fetch(`${BASE}/offline`, { redirect: "manual" })).status === 200, "offline page public");
});

await step("Chrome reports the app as installable (no installability errors)", async () => {
  const p = await (await b.newContext()).newPage();
  await p.goto(`${BASE}/login`);
  await p.waitForTimeout(2500);
  const cdp = await p.context().newCDPSession(p);
  const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
  const { errors } = await cdp.send("Page.getAppManifest");
  ok(errors.length === 0, `manifest errors: ${JSON.stringify(errors)}`);
  ok(installabilityErrors.length === 0, `installability: ${JSON.stringify(installabilityErrors)}`);
  const meta = await p.evaluate(() => ({
    apple: document.querySelector('meta[name="apple-mobile-web-app-capable"], meta[name="mobile-web-app-capable"]')?.getAttribute("content"),
    icon: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href"),
    theme: document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
  }));
  ok(meta.apple === "yes" && meta.icon && meta.theme, JSON.stringify(meta));
});

const ctx = await b.newContext({ viewport: { width: 380, height: 800 }, isMobile: true, hasTouch: true });
const till = await ctx.newPage();
const ready = () => till.waitForSelector("[data-till-ready]", { timeout: 20000 });

await step("sign in; the service worker controls the till and caches it and the catalogue", async () => {
  await till.goto(`${BASE}/login`);
  await till.fill("input[name=username]", "ali");
  await till.fill("input[name=password]", "Cashier-pass-1");
  await till.click("button[type=submit]");
  await till.waitForURL(/\/pos$/);
  await ready();
  await till.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
  await till.reload();
  await ready();
  await till.waitForTimeout(1500);
  const keys = await till.evaluate(async () => (await (await caches.open("hfs-user")).keys()).map((r) => new URL(r.url).pathname));
  ok(keys.includes("/pos") && keys.includes("/api/pos/catalog"), keys.join(","));
});

await step("phone layout at 380 px: no sideways scroll, status chip visible", async () => {
  ok(!(await till.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), "overflow");
  ok(await till.locator("text=Online").isVisible(), "online chip");
});

await step("offline: the till opens from cache, a sale is kept on the device and survives a reload", async () => {
  await ctx.setOffline(true);
  await till.reload();
  await ready();
  await till.waitForSelector("text=Offline — orders are kept on this device");
  await till.locator("button", { hasText: "Chicken Nuggets" }).tap();
  await till.locator("button", { hasText: "1 item(s)" }).tap();
  await till.locator("section[aria-label='Current bill'] button", { hasText: "Print bill" }).tap();
  await till.click("button:has-text('Save offline & Print')");
  await till.waitForSelector("text=Sale saved on this device");
  await till.click("button:has-text('New bill')");
  await till.reload();
  await ready();
  await till.waitForSelector("text=1 pending sync");
  ok((await sql(`SELECT count(*)::int n FROM "Sale"`))[0].n === 0, "nothing on the server yet");
});

await step("offline: admin and other pages are not served from cache", async () => {
  await till.goto(`${BASE}/admin/users`);
  await till.waitForSelector("text=No internet connection");
  const keys = await till.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname)))).flat());
  ok(!keys.some((k) => k.startsWith("/admin") || k.startsWith("/login") || k.startsWith("/sales") || k === "/api/pos/sales"), keys.join(","));
});

await step("back online: the sale is sent automatically, exactly once, marked offline", async () => {
  await ctx.setOffline(false);
  await till.goto(`${BASE}/pos`);
  await ready();
  await till.waitForSelector("text=Synced 1 offline order(s): LHR-000001", { timeout: 20000 });
  const rows = await sql(`SELECT "receiptNo", offline, "syncedAt" IS NOT NULL AS synced FROM "Sale"`);
  ok(rows.length === 1 && rows[0].offline && rows[0].synced, JSON.stringify(rows));
  const left = await till.evaluate(() => new Promise((res) => { const r = indexedDB.open("hfs-pos"); r.onsuccess = () => { const q = r.result.transaction("pendingSales").objectStore("pendingSales").count(); q.onsuccess = () => res(q.result); }; }));
  ok(left === 0, `queue ${left}`);
});

await step("sync endpoint is idempotent over HTTP and refuses calls without a session", async () => {
  const unauth = await fetch(`${BASE}/api/pos/sales`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  ok(unauth.status === 401, `no session → ${unauth.status}`);
  const id = crypto.randomUUID();
  const body = { id, branchId, soldAt: new Date().toISOString(), lines: [{ productId: "p_fish", variantId: null, quantity: "1.750", unitPrice: "800.00" }], discount: null, taxPercent: 0, rounding: "NEAREST_1", payments: [{ method: "CASH", amount: "1400.00" }], grandTotal: "1400.00" };
  const send = () => till.evaluate((b) => fetch("/api/pos/sales", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) }).then(async (r) => ({ s: r.status, j: await r.json() })), body);
  const [a, c] = await Promise.all([send(), send()]);
  ok(a.s === 200 && c.s === 200 && a.j.sale.receiptNo === c.j.sale.receiptNo, JSON.stringify([a, c]));
  ok((await sql(`SELECT count(*)::int n FROM "Sale" WHERE "idempotencyKey" = $1`, [id]))[0].n === 1, "once");
  const bad = await till.evaluate(() => fetch("/api/pos/sales", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then((r) => r.status));
  ok(bad === 422, `invalid → ${bad}`);
});

await step("sign-out removes the cached till and catalogue", async () => {
  await till.goto(`${BASE}/pos`);
  await ready();
  await till.click("header button[aria-label='Open menu']");
  await till.click("[role=dialog][aria-label=Menu] button:has-text('Sign out')");
  await till.waitForURL(/\/login/);
  await till.waitForTimeout(800);
  ok(!(await till.evaluate(() => caches.has("hfs-user"))), "hfs-user cache still there");
});

await step("a new service worker (new deploy) shows 'New version available – Reload' and activates on tap", async () => {
  const p = await ctx.newPage();
  await p.goto(`${BASE}/login`);
  await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
  await p.waitForTimeout(500);
  // The browser fetches worker updates outside Playwright's routing, so simulate a deploy with a new
  // script URL for the same scope (the browser treats it as a new worker version).
  await p.evaluate(() => navigator.serviceWorker.register("/sw.js?v=next", { scope: "/", updateViaCache: "none" }));
  await p.waitForSelector("text=New version available", { timeout: 15000 });
  await Promise.all([p.waitForEvent("load", { timeout: 15000 }), p.click("button:has-text('Reload')")]);
  const ctl = await p.evaluate(() => navigator.serviceWorker.controller?.scriptURL);
  ok(ctl.endsWith("/sw.js?v=next"), ctl);
});

await b.close();
console.log(fail ? `${fail} FAILED` : "ALL PASSED");
process.exit(fail ? 1 : 0);
