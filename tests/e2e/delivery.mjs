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

await step("billing shows two choices; Print bill (in-store) prints the invoice at once, no delivery form", async () => {
  await till.goto(`${BASE}/pos`);
  await ready(till);
  const bill = till.locator("section[aria-label='Current bill']");
  ok(await bill.locator("button:has-text('Print bill')").isDisabled(), "disabled with empty bill");
  ok(await bill.locator("button:has-text('Deliver order')").isDisabled(), "disabled with empty bill");
  await till.click("button:has-text('Chicken Nuggets')");
  await bill.locator("button:has-text('Print bill')").click();
  ok((await till.locator("text=Customer name").count()) === 0, "no delivery form for a shop sale");
  await till.click("button:has-text('Save & Print')");
  await till.waitForSelector("text=Sale saved");
  await till.waitForFunction(() => window.__printed.length === 1); // printed automatically
  const [p] = await printed(till);
  for (const s of ["HASSAN FISH STORE", "Lahore Main", "LHR-000001", "Chicken Nuggets", "TOTAL Rs", "450", "Change"]) ok(p.text.toUpperCase().includes(s.toUpperCase()), `bill has ${s}`);
  ok(!p.text.includes("DELIVERY SLIP"), "no slip for a shop sale");
  ok(p.bodyPrinting, "only the bill is printed");
  await till.waitForFunction(() => !document.body.classList.contains("hfs-printing"), null, { timeout: 3000 }); // app restored after printing
  ok(await till.locator("a:has-text('View bill')").isVisible(), "view bill");
  await till.click("button:has-text('Reprint bill')");
  await till.waitForFunction(() => window.__printed.length === 2);
  await till.click("button:has-text('Choose printer…')");
  await till.waitForFunction(() => window.__printed.length === 3);
  ok((await sql(`SELECT count(*)::int n FROM "DeliveryOrder"`))[0].n === 0, "no delivery order created");
  await till.click("a:has-text('View bill')");
  await till.waitForSelector("text=LHR-000001");
});

