// Phase 1 browser checks. Runs against a server whose DATABASE_URL is E2E_DATABASE_URL (a throwaway
// test database — this script TRUNCATEs it). Usage:
//   E2E_BASE_URL=http://localhost:3200 E2E_DATABASE_URL=postgres://… node tests/e2e/phase1.mjs
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const pg = require("pg");

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3200";
const DBURL = process.env.E2E_DATABASE_URL;
if (!DBURL || !/test/.test(DBURL)) throw new Error("E2E_DATABASE_URL must point at a test database");
let fail = 0;
const step = async (name, fn) => {
  try {
    await fn();
    console.log(`PASS  ${name}`);
  } catch (e) {
    fail++;
    console.log(`FAIL  ${name}  ${String(e.message).split("\n")[0]}`);
  }
};
const ok = (c, m) => { if (!c) throw new Error(m); };

const c = new pg.Client({ connectionString: DBURL });
await c.connect();
await c.query(`TRUNCATE "User","Branch","AuditLog","RateLimitBucket","Setting" CASCADE`);
await c.end();
const ADMIN_PW = "Owner-Temp-12345";
execFileSync("npx", ["tsx", "prisma/seed.ts"], { env: { ...process.env, DATABASE_URL: DBURL, SEED_ADMIN_USERNAME: "owner", SEED_ADMIN_PASSWORD: ADMIN_PW, SEED_ADMIN_NAME: "Owner" }, stdio: "pipe" });

const b = await chromium.launch();
const login = async (page, u, p) => {
  await page.goto(`${BASE}/login`);
  await page.fill("input[name=username]", u);
  await page.fill("input[name=password]", p);
  await page.click("button[type=submit]");
  // Server actions redirect on the client: wait for either a new page or an error message.
  await Promise.race([page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15000 }), page.locator("form [role=alert]").waitFor({ timeout: 15000 })]);
};
const changePw = async (page, cur, next) => {
  await page.fill("input[name=current]", cur);
  await page.fill("input[name=next]", next);
  await page.fill("input[name=confirm]", next);
  await page.click("button[type=submit]");
  await Promise.race([page.waitForURL((u) => !u.pathname.startsWith("/account"), { timeout: 15000 }), page.locator("form [role=alert]").waitFor({ timeout: 15000 })]);
};

