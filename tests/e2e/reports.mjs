// Reports & analytics + compact billing buttons. TRUNCATEs the database in E2E_DATABASE_URL (test database only).
//   E2E_BASE_URL=http://localhost:3200 E2E_DATABASE_URL=postgres://…/hfs_pos_test node tests/e2e/reports.mjs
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
    if (SHOTS) for (const [i, p] of pages.entries()) await p.screenshot({ path: `${SHOTS}/rfail-${fail}-${i}.png`, fullPage: true }).catch(() => {});
  }
};
const ok = (c, m) => { if (!c) throw new Error(m); };
const c = new pg.Client({ connectionString: DBURL });
await c.connect();
const sql = async (q, p = []) => (await c.query(q, p)).rows;

// ── Seed: known transactions on known days (Pakistan time) ──
await sql(`TRUNCATE "User","Branch","AuditLog","RateLimitBucket","Setting","Category","Product","Sale","DeliveryOrder","StockMovement","BranchStock","StockTransfer" CASCADE`);
const pw = await hash("Test-pass-123", { memoryCost: 19456, timeCost: 2, parallelism: 1 });
await sql(`INSERT INTO "Branch"(id,code,name,city,"updatedAt") VALUES ('b_lhr','LHR','Lahore Main','Lahore',now()),('b_fsd','FSD','Faisalabad','Faisalabad',now())`);
for (const [id, u, role, b] of [["u_owner", "owner", "SUPER_ADMIN", null], ["u_ali", "ali", "CASHIER", "b_lhr"], ["u_sana", "sana", "BRANCH_MANAGER", "b_lhr"]]) {
  await sql(`INSERT INTO "User"(id,username,name,"passwordHash",role,"updatedAt") VALUES ($1,$2,initcap($2),$3,$4,now())`, [id, u, pw, role]);
  if (b) await sql(`INSERT INTO "UserBranch"("userId","branchId") VALUES ($1,$2)`, [id, b]);
}
await sql(`INSERT INTO "Category"(id,name) VALUES ('c_fish','Fresh Fish')`);
await sql(`INSERT INTO "Product"(id,code,name,unit,price,"allowDecimal","categoryId","updatedAt") VALUES ('p_fish','RAHU','Rahu Fish','KG',1000,true,'c_fish',now()),('p_nug','NUG','Chicken Nuggets','PACKET',500,false,null,now())`);

const HOUR = 3600_000;
const pktNow = new Date(Date.now() + 5 * HOUR);
const todayNoon = new Date(Date.UTC(pktNow.getUTCFullYear(), pktNow.getUTCMonth(), pktNow.getUTCDate(), 12) - 5 * HOUR); // 12:00 PKT
const today = todayNoon.getTime() > Date.now() ? new Date(Date.now() - 60_000) : todayNoon; // never in the future
const yesterday = new Date(todayNoon.getTime() - 24 * HOUR);
const longAgo = new Date(todayNoon.getTime() - 40 * 24 * HOUR);
const day = (t) => new Date(t.getTime() + 5 * HOUR).toISOString().slice(0, 10);