let orderId = "";
await step("Deliver order from the same bill: one short form (phone, service, fare, payment) → Save & Print Order saves once and prints; Reprint makes no new order", async () => {
  await till.goto(`${BASE}/pos`);
  await ready(till);
  await till.click("button:has-text('Rahu Fish')");
  await till.fill("[role=dialog] input", "1.5");
  await till.click("[role=dialog] button[type=submit]");
  await till.click("button:has-text('Chicken Nuggets')");
  await till.click("button:has-text('Chicken Nuggets')");
  await till.click("section[aria-label='Current bill'] button:has-text('Deliver order')");
  const dlg = till.locator("[role=dialog]");
  // pickup comes from the shop settings / branch automatically (no typing)
  ok((await dlg.innerText()).includes("Pickup: Lahore Main"), "pickup shown automatically");
  ok((await dlg.locator("text=2. Review").count()) === 0, "no second review step");
  await till.click("button:has-text('Save & Print Order')");
  await till.waitForSelector("text=Please check the highlighted fields.");
  ok(await dlg.getByLabel("Customer phone").getAttribute("aria-invalid") === "true", "phone flagged");
  ok(await dlg.getByLabel("Customer name").getAttribute("aria-invalid") !== "true", "name not required");
  ok((await dlg.innerText()).includes("Choose how the customer paid"), "payment must be chosen");
  await dlg.getByLabel("Customer name").fill("Ayesha Khan");
  await dlg.getByLabel("Customer phone").fill("0300 1234567");
  await dlg.getByLabel("Address").fill("House 12, Street 4, Model Town, Lahore");
  await dlg.getByLabel(/^Google Maps link/).fill("https://maps.app.goo.gl/AyeshaHome123");
  await dlg.locator("[role=radio]:has-text('Bykea')").click();
  await dlg.locator("summary:has-text('Rider')").click();
  await dlg.getByLabel(/^Rider name/).fill("Imran");
  await dlg.getByLabel("Rider phone").fill("0333 1112223");
  await dlg.getByLabel(/^Bike/).fill("lea-1234");
  await dlg.getByLabel(/^Receiver phone/).fill("0321 7654321");
  await dlg.locator("[role=radio]:has-text('Cash on delivery (COD)')").click();
  await dlg.getByLabel(/^Delivery fare/).fill("200");
  ok((await dlg.getByTestId("collect-amount").innerText()).includes("2,300"), "COD: order 2,100 + fare 200 = 2,300 to collect");
  ok((await dlg.getByTestId("pay-status").innerText()).includes("COD — unpaid"), "COD shown as unpaid");
  ok((await sql(`SELECT count(*)::int n FROM "DeliveryOrder"`))[0].n === 0, "nothing saved before Save & Print");
  await till.click("button:has-text('Save & Print Order')");
  await till.waitForSelector("text=Order saved · slip sent to print");
  const t = await till.locator("[role=status]").innerText();
  ok(t.includes("LHR-D00001") && t.includes("Rs 2,100") && t.includes("Bykea") && t.includes("Bike LEA-1234") && t.includes("Rider collects Rs 2,300"), t);
  await till.waitForFunction(() => window.__printed.length === 1); // slip printed automatically
  const row = (await sql(`SELECT * FROM "DeliveryOrder"`))[0];
  orderId = row.id;
  ok(row.customerName === "Ayesha Khan" && row.customerPhone === "0300 1234567" && row.receiverPhone === "0321 7654321" && row.locationUrl === "https://maps.app.goo.gl/AyeshaHome123" && row.service === "BYKEA" && row.paymentStatus === "COLLECT" && row.riderName === "Imran" && row.riderPhone === "0333 1112223" && row.riderVehicle === "LEA-1234" && row.pickupLocationUrl === "https://maps.app.goo.gl/HfsShopLahore" && row.pickupAddress.includes("Lahore Main") && row.grandTotal === "2100.00" && row.deliveryFare === "200.00" && row.collectAmount === "2300.00" && row.cashOnDelivery === true && row.paymentMethod === "CASH", JSON.stringify(row));
  const items = await sql(`SELECT name, quantity::text q FROM "DeliveryOrderItem" ORDER BY "sortOrder"`);
  ok(items.length === 2 && items[0].name === "Rahu Fish" && items[0].q === "1.500" && items[1].q === "2.000", JSON.stringify(items));
  ok((await sql(`SELECT count(*)::int n FROM "Sale"`))[0].n === 1, "delivery is not a till sale");
  let n = 0;
  for (let i = 0; i < 40 && n < 1; i++) {
    n = (await sql(`SELECT "slipPrintCount" n FROM "DeliveryOrder"`))[0].n;
    if (n < 1) await new Promise((r) => setTimeout(r, 100));
  }
  ok(n >= 1, "slip print recorded");
  // Reprint: another copy only — no new order, no second stock deduction
  const moves = (await sql(`SELECT count(*)::int n FROM "StockMovement" WHERE "deliveryOrderId"='${orderId}'`))[0].n;
  await till.click("button:has-text('Reprint slip')");
  await till.waitForFunction(() => window.__printed.length === 2);
  ok((await printed(till))[1].text.includes("LHR-D00001"), "reprint is the same order");
  ok((await sql(`SELECT count(*)::int n FROM "DeliveryOrder"`))[0].n === 1, "reprint created no order");
  ok((await sql(`SELECT count(*)::int n FROM "StockMovement" WHERE "deliveryOrderId"='${orderId}'`))[0].n === moves, "reprint moved no stock");
});

await step("rider slip: shop, order no, rider + bike no, pickup, customer, phones, address, link + QR, items, amount to collect", async () => {
  const [p] = await printed(till);
  for (const s of ["DELIVERY SLIP", "HASSAN FISH STORE", "Lahore Main", "Ghazi Road", "LHR-D00001", "Bykea", "RIDER", "Imran", "0333 1112223", "Bike No", "LEA-1234", "PICKUP FROM", "https://maps.app.goo.gl/HfsShopLahore", "Ayesha Khan", "0300 1234567", "Receiver: 0321 7654321", "Model Town", "https://maps.app.goo.gl/AyeshaHome123", "Rahu Fish", "Chicken Nuggets", "Product total", "Delivery fare", "TOTAL TO COLLECT Rs", "2,300", "Payment: Cash on Delivery", "Status: COD - UNPAID", "COLLECT Rs 2,300"]) ok(p.text.toUpperCase().includes(s.toUpperCase()), `slip has ${s}`);
  ok(p.qr, "QR code");
  ok(p.links.includes("https://maps.app.goo.gl/AyeshaHome123"), "clickable link");
  await till.click("button:has-text('Print customer bill')");
  await till.waitForFunction(() => window.__printed.length === 3);
  const bill = (await printed(till))[2].text;
  for (const s of ["LHR-D00001", "Rahu Fish", "TOTAL Rs", "Cash on delivery"]) ok(bill.includes(s), `customer bill has ${s}`);
  ok(!bill.includes("DELIVERY SLIP") && !bill.includes("Change"), "customer bill is separate from the slip");
});

