// Responsive check of every screen at phone (portrait + landscape), tablet and desktop sizes.
// Seeds realistic data, opens each page, fails on sideways scrolling or content wider than the screen,
// and (with E2E_SHOTS) saves a screenshot of each page at each size. TRUNCATEs the test database.
//   E2E_BASE_URL=http://localhost:3200 E2E_DATABASE_URL=postgres://…/hfs_pos_test [E2E_SHOTS=dir] [E2E_ONLY=phone] node tests/e2e/screens.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");
const { hash } = require("@node-rs/argon2");

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3200";
const DBURL = process.env.E2E_DATABASE_URL;
if (!DBURL || !/test/.test(DBURL)) throw new Error("E2E_DATABASE_URL must point at a test database");
const SHOTS = process.env.E2E_SHOTS;
const ONLY = process.env.E2E_ONLY;
const PREFIX = process.env.E2E_PREFIX ?? "";
let fail = 0;
const ok = (c, m) => { if (!c) throw new Error(m); };
const sql = async (q, p = []) => { const c = new pg.Client({ connectionString: DBURL }); await c.connect(); const r = await c.query(q, p); await c.end(); return r.rows; };

// ── seed ─────────────────────────────────────────────────────
await sql(`TRUNCATE "User","Branch","AuditLog","RateLimitBucket","Setting","Category","Product","Sale","DeliveryOrder","StockTransfer","StockMovement","BranchStock","OrderTicket","BusinessAccount","AccountOrder","AccountPayment","RawItem","BulkPurchase","RawIssue","RawMovement" CASCADE`);
const pw = await hash("Test-pass-123", { memoryCost: 19456, timeCost: 2, parallelism: 1 });
await sql(`INSERT INTO "Branch"(id,code,name,city,address,phone,"updatedAt") VALUES ('b_lhr','LHR','Lahore Main','Lahore','Ghazi Road, Shaukat Town','+92 306 0652267',now()),('b_fsd','FSD','Faisalabad Susan Road','Faisalabad','Susan Road, Madina Town','+92 41 1234567',now())`);
for (const [id, u, name, role, b] of [["u_owner", "owner", "Hassan Raza", "SUPER_ADMIN", null], ["u_ali", "ali", "Ali Ahmed", "CASHIER", "b_lhr"], ["u_sana", "sana", "Sana Khan", "BRANCH_MANAGER", "b_lhr"], ["u_bilal", "bilal", "Bilal Hussain", "CASHIER", "b_fsd"], ["u_waqas", "waqas", "Waqas Ahmed", "ORDER_TAKER", "b_lhr"]]) {
  await sql(`INSERT INTO "User"(id,username,name,"passwordHash",role,"updatedAt") VALUES ($1,$2,$3,$4,$5,now())`, [id, u, name, pw, role]);
  if (b) await sql(`INSERT INTO "UserBranch"("userId","branchId") VALUES ($1,$2)`, [id, b]);
}
await sql(`INSERT INTO "Category"(id,name) VALUES ('c_fish','Fresh Fish'),('c_frozen','Frozen Food'),('c_prawn','Prawns & Seafood')`);
const products = [
  ["p_rahu", "RAHU", "Rahu Fish", "KG", 1000, true, "c_fish"],
  ["p_pomfret", "POM", "Pomfret (White) Large", "KG", 2600, true, "c_fish"],
  ["p_surmai", "SUR", "Surmai Fish Steaks", "KG", 2200, true, "c_fish"],
  ["p_trout", "TRT", "Trout Fish", "KG", 1800, true, "c_fish"],
  ["p_nug", "NUG", "Chicken Nuggets 1 kg Family Pack", "PACKET", 1450, false, "c_frozen"],
  ["p_finger", "FNG", "Fish Fingers", "PACKET", 950, false, "c_frozen"],
  ["p_prawn", "PRN", "Prawns Jumbo (Cleaned)", "KG", 3800, true, "c_prawn"],
  ["p_crab", "CRB", "Crab", "PIECE", 650, false, "c_prawn"],
];
for (const [id, code, name, unit, price, dec, cat] of products) await sql(`INSERT INTO "Product"(id,code,name,unit,price,"allowDecimal","categoryId","isFavorite","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now())`, [id, code, name, unit, price, dec, cat, code === "RAHU" || code === "NUG"]);
for (const [id] of products) for (const b of ["b_lhr", "b_fsd"]) await sql(`INSERT INTO "BranchStock"(id,"branchId","productId","variantKey",quantity,"reorderLevel","updatedAt") VALUES ($1,$2,$3,'',$4,5,now())`, [`s_${b}_${id}`, b, id, id === "p_crab" ? 3 : 60]);

