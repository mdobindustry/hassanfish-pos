// Final review: admin invoice / delivery-order editing (stock sync, history, reprint) and data management
// (backup → delete selected → only those removed). TRUNCATEs the database in E2E_DATABASE_URL (test database only).
//   E2E_BASE_URL=http://localhost:3200 E2E_DATABASE_URL=postgres://…/hfs_pos_test node tests/e2e/final.mjs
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
    if (SHOTS) for (const [i, p] of pages.entries()) await p.screenshot({ path: `${SHOTS}/ffail-${fail}-${i}.png`, fullPage: true }).catch(() => {});
  }
};
const ok = (c, m) => { if (!c) throw new Error(m); };
const sql = async (q, p = []) => { const c = new pg.Client({ connectionString: DBURL }); await c.connect(); const r = await c.query(q, p); await c.end(); return r.rows; };

await sql(`TRUNCATE "User","Branch","AuditLog","RateLimitBucket","Setting","Category","Product","Sale","DeliveryOrder","StockTransfer","StockMovement","BranchStock" CASCADE`);
const pw = await hash("Test-pass-123", { memoryCost: 19456, timeCost: 2, parallelism: 1 });
await sql(`INSERT INTO "Branch"(id,code,name,city,address,phone,"updatedAt") VALUES ('b_lhr','LHR','Lahore Main','Lahore','Ghazi Road, Shaukat Town','+92 306 0652267',now())`);
for (const [id, u, role, b] of [["u_owner", "owner", "SUPER_ADMIN", null], ["u_ali", "ali", "CASHIER", "b_lhr"], ["u_sana", "sana", "BRANCH_MANAGER", "b_lhr"]]) {
  await sql(`INSERT INTO "User"(id,username,name,"passwordHash",role,"updatedAt") VALUES ($1,$2,initcap($2),$3,$4,now())`, [id, u, pw, role]);
  if (b) await sql(`INSERT INTO "UserBranch"("userId","branchId") VALUES ($1,$2)`, [id, b]);
}
await sql(`INSERT INTO "Product"(id,code,name,unit,price,"allowDecimal","updatedAt") VALUES ('p_nug','NUG','Chicken Nuggets','PACKET',450,false,now()),('p_fish','RAHU','Rahu Fish','KG',800,true,now())`);
await sql(`INSERT INTO "BranchStock"(id,"branchId","productId","variantKey",quantity,"updatedAt") VALUES ('s1','b_lhr','p_nug','',100,now()),('s2','b_lhr','p_fish','',50,now())`);

