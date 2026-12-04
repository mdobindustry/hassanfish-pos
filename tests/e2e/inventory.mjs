// Branch inventory: stock assignment, automatic deduction, cancel/return, reports, permissions. TRUNCATEs the database in E2E_DATABASE_URL (test database only).
//   E2E_BASE_URL=http://localhost:3200 E2E_DATABASE_URL=postgres://…/hfs_pos_test node tests/e2e/inventory.mjs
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
    if (SHOTS) for (const [i, p] of pages.entries()) await p.screenshot({ path: `${SHOTS}/ifail-${fail}-${i}.png` }).catch(() => {});
  }
};
const ok = (c, m) => { if (!c) throw new Error(m); };
const sql = async (q, p = []) => { const c = new pg.Client({ connectionString: DBURL }); await c.connect(); const r = await c.query(q, p); await c.end(); return r.rows; };

await sql(`TRUNCATE "User","Branch","AuditLog","RateLimitBucket","Setting","Category","Product","Sale","DeliveryOrder","StockTransfer" CASCADE`);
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


const n = async (b, p) => (await sql(`SELECT quantity::text q FROM "BranchStock" WHERE "branchId"=$1 AND "productId"=$2`, [b, p]))[0]?.q;
const rowText = async (p, name) => p.locator("tr", { hasText: name }).first().innerText();

const adm = await newPage();
await login(adm, "owner");

await step("admin assigns stock to a branch (packets and kg/g), numbered transfer note; second branch separately", async () => {
  await adm.goto(`${BASE}/admin/stock/assign`);
  await adm.selectOption("select >> nth=0", "b_lhr");
  await adm.getByLabel("Quantity of Chicken Nuggets").fill("100");
  await adm.getByLabel("Quantity of Rahu Fish").fill("50000");
  await adm.getByLabel("Unit for Rahu Fish").selectOption("G");
  await adm.getByLabel(/^Note/).fill("Opening stock");
  await adm.click("button:has-text('Assign stock')");
  await adm.waitForSelector("text=LHR-T00001: 2 item(s) assigned to Lahore Main");
  ok((await n("b_lhr", "p_nug")) === "100.000" && (await n("b_lhr", "p_fish")) === "50.000", "stock saved");
  await adm.click("text=View / print transfer note");
  await adm.waitForSelector("text=Stock transfer note");
  const t = await adm.locator("article").innerText();
  for (const s of ["LHR-T00001", "Lahore Main", "Chicken Nuggets", "100 pkt", "Rahu Fish", "50 kg", "Opening stock"]) ok(t.includes(s), `note has ${s}`);
  await adm.goto(`${BASE}/admin/stock/assign?branch=b_fsd`);
  await adm.getByLabel("Quantity of Chicken Nuggets").fill("30");
  await adm.click("button:has-text('Assign stock')");
  await adm.waitForSelector("text=FSD-T00001");
  ok((await n("b_fsd", "p_nug")) === "30.000", "fsd");
  ok((await sql(`SELECT count(*)::int c FROM "StockMovement" WHERE type='TRANSFER_IN'`))[0].c === 3, "3 movements");
});

await step("admin dashboard: branch stock (received / sold / remaining) and branches compared", async () => {
  await adm.goto(`${BASE}/admin/stock?branch=b_lhr`);
  const r = await rowText(adm, "Chicken Nuggets");
  ok(r.includes("100 pkt") && r.includes("In stock"), r);
  await adm.goto(`${BASE}/admin/stock`);
  const cmp = await adm.locator("section[aria-labelledby=cmp-h]").innerText();
  ok(cmp.includes("LHR") && cmp.includes("FSD") && cmp.includes("100 pkt") && cmp.includes("30 pkt"), cmp);
});

