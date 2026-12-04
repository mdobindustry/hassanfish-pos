// Phase 2 browser checks (till). TRUNCATEs the database in E2E_DATABASE_URL — test database only.
//   E2E_BASE_URL=http://localhost:3200 E2E_DATABASE_URL=postgres://…/hfs_pos_test node tests/e2e/phase2.mjs
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");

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
    if (process.env.E2E_SHOTS && globalThis.__till) await globalThis.__till.screenshot({ path: `${process.env.E2E_SHOTS}/fail-${fail}.png` }).catch(() => {});
  }
};
const ok = (c, m) => { if (!c) throw new Error(m); };
const sql = async (q, p = []) => { const c = new pg.Client({ connectionString: DBURL }); await c.connect(); const r = await c.query(q, p); await c.end(); return r.rows; };

await sql(`TRUNCATE "User","Branch","AuditLog","RateLimitBucket","Setting","Category","Product" CASCADE`);
execFileSync("npx", ["tsx", "prisma/seed.ts"], { env: { ...process.env, DATABASE_URL: DBURL, SEED_ADMIN_USERNAME: "owner", SEED_ADMIN_PASSWORD: "Owner-Temp-12345" }, stdio: "pipe" });

const b = await chromium.launch();
const waitAway = (page, prefix) => Promise.race([page.waitForURL((u) => !u.pathname.startsWith(prefix), { timeout: 15000 }), page.locator("form [role=alert]").waitFor({ timeout: 15000 })]);
const login = async (page, u, p) => {
  await page.goto(`${BASE}/login`);
  await page.fill("input[name=username]", u);
  await page.fill("input[name=password]", p);
  await page.click("button[type=submit]");
  await waitAway(page, "/login");
};
const changePw = async (page, cur, next) => {
  await page.fill("input[name=current]", cur);
  await page.fill("input[name=next]", next);
  await page.fill("input[name=confirm]", next);
  await page.click("button[type=submit]");
  await waitAway(page, "/account");
};

const admin = await (await b.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
await login(admin, "owner", "Owner-Temp-12345");
await changePw(admin, "Owner-Temp-12345", "Owner-Real-2026");

await step("admin: branch, category, products with barcode, variant and open price", async () => {
  await admin.goto(`${BASE}/admin/branches/new`);
  await admin.fill("#name", "Lahore Main"); await admin.fill("#code", "LHR"); await admin.fill("#city", "Lahore");
  await admin.click("button:has-text('Save branch')");
  await admin.waitForURL(/saved=1/);
  await admin.goto(`${BASE}/admin/categories`);
  await admin.fill("#name", "Fresh Fish");
  await admin.click("button:has-text('Add category')");
  await admin.waitForSelector("text=Category “Fresh Fish” added.");
  const add = async ({ name, code, unit, price, barcode, variants = [] }) => {
    await admin.goto(`${BASE}/admin/products/new`);
    await admin.fill("#name", name);
    await admin.fill("#code", code);
    await admin.selectOption("#unit", unit);
    if (price) await admin.fill("#price", price);
    if (unit === "KG") await admin.selectOption("#categoryId", { label: "Fresh Fish" });
    if (barcode) await admin.fill("textarea[aria-label=Barcodes]", barcode);
    for (const v of variants) {
      await admin.click("button:has-text('+ Add variant')");
      await admin.locator("input[aria-label='Variant name']").last().fill(v.name);
      await admin.locator("input[aria-label='Variant price']").last().fill(v.price);
    }
    await admin.click("button:has-text('Save product')");
    await admin.waitForURL(/\/admin\/products\/\w+\?saved=1/);
  };
  await add({ name: "Rahu Fish", code: "RAHU", unit: "KG", price: "800", barcode: "8961234500017" });
  await add({ name: "Chicken Nuggets", code: "NUG", unit: "PACKET", price: "450", barcode: "8961234500024" });
  await add({ name: "Daily Catch", code: "DAILY", unit: "KG" });
  await add({ name: "Kebab", code: "KEB", unit: "PACKET", price: "500", variants: [{ name: "Pack of 12", price: "950" }] });
  await admin.goto(`${BASE}/admin/products/new`);
  await admin.fill("#name", "Dup"); await admin.fill("#code", "DUP"); await admin.fill("textarea[aria-label=Barcodes]", "8961234500017");
  await admin.click("button:has-text('Save product')");
  await admin.waitForSelector("text=already belongs to “Rahu Fish”");
});

await step("admin: create cashier for LHR", async () => {
  await admin.goto(`${BASE}/admin/users/new`);
  await admin.fill("#name", "Ali"); await admin.fill("#username", "ali"); await admin.fill("#password", "Temp-pass-1");
  await admin.click("button:has-text('Save user')");
  await admin.waitForURL(/saved=1/);
});

const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } });
const till = await ctx.newPage();
globalThis.__till = till;
till.on("dialog", (d) => d.accept());
await login(till, "ali", "Temp-pass-1");
await changePw(till, "Temp-pass-1", "Ali-own-pass-9");
const total = () => till.locator("section[aria-label='Current bill'] .text-3xl").innerText();
/** The till is interactive once it has hydrated and restored any saved bill. */
const ready = (page = till) => page.waitForSelector("[data-till-ready]", { timeout: 20000 });

