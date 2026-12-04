// Delivery orders + bill/slip printing. TRUNCATEs the database in E2E_DATABASE_URL (test database only).
//   E2E_BASE_URL=http://localhost:3200 E2E_DATABASE_URL=postgres://…/hfs_pos_test node tests/e2e/delivery.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");
const { hash } = require("@node-rs/argon2");

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3200";
const DBURL = process.env.E2E_DATABASE_URL;
if (!DBURL || !/test/.test(DBURL)) throw new Error("E2E_DATABASE_URL must point at a test database");
const SHOTS = process.env.E2E_SHOTS;
let fail = 0;
const pages = [];
const step = async (name, fn) => {
  try {
    await fn();
    console.log(`PASS  ${name}`);
  } catch (e) {
    fail++;
    console.log(`FAIL  ${name}  ${String(e.message).split("\n")[0]}`);
    if (SHOTS) for (const [i, p] of pages.entries()) await p.screenshot({ path: `${SHOTS}/dfail-${fail}-${i}.png` }).catch(() => {});
  }
};
const ok = (c, m) => { if (!c) throw new Error(m); };
const sql = async (q, p = []) => { const c = new pg.Client({ connectionString: DBURL }); await c.connect(); const r = await c.query(q, p); await c.end(); return r.rows; };

await sql(`TRUNCATE "User","Branch","AuditLog","RateLimitBucket","Setting","Category","Product","Sale","DeliveryOrder" CASCADE`);
const pw = await hash("Test-pass-123", { memoryCost: 19456, timeCost: 2, parallelism: 1 });
await sql(`INSERT INTO "Branch"(id,code,name,city,address,phone,"updatedAt") VALUES ('b_lhr','LHR','Lahore Main','Lahore','Ghazi Road, Shaukat Town','+92 306 0652267',now()),('b_fsd','FSD','Faisalabad','Faisalabad',null,null,now())`);
for (const [id, u, role, b] of [["u_owner", "owner", "SUPER_ADMIN", null], ["u_ali", "ali", "CASHIER", "b_lhr"], ["u_sana", "sana", "BRANCH_MANAGER", "b_lhr"], ["u_bilal", "bilal", "CASHIER", "b_fsd"]]) {
  await sql(`INSERT INTO "User"(id,username,name,"passwordHash",role,"updatedAt") VALUES ($1,$2,initcap($2),$3,$4,now())`, [id, u, pw, role]);
  if (b) await sql(`INSERT INTO "UserBranch"("userId","branchId") VALUES ($1,$2)`, [id, b]);
}
await sql(`INSERT INTO "Product"(id,code,name,unit,price,"allowDecimal","updatedAt") VALUES ('p_nug','NUG','Chicken Nuggets','PACKET',450,false,now()),('p_fish','RAHU','Rahu Fish','KG',800,true,now())`);

const b = await chromium.launch();
/** Replace the print dialog: record what would be printed. */
const stubPrint = (ctx) =>
  ctx.addInitScript(() => {
    window.__printed = [];
    window.print = () => {
      const root = document.querySelector(".hfs-print-root");
      window.__printed.push({ text: root?.innerText ?? "", qr: !!root?.querySelector("img[src^='data:image/png']"), links: [...(root?.querySelectorAll("a") ?? [])].map((a) => a.href), bodyPrinting: document.body.classList.contains("hfs-printing") });
      setTimeout(() => window.dispatchEvent(new Event("afterprint")), 10);
    };
  });
const newPage = async (viewport = { width: 1280, height: 900 }) => {
  const ctx = await b.newContext({ viewport, permissions: ["clipboard-read", "clipboard-write"] });
  await stubPrint(ctx);
  const p = await ctx.newPage();
  pages.push(p);
  return p;
};
const login = async (p, u) => {
  await p.goto(`${BASE}/login`);
  await p.fill("input[name=username]", u);
  await p.fill("input[name=password]", "Test-pass-123");
  await p.click("button[type=submit]");
  await p.waitForURL((url) => !url.pathname.startsWith("/login"));
};
const ready = (p) => p.waitForSelector("[data-till-ready]", { timeout: 20000 });
const printed = (p) => p.evaluate(() => window.__printed);

const mgr = await newPage();
await login(mgr, "sana");

await step("manager sets the shop pickup location (link validated, cashier cannot)", async () => {
  await mgr.goto(`${BASE}/deliveries/location`);
  await mgr.fill("input[type=url]", "not a link");
  ok(await mgr.locator("button:has-text('Save')").isDisabled(), "invalid link blocked");
  await mgr.fill("input[type=url]", "https://maps.app.goo.gl/HfsShopLahore");
  await mgr.click("button:has-text('Save')");
  await mgr.waitForSelector("text=Saved. Riders get this link");
  ok((await sql(`SELECT "pickupLocationUrl" u FROM "Branch" WHERE id='b_lhr'`))[0].u === "https://maps.app.goo.gl/HfsShopLahore", "saved");
});