const admin = await (await b.newContext()).newPage();
await step("signed-out visitors are sent to /login; security headers present", async () => {
  const r = await admin.goto(`${BASE}/admin`);
  ok(admin.url().endsWith("/login"), admin.url());
  const h = r.headers();
  ok(h["content-security-policy"]?.includes("frame-ancestors 'none'"), "csp");
  ok(h["x-robots-tag"]?.includes("noindex"), "noindex");
});
await step("wrong password shows a generic error", async () => {
  await login(admin, "owner", "nope-nope-1");
  ok((await admin.locator("form [role=alert]").innerText()).includes("Incorrect username or password"), "msg");
});
await step("first sign-in forces a password change", async () => {
  await login(admin, "owner", ADMIN_PW);
  ok(admin.url().endsWith("/account/password"), admin.url());
  await changePw(admin, ADMIN_PW, "Owner-Real-2026");
  ok(admin.url().endsWith("/branch"), admin.url());
  ok((await admin.content()).includes("No active branch yet"), "no branch msg");
});
await step("create branches LHR and FSD", async () => {
  for (const [code, name, city] of [["LHR", "Lahore Main", "Lahore"], ["FSD", "Faisalabad", "Faisalabad"]]) {
    await admin.goto(`${BASE}/admin/branches/new`);
    await admin.fill("#name", name);
    await admin.fill("#code", code.toLowerCase());
    await admin.fill("#city", city);
    await admin.click("button:has-text('Save branch')");
    await admin.waitForURL(/\/admin\/branches\/\w+\?saved=1/);
  }
  await admin.goto(`${BASE}/admin/branches/new`);
  await admin.fill("#name", "Dup"); await admin.fill("#code", "LHR"); await admin.fill("#city", "Lahore");
  await admin.click("button:has-text('Save branch')");
  await admin.waitForSelector("text=Another branch already uses this code");
});
const ids = {};
await step("create cashier (LHR) and manager (FSD) and a FSD cashier", async () => {
  await admin.goto(`${BASE}/admin/branches`);
  for (const a of await admin.locator("tbody a").all()) ids[(await a.innerText()).trim()] = (await a.getAttribute("href")).split("/").pop();
  for (const [u, n, role, branch] of [["ali", "Ali Cashier", "CASHIER", "Lahore Main"], ["sana", "Sana Manager", "BRANCH_MANAGER", "Faisalabad"], ["bilal", "Bilal FSD", "CASHIER", "Faisalabad"]]) {
    await admin.goto(`${BASE}/admin/users/new`);
    await admin.fill("#name", n);
    await admin.fill("#username", u);
    await admin.selectOption("#role", role);
    await admin.fill("#password", "Temp-pass-1");
    await admin.check(`input[name=branchIds][value="${ids[branch]}"]`);
    await admin.click("button:has-text('Save user')");
    await admin.waitForURL(/\/admin\/users\/\w+\?saved=1/);
    ids[u] = admin.url().split("/").pop().split("?")[0];
  }
});
await step("cashier: forced password change, then straight to the till of the only branch; admin is denied", async () => {
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await login(p, "ali", "Temp-pass-1");
  ok(p.url().endsWith("/account/password"), p.url());
  await changePw(p, "Temp-pass-1", "Ali-own-pass-9");
  ok(p.url().endsWith("/pos"), p.url());
  ok((await p.locator("header").innerText()).includes("Lahore Main"), "branch in header");
  await p.goto(`${BASE}/admin`);
  ok(p.url().endsWith("/denied"), p.url());
  ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "overflow");
});
await step("manager sees only own-branch users and cannot open others or branch admin", async () => {
  const p = await (await b.newContext()).newPage();
  await login(p, "sana", "Temp-pass-1");
  await changePw(p, "Temp-pass-1", "Sana-own-pass-9");
  await p.goto(`${BASE}/admin/users`);
  const names = await p.locator("tbody tr td:first-child").allInnerTexts();
  ok(names.some((n) => n.includes("Bilal")) && !names.some((n) => n.includes("Ali")), names.join(","));
  await p.goto(`${BASE}/admin/users/${ids.ali}`);
  ok(p.url().endsWith("/denied"), "other branch cashier");
  await p.goto(`${BASE}/admin/branches`);
  ok(p.url().endsWith("/denied"), "branches");
  await p.goto(`${BASE}/admin/users/new`);
  const roles = await p.locator("#role option").allInnerTexts();
  ok(roles.length === 1 && roles[0] === "Cashier", roles.join(","));
  const branches = await p.locator("input[name=branchIds]").count();
  ok(branches === 1, `branches offered ${branches}`);
});
await step("account locks after 5 wrong passwords; admin unlocks", async () => {
  const p = await (await b.newContext()).newPage();
  for (let i = 0; i < 5; i++) await login(p, "bilal", "wrong-pass-1");
  await login(p, "bilal", "Temp-pass-1");
  ok((await p.locator("form [role=alert]").innerText()).includes("locked"), "locked");
  await admin.goto(`${BASE}/admin/users/${ids.bilal}`);
  await admin.click("button:has-text('Unlock now')");
  await login(p, "bilal", "Temp-pass-1");
  ok(p.url().endsWith("/account/password"), p.url());
});
await step("deactivating a user signs them out everywhere", async () => {
  const p = await (await b.newContext()).newPage();
  await login(p, "ali", "Ali-own-pass-9");
  ok(p.url().endsWith("/pos"), p.url());
  await admin.goto(`${BASE}/admin/users/${ids.ali}`);
  await admin.uncheck("input[name=isActive]");
  await admin.click("button:has-text('Save user')");
  await admin.waitForSelector("text=Saved.");
  await p.goto(`${BASE}/pos`);
  ok(p.url().endsWith("/login"), p.url());
});
await step("audit log records sign-ins and changes", async () => {
  await admin.goto(`${BASE}/admin/audit`);
  const t = await admin.locator("tbody").innerText();
  for (const a of ["auth.login", "auth.password_change", "branch.create", "user.create", "auth.locked", "user.unlock"]) ok(t.includes(a), a);
});
await step("pages fit a phone screen (390 px)", async () => {
  const p = await admin.context().newPage();
  await p.setViewportSize({ width: 390, height: 844 });
  for (const u of ["/admin", "/admin/branches", "/admin/users", "/admin/settings", "/admin/audit", "/branch"]) {
    await p.goto(BASE + u);
    ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), `overflow ${u}`);
  }
});
await b.close();
console.log(fail ? `${fail} FAILED` : "ALL PASSED");
process.exit(fail ? 1 : 0);