await step("scan fish barcode → weight 1.75 kg → Rs 1,400; search nuggets ×2 → total Rs 2,300", async () => {
  ok(till.url().endsWith("/pos"), till.url());
  await ready();
  await till.locator("body").click({ position: { x: 5, y: 300 } });
  await till.keyboard.type("8961234500017", { delay: 5 });
  await till.keyboard.press("Enter");
  await till.waitForSelector("[role=dialog]");
  await till.fill("[role=dialog] input", "1.75");
  ok((await till.locator("[role=dialog]").innerText()).includes("= Rs 1,400"), "live amount");
  await till.click("[role=dialog] button[type=submit]");
  await till.fill("input[placeholder^='Search']", "nug");
  await till.keyboard.press("Enter");
  await till.click("button:has-text('Chicken Nuggets')");
  ok((await total()) === "Rs 2,300", await total());
});

await step("refresh restores the unfinished bill", async () => {
  await till.reload();
  await ready();
  await till.waitForSelector("text=Unfinished bill restored");
  ok((await total()) === "Rs 2,300", await total());
});

await step("cashier cannot give a discount (limit 0 %)", async () => {
  ok(await till.locator("button:has-text('Discount')").isDisabled(), "discount disabled");
});

await step("connection drops after the server saved: kept on the device, then synced as the same single sale", async () => {
  await till.click("section[aria-label='Current bill'] button:has-text('Print bill')");
  await till.fill("[role=dialog] input[aria-label=Amount]", "5000");
  ok((await till.locator("[role=dialog]").innerText()).includes("Rs 2,700"), "change shown");
  let dropped = false;
  await till.route("**/pos", async (route) => {
    if (!dropped && route.request().method() === "POST") {
      dropped = true;
      await route.fetch(); // the server processes the sale…
      return route.abort("connectionreset"); // …but the answer never reaches the till
    }
    return route.continue();
  });
  await till.click("button:has-text('Confirm & print bill')");
  await till.waitForSelector("text=Sale saved on this device");
  ok((await till.locator("[role=status]").innerText()).includes("Change: Rs 2,700"), "change");
  await till.unroute("**/pos");
  await till.click("button:has-text('New bill')");
  // Auto-sync on load/online: the server answers with the sale it already has.
  await till.reload();
  await ready();
  await till.waitForSelector("text=offline sale(s) sent: LHR-000001", { timeout: 20000 });
  const n = await sql(`SELECT count(*)::int AS n FROM "Sale"`);
  ok(n[0].n === 1, `sales in db: ${n[0].n}`);
});

await step("receipt shows snapshot lines and totals", async () => {
  await till.goto(`${BASE}/sales`);
  await till.click("text=LHR-000001");
  await till.waitForSelector("text=Rahu Fish");
  const t = await till.locator("main").innerText();
  for (const s of ["LHR-000001", "Rahu Fish", "1.75kg x 800", "1,400", "Chicken Nuggets", "2pkt x 450", "900", "2,300", "Change", "2,700"]) ok(t.includes(s), s);
  await till.goto(`${BASE}/pos`);
  await ready();
  ok((await till.locator("section[aria-label='Current bill']").innerText()).includes("Scan or tap"), "new empty bill");
});

