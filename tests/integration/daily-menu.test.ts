import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { checkout } from "@/features/billing/checkout";
import { syncOfflineSale } from "@/features/billing/offline-sync";
import { getTillCatalog } from "@/features/billing/catalog";
import { getMenuAdmin, getTillMenu } from "@/features/menu/queries";
import { addMenuItem, deleteMenuSection, moveMenuItem, removeMenuItem, saveMenuSection, setMenuPrice, updateMenuItem } from "@/features/menu/service";
import { createTicket } from "@/features/orders/service";
import type { Actor } from "@/lib/permissions";

const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});
const ids: Record<string, string> = {};
let admin: Actor, manager: Actor, cashier: Actor;
const section = async (name: string) => (await db.menuSection.findUniqueOrThrow({ where: { name } })).id;
const sale = (productId: string, quantity: string, amount: string, variantId: string | null = null) =>
  checkout(cashier, ids.lhr, {
    idempotencyKey: randomUUID(),
    lines: [{ productId, variantId, quantity, openPrice: null }],
    discount: null,
    payments: [{ method: "CASH", amount }],
  });
const stock = async (productId: string) =>
  (
    await db.branchStock.findUnique({
      where: {
        branchId_productId_variantKey: {
          branchId: ids.lhr,
          productId,
          variantKey: "",
        },
      },
    })
  )?.quantity.toString();

beforeAll(async () => {
  await db.$executeRawUnsafe(
    `TRUNCATE "MenuItem","OrderTicket","StockMovement","StockTransfer","BranchStock","DeliveryOrder","DeliveryOrderItem","Refund","Sale","SaleItem","Payment","AuditLog","BranchPrice","ProductBarcode","ProductVariant","Product","Category","UserBranch","User","Branch","Setting" CASCADE`,
  );
  await db.$executeRawUnsafe(`DELETE FROM "MenuSection" WHERE "id" NOT LIKE 'menusec_%'`);
  ids.lhr = (
    await db.branch.create({
      data: { code: "LHR", name: "Lahore", city: "Lahore" },
    })
  ).id;
  const mk = async (username: string, role: "SUPER_ADMIN" | "CASHIER" | "BRANCH_MANAGER" | "ORDER_TAKER", branch?: string) =>
    (
      await db.user.create({
        data: {
          username,
          name: username,
          role,
          passwordHash: "x",
          ...(branch && { branches: { create: [{ branchId: branch }] } }),
        },
      })
    ).id;
  admin = {
    id: await mk("owner", "SUPER_ADMIN"),
    role: "SUPER_ADMIN",
    branchIds: [],
  };
  manager = {
    id: await mk("sana", "BRANCH_MANAGER", ids.lhr),
    role: "BRANCH_MANAGER",
    branchIds: [ids.lhr],
  };
  cashier = {
    id: await mk("ali", "CASHIER", ids.lhr),
    role: "CASHIER",
    branchIds: [ids.lhr],
  };
  ids.rahu = (
    await db.product.create({
      data: {
        code: "RAHU",
        name: "Rahu Fish",
        unit: "KG",
        price: "900",
        allowDecimal: true,
      },
    })
  ).id;
  ids.chicken = (
    await db.product.create({
      data: {
        code: "CHK",
        name: "Chicken Boneless",
        unit: "KG",
        price: "1100",
        allowDecimal: true,
      },
    })
  ).id;
  ids.nuggets = (
    await db.product.create({
      data: { code: "NUG", name: "Nuggets Pack", unit: "PACKET", price: "650" },
    })
  ).id;
  const prawn = await db.product.create({
    data: {
      code: "PRW",
      name: "Prawns",
      unit: "KG",
      price: "2000",
      allowDecimal: true,
      variants: {
        create: [
          { name: "Large", price: "2600" },
          { name: "Small", price: "1800" },
        ],
      },
    },
    include: { variants: true },
  });
  ids.prawn = prawn.id;
  ids.prawnL = prawn.variants.find((v) => v.name === "Large")!.id;
});
afterAll(() => db.$disconnect());

