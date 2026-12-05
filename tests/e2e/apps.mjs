// Download App page and the published app files; the app (same site, phone size) and the web share one database.
//   E2E_BASE_URL=http://localhost:3200 E2E_DATABASE_URL=postgres://…/hfs_pos_test node tests/e2e/apps.mjs
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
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
    if (SHOTS) for (const [i, p] of pages.entries()) await p.screenshot({ path: `${SHOTS}/afail-${fail}-${i}.png`, fullPage: true }).catch(() => {});
  }
};
const ok = (c, m) => { if (!c) throw new Error(m); };
const sql = async (q, p = []) => { const c = new pg.Client({ connectionString: DBURL }); await c.connect(); const r = await c.query(q, p); await c.end(); return r.rows; };
const release = readFileSync(new URL("../../src/lib/app-release.ts", import.meta.url), "utf8");
const builds = [...release.matchAll(/file: "([^"]+)",\s*size: (\d+),\s*sha256: "([0-9a-f]+)"/g)].map((m) => ({ file: m[1], size: Number(m[2]), sha: m[3] }));

await sql(`TRUNCATE "User","Branch","AuditLog","RateLimitBucket","Setting","Category","Product","Sale","DeliveryOrder","StockTransfer","StockMovement","BranchStock" CASCADE`);
const pw = await hash("Test-pass-123", { memoryCost: 19456, timeCost: 2, parallelism: 1 });
await sql(`INSERT INTO "Branch"(id,code,name,city,"updatedAt") VALUES ('b_lhr','LHR','Lahore Main','Lahore',now())`);
for (const [id, u, role, b] of [["u_owner", "owner", "SUPER_ADMIN", null], ["u_ali", "ali", "CASHIER", "b_lhr"]]) {
  await sql(`INSERT INTO "User"(id,username,name,"passwordHash",role,"updatedAt") VALUES ($1,$2,initcap($2),$3,$4,now())`, [id, u, pw, role]);
  if (b) await sql(`INSERT INTO "UserBranch"("userId","branchId") VALUES ($1,$2)`, [id, b]);
}
await sql(`INSERT INTO "Product"(id,code,name,unit,price,"allowDecimal","updatedAt") VALUES ('p_nug','NUG','Chicken Nuggets','PACKET',450,false,now())`);
await sql(`INSERT INTO "BranchStock"(id,"branchId","productId","variantKey",quantity,"updatedAt") VALUES ('s1','b_lhr','p_nug','',100,now())`);

const b = await chromium.launch();
const login = async (p, u) => {
  await p.goto(`${BASE}/login`);
  await p.fill("input[name=username]", u);
  await p.fill("input[name=password]", "Test-pass-123");
  await p.click("button[type=submit]");
  await p.waitForURL((url) => !url.pathname.startsWith("/login"));
};

await step("Download App page opens without signing in; shows both apps with version, size, date and update notes; linked from login", async () => {
  ok(builds.length === 2, `builds ${builds.length}`);
  const ctx = await b.newContext({ acceptDownloads: true });
  const p = await ctx.newPage();
  pages.push(p);
  await p.goto(`${BASE}/login`);
  await p.click("a:has-text('Download App')");
  await p.waitForSelector("h1:has-text('Download the HFS POS app')");
  ok(p.url().endsWith("/download"), p.url());
  const t = await p.locator("main").innerText();
  for (const s of ["Android app (APK)", "Windows desktop app", "Version", "1.2.0", "build 3", "535 KB", "280 KB", "Updates", "Version 1.2.0", "Version 1.1.0", "same logins", "Add to Home Screen", "SHA-256"]) ok(t.includes(s), `page has ${s}`);
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/download.png`, fullPage: true });
  for (const [plat, bld] of [["android", builds[0]], ["windows", builds[1]]]) {
    const dl = p.waitForEvent("download");
    await p.getByTestId(`download-${plat}`).click();
    const d = await dl;
    const buf = readFileSync(await d.path());
    ok(d.suggestedFilename() === bld.file.split("/").pop(), d.suggestedFilename());
    ok(buf.length === bld.size, `${plat} size ${buf.length}`);
    ok(createHash("sha256").update(buf).digest("hex") === bld.sha, `${plat} checksum`);
    ok(plat === "android" ? buf.subarray(0, 2).toString() === "PK" : buf.subarray(0, 2).toString() === "MZ", `${plat} file type`);
  }
  for (const plat of ["android", "windows"]) {
    const r = await p.request.get(`${BASE}/download/${plat}`, { maxRedirects: 0 });
    ok(r.status() === 302 && r.headers().location.includes("/downloads/HFS-POS-"), `${plat} stable link ${r.status()}`);
  }
  const al = await (await p.request.get(`${BASE}/.well-known/assetlinks.json`)).json();
  ok(al[0].target.package_name === "com.hassanfishstore.pos" && al[0].target.sha256_cert_fingerprints[0].startsWith("17:55:05:B9"), JSON.stringify(al));
});

await step("phone-size app: sign in, sell; the admin on the web sees the same sale and stock at once (one database)", async () => {
  const app = await (await b.newContext({ ...devices["Pixel 7"] })).newPage();
  pages.push(app);
  await login(app, "ali");
  await app.goto(`${BASE}/pos`);
  await app.waitForSelector("[data-till-ready]", { timeout: 20000 });
  await app.click("button:has-text('Chicken Nuggets')");
  await app.click("button:has-text('Chicken Nuggets')");
  await app.locator("button", { hasText: "1 item(s)" }).click();
  await app.locator("section[aria-label='Current bill'] button", { hasText: "Print bill" }).click();
  await app.click("button:has-text('Confirm & print bill')");
  await app.waitForSelector("text=Sale saved");
  const web = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  pages.push(web);
  await login(web, "owner");
  await web.goto(`${BASE}/admin/sales`);
  ok((await web.locator("table").innerText()).includes("LHR-000001"), "web sees the app's sale");
  await web.goto(`${BASE}/admin/stock`);
  ok((await web.locator("tr", { hasText: "Chicken Nuggets" }).first().innerText()).includes("2 pkt"), "web sees the stock change");
  ok((await sql(`SELECT quantity::text q FROM "BranchStock"`))[0].q === "98.000", "one stock record, deducted once");
  ok((await web.locator("nav a:has-text('Download App')").count()) === 1, "admin menu link");
  const m = await (await b.newContext({ viewport: { width: 380, height: 820 } })).newPage();
  await m.goto(`${BASE}/download`);
  ok(!(await m.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), "no sideways scroll");
  if (SHOTS) await m.screenshot({ path: `${SHOTS}/download-mobile.png`, fullPage: true });
});

await b.close();
console.log(fail ? `${fail} FAILED` : "ALL PASSED");
process.exit(fail ? 1 : 0);