await step("open-price item asks for weight and price; variant priced separately", async () => {
  await till.click("button:has-text('Daily Catch')");
  await till.fill("[role=dialog] input >> nth=0", "2");
  await till.fill("[role=dialog] input >> nth=1", "650");
  await till.click("[role=dialog] button[type=submit]");
  await till.click("button:has-text('Kebab — Pack of 12')");
  ok((await total()) === "Rs 2,250", await total());
});

await step("price changed in admin while the bill is open → sale refused, till refreshes", async () => {
  await sql(`UPDATE "ProductVariant" SET price = 999 WHERE name = 'Pack of 12'`);
  await till.click("section[aria-label='Current bill'] button:has-text('Print bill')");
  await till.click("button:has-text('Confirm & print bill')");
  await till.waitForSelector("text=Prices were updated");
  await till.click("[role=dialog] button[aria-label=Close]");
  await till.waitForTimeout(1500);
  ok((await total()) === "Rs 2,299", await total());
  const n = await sql(`SELECT count(*)::int AS n FROM "Sale"`);
  ok(n[0].n === 1, "not saved");
});

await step("offline: status shown, sale kept on the device, synced when back online", async () => {
  await ctx.setOffline(true);
  await till.evaluate(() => window.dispatchEvent(new Event("offline")));
  await till.waitForSelector("text=Offline — sales are kept on this device");
  await till.click("section[aria-label='Current bill'] button:has-text('Print bill')");
  await till.click("button:has-text('Save offline & print bill')");
  await till.waitForSelector("text=Sale saved on this device");
  await till.click("button:has-text('New bill')");
  await till.waitForSelector("text=1 not synced");
  await ctx.setOffline(false);
  await till.evaluate(() => window.dispatchEvent(new Event("online")));
  await till.waitForSelector("text=offline sale(s) sent", { timeout: 20000 });
  const r = await sql(`SELECT count(*)::int AS n FROM "Sale" WHERE offline`);
  ok(r[0].n === 1, `offline sales ${r[0].n}`);
});

await step("split payment: wallet + cash", async () => {
  await till.click("button:has-text('Chicken Nuggets')");
  await till.click("section[aria-label='Current bill'] button:has-text('Print bill')");
  await till.selectOption("[role=dialog] select", "MOBILE_WALLET");
  await till.fill("[role=dialog] input[aria-label=Amount]", "300");
  await till.click("button:has-text('+ Split payment')");
  await till.locator("[role=dialog] input[aria-label=Amount]").nth(1).fill("200");
  ok((await till.locator("[role=dialog]").innerText()).includes("Rs 50"), "change 50");
  await till.click("button:has-text('Confirm & print bill')");
  await till.waitForSelector("text=Change: Rs 50");
});

await step("cashier sees own bills; admin sales list shows all three", async () => {
  await till.goto(`${BASE}/sales`);
  ok((await till.locator("tbody tr").count()) === 3, "till bills");
  await admin.goto(`${BASE}/admin/sales`);
  const t = await admin.locator("main").innerText();
  ok(t.includes("3 bill(s)") && t.includes("LHR-000003"), "admin");
});

await step("phone layout: bottom bill bar opens the bill; no horizontal scroll", async () => {
  const m = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  await login(m, "ali", "Ali-own-pass-9");
  await ready(m);
  await m.locator("button", { hasText: "Chicken Nuggets" }).tap();
  ok(!(await m.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), "overflow");
  await m.locator("button", { hasText: "1 item(s)" }).tap();
  ok(await m.locator("section[aria-label='Current bill']").isVisible(), "sheet");
  await m.screenshot({ path: process.env.E2E_SHOTS ? `${process.env.E2E_SHOTS}/till-mobile.png` : "/dev/null" }).catch(() => {});
});
if (process.env.E2E_SHOTS) {
  await till.goto(`${BASE}/pos`);
  await till.click("button:has-text('Rahu Fish')");
  await till.fill("[role=dialog] input", "1.75");
  await till.click("[role=dialog] button[type=submit]");
  await till.click("button:has-text('Chicken Nuggets')");
  await till.screenshot({ path: `${process.env.E2E_SHOTS}/till-desktop.png` });
}
await b.close();
console.log(fail ? `${fail} FAILED` : "ALL PASSED");
process.exit(fail ? 1 : 0);
