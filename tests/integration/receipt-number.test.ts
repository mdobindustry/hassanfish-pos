import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { nextReceiptNo } from "@/features/sales/receipt-number";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
let lhr = "";
let fsd = "";

beforeAll(async () => {
  await db.$executeRawUnsafe(`TRUNCATE "Branch" CASCADE`);
  lhr = (await db.branch.create({ data: { code: "LHR", name: "Lahore", city: "Lahore" } })).id;
  fsd = (await db.branch.create({ data: { code: "FSD", name: "Faisalabad", city: "Faisalabad" } })).id;
});
afterAll(() => db.$disconnect());

describe("receipt numbering", () => {
  it("50 tills finishing at the same moment get 50 different consecutive numbers", async () => {
    const nos = await Promise.all(Array.from({ length: 50 }, () => db.$transaction((tx) => nextReceiptNo(tx, lhr))));
    expect(new Set(nos).size).toBe(50);
    expect([...nos].sort()).toEqual(Array.from({ length: 50 }, (_, i) => `LHR-${String(i + 1).padStart(6, "0")}`));
  });
  it("each branch has its own sequence", async () => {
    expect(await db.$transaction((tx) => nextReceiptNo(tx, fsd))).toBe("FSD-000001");
  });
  it("a failed sale does not use up a number", async () => {
    await expect(
      db.$transaction(async (tx) => {
        await nextReceiptNo(tx, fsd);
        throw new Error("payment failed");
      }),
    ).rejects.toThrow("payment failed");
    expect(await db.$transaction((tx) => nextReceiptNo(tx, fsd))).toBe("FSD-000002");
  });
  it("inactive branches cannot issue receipts", async () => {
    await db.branch.update({ where: { id: fsd }, data: { isActive: false } });
    await expect(db.$transaction((tx) => nextReceiptNo(tx, fsd))).rejects.toThrow("BRANCH_NOT_ACTIVE");
  });
});