const till = await newPage();
await login(till, "ali");
let saleId = "";
await step("a sale at the till deducts automatically; the tile shows what is left; reprint/view do not deduct again", async () => {
  await till.goto(`${BASE}/pos`);
  await ready(till);
  ok((await till.locator("button", { hasText: "Chicken Nuggets" }).innerText()).includes("100 pkt left"), "tile stock");
  for (let i = 0; i < 5; i++) await till.click("button:has-text('Chicken Nuggets')");
  await till.click("section[aria-label='Current bill'] button:has-text('Print bill')");
  await till.click("button:has-text('Confirm & print bill')");
  await till.waitForSelector("text=Sale saved");
  ok((await n("b_lhr", "p_nug")) === "95.000", `after sale ${await n("b_lhr", "p_nug")}`);
  await till.click("button:has-text('Print again')");
  await till.click("a:has-text('View bill')");
  await till.waitForSelector("text=LHR-000001");
  saleId = new URL(till.url()).pathname.split("/").pop();
  await till.reload();
  await till.click("button:has-text('Print bill')");
  ok((await n("b_lhr", "p_nug")) === "95.000", "no double deduction");
  ok((await sql(`SELECT count(*)::int c FROM "StockMovement" WHERE type='SALE'`))[0].c === 1, "one movement");
  ok((await till.locator("text=Cancel invoice").count()) === 0, "cashier cannot cancel");
  await till.goto(`${BASE}/pos`);
  await ready(till);
  ok((await till.locator("button", { hasText: "Chicken Nuggets" }).innerText()).includes("95 pkt left"), "tile updated");
});

await step("My Branch Stock: received 100, sold 5, remaining 95; only own branch; history", async () => {
  await till.click("nav >> text=Stock");
  await till.waitForSelector("h1:has-text('My branch stock')");
  const r = await rowText(till, "Chicken Nuggets");
  ok(r.includes("100 pkt") && r.includes("5 pkt") && r.includes("95 pkt"), r);
  ok(!(await till.locator("main").innerText()).includes("FSD"), "no other branch");
  ok((await till.locator("section[aria-labelledby=recv-h]").innerText()).includes("LHR-T00001"), "receiving history");
  await till.goto(`${BASE}/stock?period=today`);
  ok((await rowText(till, "Chicken Nuggets")).includes("95 pkt"), "period report");
  await till.goto(`${BASE}/stock/history`);
  const h = await till.locator("table").innerText();
  ok(h.includes("Sold") && h.includes("-5 pkt") && h.includes("Received from admin"), h);
});

await step("cashier cannot assign or correct stock, nor open another branch's transfer", async () => {
  await till.goto(`${BASE}/admin/stock/assign`);
  ok(!till.url().includes("/admin/stock/assign") || (await till.locator("text=Assign stock to a branch").count()) === 0, till.url());
  const fsdT = (await sql(`SELECT id FROM "StockTransfer" WHERE "transferNo"='FSD-T00001'`))[0].id;
  const res = await till.goto(`${BASE}/transfers/${fsdT}`);
  ok(res.status() === 404, `status ${res.status()}`);
});

const mgr = await newPage();
await login(mgr, "sana");
await step("manager cancels the invoice: stock back to 100, exactly once", async () => {
  await mgr.goto(`${BASE}/sales/${saleId}`);
  await mgr.click("button:has-text('Cancel invoice')");
  await mgr.getByLabel(/^Reason/).fill("Customer changed mind");
  await mgr.click("form button[type=submit]:has-text('Cancel invoice')");
  await mgr.waitForSelector("text=cancelled. The items are back in stock");
  ok((await n("b_lhr", "p_nug")) === "100.000", await n("b_lhr", "p_nug"));
  await mgr.reload();
  ok((await mgr.locator("button:has-text('Cancel invoice')").count()) === 0, "no second cancel");
});

