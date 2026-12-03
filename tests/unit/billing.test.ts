import { describe, expect, it } from "vitest";
import { computeBill, settle, validQuantity } from "@/features/billing/calc";
import { d } from "@/lib/calculations/money";

const none = { taxPercent: 0, rounding: "NONE" as const };

describe("bill calculation", () => {
  it("brief example: 1.5 kg fish @800 + 2 nuggets @450, Rs 100 off", () => {
    const t = computeBill([{ quantity: "1.5", unitPrice: "800" }, { quantity: "2", unitPrice: "450" }], { type: "AMOUNT", value: "100" }, none);
    expect(t.lineTotals.map((x) => x.toFixed(2))).toEqual(["1200.00", "900.00"]);
    expect(t.subtotal.toFixed(2)).toBe("2100.00");
    expect(t.discount.toFixed(2)).toBe("100.00");
    expect(t.grandTotal.toFixed(2)).toBe("2000.00");
  });
  it("1.75 kg @800 = 1,400", () => {
    expect(computeBill([{ quantity: "1.75", unitPrice: "800" }], null, none).grandTotal.toFixed(2)).toBe("1400.00");
  });
  it("percent discount, tax after discount, rounding to Rs 1", () => {
    const t = computeBill([{ quantity: "1.333", unitPrice: "750" }], { type: "PERCENT", value: "5" }, { taxPercent: 0, rounding: "NEAREST_1" });
    // 1.333 × 750 = 999.75 ; 5% = 49.99 (49.9875 → 49.99) ; 949.76 → 950
    expect(t.subtotal.toFixed(2)).toBe("999.75");
    expect(t.discount.toFixed(2)).toBe("49.99");
    expect(t.grandTotal.toFixed(2)).toBe("950.00");
    expect(t.rounding.toFixed(2)).toBe("0.24");
    const taxed = computeBill([{ quantity: "1", unitPrice: "1000" }], { type: "AMOUNT", value: "100" }, { taxPercent: 17, rounding: "NONE" });
    expect(taxed.tax.toFixed(2)).toBe("153.00");
    expect(taxed.grandTotal.toFixed(2)).toBe("1053.00");
  });
  it("discount never exceeds the subtotal", () => {
    expect(computeBill([{ quantity: "1", unitPrice: "50" }], { type: "AMOUNT", value: "500" }, none).grandTotal.toFixed(2)).toBe("0.00");
  });
});

describe("payments", () => {
  it("cash change, split payments, and refusals", () => {
    const r = settle(d("2000"), [{ method: "CASH", amount: "5000" }]);
    expect(r.ok && r.change.toFixed(2)).toBe("3000.00");
    const s = settle(d("2000"), [{ method: "MOBILE_WALLET", amount: "1500" }, { method: "CASH", amount: "1000" }]);
    expect(s.ok && s.change.toFixed(2)).toBe("500.00");
    expect(settle(d("2000"), [{ method: "CARD", amount: "2500" }]).ok).toBe(false);
    expect(settle(d("2000"), [{ method: "CASH", amount: "1999.99" }]).ok).toBe(false);
    expect(settle(d("2000"), [{ method: "CASH", amount: "0" }]).ok).toBe(false);
  });
});

describe("quantity", () => {
  it("weights allow 3 decimals, counts whole numbers only", () => {
    expect(validQuantity("1.75", true)).toBe("1.750");
    expect(validQuantity("1.7505", true)).toBeNull();
    expect(validQuantity("2", false)).toBe("2.000");
    expect(validQuantity("1.5", false)).toBeNull();
    expect(validQuantity("0", true)).toBeNull();
    expect(validQuantity("-1", true)).toBeNull();
    expect(validQuantity("abc", true)).toBeNull();
  });
});