const b = await chromium.launch();
const SIZES = {
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 },
  landscape: { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 },
  tablet: { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 },
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
};
const stub = (ctx) => ctx.addInitScript(() => { window.print = () => setTimeout(() => window.dispatchEvent(new Event("afterprint")), 10); });
const login = async (p, u) => {
  await p.goto(`${BASE}/login`);
  await p.fill("input[name=username]", u);
  await p.fill("input[name=password]", "Test-pass-123");
  await p.click("button[type=submit]");
  await p.waitForURL((url) => !url.pathname.startsWith("/login"));
};

// ── some real activity through the UI ───────────────────────
{
  const ctx = await b.newContext(SIZES.desktop);
  await stub(ctx);
  const t = await ctx.newPage();
  await login(t, "ali");
  for (const n of [3, 2]) {
    await t.goto(`${BASE}/pos`);
    await t.waitForSelector("[data-till-ready]", { timeout: 20000 });
    for (let i = 0; i < n; i++) await t.click("button:has-text('Chicken Nuggets')");
    await t.click("button:has-text('Rahu Fish')");
    await t.fill("[role=dialog] input", "1.5");
    await t.click("[role=dialog] button[type=submit]");
    await t.click("section[aria-label='Current bill'] button:has-text('Print bill')");
    await t.click("button:has-text('Save & Print')");
    await t.waitForSelector("text=Sale saved");
  }
  await t.goto(`${BASE}/pos`);
  await t.waitForSelector("[data-till-ready]");
  await t.click("button:has-text('Fish Fingers')");
  await t.click("section[aria-label='Current bill'] button:has-text('Deliver order')");
  const dlg = t.locator("[role=dialog]");
  await dlg.getByLabel("Customer name").fill("Ayesha Khan");
  await dlg.getByLabel("Customer phone").fill("0300 1234567");
  await dlg.getByLabel("Address").fill("House 12, Street 4, Model Town Extension, Lahore");
  await dlg.locator("[role=radio]:has-text('Bykea')").click();
  await dlg.locator("summary:has-text('Rider')").click();
  await dlg.getByLabel(/^Rider name/).fill("Imran");
  await dlg.getByLabel("Rider phone").fill("0333 1112223");
  await dlg.locator("[role=radio]:has-text('Cash on delivery (COD)')").click();
  await dlg.getByLabel(/^Delivery fare/).fill("200");
  await t.click("button:has-text('Save & Print Order')");
  await t.waitForSelector("text=Order saved · slip sent to print");
  await ctx.close();
}
const saleId = (await sql(`SELECT id FROM "Sale" ORDER BY "createdAt" LIMIT 1`))[0].id;
const orderId = (await sql(`SELECT id FROM "DeliveryOrder" LIMIT 1`))[0].id;
const transferId = (await sql(`SELECT id FROM "StockTransfer" LIMIT 1`))[0]?.id;

// A hotel account with a delivered order, a payment and an open order-taker ticket.
await sql(`INSERT INTO "BusinessAccount"(id,name,kind,"contactName",phone,whatsapp,address,location,"mapsUrl","openedOn","openingBalance","branchId","createdById","updatedAt") VALUES ('a_pc','Pearl Continental Kitchen','HOTEL','Chef Imran','0300-1112223','0300-1112223','Shahrah-e-Quaid-e-Azam','Mall Road, Lahore','https://maps.app.goo.gl/x','2026-11-01',5000,'b_lhr','u_owner',now())`);
await sql(`INSERT INTO "AccountOrder"(id,"idempotencyKey","accountId","branchId","orderDate",status,subtotal,"extraCharges","extraNote",total,"createdById","fulfilledAt","fulfilledById","updatedAt") VALUES ('ao1','k-ao1','a_pc','b_lhr','2026-12-01','FULFILLED',10575,300,'Delivery',10875,'u_owner',now(),'u_owner',now())`);
await sql(`INSERT INTO "AccountOrderItem"(id,"orderId","productId","productName","categoryName",unit,quantity,"unitPrice","lineTotal","sortOrder") VALUES ('ai1','ao1','p_rahu','Rahu Fish','Fresh Fish','KG',12.5,750,9375,0),('ai2','ao1','p_nug','Chicken Nuggets',NULL,'PACKET',3,400,1200,1)`);
await sql(`INSERT INTO "AccountPayment"(id,"idempotencyKey","accountId",amount,method,"paidOn",reference,"receivedById") VALUES ('ap1','k-ap1','a_pc',6000,'BANK_TRANSFER','2026-12-03','IBFT-1','u_owner')`);
await sql(`INSERT INTO "OrderTicket"(id,"idempotencyKey","branchId","createdById",kind,status,"customerName",lines,"itemCount","estimatedTotal","updatedAt") VALUES ('t1','k-t1','b_lhr','u_waqas','IN_STORE','OPEN','Table 4','[{"productId":"p_nug","variantId":null,"quantity":"2","openPrice":null,"name":"Chicken Nuggets","unitLabel":"pkt","price":"450"}]',1,900,now())`);