await step("manager takes a partial return: stock back, refund recorded, cannot return more than sold", async () => {
  await till.goto(`${BASE}/pos`);
  await ready(till);
  await till.click("button:has-text('Rahu Fish')");
  await till.fill("[role=dialog] input", "2");
  await till.click("[role=dialog] button[type=submit]");
  await till.click("section[aria-label='Current bill'] button:has-text('Print bill')");
  await till.click("button:has-text('Confirm & print bill')");
  await till.waitForSelector("text=Sale saved");
  ok((await n("b_lhr", "p_fish")) === "48.000", "fish sold");
  const sid = (await sql(`SELECT id FROM "Sale" WHERE "receiptNo"='LHR-000002'`))[0].id;
  await mgr.goto(`${BASE}/sales/${sid}`);
  await mgr.click("button:has-text('Return items')");
  await mgr.getByLabel("Return quantity of Rahu Fish").fill("3");
  await mgr.getByLabel(/^Reason/).fill("Not fresh");
  await mgr.click("button:has-text('Save return')");
  await mgr.waitForSelector("text=only 2 can be returned");
  await mgr.getByLabel("Return quantity of Rahu Fish").fill("0.5");
  await mgr.click("button:has-text('Save return')");
  await mgr.waitForSelector("text=Return saved. Refund Rs 400");
  ok((await n("b_lhr", "p_fish")) === "48.500", await n("b_lhr", "p_fish"));
  const s = (await sql(`SELECT status, "refundedTotal"::text r FROM "Sale" WHERE id=$1`, [sid]))[0];
  ok(s.status === "PARTIALLY_REFUNDED" && s.r === "400.00", JSON.stringify(s));
});

await step("admin: additional stock, correction with reason, low level; report shows first + additional, sold, remaining", async () => {
  await adm.goto(`${BASE}/admin/stock/assign?branch=b_lhr`);
  await adm.getByLabel("Quantity of Chicken Nuggets").fill("50");
  await adm.click("button:has-text('Assign stock')");
  await adm.waitForSelector("text=LHR-T00002");
  await adm.goto(`${BASE}/admin/stock/adjust?branch=b_lhr`);
  await adm.selectOption("select >> nth=1", { label: "Uncategorised · Rahu Fish" });
  await adm.getByLabel("Quantity").fill("500");
  await adm.selectOption("select >> nth=2", "G");
  await adm.getByLabel(/^Reason/).fill("Damaged in ice box");
  await adm.click("button:has-text('Save correction')");
  await adm.waitForSelector("text=Rahu Fish now: 48 kg");
  await adm.getByLabel("Low-stock level").fill("50");
  await adm.click("button:has-text('Save level')");
  await adm.waitForSelector("text=Low-stock level saved");
  await adm.goto(`${BASE}/admin/stock?branch=b_lhr`);
  const nug = await rowText(adm, "Chicken Nuggets");
  ok(nug.includes("150 pkt") && nug.includes("first 100 pkt + 50 pkt more") && nug.includes("0 pkt"), nug);
  const fish = await rowText(adm, "Rahu Fish");
  ok(fish.includes("50 kg") && fish.includes("2 kg") && fish.includes("48 kg") && fish.includes("Running low"), fish);
  await adm.goto(`${BASE}/admin`);
  ok((await adm.locator("section[aria-labelledby=low-h]").innerText()).includes("Rahu Fish"), "overview low stock");
  await adm.goto(`${BASE}/admin/stock/history?branch=b_lhr&type=ADJUSTMENT`);
  const h = await adm.locator("table").innerText();
  ok(h.includes("Correction") && h.includes("Damaged in ice box") && h.includes("-0.5 kg") && h.includes("Owner"), h);
  await adm.goto(`${BASE}/admin/stock/history?type=TRANSFER_IN`);
  ok((await adm.locator("tbody tr").count()) === 4, "transfer history");
});

await step("managers see their branch only and cannot assign; phone layout fits", async () => {
  await mgr.goto(`${BASE}/admin/stock`);
  const t = await mgr.locator("main").innerText();
  ok(t.includes("Lahore Main") && !t.includes("Faisalabad") && !t.includes("Assign stock"), "scoped");
  await mgr.goto(`${BASE}/admin/stock/assign`);
  ok(!(await mgr.locator("text=Assign stock to a branch").count()), "no assign");
  const m = await newPage({ width: 380, height: 820 });
  await login(m, "ali");
  await m.goto(`${BASE}/stock`);
  ok(!(await m.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), "no sideways scroll");
  if (SHOTS) await m.screenshot({ path: `${SHOTS}/stock-mobile.png`, fullPage: true });
});

await b.close();
console.log(fail ? `${fail} FAILED` : "ALL PASSED");
process.exit(fail ? 1 : 0);