await step("copy details for rider: pickup + drop links, phone, amount", async () => {
  await till.click("button:has-text('Copy details for rider')");
  await till.waitForSelector("text=Copied");
  const text = await till.evaluate(() => navigator.clipboard.readText());
  for (const s of ["LHR-D00001", "PICKUP: Lahore Main", "https://maps.app.goo.gl/HfsShopLahore", "Bike LEA-1234", "DROP: Ayesha Khan", "https://maps.app.goo.gl/AyeshaHome123", "0300 1234567", "CASH ON DELIVERY — collect Rs 2,300 (order Rs 2,100 + delivery fare Rs 200)"]) ok(text.includes(s), `copy has ${s}`);
});

await step("order page: contact links, map link, items; status, payment and reprint tracked", async () => {
  await till.click("a:has-text('View order')");
  await till.waitForSelector("text=Ayesha Khan");
  ok((await till.locator("a[href^='tel:03001234567']").count()) === 1, "tel link");
  ok((await till.locator("a[href='https://maps.app.goo.gl/AyeshaHome123']").count()) >= 1, "map link");
  ok((await till.locator("a[href^='https://wa.me/923001234567']").count()) === 1, "WhatsApp link");
  ok((await till.locator("main").innerText()).includes("Bike LEA-1234"), "bike number shown");
  const before = (await printed(till)).length; // client-side navigation keeps the page's print log
  await till.click("button:has-text('Reprint slip')");
  await till.waitForFunction((n) => window.__printed.length === n + 1, before);
  ok((await printed(till)).at(-1).text.includes("LEA-1234"), "reprint has bike no");
  await till.click("button:has-text('Handed to rider')");
  await till.waitForSelector("text=Marked as handed to the rider.");
  ok((await till.locator("main").innerText()).includes("Rs 2,300"), "rider collects shown");
  await till.click("button[aria-pressed]:has-text('Cash received')");
  await till.waitForSelector("text=Payment: Cash received.");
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
  ok((await adm.locator("tbody").innerText()).includes("LEA-1234"), "bike no in list");
  await adm.goto(`${BASE}/admin/deliveries?q=lea-1234`);
  ok((await adm.locator("tbody tr").count()) === 1, "search by bike no");
  await adm.goto(`${BASE}/admin/deliveries?service=YANGO`);
  ok((await adm.locator("text=No delivery orders found").count()) === 1, "filter");
  await adm.goto(`${BASE}/admin/deliveries?q=0300%201234567&service=BYKEA&status=DELIVERED&pay=PAID`);
  ok((await adm.locator("tbody tr").count()) === 1, "search + filters");
  await adm.click("text=LHR-D00001");
  await adm.waitForSelector("text=Ayesha Khan");
  await adm.click("button:has-text('Reprint slip')");
  await adm.waitForFunction(() => window.__printed.length === 1);
});