let n = 0;
const sale = async ({ branch = "b_lhr", at = today, status = "COMPLETED", items, payments, change = 0, refund }) => {
  const id = `s${++n}`;
  const total = items.reduce((s, [, q, p]) => s + q * p, 0);
  await sql(`INSERT INTO "Sale"(id,"receiptNo","idempotencyKey","branchId","cashierId",status,subtotal,"grandTotal","amountPaid","changeDue","createdAt") VALUES ($1,$2,$1,$3,'u_ali',$4,$5,$5,$6,$7,$8)`, [id, `R-${n}`, branch, status, total, total + change, change, at]);
  for (const [i, [pid, q, p]] of items.entries()) await sql(`INSERT INTO "SaleItem"(id,"saleId","productId",name,unit,quantity,"unitPrice","lineTotal","sortOrder") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [`${id}i${i}`, id, pid, pid === "p_fish" ? "Rahu Fish" : "Chicken Nuggets", pid === "p_fish" ? "KG" : "PACKET", q, p, q * p, i]);
  for (const [i, [m, a]] of payments.entries()) await sql(`INSERT INTO "Payment"(id,"saleId",method,amount,"createdAt") VALUES ($1,$2,$3,$4,$5)`, [`${id}p${i}`, id, m, a, at]);
  if (refund) await sql(`INSERT INTO "Refund"(id,"saleId",amount,method,reason,"createdById","createdAt") VALUES ($1,$2,$3,$4,'Not fresh','u_sana',$5)`, [`${id}r`, id, refund[1], refund[0], at]);
};
const delivery = async ({ items, cod, method, pay, status, fare, service = "BYKEA" }) => {
  const id = `d${++n}`;
  const total = items.reduce((s, [, q, p]) => s + q * p, 0);
  await sql(
    `INSERT INTO "DeliveryOrder"(id,"orderNo","idempotencyKey","branchId","createdById",status,"customerName","customerPhone",address,service,"paymentMethod","paymentStatus",subtotal,"grandTotal","deliveryFare","cashOnDelivery","collectAmount","createdAt","updatedAt")
     VALUES ($1,$2,$1,'b_lhr','u_ali',$3,'Customer','0300 1234567','Lahore',$4,$5,$6,$7,$7,$8,$9,$10,$11,now())`,
    [id, `LHR-D${n}`, status, service, method, pay, total, fare, cod, cod ? total + fare : fare, today],
  );
  for (const [i, [pid, q, p]] of items.entries()) await sql(`INSERT INTO "DeliveryOrderItem"(id,"orderId","productId",name,unit,quantity,"unitPrice","lineTotal","sortOrder") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [`${id}i${i}`, id, pid, pid === "p_fish" ? "Rahu Fish" : "Chicken Nuggets", pid === "p_fish" ? "KG" : "PACKET", q, p, q * p, i]);
};
// Today, Lahore: 2 kg fish by EasyPaisa; 3 nuggets cash (2,000 given, 500 change); a cancelled bill; a bill with a 500 JazzCash refund
await sale({ items: [["p_fish", 2, 1000]], payments: [["EASYPAISA", 2000]] });
await sale({ items: [["p_nug", 3, 500]], payments: [["CASH", 2000]], change: 500 });
await sale({ status: "VOIDED", items: [["p_nug", 1, 500]], payments: [["CASH", 500]] });
await sale({ status: "PARTIALLY_REFUNDED", items: [["p_nug", 2, 500]], payments: [["JAZZCASH", 1000]], refund: ["JAZZCASH", 500] });
// Today, Lahore deliveries: COD 2,500 + 200 (delivered, cash in); bank transfer 2,500 + 200 (with rider); cancelled JazzCash 1,000 + 150
await delivery({ items: [["p_fish", 2.5, 1000]], cod: true, method: "CASH", pay: "PAID", status: "DELIVERED", fare: 200, service: "INDRIVE" });
await delivery({ items: [["p_nug", 5, 500]], cod: false, method: "BANK_TRANSFER", pay: "PAID", status: "DISPATCHED", fare: 200 });
await delivery({ items: [["p_fish", 1, 1000]], cod: false, method: "JAZZCASH", pay: "PAID", status: "CANCELLED", fare: 150, service: "YANGO" });
// Today, Faisalabad: 1 kg fish cash. Yesterday, Lahore: 800 cash. 40 days ago, Faisalabad: 600 cash.
await sale({ branch: "b_fsd", items: [["p_fish", 1, 1000]], payments: [["CASH", 1000]] });
await sale({ at: yesterday, items: [["p_fish", 0.8, 1000]], payments: [["CASH", 800]] });
await sale({ branch: "b_fsd", at: longAgo, items: [["p_nug", 1, 600]], payments: [["CASH", 600]] });