describe("Daily Menu", () => {
  it("starts with the five sections in order", async () => {
    const m = await getTillMenu();
    expect(m.sections.map((s) => s.name)).toEqual(["Fish", "Chicken", "Beef", "Mutton", "Other Products"]);
    expect(m.entries).toEqual([]);
  });

  it("admin / manager add products to the right sections; cashiers cannot; no duplicates; variants need an option", async () => {
    expect(
      (
        await addMenuItem(cashier, {
          productId: ids.rahu,
          variantId: null,
          sectionId: await section("Fish"),
        })
      ).ok,
    ).toBe(false);
    expect(
      (
        await addMenuItem(admin, {
          productId: ids.rahu,
          variantId: null,
          sectionId: await section("Fish"),
        })
      ).ok,
    ).toBe(true);
    expect(
      (
        await addMenuItem(manager, {
          productId: ids.chicken,
          variantId: null,
          sectionId: await section("Chicken"),
        })
      ).ok,
    ).toBe(true);
    expect(
      (
        await addMenuItem(admin, {
          productId: ids.nuggets,
          variantId: null,
          sectionId: await section("Other Products"),
        })
      ).ok,
    ).toBe(true);
    const dup = await addMenuItem(admin, {
      productId: ids.rahu,
      variantId: null,
      sectionId: await section("Chicken"),
    });
    expect(dup).toEqual({ ok: false, error: "Already on the menu (in Fish)." });
    expect(
      (
        await addMenuItem(admin, {
          productId: ids.prawn,
          variantId: null,
          sectionId: await section("Fish"),
        })
      ).ok,
    ).toBe(false);
    expect(
      (
        await addMenuItem(admin, {
          productId: ids.prawn,
          variantId: ids.prawnL,
          sectionId: await section("Fish"),
          label: "Jumbo Prawns",
        })
      ).ok,
    ).toBe(true);

    const m = await getTillMenu();
    const where = Object.fromEntries(m.entries.map((e) => [e.key, m.sections.find((s) => s.id === e.sectionId)?.name]));
    expect(where).toEqual({
      [ids.rahu]: "Fish",
      [`${ids.prawn}:${ids.prawnL}`]: "Fish",
      [ids.chicken]: "Chicken",
      [ids.nuggets]: "Other Products",
    });
    expect(m.entries.find((e) => e.key.includes(ids.prawnL))?.label).toBe("Jumbo Prawns");
    // Every menu key is a till item key, so the till can show it.
    const keys = new Set((await getTillCatalog(ids.lhr)).items.map((i) => i.key));
    for (const e of m.entries) expect(keys.has(e.key)).toBe(true);
  });

  it("reorders, moves between sections and hides; removing keeps the product", async () => {
    const fish = await section("Fish");
    const item = async (productId: string) => db.menuItem.findFirstOrThrow({ where: { productId } });
    expect((await moveMenuItem(admin, (await item(ids.prawn)).id, "up")).ok).toBe(true);
    let m = await getTillMenu();
    expect(m.entries.filter((e) => e.sectionId === fish).map((e) => e.key)).toEqual([`${ids.prawn}:${ids.prawnL}`, ids.rahu]);

    expect(
      (
        await updateMenuItem(admin, (await item(ids.nuggets)).id, {
          sectionId: await section("Chicken"),
        })
      ).ok,
    ).toBe(true);
    m = await getTillMenu();
    expect(m.entries.filter((e) => e.sectionId !== fish).map((e) => e.key)).toEqual([ids.chicken, ids.nuggets]);

    expect(
      (
        await updateMenuItem(admin, (await item(ids.nuggets)).id, {
          isEnabled: false,
        })
      ).ok,
    ).toBe(true);
    expect((await getTillMenu()).entries.some((e) => e.key === ids.nuggets)).toBe(false);
    expect((await sale(ids.nuggets, "1", "650")).ok).toBe(true); // hidden from the menu ≠ not for sale

    expect((await removeMenuItem(admin, (await item(ids.nuggets)).id)).ok).toBe(true);
    expect(await db.product.findUnique({ where: { id: ids.nuggets } })).not.toBeNull();
    expect((await getTillCatalog(ids.lhr)).items.some((i) => i.key === ids.nuggets)).toBe(true);
    const audit = await db.auditLog.findMany({
      where: { entityType: "MenuItem" },
      select: { action: true },
    });
    expect(audit.map((a) => a.action).sort()).toEqual(["menu.add", "menu.add", "menu.add", "menu.add", "menu.remove", "menu.update", "menu.update"]);
  });

  it("“not available today” blocks new bills and tickets, not offline sales that already happened", async () => {
    const id = (await db.menuItem.findFirstOrThrow({ where: { productId: ids.rahu } })).id;
    expect((await updateMenuItem(admin, id, { availableToday: false })).ok).toBe(true);
    const m = await getTillMenu();
    expect(m.soldOut).toEqual([ids.rahu]);
    const r = await sale(ids.rahu, "1", "900");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("not available today");
    const t = await createTicket(admin, ids.lhr, {
      idempotencyKey: randomUUID(),
      kind: "IN_STORE",
      lines: [
        {
          productId: ids.rahu,
          variantId: null,
          quantity: "1",
          openPrice: null,
        },
      ],
    });
    expect(t.ok).toBe(false);
    const off = await syncOfflineSale(cashier, {
      id: randomUUID(),
      branchId: ids.lhr,
      soldAt: new Date(Date.now() - 60_000).toISOString(),
      lines: [
        {
          productId: ids.rahu,
          variantId: null,
          quantity: "1.000",
          unitPrice: "900.00",
        },
      ],
      discount: null,
      taxPercent: 0,
      rounding: "NEAREST_1",
      payments: [{ method: "CASH", amount: "900.00" }],
      grandTotal: "900.00",
    });
    expect(off.ok).toBe(true);
    // A mark from an earlier day has expired.
    await db.menuItem.update({
      where: { id },
      data: { soldOutOn: "2000-01-01" },
    });
    expect((await getTillMenu()).soldOut).toEqual([]);
    expect((await sale(ids.rahu, "1", "900")).ok).toBe(true);
    expect((await updateMenuItem(admin, id, { availableToday: true })).ok).toBe(true);
  });

  it("stock limit (setting): sales above the stock left are refused; never-stocked items are not limited", async () => {
    await db.setting.upsert({
      where: { key: "pos" },
      update: { value: { blockSaleBeyondStock: true } },
      create: { key: "pos", value: { blockSaleBeyondStock: true } },
    });
    await db.branchStock.upsert({
      where: {
        branchId_productId_variantKey: {
          branchId: ids.lhr,
          productId: ids.chicken,
          variantKey: "",
        },
      },
      update: { quantity: "5" },
      create: {
        branchId: ids.lhr,
        productId: ids.chicken,
        variantKey: "",
        quantity: "5",
      },
    });
    const over = await sale(ids.chicken, "5.5", "6050");
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.error).toBe("“Chicken Boneless”: only 5 kg left in stock.");
    // Two lines of the same item count together.
    const two = await checkout(cashier, ids.lhr, {
      idempotencyKey: randomUUID(),
      lines: [
        {
          productId: ids.chicken,
          variantId: null,
          quantity: "3",
          openPrice: null,
        },
        {
          productId: ids.chicken,
          variantId: null,
          quantity: "2.5",
          openPrice: null,
        },
      ],
      discount: null,
      payments: [{ method: "CASH", amount: "6050" }],
    });
    expect(two.ok).toBe(false);
    const ok = await sale(ids.chicken, "4.25", "4675");
    expect(ok.ok).toBe(true);
    expect(await stock(ids.chicken)).toBe("0.75");
    expect((await sale(ids.prawn, "1", "2600", ids.prawnL)).ok).toBe(true); // never stocked here → not limited
    await db.setting.delete({ where: { key: "pos" } });
    expect((await sale(ids.chicken, "2", "2200")).ok).toBe(true); // setting off: stock may go below zero as before
    expect(await stock(ids.chicken)).toBe("-1.25");
  });

  it("price edit from the menu needs product rights and is audited; sections can be managed", async () => {
    expect(
      (
        await setMenuPrice(manager, {
          productId: ids.rahu,
          variantId: null,
          price: "950",
        })
      ).ok,
    ).toBe(false);
    expect(
      (
        await setMenuPrice(admin, {
          productId: ids.rahu,
          variantId: null,
          price: "95x",
        })
      ).ok,
    ).toBe(false);
    expect(
      (
        await setMenuPrice(admin, {
          productId: ids.rahu,
          variantId: null,
          price: "950",
        })
      ).ok,
    ).toBe(true);
    expect(
      (
        await setMenuPrice(admin, {
          productId: ids.prawn,
          variantId: ids.prawnL,
          price: "2750",
        })
      ).ok,
    ).toBe(true);
    const items = (await getTillCatalog(ids.lhr)).items;
    expect(items.find((i) => i.key === ids.rahu)?.price).toBe("950");
    expect(items.find((i) => i.key === `${ids.prawn}:${ids.prawnL}`)?.price).toBe("2750");
    expect(await db.auditLog.count({ where: { action: "product.price" } })).toBe(2);

    expect(
      (
        await saveMenuSection(admin, {
          name: "fish",
          sortOrder: 5,
          isActive: true,
        })
      ).ok,
    ).toBe(false); // name taken
    expect(
      (
        await saveMenuSection(admin, {
          name: "Prawns & Seafood",
          sortOrder: 15,
          isActive: true,
        })
      ).ok,
    ).toBe(true);
    const sea = await section("Prawns & Seafood");
    expect((await getTillMenu()).sections.map((s) => s.name)).toEqual(["Fish", "Prawns & Seafood", "Chicken", "Beef", "Mutton", "Other Products"]); // sorted by order number; the till hides empty ones
    expect((await deleteMenuSection(admin, await section("Fish"))).ok).toBe(false); // not empty
    expect((await deleteMenuSection(admin, sea)).ok).toBe(true);
    const adminView = await getMenuAdmin();
    expect(adminView.sections.find((s) => s.name === "Fish")?.items.map((i) => i.name)).toEqual(["Prawns — Large", "Rahu Fish"]);
    expect(adminView.candidates.find((c) => c.productId === ids.rahu)?.onMenu).toBe("Fish");
  });
});
