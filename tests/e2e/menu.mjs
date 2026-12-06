// Daily Menu management + category-wise quick selection on the POS (the 11 checks of the request),
// on desktop, Android phone and tablet, online and offline. TRUNCATEs the database in E2E_DATABASE_URL.
//   E2E_BASE_URL=http://localhost:3200 E2E_DATABASE_URL=postgres://…/hfs_pos_test node tests/e2e/menu.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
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
    if (SHOTS) for (const [i, p] of pages.entries()) await p.screenshot({ path: `${SHOTS}/mfail-${fail}-${i}.png` }).catch(() => {});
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
const shot = async (p, file) => SHOTS && p.screenshot({ path: `${SHOTS}/${file}`, fullPage: false });

await sql(`TRUNCATE "User","Branch","AuditLog","RateLimitBucket","Setting","Category","Product","Sale","DeliveryOrder","OrderTicket","StockMovement","BranchStock" RESTART IDENTITY CASCADE`);
await sql(`DELETE FROM "MenuSection" WHERE id NOT LIKE 'menusec_%'`);
await sql(`UPDATE "MenuSection" SET "isActive"=true`);
const PW = "Test-pass-123";
const pw = await hash(PW, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
await sql(`INSERT INTO "Branch"(id,code,name,city,"updatedAt") VALUES ('b_lhr','LHR','Lahore Main','Lahore',now())`);
for (const [id, u, role, br] of [
  ["u_owner", "owner", "SUPER_ADMIN", null],
  ["u_ali", "ali", "CASHIER", "b_lhr"],
  ["u_bilal", "bilal", "ORDER_TAKER", "b_lhr"],
]) {
  await sql(`INSERT INTO "User"(id,username,name,"passwordHash",role,"updatedAt") VALUES ($1,$2,initcap($2),$3,$4,now())`, [id, u, pw, role]);
  if (br) await sql(`INSERT INTO "UserBranch"("userId","branchId") VALUES ($1,$2)`, [id, br]);
}
await sql(`INSERT INTO "Category"(id,name,"sortOrder") VALUES ('c_fish','Fresh Fish',1),('c_meat','Meat',2),('c_frozen','Frozen',3)`);
const products = [
  ["p_rahu", "RAHU", "Rahu Fish", "c_fish", "KG", 900, true],
  ["p_surmai", "SURM", "Surmai Fish", "c_fish", "KG", 1800, true],
  ["p_pomfret", "POMF", "Pomfret Fish", "c_fish", "KG", 2400, true],
  ["p_chk", "CHKB", "Chicken Boneless", "c_meat", "KG", 1100, true],
  ["p_karahi", "CHKK", "Chicken Karahi Cut", "c_meat", "KG", 750, true],
  ["p_beef", "BEEF", "Beef Boneless", "c_meat", "KG", 1300, true],
  ["p_mutton", "MUTN", "Mutton Chops", "c_meat", "KG", 2600, true],
  ["p_nug", "NUG", "Chicken Nuggets", "c_frozen", "PACKET", 450, false],
  ["p_masala", "MSL", "Fish Masala", "c_frozen", "PACKET", 120, false],
];
for (const [id, code, name, cat, unit, price, dec] of products)
  await sql(`INSERT INTO "Product"(id,code,name,"categoryId",unit,price,"allowDecimal","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,now())`, [id, code, name, cat, unit, price, dec]);
await sql(`INSERT INTO "BranchStock"(id,"branchId","productId","variantKey",quantity,"updatedAt") VALUES ('s1','b_lhr','p_nug','',5,now()),('s2','b_lhr','p_chk','',20,now())`);
const menu = [
  ["p_rahu", "menusec_fish", 10],
  ["p_surmai", "menusec_fish", 20],
  ["p_chk", "menusec_chicken", 10],
  ["p_karahi", "menusec_chicken", 20],
  ["p_beef", "menusec_beef", 10],
  ["p_mutton", "menusec_mutton", 10],
  ["p_nug", "menusec_other", 10],
  ["p_masala", "menusec_other", 20],
];
for (const [pid, sec, ord] of menu) await sql(`INSERT INTO "MenuItem"(id,"sectionId","productId","variantKey","sortOrder","updatedAt") VALUES ($1,$2,$3,'',$4,now())`, [`m_${pid}`, sec, pid, ord]);
const stock = async (p) => (await sql(`SELECT quantity::text q FROM "BranchStock" WHERE "branchId"='b_lhr' AND "productId"=$1`, [p]))[0]?.q;

const b = await chromium.launch();
const newPage = async (opts = { viewport: { width: 1280, height: 900 } }) => {
  const ctx = await b.newContext(opts);
  await ctx.addInitScript(() => {
    window.print = () => setTimeout(() => window.dispatchEvent(new Event("afterprint")), 10);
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
const ready = (p) => p.waitForSelector("[data-till-ready]", { timeout: 20000 });
const noOverflow = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
/** What the Daily Menu shows: { section: [card names…] } in screen order. */
const menuOf = (p) =>
  p.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll("[data-menu-section]")].map((s) => [
        s.getAttribute("data-menu-section"),
        [...s.querySelectorAll("button[data-item] > span:first-child > span:first-child")].map((n) => n.textContent),
      ]),
    ),
  );
/** The till refreshes the menu every 45 s and when it comes back to the front; tests trigger the latter. */
const refresh = async (p) => {
  await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await p.waitForTimeout(800);
};
const openBill = async (p) => {
  const bar = p.locator("button", { hasText: "View bill" });
  if (await bar.isVisible().catch(() => false)) await bar.click();
};

const pos = await newPage();
await login(pos, "ali");
await pos.goto(`${BASE}/pos`);
await ready(pos);

await step("1. the POS opens on the Daily Menu (cashier, desktop)", async () => {
  ok((await pos.getByTestId("view-menu").getAttribute("aria-selected")) === "true", "menu tab selected");
  await pos.getByTestId("daily-menu").waitFor();
  ok((await pos.getByTestId("view-menu").innerText()).includes("(8)"), "8 items on the menu");
  await shot(pos, "menu-pos-desktop.png");
});

await step("2. products are grouped by the right categories, in order", async () => {
  const m = await menuOf(pos);
  ok(JSON.stringify(Object.keys(m)) === JSON.stringify(["Fish", "Chicken", "Beef", "Mutton", "Other Products"]), JSON.stringify(Object.keys(m)));
  ok(JSON.stringify(m.Fish) === JSON.stringify(["Rahu Fish", "Surmai Fish"]), JSON.stringify(m.Fish));
  ok(JSON.stringify(m.Chicken) === JSON.stringify(["Chicken Boneless", "Chicken Karahi Cut"]), JSON.stringify(m.Chicken));
  ok(JSON.stringify(m["Other Products"]) === JSON.stringify(["Chicken Nuggets", "Fish Masala"]), JSON.stringify(m["Other Products"]));
  ok(!(await pos.locator("[data-testid=daily-menu]").innerText()).includes("Pomfret"), "Pomfret is not on the menu");
});

await step("3. All Products shows the full catalogue with category tabs; search still works", async () => {
  await pos.getByTestId("view-all").click();
  const all = await pos.getByTestId("all-products").innerText();
  for (const [, , name] of products) ok(all.includes(name), name);
  ok(await pos.locator("[role=tablist][aria-label=Categories]").isVisible(), "category chips");
  await pos.getByTestId("view-menu").click();
  await pos.fill("input[placeholder='Search or scan barcode']", "pomf");
  ok((await pos.locator("[data-item=p_pomfret]").count()) === 1, "search finds a product that is not on the menu");
  await pos.fill("input[placeholder='Search or scan barcode']", "");
  await pos.getByTestId("daily-menu").waitFor();
});

const admin = await newPage();
await login(admin, "owner");
const adminItem = (name) => admin.locator(`li[data-menu-item="${name}"]`);

await step("4. admin removes Surmai from the menu (the product is kept)", async () => {
  await admin.goto(`${BASE}/admin/menu`);
  await admin.waitForSelector("text=8 showing on the POS today");
  await adminItem("Surmai Fish").getByTestId("menu-remove").click();
  const dlg = admin.locator("[role=dialog]");
  await dlg.locator("button").last().click();
  await dlg.waitFor({ state: "detached" });
  await admin.waitForSelector("text=7 showing on the POS today");
  ok((await sql(`SELECT count(*)::int n FROM "Product" WHERE id='p_surmai'`))[0].n === 1, "product kept");
  ok((await sql(`SELECT count(*)::int n FROM "AuditLog" WHERE action='menu.remove'`))[0].n === 1, "audited");
});

await step("5. it disappears from the employee's menu after sync, but is still in All Products", async () => {
  await refresh(pos);
  const m = await menuOf(pos);
  ok(JSON.stringify(m.Fish) === JSON.stringify(["Rahu Fish"]), JSON.stringify(m.Fish));
  await pos.getByTestId("view-all").click();
  ok((await pos.locator("[data-item=p_surmai]").count()) === 1, "still sellable from All Products");
  await pos.getByTestId("view-menu").click();
});

await step("6. admin adds Pomfret to Fish by searching the product list", async () => {
  await admin.getByTestId("menu-search").fill("pomfret");
  await admin.getByTestId("menu-add-section").selectOption("menusec_fish");
  await admin.getByTestId("menu-add").click();
  await admin.waitForSelector("text=Added to the menu.");
  await admin.waitForSelector("text=8 showing on the POS today");
  await admin.getByTestId("menu-search").fill("");
  await admin.locator(`button[aria-label="Move Pomfret Fish up"]`).click();
  await admin.waitForFunction(() => document.querySelector('[data-section="Fish"] li')?.getAttribute("data-menu-item") === "Pomfret Fish");
  if (SHOTS) await admin.screenshot({ path: `${SHOTS}/menu-admin-desktop.png`, fullPage: true });
});

await step("7. Pomfret appears in the Fish section on the till, first", async () => {
  await refresh(pos);
  const m = await menuOf(pos);
  ok(JSON.stringify(m.Fish) === JSON.stringify(["Pomfret Fish", "Rahu Fish"]), JSON.stringify(m.Fish));
});

await step("8. 'not available today' (and off-menu) items cannot be selected", async () => {
  await adminItem("Rahu Fish").locator("input[aria-label='Rahu Fish available today']").uncheck();
  await admin.waitForSelector("li[data-menu-item='Rahu Fish'] >> text=Not available today");
  await adminItem("Fish Masala").locator("input[aria-label='Show Fish Masala on the menu']").uncheck();
  await admin.waitForSelector("li[data-menu-item='Fish Masala'] >> text=Hidden");
  await refresh(pos);
  const m = await menuOf(pos);
  ok(JSON.stringify(m.Fish) === JSON.stringify(["Pomfret Fish"]), JSON.stringify(m.Fish));
  ok(JSON.stringify(m["Other Products"]) === JSON.stringify(["Chicken Nuggets"]), JSON.stringify(m["Other Products"]));
  await pos.getByTestId("view-all").click();
  const rahu = pos.locator("[data-item=p_rahu]");
  ok(await rahu.isDisabled(), "Rahu disabled in All Products");
  ok((await rahu.innerText()).includes("Not available today"), "badge");
  await rahu.click({ force: true });
  ok((await pos.locator("[role=dialog]").count()) === 0, "nothing opened");
  ok(await pos.locator("[data-item=p_masala]").isEnabled(), "hidden-from-menu item is still sellable");
  // Server check too (a bill made before the change, or another device).
  const r = await pos.evaluate(async () => (await fetch("/api/pos/catalog")).json());
  ok(r.menu.soldOut.includes("p_rahu"), "catalog says sold out");
  await pos.getByTestId("view-menu").click();
});

await step("9. one tap adds, + / − change quantity, totals and stock are right; stock limit is enforced", async () => {
  await sql(`INSERT INTO "Setting"(key,value,"updatedAt") VALUES ('pos','{"blockSaleBeyondStock":true}',now())`);
  await refresh(pos);
  await pos.click("[data-item=p_nug]");
  await pos.click("button[aria-label='One more Chicken Nuggets']");
  await pos.click("button[aria-label='One more Chicken Nuggets']");
  await pos.click("[data-item=p_chk]");
  await pos.fill("[role=dialog] input", "1.5");
  await pos.click("[role=dialog] button[type=submit]");
  const bill = pos.locator("section[aria-label='Current bill']");
  const t = await bill.innerText();
  ok(t.includes("3 pkt × Rs 450") && t.includes("Rs 1,350"), "nuggets line");
  ok(t.includes("1.5 kg × Rs 1,100") && t.includes("Rs 1,650"), "chicken line");
  ok(t.includes("Rs 3,000"), "total 3,000");
  // Only 5 packets in stock: the 6th is refused.
  await pos.click("button[aria-label='One more Chicken Nuggets']");
  await pos.click("button[aria-label='One more Chicken Nuggets']");
  await pos.click("button[aria-label='One more Chicken Nuggets']");
  await pos.waitForSelector("text=Only 5 pkt of Chicken Nuggets left in stock.");
  ok((await bill.innerText()).includes("5 pkt × Rs 450"), "stays at 5");
  await pos.click("button[aria-label='One less Chicken Nuggets']");
  await pos.click("button[aria-label='One less Chicken Nuggets']");
  await bill.locator("button", { hasText: "Print bill" }).click();
  await pos.click("button:has-text('Save & Print')");
  await pos.waitForSelector("text=Sale saved");
  const s = (await sql(`SELECT "grandTotal"::text g FROM "Sale"`))[0];
  ok(s?.g === "3000.00", `sale total ${s?.g}`);
  ok((await stock("p_nug")) === "2.000" && (await stock("p_chk")) === "18.500", `stock ${await stock("p_nug")} ${await stock("p_chk")}`);
  await pos.click("button:has-text('New bill')");
  await ready(pos);
  await pos.getByTestId("daily-menu").waitFor();
  await pos.waitForSelector("[data-item=p_nug] >> text=2 pkt left", {
    timeout: 10000,
  });
});

await step("10a. Android phone (Pixel 7): menu first, sections stacked, no sideways scroll, add + bill", async () => {
  const phone = await newPage({ ...devices["Pixel 7"] });
  await login(phone, "bilal");
  await phone.goto(`${BASE}/pos`);
  await ready(phone);
  await phone.getByTestId("daily-menu").waitFor();
  ok(await noOverflow(phone), "no overflow");
  const m = await menuOf(phone);
  ok(Object.keys(m).length === 5, JSON.stringify(Object.keys(m)));
  await shot(phone, "menu-pos-phone.png");
  await phone.locator("[data-item=p_beef]").tap();
  await phone.fill("[role=dialog] input", "2");
  await phone.click("[role=dialog] button[type=submit]");
  ok((await phone.locator("button", { hasText: "View" }).innerText()).includes("2,600"), "bar shows Rs 2,600");
  await openBill(phone);
  ok((await phone.locator("section[aria-label='Current bill']").innerText()).includes("2 kg × Rs 1,300"), "line");
  await phone.context().close();
});

await step("10b. tablet (portrait + landscape): menu first, compact sections, no sideways scroll", async () => {
  const tab = await newPage({
    viewport: { width: 820, height: 1180 },
    hasTouch: true,
  });
  await login(tab, "ali");
  await tab.goto(`${BASE}/pos`);
  await ready(tab);
  await tab.getByTestId("daily-menu").waitFor();
  ok(await noOverflow(tab), "portrait overflow");
  await shot(tab, "menu-pos-tablet.png");
  await tab.setViewportSize({ width: 1180, height: 820 });
  ok(await noOverflow(tab), "landscape overflow");
  ok(await tab.locator("section[aria-label='Current bill']").isVisible(), "bill beside the menu in landscape");
  await shot(tab, "menu-pos-tablet-landscape.png");
  await tab.context().close();
});

await step("10c. admin Menu management on a phone: usable, no sideways scroll", async () => {
  const phone = await newPage({ ...devices["Pixel 7"] });
  await login(phone, "owner");
  await phone.goto(`${BASE}/admin/menu`);
  await phone.waitForSelector("text=Add a product to the menu");
  ok(await noOverflow(phone), "overflow");
  await shot(phone, "menu-admin-phone.png");
  await phone.context().close();
});

await step("11. offline: the till keeps the last menu; changes arrive automatically when back online", async () => {
  await pos.goto(`${BASE}/pos`);
  await ready(pos);
  await refresh(pos); // make sure the device copy is the latest menu
  await pos.context().setOffline(true);
  await pos.reload();
  await ready(pos);
  await pos.waitForSelector("text=Offline — orders are kept on this device");
  let m = await menuOf(pos);
  ok(JSON.stringify(m.Chicken) === JSON.stringify(["Chicken Boneless", "Chicken Karahi Cut"]), `cached menu ${JSON.stringify(m)}`);
  // Admin changes the menu while this till is offline.
  await adminItem("Chicken Karahi Cut").getByTestId("menu-remove").click();
  await admin.locator("[role=dialog] button").last().click();
  await admin.locator("[role=dialog]").waitFor({ state: "detached" });
  // Offline sale from the cached menu.
  await pos.click("[data-item=p_karahi]");
  await pos.fill("[role=dialog] input", "1");
  await pos.click("[role=dialog] button[type=submit]");
  await pos
    .locator("section[aria-label='Current bill'] button", {
      hasText: "Print bill",
    })
    .click();
  await pos.click("button:has-text('Save offline & Print')");
  await pos.waitForSelector("text=Sale saved on this device");
  await pos.click("button:has-text('New bill')");
  await ready(pos);
  await pos.context().setOffline(false);
  await pos.evaluate(() => window.dispatchEvent(new Event("online")));
  await pos.waitForSelector("text=Synced 1 offline order(s)", {
    timeout: 20000,
  });
  await pos.waitForFunction(() => !document.querySelector("[data-item=p_karahi]"), null, { timeout: 10000 });
  m = await menuOf(pos);
  ok(JSON.stringify(m.Chicken) === JSON.stringify(["Chicken Boneless"]), JSON.stringify(m.Chicken));
  ok((await sql(`SELECT count(*)::int n FROM "Sale" WHERE offline`))[0].n === 1, "offline sale synced once");
});

await b.close();
console.log(fail ? `${fail} step(s) failed` : "All steps passed");
process.exit(fail ? 1 : 0);