const till = await newPage();
await login(till, "ali");

await step("cashier cannot change the shop location", async () => {
  await till.goto(`${BASE}/deliveries/location`);
  ok(till.url().endsWith("/denied"), till.url());
});

await step("regular sale: after payment both View bill and Print bill; Print bill prints the bill in-page", async () => {
  await till.goto(`${BASE}/pos`);
  await ready(till);
  await till.click("button:has-text('Chicken Nuggets')");
  await till.click("section[aria-label='Current bill'] button:has-text('Pay')");
  await till.click("button:has-text('Confirm sale')");
  await till.waitForSelector("text=Sale saved");
  ok(await till.locator("a:has-text('View bill')").isVisible(), "view bill");
  await till.click("button:has-text('Print bill')");
  await till.waitForFunction(() => window.__printed.length === 1);
  const [p] = await printed(till);
  for (const s of ["HASSAN FISH STORE", "Lahore Main", "LHR-000001", "Chicken Nuggets", "TOTAL Rs", "450"]) ok(p.text.toUpperCase().includes(s.toUpperCase()), `bill has ${s}`);
  ok(p.bodyPrinting, "only the bill is printed");
  ok(!(await till.evaluate(() => document.body.classList.contains("hfs-printing"))), "app restored after printing");
  await till.click("button:has-text('Choose printer…')");
  await till.waitForFunction(() => window.__printed.length === 2);
  await till.click("a:has-text('View bill')");
  await till.waitForSelector("text=LHR-000001");
  await till.click("button:has-text('Print bill')");
  await till.waitForFunction(() => window.__printed.length === 1); // new page load → new counter
});

let orderId = "";
await step("delivery order: items, customer, location link, service, payment → saved with number and slip", async () => {
  await till.goto(`${BASE}/deliveries`);
  await till.click("text=+ New delivery order");
  await ready(till);
  await till.click("button:has-text('Rahu Fish')");
  await till.fill("[role=dialog] input", "1.5");
  await till.click("[role=dialog] button[type=submit]");
  await till.click("button:has-text('Chicken Nuggets')");
  await till.click("button:has-text('Chicken Nuggets')");
  await till.click("section[aria-label='Current bill'] button:has-text('Customer & delivery')");
  await till.click("button:has-text('Save order & make slip')");
  await till.waitForSelector("text=Please check the customer details.");
  const dlg = till.locator("[role=dialog]");
  await dlg.getByLabel("Name", { exact: true }).fill("Ayesha Khan");
  await dlg.getByLabel("Phone", { exact: true }).fill("0300 1234567");
  await dlg.getByLabel(/^Receiver phone/).fill("0321 7654321");
  await dlg.getByLabel("Delivery address").fill("House 12, Street 4, Model Town, Lahore");
  await dlg.getByLabel(/^Location link/).fill("https://maps.app.goo.gl/AyeshaHome123");
  await dlg.locator("[role=radio]:has-text('Bykea')").click();
  await dlg.getByLabel(/^Rider name/).fill("Imran");
  await dlg.locator("[role=radio]:has-text('Cash on delivery')").click();
  await till.click("button:has-text('Save order & make slip')");
  await till.waitForSelector("text=Delivery order saved");
  const t = await till.locator("[role=status]").innerText();
  ok(t.includes("LHR-D00001") && t.includes("Rs 2,100") && t.includes("Bykea"), t);
  const row = (await sql(`SELECT * FROM "DeliveryOrder"`))[0];
  orderId = row.id;
  ok(row.customerName === "Ayesha Khan" && row.customerPhone === "0300 1234567" && row.receiverPhone === "0321 7654321" && row.locationUrl === "https://maps.app.goo.gl/AyeshaHome123" && row.service === "BYKEA" && row.paymentStatus === "COLLECT" && row.riderName === "Imran" && row.grandTotal === "2100.00", JSON.stringify(row));
  const items = await sql(`SELECT name, quantity::text q FROM "DeliveryOrderItem" ORDER BY "sortOrder"`);
  ok(items.length === 2 && items[0].name === "Rahu Fish" && items[0].q === "1.500" && items[1].q === "2.000", JSON.stringify(items));
  ok((await sql(`SELECT count(*)::int n FROM "Sale"`))[0].n === 1, "delivery is not a till sale");
});

await step("rider slip prints shop, customer, phones, address, clickable link + QR, items, amount to collect", async () => {
  await till.click("button:has-text('Print rider slip')");
  await till.waitForFunction(() => window.__printed.length === 1);
  const [p] = await printed(till);
  for (const s of ["DELIVERY SLIP", "HASSAN FISH STORE", "Lahore Main", "Ghazi Road", "LHR-D00001", "Bykea", "Imran", "Ayesha Khan", "0300 1234567", "Receiver: 0321 7654321", "Model Town", "https://maps.app.goo.gl/AyeshaHome123", "Rahu Fish", "Chicken Nuggets", "COLLECT FROM CUSTOMER: RS 2,100"]) ok(p.text.toUpperCase().includes(s.toUpperCase()), `slip has ${s}`);
  ok(p.qr, "QR code");
  ok(p.links.includes("https://maps.app.goo.gl/AyeshaHome123"), "clickable link");
});