// Bulk purchase (30 Mann Rahu), one issue to Lahore, and a Daily Menu.
await sql(`INSERT INTO "RawItem"(id,name,unit,quantity,"updatedAt") VALUES ('r_rahu','Rahu (whole)','MANN',1000,now())`);
await sql(`INSERT INTO "BulkPurchase"(id,"idempotencyKey","itemId","purchasedAt",supplier,quantity,unit,"baseQuantity",rate,subtotal,expenses,"grandTotal",notes,"createdById","updatedAt") VALUES ('bp1','k-bp1','r_rahu','2026-12-05 03:30','Lahore Fish Mandi (Ravi Road)',30,'MANN',1200,8000,240000,2000,242000,'Truck LES-4471, ice included','u_owner',now())`);
await sql(`INSERT INTO "RawIssue"(id,"idempotencyKey","itemId","issuedAt",quantity,unit,"baseQuantity",destination,"branchId","productId","outputQuantity",notes,"createdById") VALUES ('ri1','k-ri1','r_rahu','2026-12-05 05:00',5,'MANN',200,'BRANCH','b_lhr','p_rahu',180,'Cleaned by Akram','u_owner')`);
await sql(`INSERT INTO "RawMovement"(id,"itemId",type,quantity,"balanceAfter","purchaseId","issueId","createdById") VALUES ('rm1','r_rahu','PURCHASE',1200,1200,'bp1',NULL,'u_owner'),('rm2','r_rahu','ISSUE',-200,1000,NULL,'ri1','u_owner')`);
await sql(`DELETE FROM "MenuSection" WHERE id NOT LIKE 'menusec_%'`);
for (const [pid, sec, ord] of [["p_rahu", "menusec_fish", 10], ["p_pomfret", "menusec_fish", 20], ["p_surmai", "menusec_fish", 30], ["p_trout", "menusec_fish", 40], ["p_prawn", "menusec_other", 10], ["p_nug", "menusec_other", 20], ["p_finger", "menusec_other", 30], ["p_crab", "menusec_other", 40]])
  await sql(`INSERT INTO "MenuItem"(id,"sectionId","productId","variantKey","sortOrder","updatedAt") VALUES ($1,$2,$3,'',$4,now())`, [`m_${pid}`, sec, pid, ord]);

const ADMIN = ["/admin", "/admin/sales", `/sales/${saleId}`, `/admin/sales/${saleId}/edit`, "/admin/deliveries", `/deliveries/${orderId}`, `/admin/deliveries/${orderId}/edit`, "/admin/products", "/admin/products/new", "/admin/products/p_rahu", "/admin/categories", "/admin/prices", "/admin/reports", "/admin/stock", "/admin/stock/assign", "/admin/stock/adjust", "/admin/stock/history", "/admin/branches", "/admin/branches/b_lhr", "/admin/users", "/admin/users/new", "/admin/settings", "/admin/audit", "/admin/data", "/admin/accounts", "/admin/accounts/new", "/admin/accounts/a_pc", "/admin/accounts/a_pc?tab=orders", "/admin/accounts/a_pc?tab=payments", "/admin/accounts/a_pc?tab=products", "/admin/accounts/a_pc/edit", "/admin/accounts/a_pc/orders/new", "/admin/accounts/a_pc/orders/ao1", "/admin/accounts/a_pc/orders/ao1/edit", "/admin/accounts/a_pc/payments/new", "/admin/accounts/a_pc/statement", "/admin/accounts/a_pc/statement?view=outstanding", "/admin/accounts/reports", "/admin/accounts/reports?view=products", "/download", "/account/password", "/admin/menu", "/admin/branches/new", "/admin/products/import", "/admin/users/u_ali", "/admin/purchases", "/admin/purchases/new", "/admin/purchases/bp1", "/admin/purchases/bp1/edit", "/admin/purchases/history", "/admin/purchases/issue", "/admin/purchases/issues", "/admin/purchases/issues/ri1", "/admin/purchases/items/r_rahu", "/admin/purchases/report", "/denied"];
const TILL = ["/pos", "/pos#all", "/pos#bill", "/pos#deliver", "/deliveries", "/deliveries/new", "/deliveries/location", "/sales", "/stock", "/stock/history", "/pos/printer", "/orders", ...(transferId ? [`/transfers/${transferId}`] : [])];

