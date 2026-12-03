import { describe, expect, it } from "vitest";
import { formatQty, formatRs, lineAmount, money, roundTotal } from "@/lib/calculations/money";

describe("money arithmetic", () => {
  it("weight × rate is exact (no float errors)", () => {
    expect(lineAmount("1.75", "800").toFixed(2)).toBe("1400.00");
    expect(lineAmount("1.5", "800").toFixed(2)).toBe("1200.00");
    expect(lineAmount("0.333", "999.99").toFixed(2)).toBe("333.00"); // 332.99667 → 333.00
    expect(lineAmount("2", "450").toFixed(2)).toBe("900.00");
    // The classic float trap: 0.1 + 0.2
    expect(money("0.1").plus("0.2").toFixed(2)).toBe("0.30");
    expect(lineAmount("1.005", "100").toFixed(2)).toBe("100.50");
  });
  it("rounds the payable total by rule, half-up", () => {
    expect(roundTotal("2099.50", "NEAREST_1").toFixed(2)).toBe("2100.00");
    expect(roundTotal("2099.49", "NEAREST_1").toFixed(2)).toBe("2099.00");
    expect(roundTotal("2102.50", "NEAREST_5").toFixed(2)).toBe("2105.00");
    expect(roundTotal("2104", "NEAREST_10").toFixed(2)).toBe("2100.00");
    expect(roundTotal("2099.49", "NONE").toFixed(2)).toBe("2099.49");
  });
  it("formats rupees and quantities for receipts", () => {
    expect(formatRs("1400")).toBe("Rs 1,400");
    expect(formatRs("1234567.5")).toBe("Rs 1,234,567.50");
    expect(formatRs("-100")).toBe("-Rs 100");
    expect(formatQty("1.750")).toBe("1.75");
    expect(formatQty("2.000")).toBe("2");
  });
});