const b = await chromium.launch();
const newPage = async (viewport = { width: 1280, height: 900 }) => {
  const ctx = await b.newContext({ viewport, acceptDownloads: true });
  await ctx.addInitScript(() => {
    window.__printed = [];
    window.print = () => {
      window.__printed.push(document.querySelector(".hfs-print-root")?.innerText ?? "");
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
const n = async (p) => (await sql(`SELECT quantity::text q FROM "BranchStock" WHERE "branchId"='b_lhr' AND "productId"=$1`, [p]))[0]?.q;

const till = await newPage();
await login(till, "ali");
let saleId = "";
let orderId = "";
await step("cashier: in-store sale (5 packets) and a COD delivery order; cashier sees no Edit button", async () => {
  await till.goto(`${BASE}/pos`);
  await ready(till);
  for (let i = 0; i < 5; i++) await till.click("button:has-text('Chicken Nuggets')");
  await till.click("section[aria-label='Current bill'] button:has-text('Print bill')");
  await till.click("button:has-text('Confirm & print bill')");
  await till.waitForSelector("text=Sale saved");
  await till.click("a:has-text('View bill')");
  await till.waitForSelector("text=LHR-000001");
  saleId = new URL(till.url()).pathname.split("/").pop();
  ok((await till.getByTestId("edit-invoice").count()) === 0, "cashier cannot edit");
  ok((await n("p_nug")) === "95.000", "sold 5");

  await till.goto(`${BASE}/pos`);
  await ready(till);
  await till.click("button:has-text('Chicken Nuggets')");
  await till.click("button:has-text('Chicken Nuggets')");
  await till.click("section[aria-label='Current bill'] button:has-text('Deliver order')");
  const dlg = till.locator("[role=dialog]");
  await dlg.getByLabel("Customer name").fill("Ayesha Khan");
  await dlg.getByLabel("Customer phone").fill("0300 1234567");
  await dlg.getByLabel("Delivery address").fill("House 12, Street 4, Model Town, Lahore");
  await dlg.locator("[role=radio]:has-text('Bykea')").click();
  await dlg.locator("[role=radio]:has-text('Cash on delivery')").click();
  await dlg.getByLabel(/^Delivery fare/).fill("200");
  await till.click("button:has-text('Next: review')");
  await till.click("button:has-text('Confirm & print slip')");
  await till.waitForSelector("text=Delivery order saved");
  orderId = (await sql(`SELECT id FROM "DeliveryOrder"`))[0].id;
  ok((await n("p_nug")) === "93.000", "delivery deducted");
  await till.goto(`${BASE}/deliveries/${orderId}`);
  ok((await till.getByTestId("edit-order").count()) === 0, "cashier cannot edit order");
  const r = await till.goto(`${BASE}/admin/sales/${saleId}/edit`);
  ok(r.status() === 404 || !till.url().includes("/edit") || (await till.locator("text=Save changes").count()) === 0, "no edit page for cashier");
});

const adm = await newPage();
await login(adm, "owner");
await step("admin finds the invoice (receipt no. + payment filter) and edits it: 5 → 3 packets, adds 1.5 kg fish; stock follows", async () => {
  await adm.goto(`${BASE}/admin/sales?q=000001&pay=CASH`);
  ok((await adm.locator("table").innerText()).includes("LHR-000001"), "found by number + payment");
  await adm.goto(`${BASE}/admin/sales?q=000001&pay=EASYPAISA`);
  ok(!(await adm.locator("main").innerText()).includes("LHR-000001"), "payment filter excludes");
  await adm.goto(`${BASE}/sales/${saleId}`);
  await adm.getByTestId("edit-invoice").click();
  await adm.waitForSelector("h1:has-text('Edit invoice LHR-000001')");
  await adm.getByLabel("Quantity of Chicken Nuggets").fill("3");
  await adm.getByPlaceholder("Search by name or code").fill("rahu");
  await adm.click("[role=option]:has-text('Rahu Fish')");
  await adm.getByLabel("Quantity of Rahu Fish").fill("1.5");
  ok((await adm.getByTestId("edit-total").innerText()).includes("2,550"), await adm.getByTestId("edit-total").innerText()); // 3×450 + 1.5×800
  ok((await adm.getByTestId("edit-totals").innerText()).includes("Short by"), "payment short shown");
  await adm.click("button:has-text('Paid exactly')");
  ok(await adm.locator("button:has-text('Save changes')").isDisabled(), "reason required");
  await adm.getByLabel(/^Reason for the change/).fill("Customer took 3 packets and added fish");
  if (SHOTS) await adm.screenshot({ path: `${SHOTS}/invoice-edit.png`, fullPage: true });
  await adm.click("button:has-text('Save changes')");
  await adm.waitForSelector("text=updated (edit 1)");
  ok((await n("p_nug")) === "95.000" && (await n("p_fish")) === "48.500", `stock ${await n("p_nug")} ${await n("p_fish")}`);
  const r = (await sql(`SELECT "grandTotal"::text g, "amountPaid"::text a, "editCount" e FROM "Sale" WHERE id=$1`, [saleId]))[0];
  ok(r.g === "2550.00" && r.a === "2550.00" && r.e === 1, JSON.stringify(r));
  ok((await sql(`SELECT count(*)::int c FROM "Sale"`))[0].c === 2 - 1, "no duplicate sale"); // only the one in-store sale exists
});

await step("updated invoice: shows rev 1, new items, edit history (before/after, who, reason); reprint prints the new bill", async () => {
  const t = await adm.locator("main").innerText();
  for (const s of ["LHR-000001 (rev 1)", "Rahu Fish", "2,550", "Edit history", "Edit 1", "Owner", "Customer took 3 packets", "Chicken Nuggets × 5", "Chicken Nuggets × 3, Rahu Fish × 1.5"]) ok(t.includes(s), `page has ${s}`);
  await adm.click("button:has-text('Print bill')");
  await adm.waitForFunction(() => window.__printed.length > 0);
  const p = (await adm.evaluate(() => window.__printed)).at(-1);
  ok(p.includes("rev 1") && p.includes("Rahu Fish") && p.includes("2,550"), p);
  if (SHOTS) await adm.screenshot({ path: `${SHOTS}/invoice-history.png`, fullPage: true });
  await adm.goto(`${BASE}/admin/stock/history`);
  ok((await adm.locator("table").innerText()).includes("LHR-000001 · edit 1"), "stock history links the edit");
  await adm.goto(`${BASE}/admin/sales`);
  ok((await adm.locator("table").innerText()).toLowerCase().includes("edited"), "edited badge");
});

await step("admin edits the delivery order: COD → paid by JazzCash, fare 250, rider bike; rider collects fare only", async () => {
  await adm.goto(`${BASE}/deliveries/${orderId}`);
  await adm.getByTestId("edit-order").click();
  await adm.waitForSelector("h1:has-text('Edit order LHR-D00001')");
  await adm.getByLabel("Quantity of Chicken Nuggets").fill("1");
  await adm.getByLabel("Bike number").fill("lez-777");
  await adm.getByLabel(/^Delivery fare/).fill("250");
  await adm.locator("label:has-text('JazzCash')").click();
  ok((await adm.getByTestId("edit-collect").innerText()).includes("250"), "collect = fare only");
  await adm.getByLabel(/^Reason for the change/).fill("Customer paid online, 1 packet");
  await adm.click("button:has-text('Save changes')");
  await adm.waitForSelector("text=updated (edit 1)");
  const o = (await sql(`SELECT "grandTotal"::text g, "collectAmount"::text c, "cashOnDelivery" cod, "paymentMethod" m, "riderVehicle" v FROM "DeliveryOrder"`))[0];
  ok(o.g === "450.00" && o.c === "250.00" && o.cod === false && o.m === "JAZZCASH" && o.v === "LEZ-777", JSON.stringify(o));
  ok((await n("p_nug")) === "96.000", `stock ${await n("p_nug")}`);
  const t = await adm.locator("main").innerText();
  ok(t.includes("LHR-D00001") && t.includes("Edit history") && t.includes("LEZ-777") && t.includes("Delivery fare only"), "order page updated");
});

await step("data page: counts, backup download (no password hashes), delete one selected invoice after warnings + password; only it goes", async () => {
  // a second invoice that must survive
  await sql(`UPDATE "Sale" SET "createdAt" = now() - interval '2 days' WHERE id=$1`, [saleId]);
  await till.goto(`${BASE}/pos`);
  await ready(till);
  await till.click("button:has-text('Chicken Nuggets')");
  await till.click("section[aria-label='Current bill'] button:has-text('Print bill')");
  await till.click("button:has-text('Confirm & print bill')");
  await till.waitForSelector("text=Sale saved");
  const stockBefore = await n("p_nug");

  await adm.goto(`${BASE}/admin/data`);
  await adm.waitForSelector("h1:has-text('Data management')");
  const dl = adm.waitForEvent("download");
  await adm.getByTestId("backup-all").click();
  const file = await (await dl).path();
  const json = JSON.parse(require("node:fs").readFileSync(file, "utf8"));
  ok(json.sales.length === 2 && json.deliveryOrders.length === 1 && !JSON.stringify(json).includes("passwordHash") && !JSON.stringify(json).includes("$argon2"), "backup content");

  await adm.click("button:has-text('Show records')");
  await adm.waitForSelector("[data-testid=cleanup-records]");
  await adm.getByLabel("Select LHR-000001").check();
  await adm.getByTestId("cleanup-preview").click();
  await adm.waitForSelector("[data-testid=cleanup-summary]");
  ok((await adm.getByTestId("del-sales").innerText()) === "1" && (await adm.getByTestId("del-deliveries").innerText()) === "0", "preview counts");
  ok((await adm.getByTestId("del-numbers").innerText()).trim() === "LHR-000001", "exact record shown");
  ok(await adm.getByTestId("cleanup-delete").isDisabled(), "disabled until confirmed");
  await adm.getByLabel("I have downloaded and kept the backup").check();
  await adm.getByLabel(/Type DELETE to confirm/).fill("DELETE");
  await adm.getByLabel(/Your password/).fill("wrong-password");
  await adm.getByTestId("cleanup-delete").click();
  await adm.waitForSelector("text=Wrong password.");
  ok((await sql(`SELECT count(*)::int c FROM "Sale"`))[0].c === 2, "nothing deleted on wrong password");
  await adm.getByLabel(/Your password/).fill("Test-pass-123");
  if (SHOTS) await adm.screenshot({ path: `${SHOTS}/data-cleanup.png`, fullPage: true });
  await adm.getByTestId("cleanup-delete").click();
  await adm.waitForSelector("text=Deleted 1 invoice(s) and 0 delivery order(s)");
  const left = await sql(`SELECT "receiptNo" FROM "Sale"`);
  ok(left.length === 1 && left[0].receiptNo === "LHR-000002", JSON.stringify(left));
  ok((await sql(`SELECT count(*)::int c FROM "DeliveryOrder"`))[0].c === 1, "order kept");
  ok((await n("p_nug")) === stockBefore, "stock unchanged by deletion");
  ok((await sql(`SELECT count(*)::int c FROM "User"`))[0].c === 3 && (await sql(`SELECT count(*)::int c FROM "Product"`))[0].c === 2, "users/products kept");
  ok((await sql(`SELECT count(*)::int c FROM "AuditLog" WHERE action='data.delete'`))[0].c === 1 && (await sql(`SELECT count(*)::int c FROM "AuditLog" WHERE action='data.backup'`))[0].c === 1, "logged");
  await adm.reload();
  ok((await adm.locator("main").innerText()).includes("Records deleted"), "log on the page");
});

await step("full clean-up needs the extra confirmation and DELETE ALL DATA; managers cannot open the data page", async () => {
  await adm.locator("label:has(input[name=cleanup-mode][value=all])").click();
  await adm.getByTestId("cleanup-preview").click();
  await adm.waitForSelector("[data-testid=cleanup-summary]");
  await adm.getByLabel("I have downloaded and kept the backup").check();
  await adm.getByLabel(/Type DELETE ALL DATA to confirm/).fill("DELETE");
  await adm.getByLabel(/Your password/).fill("Test-pass-123");
  ok(await adm.getByTestId("cleanup-delete").isDisabled(), "needs exact text + extra tick");
  await adm.getByLabel(/Type DELETE ALL DATA to confirm/).fill("DELETE ALL DATA");
  ok(await adm.getByTestId("cleanup-delete").isDisabled(), "needs extra tick");
  ok((await sql(`SELECT count(*)::int c FROM "Sale"`))[0].c === 1, "not deleted");
  const mgr = await newPage();
  await login(mgr, "sana");
  await mgr.goto(`${BASE}/admin/data`);
  ok((await mgr.locator("h1:has-text('Data management')").count()) === 0, "manager blocked");
  const res = await mgr.request.get(`${BASE}/admin/data/backup`);
  ok(res.status() === 403, `backup ${res.status()}`);
  const m = await newPage({ width: 380, height: 820 });
  await login(m, "owner");
  for (const path of ["/admin/data", `/admin/sales/${(await sql(`SELECT id FROM "Sale"`))[0].id}/edit`]) {
    await m.goto(`${BASE}${path}`);
    ok(!(await m.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), `no sideways scroll ${path}`);
  }
  if (SHOTS) await m.screenshot({ path: `${SHOTS}/data-mobile.png`, fullPage: true });
});

await step("USB (Web Serial) direct printing: connect, test, and a bill reprint goes straight to the printer (no dialog)", async () => {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => {
    window.__printed = [];
    window.print = () => window.__printed.push("dialog");
    window.__serial = [];
    const port = {
      open: async ({ baudRate }) => window.__serial.push({ open: baudRate }),
      close: async () => {},
      getInfo: () => ({ usbVendorId: 0x0416, usbProductId: 0x5011 }),
      writable: new WritableStream({ write: (c) => { window.__serial.push({ bytes: Array.from(c) }); } }),
    };
    Object.defineProperty(navigator, "serial", { value: { requestPort: async () => port, getPorts: async () => [port] } });
  });
  const p = await ctx.newPage();
  pages.push(p);
  await login(p, "owner");
  await p.goto(`${BASE}/pos/printer`);
  await p.locator("[role=radio]:has-text('USB')").click();
  await p.click("button:has-text('Connect')");
  await p.waitForSelector("text=Connected: USB printer 0416:5011");
  await p.getByRole("button", { name: "Print test" }).first().click();
  await p.waitForSelector("text=Test sent");
  const text = async () => p.evaluate(() => String.fromCharCode(...window.__serial.flatMap((x) => x.bytes ?? [])));
  ok((await text()).includes("TEST"), "test page bytes");
  ok((await p.evaluate(() => window.__serial[0].open)) === 9600, "default speed");
  await p.evaluate(() => (window.__serial.length = 0));
  const sid = (await sql(`SELECT id FROM "Sale"`))[0].id;
  await p.goto(`${BASE}/sales/${sid}`);
  ok((await p.locator("main").innerText()).includes("USB printer 0416:5011"), "button names the printer");
  await p.click("button:has-text('Print')");
  await p.waitForFunction(() => window.__serial.some((x) => x.bytes));
  const t = await text();
  ok(t.includes("LHR-000002") && t.includes("HASSAN FISH STORE") && t.includes("Chicken Nuggets"), t.slice(0, 200));
  ok((await p.evaluate(() => window.__printed.length)) === 0, "no print dialog");
});

await b.close();
console.log(fail ? `${fail} FAILED` : "ALL PASSED");
process.exit(fail ? 1 : 0);