await step("advance payment (EasyPaisa): products already paid, rider collects the delivery fare only", async () => {
  await till.goto(`${BASE}/pos`);
  await ready(till);
  await till.click("button:has-text('Chicken Nuggets')");
  await till.click("section[aria-label='Current bill'] button:has-text('Deliver order')");
  const dlg = till.locator("[role=dialog]");
  await dlg.getByLabel("Customer name").fill("Bilal Ahmed");
  await dlg.getByLabel("Customer phone").fill("0301 2223334");
  await dlg.getByLabel("Address").fill("Flat 3, Gulberg III, Lahore");
  await dlg.locator("[role=radio]:has-text('EasyPaisa / JazzCash received')").click();
  await dlg.locator("[role=radiogroup][aria-label=Wallet] [role=radio]:has-text('EasyPaisa')").click();
  await dlg.getByLabel(/^Delivery fare/).fill("150");
  ok((await dlg.getByTestId("collect-amount").innerText()).includes("150") && !(await dlg.getByTestId("collect-amount").innerText()).includes("600"), "fare only");
  ok((await dlg.getByTestId("pay-status").innerText()).includes("Paid — EasyPaisa"), "shown as paid");
  const before = (await printed(till)).length;
  await till.click("button:has-text('Save & Print Order')");
  await till.waitForSelector("text=Order saved · slip sent to print");
  await till.waitForFunction((n) => window.__printed.length === n + 1, before);
  const slip = (await printed(till)).at(-1).text;
  for (const x of ["Product total", "450", "(ALREADY PAID)", "Payment: EasyPaisa", "Status: PAID", "Delivery fare", "150", "COLLECT ONLY Rs 150"]) ok(slip.toUpperCase().includes(x.toUpperCase()), `slip has ${x}`);
  ok(!slip.includes("TOTAL TO COLLECT") && !slip.includes("600"), "products not charged again");
  ok((await till.locator("[role=status]").innerText()).includes("Rider collects Rs 150 (delivery fare only)"), "done screen");
  const row = (await sql(`SELECT "paymentMethod" m, "paymentStatus" s, "cashOnDelivery" c, "deliveryFare"::text f, "collectAmount"::text a, "grandTotal"::text g, id FROM "DeliveryOrder" WHERE "customerName"='Bilal Ahmed'`))[0];
  ok(row.m === "EASYPAISA" && row.s === "PAID" && row.c === false && row.f === "150.00" && row.a === "150.00" && row.g === "450.00", JSON.stringify(row));
  await till.goto(`${BASE}/deliveries/${row.id}`);
  ok((await till.locator("main").innerText()).includes("Paid in advance. The rider collects the delivery fare only."), "no way to charge the products again");
  ok((await till.locator("button:has-text('Rider to collect')").count()) === 0, "no COD button");
});

await step("phone (380 px): short form fits, phone-only order is allowed; saving needs internet; old link goes to billing", async () => {
  const m = await newPage({ width: 380, height: 820 });
  await login(m, "ali");
  await m.goto(`${BASE}/deliveries/new`);
  ok(new URL(m.url()).pathname === "/pos", m.url());
  await ready(m);
  await m.locator("button", { hasText: "Chicken Nuggets" }).click();
  ok(!(await m.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), "overflow");
  await m.locator("button", { hasText: "1 item(s)" }).click();
  await m.locator("section[aria-label='Current bill'] button", { hasText: "Deliver order" }).click();
  const d = m.locator("[role=dialog]");
  ok(!(await m.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), "dialog overflow");
  await d.getByLabel("Customer phone").fill("0300 7654321");
  await d.getByRole("radio", { name: "Cash received", exact: true }).click();
  if (SHOTS) await m.screenshot({ path: `${SHOTS}/delivery-dialog-mobile.png` });
  await m.context().setOffline(true);
  await m.evaluate(() => window.dispatchEvent(new Event("offline")));
  await m.waitForSelector("[data-testid=offline-delivery-note]:has-text('saved on this device')");
  ok(!(await m.locator("button:has-text('Save & Print Order')").isDisabled()), "offline orders are kept on the device");
  await m.context().setOffline(false);
  await m.evaluate(() => window.dispatchEvent(new Event("online")));
  await m.locator("button:has-text('Save & Print Order')").click();
  await m.waitForSelector("text=Order saved · slip sent to print");
  const row = (await sql(`SELECT "customerName" n, address a, "paymentStatus" s, "collectAmount"::text c FROM "DeliveryOrder" WHERE "customerPhone"='0300 7654321'`))[0];
  ok(row && row.n === "" && row.a === "" && row.s === "PAID" && row.c === "0.00", JSON.stringify(row));
});

await b.close();
console.log(fail ? `${fail} FAILED` : "ALL PASSED");