const b = await chromium.launch();
const newPage = async (viewport = { width: 1280, height: 900 }) => {
  const ctx = await b.newContext({ viewport });
  await ctx.addInitScript(() => {
    window.__printed = [];
    window.print = () => {
      const root = document.querySelector(".hfs-print-root");
      window.__printed.push({ text: root?.innerText ?? "", title: document.title, whole: !root });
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
/** Value in the right-hand column of a summary row. */
const row = (p, label) => p.locator(`tr:has(th:text-is("${label}")) td`).last().innerText();
const go = async (p, q) => {
  await p.goto(`${BASE}/admin/reports${q}`);
  await p.waitForSelector("[data-testid=report-title]");
};

const adm = await newPage();
await login(adm, "owner");

await step("billing screen: Print bill and Deliver order are compact but clear", async () => {
  const t = await newPage();
  await login(t, "ali");
  await t.goto(`${BASE}/pos`);
  await t.waitForSelector("[data-till-ready]", { timeout: 20000 });
  for (const name of ["Print bill", "Deliver order"]) {
    const box = await t.locator(`section[aria-label='Current bill'] button:has-text('${name}')`).boundingBox();
    ok(box && box.height >= 44 && box.height <= 52, `${name} height ${box?.height}`);
  }
});

await step("daily report, all branches: orders, products, sales, paid/unpaid, payment methods, COD, cancelled, returns", async () => {
  await go(adm, "");
  ok((await adm.getByTestId("report-title").innerText()).startsWith("Daily report"), "title");
  const main = await adm.locator("main").innerText();
  for (const s of ["HASSAN FISH STORE", "All branches (combined)", "Generated"]) ok(main.toUpperCase().includes(s.toUpperCase()), `header has ${s}`);
  const expect = {
    "Total number of orders": "6", // 3 + 1 bills (cancelled excluded) + 2 deliveries (cancelled excluded)
    "Total sales amount": "Rs 10,000", // 4,500 + 1,000 + 5,000 − 500 refund
    "Total paid amount": "Rs 10,000",
    "Total unpaid amount": "Rs 0",
    "Cash payments": "Rs 5,000", // 2,000−500 change + 1,000 FSD + 2,500 COD handed in
    "Bank transfers": "Rs 2,500",
    "EasyPaisa payments": "Rs 2,000",
    "JazzCash payments": "Rs 500", // 1,000 − 500 refund
    "Cash on delivery orders": "Rs 2,500",
    "Cancelled orders": "Rs 1,500", // 500 bill + 1,000 delivery
    "Returned orders (refunds)": "Rs 500",
    "Delivery orders": "Rs 5,000",
    "In-store sales": "Rs 5,500",
    "Total products sold": "5.5 kg · 10 pkt",
    "Total revenue (sales after refunds)": "Rs 10,000",
    "Total amount received": "Rs 10,000",
    "Outstanding payments": "Rs 0",
    "Total delivery charges (fares)": "Rs 400",
    "Total COD collection amount": "Rs 2,700",
  };
  for (const [k, v] of Object.entries(expect)) {
    const got = (await row(adm, k)).trim();
    ok(got === v || (k === "Total products sold" && got === "10 pkt · 5.5 kg"), `${k}: ${got} ≠ ${v}`);
  }
  const counts = await adm.locator(`tr:has(th:text-is("Cancelled orders")) td`).first().innerText();
  ok(counts.includes("1 bill") && counts.includes("1 delivery"), counts);
});

await step("product-wise and category-wise sales; category filter", async () => {
  const prod = await adm.locator("section[aria-labelledby=prod-h]").innerText();
  ok(/Rahu Fish[\s\S]*Fresh Fish[\s\S]*5\.5 kg[\s\S]*Rs 5,500/.test(prod), "fish 2 + 2.5 + 1 FSD = 5.5 kg, Rs 5,500");
  ok(/Chicken Nuggets[\s\S]*Uncategorised[\s\S]*10 pkt[\s\S]*Rs 5,000/.test(prod), "nuggets 3 + 2 + 5 = 10 pkt");
  ok(prod.indexOf("Rahu Fish") < prod.indexOf("Chicken Nuggets"), "best seller first");
  ok(prod.includes("Category-wise"), "category table");
  await go(adm, "?category=c_fish");
  const only = await adm.locator("section[aria-labelledby=prod-h]").innerText();
  ok(only.includes("Rahu Fish") && !only.includes("Chicken Nuggets") && only.includes("Fresh Fish"), "filtered by category");
});

await step("branch-wise analytics: comparison, payment breakdown, daily sales; single branch", async () => {
  await go(adm, "");
  const br = await adm.locator("section[aria-labelledby=br-h]").innerText();
  ok(/Faisalabad\s+1\s+Rs 1,000/.test(br), "FSD row");
  ok(/Lahore Main\s+5\s+Rs 4,500\s+Rs 5,000\s+−Rs 500\s+Rs 9,000/.test(br), "LHR row");
  ok(br.includes("Branch-wise payment breakdown") && br.includes("Branch-wise daily sales"), "sub tables");
  await go(adm, "?branch=b_lhr");
  ok((await adm.locator("main").innerText()).includes("Branch: Lahore Main"), "branch in header");
  ok((await row(adm, "Total sales amount")).trim() === "Rs 9,000", "LHR only");
});

await step("periods: date-wise, weekly, monthly, custom range", async () => {
  await go(adm, `?period=date&date=${day(yesterday)}`);
  ok((await row(adm, "Total sales amount")).trim() === "Rs 800" && (await row(adm, "Total number of orders")).trim() === "1", "yesterday only");
  await go(adm, `?period=weekly&date=${day(today)}`);
  ok((await row(adm, "Total sales amount")).trim() === "Rs 10,800", "last 7 days");
  ok((await adm.getByTestId("report-title").innerText()).startsWith("Weekly report"), "weekly title");
  await go(adm, `?period=custom&from=${day(longAgo)}&to=${day(today)}`);
  ok((await row(adm, "Total sales amount")).trim() === "Rs 11,400" && (await row(adm, "Total number of orders")).trim() === "8", "custom range includes 40 days ago");
  await go(adm, `?period=monthly&month=${day(longAgo).slice(0, 7)}`);
  const m = (await row(adm, "Total sales amount")).trim();
  ok(m === "Rs 600" || (day(longAgo).slice(0, 7) === day(today).slice(0, 7)), `month of 40 days ago: ${m}`);
  // the form shows only the fields the report type needs
  await go(adm, "");
  await adm.selectOption("select[name=period]", "custom");
  ok((await adm.locator("input[name=from]").count()) === 1 && (await adm.locator("input[name=month]").count()) === 0, "custom shows from/to");
  await adm.fill("input[name=from]", day(yesterday));
  await adm.fill("input[name=to]", day(yesterday));
  await adm.click("button:has-text('Generate report')");
  await adm.waitForURL(/period=custom/);
  ok((await row(adm, "Total sales amount")).trim() === "Rs 800", "generated from the form");
});

await step("delivery & courier report: by service, COD vs advance, fares, collected by riders, history", async () => {
  await go(adm, "");
  const del = (await adm.locator("section[aria-labelledby=del-h]").innerText()).replace(/\n+/g, "\n");
  for (const s of ["Delivery orders\n2", "Rs 400", "Collected by riders\nRs 2,700", "Still with riders\nRs 200", "inDrive", "Bykea", "Bank transfer", "1 of 1 handed in"]) ok(del.toUpperCase().includes(s.toUpperCase()), `delivery report has ${JSON.stringify(s)}`);
  ok(!/Yango/.test(del.split("Delivery order history")[0]), "cancelled order not in the figures");
  ok((await adm.locator("section[aria-labelledby=del-h] tbody tr:has(a[href^='/deliveries/'])").count()) === 3, "history lists all 3 orders, including the cancelled one");
});

await step("print report, save as PDF, and summary on the receipt printer", async () => {
  await adm.click("button:has-text('Print report')");
  await adm.waitForFunction(() => window.__printed.length === 1);
  ok((await adm.evaluate(() => window.__printed[0].whole)), "whole page printed");
  await adm.click("button:has-text('Save as PDF')");
  await adm.waitForFunction(() => window.__printed.length === 2);
  ok((await adm.evaluate(() => window.__printed[1].title)).startsWith("Daily report"), "PDF file name from the report");
  await adm.waitForSelector("text=Save as PDF” (or");
  await adm.click("summary:has-text('Receipt printer')");
  await adm.locator("details button:has-text('Print summary')").first().click();
  await adm.waitForFunction(() => window.__printed.length === 3);
  const t = await adm.evaluate(() => window.__printed[2].text);
  for (const s of ["HASSAN FISH STORE", "Daily report", "All branches", "Total revenue", "Rs 10,000", "Outstanding", "Delivery fares", "EasyPaisa", "Generated"]) ok(t.includes(s), `summary has ${s}`);
  if (SHOTS) {
    await adm.emulateMedia({ media: "print" });
    await adm.screenshot({ path: `${SHOTS}/report-print.png`, fullPage: true });
    await adm.emulateMedia({ media: "screen" });
  }
  ok((await adm.locator("aside").isVisible()), "sidebar on screen");
  await adm.emulateMedia({ media: "print" });
  ok(!(await adm.locator("aside").isVisible()), "sidebar hidden on paper");
  await adm.emulateMedia({ media: "screen" });
});

await step("branch manager: own branch only (cannot pick or force another); cashier has no reports", async () => {
  const m = await newPage();
  await login(m, "sana");
  await m.goto(`${BASE}/admin/reports?branch=b_fsd`);
  await m.waitForSelector("[data-testid=report-title]");
  ok((await m.locator("select[name=branch]").count()) === 0, "no branch choice");
  const t = await m.locator("main").innerText();
  ok(t.includes("Branch: Lahore Main") && !t.includes("Faisalabad"), "only Lahore");
  ok((await row(m, "Total sales amount")).trim() === "Rs 9,000", "LHR figures");
  const cashier = await newPage();
  await login(cashier, "ali");
  await cashier.goto(`${BASE}/admin/reports`);
  ok(new URL(cashier.url()).pathname === "/denied", cashier.url());
});

await step("phone layout fits", async () => {
  const m = await newPage({ width: 390, height: 844 });
  await login(m, "owner");
  await m.goto(`${BASE}/admin/reports`);
  await m.waitForSelector("[data-testid=report-title]");
  ok(!(await m.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), "no sideways scroll");
  if (SHOTS) await m.screenshot({ path: `${SHOTS}/report-mobile.png`, fullPage: true });
});

await b.close();
await c.end();
console.log(fail ? `${fail} FAILED` : "ALL PASSED");
process.exit(fail ? 1 : 0);
