// Roles + hotel/restaurant accounts, end to end in a real browser:
// admin creates a cashier and an order taker with permissions → each sees only their own screen →
// order taker sends an order and prints the slip → cashier bills it → hotel account → order → ledger →
// payment → statement for a date range → print, with stock checked per branch.
// TRUNCATEs the database in E2E_DATABASE_URL (test database only).
//   E2E_BASE_URL=http://localhost:3200 E2E_DATABASE_URL=postgres://…/hfs_pos_test node tests/e2e/roles-accounts.mjs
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

await sql(`TRUNCATE "User","Branch","AuditLog","RateLimitBucket","Setting","Category","Product","Sale","DeliveryOrder","StockTransfer","StockMovement","BranchStock","OrderTicket","BusinessAccount","AccountOrder","AccountPayment" RESTART IDENTITY CASCADE`);
const PW = "Test-pass-123";
const pw = await hash(PW, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
await sql(`INSERT INTO "Branch"(id,code,name,city,"updatedAt") VALUES ('b_lhr','LHR','Lahore Main','Lahore',now()),('b_fsd','FSD','Faisalabad','Faisalabad',now())`);
await sql(`INSERT INTO "User"(id,username,name,"passwordHash",role,"updatedAt") VALUES ('u_owner','owner','Owner',$1,'SUPER_ADMIN',now())`, [pw]);
await sql(`INSERT INTO "Category"(id,name) VALUES ('c_fish','Fresh Fish')`);
await sql(`INSERT INTO "Product"(id,code,name,unit,price,"allowDecimal","categoryId","updatedAt") VALUES ('p_nug','NUG','Chicken Nuggets','PACKET',450,false,NULL,now()),('p_fish','RAHU','Rahu Fish','KG',800,true,'c_fish',now())`);
await sql(`INSERT INTO "BranchStock"(id,"branchId","productId","variantKey",quantity,"updatedAt") VALUES ('s1','b_lhr','p_nug','',100,now()),('s2','b_lhr','p_fish','',50,now()),('s3','b_fsd','p_fish','',40,now())`);

const b = await chromium.launch();
const newPage = async (viewport = { width: 1280, height: 900 }) => {
  const ctx = await b.newContext({ viewport });
  await ctx.addInitScript(() => {
    window.__printed = [];
    window.print = () => {
      window.__printed.push(document.querySelector(".hfs-print-root")?.innerText ?? document.body.innerText);
      setTimeout(() => window.dispatchEvent(new Event("afterprint")), 10);
    };
  });
  const p = await ctx.newPage();
  p.on("dialog", (d) => d.accept());
  pages.push(p);
  return p;
};
const login = async (p, u) => {
  await p.goto(`${BASE}/login`);
  await p.fill("input[name=username]", u);
  await p.fill("input[name=password]", PW);
  await p.click("button[type=submit]");
  await p.waitForURL((url) => !url.pathname.startsWith("/login"));
  if (new URL(p.url()).pathname === "/account/password") {
    await p.fill("input[name=current]", PW);
    await p.fill("input[name=next]", "New-pass-456");
    await p.fill("input[name=confirm]", "New-pass-456");
    await p.click("button[type=submit]");
    await p.waitForURL((url) => url.pathname !== "/account/password");
  }
};
const n = async (branch, product) => (await sql(`SELECT quantity::text q FROM "BranchStock" WHERE "branchId"=$1 AND "productId"=$2`, [branch, product]))[0]?.q;
const ready = (p) => p.waitForSelector("[data-till-ready]", { timeout: 20000 });

const admin = await newPage();
await login(admin, "owner");

await step("admin creates a cashier and an order taker; permission boxes follow the role; one extra permission granted", async () => {
  for (const [name, username, role] of [["Ali Cashier", "ali", "CASHIER"], ["Waqas Waiter", "waqas", "ORDER_TAKER"]]) {
    await admin.goto(`${BASE}/admin/users/new`);
    await admin.fill("input[name=name]", name);
    await admin.fill("input[name=username]", username);
    await admin.selectOption("select[name=role]", role);
    await admin.fill("input[name=password]", PW);
    await admin.check("input[name=branchIds][value=b_lhr]");
    const hint = await admin.getByTestId("role-hint").innerText();
    ok(role === "ORDER_TAKER" ? /order/i.test(hint) : /Till/i.test(hint), `role hint for ${role}: ${hint}`);
    const sell = admin.locator("input[name=perms][value='pos.sell']");
    ok(await sell.isChecked(), `pos.sell on by default for ${role} (one-screen workflow)`);
    if (role === "CASHIER") await admin.check("input[name=perms][value='accounts.view']"); // custom grant
    else await sell.uncheck(); // this order taker only sends orders to the cashier (ticket mode)
    await admin.click("button:has-text('Save user')");
    await admin.waitForURL(/\/admin\/users\/[^/]+\?saved=1/);
  }
  const rows = await sql(`SELECT username, role, "grantedPermissions" g, "revokedPermissions" r, "mustChangePassword" m FROM "User" WHERE username IN ('ali','waqas') ORDER BY username`);
  ok(rows[0].role === "CASHIER" && rows[0].g.includes("accounts.view"), "cashier saved with grant");
  ok(rows[1].role === "ORDER_TAKER" && rows[1].g.length === 0 && rows[1].r.includes("pos.sell"), "ticket-only order taker saved with billing revoked");
  await admin.goto(`${BASE}/admin/users`);
  await admin.waitForSelector("text=Custom permissions");
  await admin.waitForSelector("text=Order Taker");
});

const waiter = await newPage({ width: 820, height: 1180 }); // tablet
let ticketNo = "";
await step("order taker: lands on the simple order screen, no admin, no billing; admin URLs are denied", async () => {
  await login(waiter, "waqas");
  await waiter.waitForURL(/\/pos/);
  await ready(waiter);
  ok((await waiter.locator("text=Order taking").count()) + (await waiter.locator("text=Send order").count()) > 0, "order mode visible");
  ok((await waiter.locator("button:has-text('Print bill')").count()) === 0, "no billing button");
  await waiter.goto(`${BASE}/admin`);
  ok(/\/denied/.test(waiter.url()), `admin denied, got ${waiter.url()}`);
  await waiter.goto(`${BASE}/admin/accounts`);
  ok(/\/denied/.test(waiter.url()), "accounts denied");
  const res = await waiter.request.get(`${BASE}/sales`);
  ok(res.url().includes("/denied") || res.status() !== 200 || (await res.text()).includes("Your bills only."), "only own bills visible");
});

await step("order taker: big buttons, +/- quantity, send to cashier, order slip prints; no stock moves", async () => {
  await waiter.goto(`${BASE}/pos`);
  await ready(waiter);
  await waiter.click("button:has-text('Chicken Nuggets')");
  await waiter.click("button:has-text('View order')"); // tablet: the order opens as a sheet
  await waiter.click("button[aria-label='One more Chicken Nuggets']");
  await waiter.click("button[aria-label='One more Chicken Nuggets']");
  await waiter.click("button:has-text('Send order')");
  await waiter.fill("text=Customer name >> xpath=.. >> input", "Table 7").catch(() => {});
  await waiter.click("button:has-text('Send to cashier')");
  const num = await waiter.getByTestId("ticket-number").innerText();
  ticketNo = num.trim();
  ok(/#\d{4}/.test(ticketNo), `ticket number ${ticketNo}`);
  await waiter.click("button:has-text('Print order slip')");
  await waiter.waitForFunction(() => window.__printed.length > 0, null, { timeout: 5000 });
  const slip = await waiter.evaluate(() => window.__printed.at(-1));
  ok(/Chicken Nuggets/.test(slip) && slip.includes(ticketNo.replace("#", "")), "slip has items and number");
  ok((await n("b_lhr", "p_nug")) === "100.000", "no stock moved by a ticket");
  const t = await sql(`SELECT status, "itemCount" FROM "OrderTicket"`);
  ok(t.length === 1 && t[0].status === "OPEN", "one open ticket");
});

const till = await newPage();
await step("cashier: lands on the POS (not admin), sees the waiting order, bills it and prints; stock moves once", async () => {
  await login(till, "ali");
  await till.waitForURL(/\/pos/);
  await ready(till);
  const btn = till.getByTestId("waiting-orders");
  await till.waitForFunction(() => /1/.test(document.querySelector("[data-testid=waiting-orders]")?.textContent ?? ""), null, { timeout: 20000 });
  await btn.click();
  await till.click(`button:has-text('Open & bill ${ticketNo}')`);
  await till.getByTestId("ticket-banner").waitFor();
  await till.click("section[aria-label='Current bill'] button:has-text('Print bill')");
  await till.click("button:has-text('Save & Print')");
  await till.waitForSelector("text=Sale saved");
  ok((await n("b_lhr", "p_nug")) === "97.000", `stock after bill ${await n("b_lhr", "p_nug")}`);
  const t = await sql(`SELECT status, "saleId" FROM "OrderTicket"`);
  ok(t[0].status === "BILLED" && t[0].saleId, "ticket billed and linked");
  await till.goto(`${BASE}/admin`);
  ok(/\/denied/.test(till.url()), "cashier cannot open the admin dashboard");
});

await step("order taker sees the order as billed in My orders", async () => {
  await waiter.goto(`${BASE}/orders`);
  await waiter.getByTestId("my-orders").waitFor();
  await waiter.waitForSelector("text=LHR-000001");
});

await step("admin revokes billing from the cashier → the cashier's next request is refused by the server", async () => {
  const id = (await sql(`SELECT id FROM "User" WHERE username='ali'`))[0].id;
  await admin.goto(`${BASE}/admin/users/${id}`);
  await admin.uncheck("input[name=perms][value='pos.sell']");
  await admin.click("button:has-text('Save user')");
  await admin.waitForSelector("text=saved", { timeout: 10000 }).catch(() => {});
  const r = await sql(`SELECT "revokedPermissions" r FROM "User" WHERE id=$1`, [id]);
  ok(r[0].r.includes("pos.sell"), "revoke stored");
  const res = await till.request.get(`${BASE}/api/pos/catalog`);
  ok(res.status() === 403 || res.status() === 401, `catalog API refused (${res.status()})`);
  await admin.goto(`${BASE}/admin/users/${id}`);
  await admin.check("input[name=perms][value='pos.sell']");
  await admin.click("button:has-text('Save user')");
  await admin.waitForTimeout(800);
});

let accUrl = "";
await step("admin adds a hotel account with all details and a previous balance", async () => {
  await admin.goto(`${BASE}/admin/accounts`);
  await admin.click("a:has-text('Add account')");
  await admin.fill("#name", "Pearl Continental Kitchen");
  await admin.selectOption("#kind", "HOTEL");
  await admin.fill("#contactName", "Chef Imran");
  await admin.fill("#phone", "0300-1112223");
  await admin.fill("#whatsapp", "0300-1112223");
  await admin.fill("#address", "Shahrah-e-Quaid-e-Azam");
  await admin.fill("#location", "Mall Road, Lahore");
  await admin.fill("#mapsUrl", "https://maps.app.goo.gl/example");
  await admin.fill("#openedOn", "2026-11-01");
  await admin.fill("#openingBalance", "5000");
  await admin.selectOption("#branchId", "b_lhr");
  await admin.click("button:has-text('Create account')");
  await admin.waitForURL(/\/admin\/accounts\/[^/]+\?saved=created/);
  accUrl = admin.url().split("?")[0];
  ok((await admin.getByTestId("account-no").innerText()) === "HR-0001", "account number");
  ok((await admin.getByTestId("account-balance").innerText()).includes("5,000"), "previous balance shown");
});

await step("daily order: product + grams→kg, edited rate, extra charges → saved delivered, stock from Lahore only", async () => {
  await admin.click("a:has-text('+ New order')");
  await admin.getByTestId("order-products").waitFor(); // hydrated, branch pre-selected
  await admin.fill("input[type=date]", "2026-12-01");
  await admin.click("[data-testid=order-products] button:has-text('Rahu Fish')");
  await admin.fill("input[aria-label='Quantity of Rahu Fish']", "12500");
  await admin.selectOption("select[aria-label='Unit of Rahu Fish']", "G");
  await admin.fill("input[aria-label='Price of Rahu Fish']", "750");
  await admin.click("[data-testid=order-products] button:has-text('Chicken Nuggets')");
  await admin.fill("input[aria-label='Quantity of Chicken Nuggets']", "4");
  await admin.fill("input[placeholder='0']", "300");
  ok((await admin.getByTestId("order-total").innerText()).includes("11,475"), `total ${await admin.getByTestId("order-total").innerText()}`); // 9375 + 1800 + 300
  ok((await admin.inputValue("input[type=date]")) === "2026-12-01", "order date kept");
  await admin.click("button:has-text('Save order (delivered)')");
  await admin.waitForURL(/\/orders\/[^/]+\?saved=delivered/);
  ok((await n("b_lhr", "p_fish")) === "37.500", `fish ${await n("b_lhr", "p_fish")}`);
  ok((await n("b_fsd", "p_fish")) === "40.000", "Faisalabad untouched");
  ok((await n("b_lhr", "p_nug")) === "93.000", "nuggets deducted");
  await admin.click("button:has-text('Print delivery slip')");
  const printed = await admin.evaluate(() => window.__printed.at(-1));
  ok(/Pearl Continental Kitchen/.test(printed) && /11,475/.test(printed), "slip printed");
});

await step("ledger updates; a payment reduces the balance", async () => {
  await admin.goto(accUrl);
  ok((await admin.getByTestId("account-balance").innerText()).includes("16,475"), `balance ${await admin.getByTestId("account-balance").innerText()}`);
  ok((await admin.getByTestId("ledger-row").count()) === 1, "one ledger row");
  await admin.click("a:has-text('Receive payment')");
  await admin.fill("#amount", "10000");
  await admin.fill("#paidOn", "2026-12-04");
  await admin.selectOption("#method", "BANK_TRANSFER");
  await admin.fill("#reference", "IBFT-7788");
  await admin.click("button:has-text('Save payment')");
  await admin.waitForURL(/tab=payments/);
  ok((await admin.getByTestId("account-balance").innerText()).includes("6,475"), "balance after payment");
  ok((await admin.getByTestId("payment-row").count()) === 1, "payment listed");
});

await step("statement for a date range shows previous balance, orders, payments, closing; prints", async () => {
  await admin.goto(`${accUrl}/statement?range=custom&from=2026-12-02&to=2026-12-31`);
  await admin.getByTestId("statement").waitFor();
  const text = await admin.getByTestId("statement").innerText();
  ok(text.includes("HR-0001") && text.includes("Pearl Continental Kitchen"), "customer + id");
  ok(/Previous balance[\s\S]*16,475/.test(text), "previous balance carried forward");
  ok((await admin.getByTestId("statement-closing").innerText()).includes("6,475"), "closing");
  ok(text.includes("IBFT-7788"), "payment in range");
  await admin.click("button:has-text('Print')");
  ok((await admin.evaluate(() => window.__printed.length)) > 0, "print called");
  await admin.goto(`${accUrl}/statement?view=outstanding`);
  ok((await admin.getByTestId("statement-outstanding").innerText()).includes("6,475"), "outstanding statement");
});

await step("consolidated report + overview card show the outstanding total", async () => {
  await admin.goto(`${BASE}/admin/accounts/reports?range=all`);
  ok((await admin.getByTestId("report-row").count()) === 1, "one account row");
  ok((await admin.getByTestId("report-outstanding").innerText()).includes("6,475"), "report outstanding");
  await admin.goto(`${BASE}/admin`);
  ok((await admin.getByTestId("overview-outstanding").innerText()).includes("6,475"), "overview card");
});

await step("cancelling the order returns its stock once and removes it from the balance", async () => {
  await admin.goto(`${accUrl}?tab=orders`);
  await admin.click("[data-testid=order-row] a");
  await admin.click("button:has-text('Cancel order')");
  await admin.fill("#reason", "Customer refused delivery");
  await admin.locator("[role=dialog] button:has-text('Cancel order')").click();
  await admin.waitForSelector("text=Cancelled by");
  ok((await n("b_lhr", "p_fish")) === "50.000", "fish back");
  ok((await n("b_lhr", "p_nug")) === "97.000", "nuggets back");
  await admin.goto(accUrl);
  ok((await admin.getByTestId("account-balance").innerText()).includes("advance"), "now an advance (5000 − 10000)");
});

await step("phone width: accounts list and account page fit without sideways scrolling", async () => {
  const phone = await newPage({ width: 390, height: 844 });
  await login(phone, "owner");
  for (const path of ["/admin/accounts", accUrl.replace(BASE, ""), `${accUrl.replace(BASE, "")}/statement`, "/admin/accounts/reports"]) {
    await phone.goto(`${BASE}${path}`);
    const w = await phone.evaluate(() => document.documentElement.scrollWidth);
    ok(w <= 392, `${path} scrollWidth ${w}`);
  }
});

await b.close();
console.log(fail ? `\n${fail} step(s) FAILED` : "\nAll steps passed");
process.exit(fail ? 1 : 0);