await step("copy details for rider: pickup + drop links, phone, amount", async () => {
  await till.click("button:has-text('Copy details for rider')");
  await till.waitForSelector("text=Copied");
  const text = await till.evaluate(() => navigator.clipboard.readText());
  for (const s of ["LHR-D00001", "PICKUP: Lahore Main", "https://maps.app.goo.gl/HfsShopLahore", "DROP: Ayesha Khan", "https://maps.app.goo.gl/AyeshaHome123", "0300 1234567", "Collect from customer: Rs 2,100"]) ok(text.includes(s), `copy has ${s}`);
});

await step("order page: contact links, map link, items; status, payment and reprint tracked", async () => {
  await till.click("a:has-text('View order')");
  await till.waitForSelector("text=Ayesha Khan");
  ok((await till.locator("a[href^='tel:03001234567']").count()) === 1, "tel link");
  ok((await till.locator("a[href='https://maps.app.goo.gl/AyeshaHome123']").count()) >= 1, "map link");
  ok((await till.locator("a[href^='https://wa.me/923001234567']").count()) === 1, "WhatsApp link");
  await till.click("button:has-text('Print rider slip')");
  await till.waitForFunction(() => window.__printed.length === 1);
  await till.click("button:has-text('Handed to rider')");
  await till.waitForSelector("text=Marked as handed to the rider.");
  await till.click("button[aria-pressed]:has-text('Paid')");
  await till.waitForSelector("text=Payment: Paid.");
  await till.click("button:has-text('Delivered')");
  await till.waitForSelector("text=Marked as delivered.");
  const r = (await sql(`SELECT status, "paymentStatus", "slipPrintCount", "dispatchedAt" IS NOT NULL d, "deliveredAt" IS NOT NULL dl FROM "DeliveryOrder"`))[0];
  ok(r.status === "DELIVERED" && r.paymentStatus === "PAID" && r.slipPrintCount >= 1 && r.d && r.dl, JSON.stringify(r));
});

await step("the branch's delivery list shows the order; another branch's cashier cannot open it", async () => {
  await till.goto(`${BASE}/deliveries?tab=delivered`);
  ok((await till.locator("tbody tr").count()) === 1, "listed");
  const other = await newPage();
  await login(other, "bilal");
  const res = await other.goto(`${BASE}/deliveries/${orderId}`);
  ok(res.status() === 404, `status ${res.status()}`);
  await other.goto(`${BASE}/deliveries`);
  ok((await other.locator("tbody tr").count()) === 0 || (await other.locator("text=No delivery orders found").count()) === 1, "no foreign orders");
});

await step("admin dashboard: delivery orders list with filters, overview card, detail + reprint", async () => {
  const adm = await newPage();
  await login(adm, "owner");
  await adm.goto(`${BASE}/admin`);
  ok((await adm.locator("main").innerText()).includes("Delivery orders today"), "overview card");
  await adm.goto(`${BASE}/admin/deliveries`);
  ok((await adm.locator("tbody tr").count()) === 1, "listed");
  await adm.goto(`${BASE}/admin/deliveries?service=YANGO`);
  ok((await adm.locator("text=No delivery orders found").count()) === 1, "filter");
  await adm.goto(`${BASE}/admin/deliveries?q=0300%201234567&service=BYKEA&status=DELIVERED&pay=PAID`);
  ok((await adm.locator("tbody tr").count()) === 1, "search + filters");
  await adm.click("text=LHR-D00001");
  await adm.waitForSelector("text=Ayesha Khan");
  await adm.click("button:has-text('Print rider slip')");
  await adm.waitForFunction(() => window.__printed.length === 1);
});

await step("phone (380 px): delivery order screen fits, dialog usable; saving needs internet", async () => {
  const m = await newPage({ width: 380, height: 820 });
  await login(m, "ali");
  await m.goto(`${BASE}/deliveries/new`);
  await ready(m);
  await m.locator("button", { hasText: "Chicken Nuggets" }).click();
  ok(!(await m.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), "overflow");
  await m.locator("button", { hasText: "1 item(s)" }).click();
  await m.locator("section[aria-label='Current bill'] button", { hasText: "Customer & delivery" }).click();
  await m.context().setOffline(true);
  await m.evaluate(() => window.dispatchEvent(new Event("offline")));
  await m.waitForSelector("text=Delivery orders need internet");
  ok(await m.locator("button:has-text('Save order & make slip')").isDisabled(), "disabled offline");
  if (SHOTS) await m.screenshot({ path: `${SHOTS}/delivery-dialog-mobile.png` });
  await m.context().setOffline(false);
});

await b.close();
console.log(fail ? `${fail} FAILED` : "ALL PASSED");
process.exit(fail ? 1 : 0);
