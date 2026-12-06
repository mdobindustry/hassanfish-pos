// One-screen order workflow: an order taker takes the order, records the payment and presses Save & Print.
// Covers COD phone order, advance-paid WhatsApp order with a map link, delivery without an address,
// a normal in-store order, reprint without duplicates, stock and payment records, and phone / tablet widths.
// TRUNCATEs the database in E2E_DATABASE_URL (test database only).
//   E2E_BASE_URL=http://localhost:3200 E2E_DATABASE_URL=postgres://…/hfs_pos_test node tests/e2e/simple-flow.mjs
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
    if (SHOTS) for (const [i, p] of pages.entries()) await p.screenshot({ path: `${SHOTS}/sfail-${fail}-${i}.png` }).catch(() => {});
  }
};
const ok = (c, m) => { if (!c) throw new Error(m); };
const sql = async (q, p = []) => { const c = new pg.Client({ connectionString: DBURL }); await c.connect(); const r = await c.query(q, p); await c.end(); return r.rows; };

await sql(`TRUNCATE "User","Branch","AuditLog","RateLimitBucket","Setting","Category","Product","Sale","DeliveryOrder","OrderTicket","StockMovement","BranchStock" CASCADE`);
const pw = await hash("Test-pass-123", { memoryCost: 19456, timeCost: 2, parallelism: 1 });
await sql(`INSERT INTO "Branch"(id,code,name,city,address,phone,"updatedAt") VALUES ('b_lhr','LHR','Lahore Main','Lahore','Ghazi Road, Shaukat Town','+92 306 0652267',now())`);
for (const [id, u, role] of [["u_owner", "owner", "SUPER_ADMIN"], ["u_waqas", "waqas", "ORDER_TAKER"]]) {
  await sql(`INSERT INTO "User"(id,username,name,"passwordHash",role,"updatedAt") VALUES ($1,$2,initcap($2),$3,$4,now())`, [id, u, pw, role]);
  if (role !== "SUPER_ADMIN") await sql(`INSERT INTO "UserBranch"("userId","branchId") VALUES ($1,'b_lhr')`, [id]);
}
await sql(`INSERT INTO "Product"(id,code,name,unit,price,"allowDecimal","updatedAt") VALUES ('p_nug','NUG','Chicken Nuggets','PACKET',450,false,now()),('p_fish','RAHU','Rahu Fish','KG',1000,true,now())`);
await sql(`INSERT INTO "BranchStock"(id,"branchId","productId","variantKey",quantity,"updatedAt") VALUES ('s1','b_lhr','p_nug','',100,now()),('s2','b_lhr','p_fish','',100,now())`);
const stock = async (p) => (await sql(`SELECT quantity::text q FROM "BranchStock" WHERE "branchId"='b_lhr' AND "productId"=$1`, [p]))[0]?.q;

