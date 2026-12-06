import { describe, expect, it } from "vitest";
import { bulkQty, fromBase, purchaseNo, purchaseTotals, rawStockText, sameFamily, toBase, unitsLike } from "@/features/purchases/units";
import { userStatus } from "@/features/users/components/user-status";

describe("bulk purchase units and totals", () => {
  it("30 Mann × Rs 8,000 + Rs 2,000 expenses = Rs 242,000; 30 Mann = 1,200 kg", () => {
    const t = purchaseTotals("30", "8000", "2000");
    expect(t.subtotal.toFixed(2)).toBe("240000.00");
    expect(t.grandTotal.toFixed(2)).toBe("242000.00");
    expect(toBase("30", "MANN").toString()).toBe("1200");
    expect(fromBase("1000", "MANN").toString()).toBe("25");
    expect(toBase("500", "GRAM").toString()).toBe("0.5");
    expect(toBase("2", "DOZEN").toString()).toBe("24");
  });

  it("weights and counts never mix", () => {
    expect(sameFamily("MANN", "KG")).toBe(true);
    expect(sameFamily("MANN", "PCS")).toBe(false);
    expect(unitsLike("PCS")).toEqual(["PCS", "DOZEN"]);
  });

  it("formats quantities for people", () => {
    expect(bulkQty("1200.000", "KG")).toBe("1,200 kg");
    expect(bulkQty("12.5", "MANN")).toBe("12.5 mann");
    expect(bulkQty("-40", "KG")).toBe("-40 kg");
    expect(rawStockText("1000", "MANN")).toBe("25 mann (1,000 kg)");
    expect(rawStockText("36", "PCS")).toBe("36 pcs");
    expect(purchaseNo(12)).toBe("BP-000012");
  });
});

describe("user status", () => {
  const now = new Date("2026-12-06T12:00:00Z").getTime();
  const day = 86_400_000;
  it("Active / Inactive (30 days) / Deactivated / Deleted / Locked", () => {
    expect(userStatus({ active: true, deletedAt: null, lastLoginAt: new Date(now - day) }, now)).toBe("Active");
    expect(userStatus({ active: true, deletedAt: null, lastLoginAt: null, createdAt: new Date(now - day) }, now)).toBe("Active"); // new, not signed in yet
    expect(userStatus({ active: true, deletedAt: null, lastLoginAt: new Date(now - 40 * day) }, now)).toBe("Inactive");
    expect(userStatus({ active: false, deletedAt: null, lastLoginAt: null }, now)).toBe("Deactivated");
    expect(userStatus({ active: false, deletedAt: new Date(), lastLoginAt: null }, now)).toBe("Deleted");
    expect(userStatus({ active: true, deletedAt: null, lastLoginAt: new Date(now), locked: true }, now)).toBe("Locked");
  });
});
