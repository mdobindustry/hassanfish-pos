// User management, hotel/restaurant account status, bulk purchase & raw stock, and offline orders.
// Covers the 12 scenarios of the "Additional POS enhancements" request on desktop, tablet and phone widths.
// TRUNCATEs the database in E2E_DATABASE_URL (test database only).
//   E2E_BASE_URL=http://localhost:3200 E2E_DATABASE_URL=postgres://…/hfs_pos_test node tests/e2e/enhancements.mjs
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
    if (SHOTS) for (const [i, p] of pages.entries()) await p.screenshot({ path: `${SHOTS}/efail-${fail}-${i}.png` }).catch(() => {});
  }
};
const ok = (c, m) => {
  if (!c) throw new Error(m);
};
const sql = async (q, p = []) => {
  const c = new pg.Client({ connectionString: DBURL });
  await c.connect();
  const r = await c.query(q, p);
  await c.end();
  return r.rows;
};
const shot = async (p, file) => SHOTS && p.screenshot({ path: `${SHOTS}/${file}`, fullPage: true });

await sql(`TRUNCATE "User","Branch","AuditLog","RateLimitBucket","Setting","Category","Product","Sale","DeliveryOrder","OrderTicket","StockMovement","BranchStock","BusinessAccount","RawItem","BulkPurchase","RawIssue","RawMovement" RESTART IDENTITY CASCADE`);
const PW = "Test-pass-123";
const pw = await hash(PW, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
await sql(`INSERT INTO "Branch"(id,code,name,city,"updatedAt") VALUES ('b_lhr','LHR','Lahore Main','Lahore',now()),('b_fsd','FSD','Faisalabad','Faisalabad',now())`);
for (const [id, u, role, br] of [["u_owner", "owner", "SUPER_ADMIN", null], ["u_ali", "ali", "CASHIER", "b_lhr"]]) {
  await sql(`INSERT INTO "User"(id,username,name,"passwordHash",role,"updatedAt") VALUES ($1,$2,initcap($2),$3,$4,now())`, [id, u, pw, role]);
  if (br) await sql(`INSERT INTO "UserBranch"("userId","branchId") VALUES ($1,$2)`, [id, br]);
}
await sql(`INSERT INTO "Product"(id,code,name,unit,price,"allowDecimal","updatedAt") VALUES ('p_rahu','RAHU','Rahu Fish (cleaned)','KG',1000,true,now()),('p_nug','NUG','Chicken Nuggets','PACKET',450,false,now())`);
await sql(`INSERT INTO "BranchStock"(id,"branchId","productId","variantKey",quantity,"updatedAt") VALUES ('s1','b_lhr','p_nug','',100,now())`);
const stock = async (branch, p) => (await sql(`SELECT quantity::text q FROM "BranchStock" WHERE "branchId"=$1 AND "productId"=$2`, [branch, p]))[0]?.q;

const b = await chromium.launch();
const newPage = async (viewport = { width: 1280, height: 900 }) => {
  const ctx = await b.newContext({ viewport });
  await ctx.addInitScript(() => {
    window.__printed = [];
    window.print = () => {
      const root = document.querySelector(".hfs-print-root");
      window.__printed.push({ text: root?.innerText ?? document.body.innerText });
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
  await p.fill("input[name=password]", PW);
  await p.click("button[type=submit]");
  await p.waitForURL((url) => !url.pathname.startsWith("/login"));
};
const confirm = async (p, testId, reason) => {
  await p.getByTestId(testId).click();
  const dlg = p.locator("[role=dialog]");
  if (reason) await dlg.getByTestId("confirm-reason").fill(reason);
  const tick = dlg.locator("input[type=checkbox]");
  if (await tick.count()) await tick.check();
  await dlg.locator("button").last().click();
  await dlg.waitFor({ state: "detached" });
};
const noOverflow = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

const admin = await newPage();
await login(admin, "owner");

// ── 1 + 3. Users ─────────────────────────────────────────
let userId = "";
await step("1. add a user with phone/email, view details, edit name/contact/role", async () => {
  await admin.goto(`${BASE}/admin/users/new`);
  await admin.fill("input[name=name]", "Bilal Rider");
  await admin.fill("input[name=username]", "bilal");
  await admin.fill("input[name=phone]", "0300 1234567");
  await admin.fill("input[name=email]", "bilal@example.com");
  await admin.selectOption("select[name=role]", "CASHIER");
  await admin.fill("input[name=password]", PW);
  await admin.check("input[name=branchIds][value=b_lhr]");
  await admin.click("button:has-text('Save user')");
  await admin.waitForURL(/\/admin\/users\/[^/?]+\?saved=1/);
  userId = new URL(admin.url()).pathname.split("/").pop();
  const details = await admin.getByTestId("user-details").innerText();
  ok(details.includes("0300 1234567") && details.includes("bilal@example.com") && details.includes("Lahore Main"), details);
  ok((await admin.getByTestId("user-status").first().innerText()).includes("Active"), "active");
  await admin.fill("input[name=name]", "Bilal Ahmed");
  await admin.fill("input[name=phone]", "0321 7654321");
  await admin.selectOption("select[name=role]", "BRANCH_MANAGER");
  await admin.click("button:has-text('Save user')");
  let u;
  for (let i = 0; i < 40; i++) {
    u = (await sql(`SELECT name, phone, role FROM "User" WHERE id=$1`, [userId]))[0];
    if (u.name === "Bilal Ahmed") break;
    await admin.waitForTimeout(250);
  }
  ok(u.name === "Bilal Ahmed" && u.phone === "0321 7654321" && u.role === "BRANCH_MANAGER", JSON.stringify(u));
  await shot(admin, "users-detail-desktop.png");
});

await step("1. deactivate (sign-in blocked) and activate again; list shows the status", async () => {
  await confirm(admin, "deactivate-user");
  await admin.waitForSelector("[data-testid=user-status]:has-text('Deactivated')");
  ok((await sql(`SELECT "isActive" a FROM "User" WHERE id=$1`, [userId]))[0].a === false, "inactive");
  const p = await newPage();
  await p.goto(`${BASE}/login`);
  await p.fill("input[name=username]", "bilal");
  await p.fill("input[name=password]", PW);
  await p.click("button[type=submit]");
  await p.waitForTimeout(800);
  ok(new URL(p.url()).pathname.startsWith("/login"), "deactivated user cannot sign in");
  await p.context().close();
  await admin.goto(`${BASE}/admin/users?status=deactivated`);
  ok((await admin.locator("body").innerText()).includes("Bilal Ahmed"), "in deactivated filter");
  await admin.goto(`${BASE}/admin/users/${userId}`);
  await confirm(admin, "activate-user");
  await admin.waitForSelector("[data-testid=user-status]:has-text('Active')");
});

await step("1. delete: a user with no history is removed for good (after confirmation)", async () => {
  await confirm(admin, "delete-user");
  await admin.waitForURL(/\/admin\/users\?deleted=1/);
  ok((await sql(`SELECT count(*)::int n FROM "User" WHERE id=$1`, [userId]))[0].n === 0, "deleted");
});

// ── 2. Accounts ───────────────────────────────────────────
let accId = "";
await step("2. add a hotel account, edit it, deactivate, archive with balance warning, restore", async () => {
  await admin.goto(`${BASE}/admin/accounts/new`);
  await admin.fill("input[name=name]", "Pearl Continental");
  await admin.fill("input[name=contactName]", "Mr. Khan");
  await admin.fill("input[name=phone]", "0300-1112223");
  await admin.fill("input[name=openingBalance]", "5000");
  await admin.click("button:has-text('Create account')");
  await admin.waitForURL(/\/admin\/accounts\/[^/?]+\?saved=created/);
  accId = new URL(admin.url()).pathname.split("/").pop();
  await admin.goto(`${BASE}/admin/accounts/${accId}/edit`);
  await admin.fill("input[name=whatsapp]", "0300-9998887");
  await admin.fill("input[name=mapsUrl]", "https://maps.app.goo.gl/PC");
  await admin.click("button:has-text('Save changes')");
  await admin.waitForURL(/saved=1/);
  ok((await sql(`SELECT whatsapp FROM "BusinessAccount" WHERE id=$1`, [accId]))[0].whatsapp === "0300-9998887", "edited");
  await confirm(admin, "deactivate-account");
  ok((await sql(`SELECT "isActive" a FROM "BusinessAccount" WHERE id=$1`, [accId]))[0].a === false, "inactive");
  await admin.getByTestId("archive-account").click();
  const dlg = admin.locator("[role=dialog]");
  ok((await dlg.innerText()).includes("5,000"), "warns about the outstanding balance");
  await dlg.locator("input[type=checkbox]").check();
  await dlg.locator("button").last().click();
  await dlg.waitFor({ state: "detached" });
  ok((await sql(`SELECT "archivedAt" FROM "BusinessAccount" WHERE id=$1`, [accId]))[0].archivedAt !== null, "archived");
  await admin.goto(`${BASE}/admin/accounts`);
  ok(!(await admin.locator("body").innerText()).includes("Pearl Continental"), "archived hidden from the current list");
  await admin.goto(`${BASE}/admin/accounts?status=archived`);
  ok((await admin.locator("body").innerText()).includes("Pearl Continental"), "shown under archived");
  await admin.goto(`${BASE}/admin/accounts/${accId}`);
  await confirm(admin, "activate-account");
  ok((await sql(`SELECT "isActive" a, "archivedAt" FROM "BusinessAccount" WHERE id=$1`, [accId]))[0].a === true, "restored");
});

await step("2. delete is refused while the account has a balance (archive offered instead)", async () => {
  await admin.getByTestId("delete-account").click();
  const dlg = admin.locator("[role=dialog]");
  ok(/balance/i.test(await dlg.innerText()), "explains why");
  await dlg.locator("button:has-text('Keep')").click();
  ok((await sql(`SELECT count(*)::int n FROM "BusinessAccount" WHERE id=$1`, [accId]))[0].n === 1, "still there");
});

// ── 4–7. Bulk purchase ────────────────────────────────────
let purchaseId = "";
await step("4. record a bulk purchase: 30 Mann × Rs 8,000 + Rs 2,000 = Rs 242,000; double click saves once", async () => {
  await admin.goto(`${BASE}/admin/purchases/new`);
  await admin.fill("input[name=itemName]", "Rahu (whole)");
  await admin.fill("input[name=supplier]", "Lahore Fish Mandi");
  await admin.fill("input[name=quantity]", "30");
  await admin.selectOption("select[name=unit]", "MANN");
  await admin.fill("input[name=rate]", "8000");
  await admin.fill("input[name=expenses]", "2000");
  ok((await admin.getByTestId("grand-total").innerText()).includes("242,000"), "live total");
  ok((await admin.getByTestId("purchase-totals").innerText()).includes("1,200 kg"), "shows kg");
  await shot(admin, "purchase-new-desktop.png");
  await admin.getByTestId("save-purchase").dblclick();
  await admin.waitForSelector("[role=status]:has-text('BP-000001 saved')");
  const rows = await sql(`SELECT id, "grandTotal"::text t, "baseQuantity"::text q FROM "BulkPurchase"`);
  ok(rows.length === 1 && rows[0].t === "242000.00" && rows[0].q === "1200.000", JSON.stringify(rows));
  purchaseId = rows[0].id;
  ok((await sql(`SELECT quantity::text q FROM "RawItem"`))[0].q === "1200.000", "raw stock 1,200 kg");
});

await step("4. same purchase again asks 'is this a second purchase?' — not saved silently", async () => {
  await admin.fill("input[name=quantity]", "30");
  await admin.fill("input[name=rate]", "8000");
  await admin.fill("input[name=expenses]", "2000");
  await admin.getByTestId("save-purchase").click();
  await admin.waitForSelector("[role=alert]:has-text('Is this a second purchase?')");
  ok((await sql(`SELECT count(*)::int n FROM "BulkPurchase"`))[0].n === 1, "not saved");
});

await step("5 + 6 + 7. issue 5 Mann to Lahore as 180 kg ready stock → 25 Mann remain; branch stock goes up", async () => {
  await admin.goto(`${BASE}/admin/purchases/issue`);
  await admin.fill("input[name=quantity]", "5");
  await admin.selectOption("select[name=unit]", "MANN");
  ok((await admin.getByTestId("issue-remaining").innerText()).includes("25 mann"), await admin.getByTestId("issue-remaining").innerText());
  await admin.selectOption("select[name=branchId]", "b_lhr");
  await admin.selectOption("select[name=product]", "p_rahu|");
  await admin.fill("input[name=outputQuantity]", "180");
  await admin.fill("input[name=notes]", "Cleaned by Akram");
  await shot(admin, "issue-desktop.png");
  await admin.getByTestId("save-issue").dblclick();
  await admin.waitForSelector("[role=status]:has-text('RI-000001 saved')");
  ok((await sql(`SELECT count(*)::int n FROM "RawIssue"`))[0].n === 1, "one issue");
  ok((await sql(`SELECT quantity::text q FROM "RawItem"`))[0].q === "1000.000", "1,000 kg = 25 Mann left");
  ok((await stock("b_lhr", "p_rahu")) === "180.000", `ready stock ${await stock("b_lhr", "p_rahu")}`);
  ok((await stock("b_fsd", "p_rahu")) === undefined, "other branch untouched");
  await admin.goto(`${BASE}/admin/purchases`);
  const row = await admin.getByTestId("raw-remaining").first().innerText();
  ok(row.includes("25 mann") && row.includes("1,000 kg"), row);
  await shot(admin, "purchases-dashboard-desktop.png");
  await admin.goto(`${BASE}/admin/stock/history`);
  ok((await admin.locator("body").innerText()).includes("Made from bulk stock"), "branch stock history shows it");
});

await step("D. correct the purchase (audit trail), return 1 Mann to the supplier, report + CSV", async () => {
  await admin.goto(`${BASE}/admin/purchases/${purchaseId}/edit`);
  await admin.fill("input[name=quantity]", "31");
  await admin.fill("input[name=reason]", "Weighed again");
  await admin.getByTestId("save-purchase").click();
  await admin.waitForURL(/\/admin\/purchases\/[^/]+\?saved=1/);
  const trail = await admin.getByTestId("audit-trail").innerText();
  ok(trail.includes("Corrected") && trail.includes("Weighed again") && /30.*31/s.test(trail), trail);
  ok((await sql(`SELECT quantity::text q FROM "RawItem"`))[0].q === "1040.000", "+40 kg");
  await admin.getByTestId("return-purchase").click();
  const dlg = admin.locator("[role=dialog]");
  await dlg.locator("input[name=returnQty]").fill("1");
  await dlg.locator("input[name=returnAmount]").fill("8000");
  await dlg.locator("input[name=returnReason]").fill("Bad quality");
  await dlg.locator("button[type=submit]").click();
  await dlg.waitFor({ state: "detached" });
  ok((await sql(`SELECT quantity::text q FROM "RawItem"`))[0].q === "1000.000", "returned 40 kg");
  await admin.goto(`${BASE}/admin/purchases/report?period=monthly`);
  ok((await admin.getByTestId("report-net").innerText()).includes("242,000"), await admin.getByTestId("report-net").innerText()); // 248,000 + 2,000 − 8,000
  await admin.click("button:has-text('Print report')");
  ok((await admin.evaluate(() => window.__printed.length)) === 1, "printed");
  const csv = await admin.evaluate(async () => (await fetch("/admin/purchases/export?period=monthly")).text());
  ok(csv.includes("BP-000001") && csv.includes("Rahu (whole)") && csv.includes("Lahore Fish Mandi"), csv.slice(0, 200));
  await admin.goto(`${BASE}/admin/purchases/history?q=mandi`);
  ok((await admin.getByTestId("purchase-row").count()) === 1, "search by supplier");
  await shot(admin, "purchase-report-desktop.png");
});

await step("3. a user with history is deactivated, not erased; their records stay", async () => {
  await admin.goto(`${BASE}/admin/users/u_ali`);
  // give ali some history: one sale
  await sql(`INSERT INTO "Sale"(id,"receiptNo","idempotencyKey","branchId","cashierId",subtotal,"grandTotal","amountPaid") VALUES ('sale1','LHR-000099','k-sale1','b_lhr','u_ali',450,450,450)`);
  await admin.reload();
  await confirm(admin, "delete-user");
  await admin.waitForSelector("text=deleted");
  const u = (await sql(`SELECT "isActive" a, "deletedAt" d FROM "User" WHERE id='u_ali'`))[0];
  ok(u && u.a === false && u.d !== null, "kept as deleted/deactivated");
  ok((await sql(`SELECT "cashierId" c FROM "Sale" WHERE id='sale1'`))[0].c === "u_ali", "sale still linked to the user");
  await confirm(admin, "restore-user");
  await confirm(admin, "activate-user");
  ok((await sql(`SELECT "isActive" a, "deletedAt" d FROM "User" WHERE id='u_ali'`))[0].a === true, "restored");
});

// ── 8–11. Online / offline orders ─────────────────────────
const pos = await newPage({ width: 820, height: 1180 }); // tablet
const ready = (p) => p.waitForSelector("[data-till-ready]", { timeout: 20000 });
/** Tablet / phone: the bill is behind the "N item(s) · View bill" bar. */
const openBill = async (p) => {
  const bar = p.locator("button", { hasText: "View bill" });
  if (await bar.isVisible().catch(() => false)) await bar.click();
};
await step("8. online sale at the till (tablet)", async () => {
  await login(pos, "ali");
  await pos.goto(`${BASE}/pos`);
  await ready(pos);
  await pos.click("button:has-text('Chicken Nuggets')");
  await openBill(pos);
  await pos.click("section[aria-label='Current bill'] button:has-text('Print bill')");
  await pos.click("button:has-text('Save & Print')");
  await pos.waitForSelector("text=Sale saved");
  ok((await stock("b_lhr", "p_nug")) === "99.000", "stock moved online");
  await pos.click("button:has-text('New bill')");
  await ready(pos);
});

await step("9. offline: a sale and a delivery order are kept on the device (Pending sync), slip prints as PENDING", async () => {
  await pos.context().setOffline(true);
  await pos.evaluate(() => window.dispatchEvent(new Event("offline")));
  await pos.waitForSelector("text=Offline — orders are kept on this device");
  // offline sale
  await pos.click("button:has-text('Chicken Nuggets')");
  await openBill(pos);
  await pos.click("section[aria-label='Current bill'] button:has-text('Print bill')");
  await pos.click("button:has-text('Save offline & Print')");
  await pos.waitForSelector("text=Sale saved on this device");
  await pos.click("button:has-text('New bill')");
  await ready(pos);
  // offline delivery
  await pos.click("button:has-text('Chicken Nuggets')");
  await pos.click("button:has-text('Chicken Nuggets')");
  await openBill(pos);
  await pos.locator("section[aria-label='Current bill'] button", { hasText: "Deliver order" }).click();
  const d = pos.locator("[role=dialog]");
  await d.getByLabel("Customer phone").fill("0300 5556667");
  await d.getByLabel(/^Delivery fare/).fill("150");
  await d.locator("[role=radio]:has-text('Cash on delivery (COD)')").click();
  await pos.waitForSelector("[data-testid=offline-delivery-note]");
  const before = await pos.evaluate(() => window.__printed.length);
  await pos.click("button:has-text('Save & Print Order')");
  await pos.waitForSelector("[data-testid=pending-sync]");
  await pos.waitForFunction((n) => window.__printed.length > n, before);
  const slip = (await pos.evaluate(() => window.__printed)).at(-1).text;
  ok(slip.includes("PENDING") && slip.includes("0300 5556667") && slip.includes("1,050"), slip);
  await shot(pos, "offline-delivery-done-tablet.png");
  await pos.click("button:has-text('New bill')");
  await ready(pos);
  ok((await pos.getByTestId("sync-chip").innerText()).includes("2 pending sync"), await pos.getByTestId("sync-chip").innerText());
  ok((await sql(`SELECT count(*)::int n FROM "DeliveryOrder"`))[0].n === 0, "nothing on the server yet");
  ok((await stock("b_lhr", "p_nug")) === "99.000", "server stock unchanged while offline");
  await shot(pos, "offline-pending-tablet.png");
});

await step("10 + 11. back online: auto-sync, order numbers issued, no duplicates even if synced twice", async () => {
  await pos.context().setOffline(false);
  await pos.evaluate(() => window.dispatchEvent(new Event("online")));
  await pos.waitForSelector("text=Synced 2 offline order(s)", { timeout: 20000 });
  await pos.waitForSelector("[data-testid=sync-chip]:has-text('All synced')");
  const del = await sql(`SELECT "orderNo", "collectAmount"::text c FROM "DeliveryOrder"`);
  ok(del.length === 1 && /^LHR-D\d{5}$/.test(del[0].orderNo) && del[0].c === "1050.00", JSON.stringify(del));
  ok((await sql(`SELECT count(*)::int n FROM "Sale" WHERE "cashierId"='u_ali'`))[0].n === 3, "online + offline sale (+ seeded)");
  ok((await stock("b_lhr", "p_nug")) === "96.000", `stock after sync ${await stock("b_lhr", "p_nug")}`);
  // A second sync of the same data (e.g. another tab) changes nothing.
  const before = await sql(`SELECT count(*)::int n FROM "DeliveryOrder"`);
  await pos.evaluate(async () => {
    const r = await fetch("/api/pos/deliveries", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ branchId: "b_lhr", offlineAt: new Date().toISOString(), idempotencyKey: "00000000-0000-4000-8000-000000000000", lines: [] }) });
    return r.status;
  });
  ok((await sql(`SELECT count(*)::int n FROM "DeliveryOrder"`))[0].n === before[0].n, "no duplicate");
});

// ── 12. Phone / tablet / desktop ──────────────────────────
await step("12. new screens fit phone, tablet and desktop without sideways scrolling", async () => {
  for (const [w, h, tag] of [[390, 844, "phone"], [820, 1180, "tablet"], [1280, 900, "desktop"]]) {
    await admin.setViewportSize({ width: w, height: h });
    for (const path of ["/admin/purchases", "/admin/purchases/new", "/admin/purchases/issue", `/admin/purchases/${purchaseId}`, "/admin/purchases/report", "/admin/users", `/admin/accounts/${accId}`]) {
      const t = Date.now();
      await admin.goto(`${BASE}${path}`);
      const ms = Date.now() - t;
      ok(await noOverflow(admin), `${tag} ${path} overflows`);
      ok(ms < 5000, `${tag} ${path} took ${ms} ms`);
    }
    await shot(admin, `purchases-report-${tag}.png`);
    await admin.goto(`${BASE}/admin/purchases`);
    await shot(admin, `purchases-dashboard-${tag}.png`);
  }
});

await b.close();
console.log(fail ? `${fail} FAILED` : "ALL PASSED");
process.exit(fail ? 1 : 0);