const b = await chromium.launch();
const newPage = async (viewport = { width: 1280, height: 900 }) => {
  const ctx = await b.newContext({ viewport, permissions: ["clipboard-read", "clipboard-write"] });
  await ctx.addInitScript(() => {
    window.__printed = [];
    window.print = () => {
      const root = document.querySelector(".hfs-print-root");
      window.__printed.push({ text: root?.innerText ?? "", qr: !!root?.querySelector("img[src^='data:image/png']"), html: root?.innerHTML ?? "" });
      setTimeout(() => window.dispatchEvent(new Event("afterprint")), 10);
    };
  });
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
const noOverflow = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
/** Saves what the thermal printer would print as a picture (58 mm paper). */
const shotSlip = async (p, file) => {
  if (!SHOTS) return;
  const html = (await printed(p)).at(-1).html;
  const s = await newPage({ width: 260, height: 400 });
  await s.setContent(`<div style="width:220px;font:12px/1.35 monospace;padding:8px;background:#fff;color:#000">${html}</div>`);
  await s.screenshot({ path: `${SHOTS}/${file}`, fullPage: true });
  await s.context().close();
};
const addFish = async (p, kg) => {
  await p.click("button:has-text('Rahu Fish')");
  await p.fill("[role=dialog] input", kg);
  await p.click("[role=dialog] button[type=submit]");
};
const openDelivery = async (p) => {
  await p.click("section[aria-label='Current bill'] button:has-text('Deliver order')");
  return p.locator("[role=dialog]");
};
const newBill = async (p) => {
  await p.click("button:has-text('New bill')");
  await ready(p);
};

const admin = await newPage();
await login(admin, "owner");
await step("admin saves the shop pickup location once in Settings", async () => {
  await admin.goto(`${BASE}/admin/settings`);
  await admin.fill("#pickupAddress", "Hassan Fish Store, Shop 4, Ghazi Road, Lahore");
  await admin.fill("#pickupLocationUrl", "https://maps.app.goo.gl/HassanShop");
  await admin.click("button:has-text('Save settings')");
  await admin.waitForSelector("text=Settings saved.");
  const v = (await sql(`SELECT value FROM "Setting" WHERE key='pos'`))[0].value;
  ok(v.pickupAddress.includes("Shop 4") && v.pickupLocationUrl === "https://maps.app.goo.gl/HassanShop", JSON.stringify(v));
  await admin.fill("#pickupLocationUrl", "javascript:alert(1)");
  await admin.click("button:has-text('Save settings')");
  await admin.waitForSelector("text=Please fix the highlighted fields.");
  ok((await sql(`SELECT value FROM "Setting" WHERE key='pos'`))[0].value.pickupLocationUrl === "https://maps.app.goo.gl/HassanShop", "bad link not saved");
});

const pos = await newPage();
await step("order taker opens one screen: Print bill and Deliver order (no cashier hand-off needed)", async () => {
  await login(pos, "waqas");
  await pos.waitForURL(/\/pos/);
  await ready(pos);
  await pos.click("button:has-text('Chicken Nuggets')");
  ok((await pos.locator("section[aria-label='Current bill'] button:has-text('Print bill')").count()) === 1, "Print bill");
  ok((await pos.locator("section[aria-label='Current bill'] button:has-text('Deliver order')").count()) === 1, "Deliver order");
  ok((await pos.locator("button:has-text('Send order')").count()) === 0, "no send-to-cashier step");
  pos.once("dialog", (d) => d.accept());
  await pos.click("section[aria-label='Current bill'] button:has-text('Clear')");
  await pos.waitForSelector("text=Scan or tap a product to start.");
});

let codId = "";
await step("1. COD phone order: Rs 2,500 + fare 200 → slip says COD / unpaid, COLLECT Rs 2,700; pickup from Settings", async () => {
  await addFish(pos, "2.5");
  const dlg = await openDelivery(pos);
  ok((await dlg.innerText()).includes("Pickup: Hassan Fish Store, Shop 4"), "pickup from Settings");
  await dlg.getByLabel("Customer phone").fill("0300 1112223");
  await dlg.getByLabel("Customer name").fill("Ahmed");
  await dlg.getByLabel("Address").fill("House 9, Block C, Johar Town");
  await dlg.locator("[role=radio]:has-text('Bykea')").click();
  await dlg.getByLabel(/^Delivery fare/).fill("200");
  await dlg.locator("[role=radio]:has-text('Cash on delivery (COD)')").click();
  ok((await dlg.getByTestId("collect-amount").innerText()).includes("2,700"), "collect 2,700");
  if (SHOTS) await pos.screenshot({ path: `${SHOTS}/1-cod-form-desktop.png` });
  await pos.click("button:has-text('Save & Print Order')");
  await pos.waitForSelector("text=Order saved · slip sent to print");
  await pos.waitForFunction(() => window.__printed.length === 1);
  const slip = (await printed(pos))[0].text;
  for (const s of ["LHR-D00001", "Bykea", "PICKUP FROM", "Shop 4, Ghazi Road", "https://maps.app.goo.gl/HassanShop", "Ahmed", "0300 1112223", "Johar Town", "Rahu Fish", "Product total", "2,500", "Delivery fare", "200", "Payment: Cash on Delivery", "Status: COD - UNPAID", "COLLECT Rs 2,700"]) ok(slip.includes(s), `slip has ${s}`);
  ok((await pos.getByTestId("done-collect").innerText()) === "Rs 2,700", "done screen collect");
  if (SHOTS) await pos.screenshot({ path: `${SHOTS}/1-cod-done-desktop.png` });
  await shotSlip(pos, "1-cod-slip.png");
  const row = (await sql(`SELECT * FROM "DeliveryOrder"`))[0];
  codId = row.id;
  ok(row.cashOnDelivery && row.paymentStatus === "COLLECT" && row.paidAt === null && row.grandTotal === "2500.00" && row.collectAmount === "2700.00" && row.pickupLocationUrl === "https://maps.app.goo.gl/HassanShop", JSON.stringify(row));
  ok((await stock("p_fish")) === "97.500", `fish stock ${await stock("p_fish")}`);
});

await step("6. Reprint: same slip again, no new order, no second stock deduction", async () => {
  await pos.click("button:has-text('Reprint slip')");
  await pos.waitForFunction(() => window.__printed.length === 2);
  ok((await printed(pos))[1].text.includes("LHR-D00001") && (await printed(pos))[1].text.includes("COLLECT Rs 2,700"), "same slip");
  await pos.click("button:has-text('Reprint slip')");
  await pos.waitForFunction(() => window.__printed.length === 3);
  ok((await sql(`SELECT count(*)::int n FROM "DeliveryOrder"`))[0].n === 1, "one order");
  ok((await sql(`SELECT count(*)::int n FROM "StockMovement" WHERE "deliveryOrderId"=$1`, [codId]))[0].n === 1, "one stock movement");
  ok((await stock("p_fish")) === "97.500", "stock unchanged by reprints");
  ok((await sql(`SELECT "slipPrintCount" n FROM "DeliveryOrder"`))[0].n >= 1, "prints counted");
  await newBill(pos);
});

await step("2 + 4. Advance-paid WhatsApp order (bank transfer) with a Google Maps link: slip says PAID, COLLECT ONLY Rs 200", async () => {
  await addFish(pos, "2.5");
  const dlg = await openDelivery(pos);
  await dlg.getByLabel("Customer phone").fill("0321 4445556");
  await dlg.getByLabel(/^Google Maps link/).fill("https://maps.app.goo.gl/CustomerPin");
  await dlg.locator("[role=radio]:has-text('inDrive')").click();
  await dlg.getByLabel(/^Delivery fare/).fill("200");
  await dlg.locator("[role=radio]:has-text('Bank transfer received')").click();
  ok((await dlg.getByTestId("pay-status").innerText()).includes("Paid — Bank transfer"), "paid");
  ok((await dlg.getByTestId("collect-amount").innerText()).includes("Rs 200") && !(await dlg.getByTestId("collect-amount").innerText()).includes("2,700"), "fare only");
  if (SHOTS) await pos.screenshot({ path: `${SHOTS}/2-paid-form-desktop.png` });
  const before = (await printed(pos)).length;
  await pos.click("button:has-text('Save & Print Order')");
  await pos.waitForSelector("text=Order saved · slip sent to print");
  await pos.waitForFunction((n) => window.__printed.length === n + 1, before);
  const p = (await printed(pos)).at(-1);
  for (const s of ["LHR-D00002", "inDrive", "0321 4445556", "https://maps.app.goo.gl/CustomerPin", "Product total", "2,500", "(ALREADY PAID)", "Payment: Bank transfer", "Status: PAID", "COLLECT ONLY Rs 200", "(delivery fare only)"]) ok(p.text.includes(s), `slip has ${s}`);
  ok(!p.text.includes("2,700") && !p.text.includes("TOTAL TO COLLECT"), "products not charged again");
  ok(p.qr, "customer location QR");
  await shotSlip(pos, "2-paid-slip.png");
  const row = (await sql(`SELECT * FROM "DeliveryOrder" WHERE "orderNo"='LHR-D00002'`))[0];
  ok(!row.cashOnDelivery && row.paymentStatus === "PAID" && row.paymentMethod === "BANK_TRANSFER" && row.paidAt && row.collectAmount === "200.00" && row.address === "" && row.customerName === "", JSON.stringify(row));
  ok((await stock("p_fish")) === "95.000", "stock");
  await newBill(pos);
});

await step("3. Delivery with no address or name (phone only), wallet paid, no fare → nothing to collect", async () => {
  await pos.click("button:has-text('Chicken Nuggets')");
  const dlg = await openDelivery(pos);
  await dlg.getByLabel("Customer phone").fill("0333 7778889");
  await dlg.locator("[role=radio]:has-text('Yango')").click();
  await dlg.locator("[role=radio]:has-text('EasyPaisa / JazzCash received')").click();
  await dlg.locator("[role=radiogroup][aria-label=Wallet] [role=radio]:has-text('JazzCash')").click();
  const before = (await printed(pos)).length;
  await pos.click("button:has-text('Save & Print Order')");
  await pos.waitForSelector("text=Order saved · slip sent to print");
  await pos.waitForFunction((n) => window.__printed.length === n + 1, before);
  const t = (await printed(pos)).at(-1).text;
  ok(t.includes("Phone: 0333 7778889") && t.includes("Payment: JazzCash") && t.includes("NOTHING TO COLLECT"), t);
  ok(!/undefined|null/.test(t), "no empty placeholders");
  const row = (await sql(`SELECT * FROM "DeliveryOrder" WHERE "orderNo"='LHR-D00003'`))[0];
  ok(row.address === "" && row.locationUrl === null && row.paymentMethod === "JAZZCASH" && row.deliveryFare === "0.00" && row.collectAmount === "0.00", JSON.stringify(row));
  await newBill(pos);
});

await step("5. Normal in-store order: Print bill → Save & Print → Reprint bill; one sale, one payment", async () => {
  await pos.click("button:has-text('Chicken Nuggets')");
  await pos.click("button:has-text('Chicken Nuggets')");
  await pos.click("section[aria-label='Current bill'] button:has-text('Print bill')");
  await pos.selectOption("select[aria-label='Payment method']", "EASYPAISA");
  const before = (await printed(pos)).length;
  await pos.click("button:has-text('Save & Print')");
  await pos.waitForSelector("text=Sale saved");
  await pos.waitForFunction((n) => window.__printed.length === n + 1, before);
  ok((await printed(pos)).at(-1).text.includes("LHR-000001"), "bill printed");
  await pos.click("button:has-text('Reprint bill')");
  await pos.waitForFunction((n) => window.__printed.length === n + 2, before);
  ok((await sql(`SELECT count(*)::int n FROM "Sale"`))[0].n === 1, "one sale");
  const pay = await sql(`SELECT method, amount::text a FROM "Payment"`);
  ok(pay.length === 1 && pay[0].method === "EASYPAISA" && pay[0].a === "900.00", JSON.stringify(pay));
  ok((await stock("p_nug")) === "97.000", `nuggets ${await stock("p_nug")}`); // 1 delivered + 2 in-store
  await newBill(pos);
});

await step("7. Records: stock movements and payment status match what was printed", async () => {
  const orders = await sql(`SELECT "orderNo", "paymentStatus" s, "paymentMethod" m, "cashOnDelivery" c, "grandTotal"::text g, "deliveryFare"::text f, "collectAmount"::text a FROM "DeliveryOrder" ORDER BY "orderNo"`);
  ok(JSON.stringify(orders.map((o) => [o.orderNo, o.s, o.m, o.c, o.g, o.f, o.a])) === JSON.stringify([
    ["LHR-D00001", "COLLECT", "CASH", true, "2500.00", "200.00", "2700.00"],
    ["LHR-D00002", "PAID", "BANK_TRANSFER", false, "2500.00", "200.00", "200.00"],
    ["LHR-D00003", "PAID", "JAZZCASH", false, "450.00", "0.00", "0.00"],
  ]), JSON.stringify(orders));
  const moves = await sql(`SELECT count(*)::int n FROM "StockMovement"`);
  ok(moves[0].n === 4, `movements ${moves[0].n}`); // 3 delivery orders + 1 sale, nothing from reprints
});

await step("tablet (820 px) and phone (390 px): delivery form fits, Save & Print reachable", async () => {
  for (const [vp, name] of [[{ width: 820, height: 1180 }, "tablet"], [{ width: 390, height: 844 }, "phone"]]) {
    const m = await newPage(vp);
    await login(m, "waqas");
    await ready(m);
    await m.locator("button", { hasText: "Chicken Nuggets" }).click();
    ok(await noOverflow(m), `${name} till overflow`);
    if (await m.locator("button", { hasText: "1 item(s)" }).isVisible()) await m.locator("button", { hasText: "1 item(s)" }).click();
    await m.locator("section[aria-label='Current bill'] button", { hasText: "Deliver order" }).click();
    const d = m.locator("[role=dialog]");
    await d.getByLabel("Customer phone").fill("0300 0000001");
    await d.locator("[role=radio]:has-text('Cash on delivery (COD)')").click();
    ok(await noOverflow(m), `${name} dialog overflow`);
    const btn = m.locator("button:has-text('Save & Print Order')");
    await btn.scrollIntoViewIfNeeded();
    ok(await btn.isVisible(), `${name} button visible`);
    if (SHOTS) await m.screenshot({ path: `${SHOTS}/form-${name}.png` });
    await m.context().close();
  }
});

await b.close();
console.log(fail ? `${fail} FAILED` : "ALL PASSED");