/** Elements whose right edge sticks out past the viewport (ignoring things inside scroll containers). */
const overflowCheck = (p, W) =>
  p.evaluate((W) => {
    const out = [];
    const scrollable = (el) => { for (let e = el.parentElement; e; e = e.parentElement) { const s = getComputedStyle(e); if (/(auto|scroll|hidden)/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1) return true; } return false; };
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      if (!r.width || getComputedStyle(el).position === "fixed" || (el.checkVisibility && !el.checkVisibility())) continue; // closed <details> content is laid out but not shown
      if ((r.right > W + 1 || r.left < -1) && !scrollable(el) && !el.closest(".sr-only")) out.push(`${r.left < -1 ? "←" : "→"} ${el.tagName.toLowerCase()}.${String(el.className).split(" ").slice(0, 3).join(".")}`);
      if (out.length > 4) break;
    }
    return { doc: document.documentElement.scrollWidth > W + 1 || innerWidth > W + 1, out };
  }, W);

for (const [size, opts] of Object.entries(SIZES)) {
  if (ONLY && !ONLY.split(",").includes(size)) continue;
  for (const [who, list] of [["owner", ADMIN], ["ali", TILL], ["waqas", ["/pos", "/pos#bill", "/orders"]], ["anon", ["/login", "/download"]]]) {
    const ctx = await b.newContext(opts);
    await stub(ctx);
    const p = await ctx.newPage();
    if (who !== "anon") await login(p, who);
    for (const path of list) {
      const name = `${PREFIX}${size}-${who}-${path.replace(/[/#]+/g, "_").replace(/^_/, "") || "home"}`.replace(/_[a-z0-9]{20,}/g, "_id");
      try {
        await p.goto(`${BASE}${path.split("#")[0]}`, { waitUntil: "networkidle" });
        if (path.startsWith("/pos")) {
          if (path.endsWith("#bill") || path.endsWith("#deliver")) {
            await p.waitForSelector("[data-till-ready]", { timeout: 20000 });
            await p.click("button:has-text('Chicken Nuggets')");
            await p.click("button:has-text('Trout Fish')");
            await p.fill("[role=dialog] input", "2");
            await p.click("[role=dialog] button[type=submit]");
            const open = p.locator("button", { hasText: /item\(s\)/ });
            if (await open.isVisible().catch(() => false)) await open.click();
            if (path.endsWith("#deliver")) await p.locator("section[aria-label='Current bill'] button:has-text('Deliver order')").click();
            await p.waitForTimeout(300);
          }
        }
        if (path.endsWith("#all")) await p.getByTestId("view-all").click();
        let r = await overflowCheck(p, opts.viewport.width);
        // Pop-ups and fold-out panels (e.g. "Receipt printer…") must stay fully on screen when opened.
        const panels = await p.evaluate(() => { const d = [...document.querySelectorAll("main details, section details, details")]; d.forEach((x) => (x.open = true)); return d.length; });
        if (panels && !r.out.length && !r.doc) {
          await p.waitForTimeout(400);
          r = await overflowCheck(p, opts.viewport.width);
          if (r.out.length || r.doc) r.out.unshift("(with panels open)");
        }
        if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
        ok(!r.doc && r.out.length === 0, `overflow: ${r.out.join(", ") || "page scrolls sideways"}`);
        console.log(`PASS  ${size} ${who} ${path}`);
      } catch (e) {
        fail++;
        console.log(`FAIL  ${size} ${who} ${path}  ${String(e.message).split("\n")[0]}`);
        if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }).catch(() => {});
      }
    }
    // Phone/tablet: the menu opens, lists every section, is fully on screen, and closes again.
    if (who !== "anon" && size !== "desktop") {
      try {
        await p.goto(`${BASE}${who === "owner" ? "/admin" : "/pos"}`, { waitUntil: "networkidle" });
        await p.click("header button[aria-label='Open menu']");
        const menu = p.locator("[role=dialog][aria-label=Menu]");
        await menu.waitFor();
        await p.waitForTimeout(400); // slide-in animation
        const links = await menu.locator("nav a").count();
        ok(links >= (who === "owner" ? 19 : who === "waqas" ? 3 : 6), `menu shows only ${links} links`); // order takers get a short menu by design
        const box = await menu.boundingBox();
        ok(box && box.x >= 0 && box.x + box.width <= opts.viewport.width + 1, "menu is off screen");
        await menu.getByRole("button", { name: "Sign out" }).waitFor();
        if (SHOTS) await p.screenshot({ path: `${SHOTS}/${PREFIX}${size}-${who}-menu.png` });
        await p.keyboard.press("Escape");
        await menu.waitFor({ state: "detached" });
        if (opts.viewport.height > 500) ok(await p.locator("nav[aria-label='Quick navigation']").isVisible(), "bottom tabs missing");
        console.log(`PASS  ${size} ${who} menu (${links} links) + bottom tabs`);
      } catch (e) {
        fail++;
        console.log(`FAIL  ${size} ${who} menu  ${String(e.message).split("\n")[0]}`);
      }
    }
    await ctx.close();
  }
}

await b.close();
console.log(fail ? `${fail} FAILED` : "ALL PASSED");
process.exit(fail ? 1 : 0);
