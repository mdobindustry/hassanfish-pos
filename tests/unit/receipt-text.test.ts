import { describe, expect, it } from "vitest";
import { ascii, escpos, receiptLines, twoCol, wrap, type ReceiptData } from "@/features/printing/receipt-text";

const r: ReceiptData = {
  storeName: "Hassan Fish Store",
  branchName: "Lahore Main",
  branchPhone: "+92 306 0652267",
  footer: "Thank you for shopping!",
  receiptNo: "LHR-000123",
  dateTime: "04-Dec-2026, 5:10 pm",
  cashier: "Ali",
  items: [
    { name: "Rahu Fish", qty: "1.75", unit: "kg", rate: "800", amount: "1,400" },
    { name: "Chicken Nuggets (21 pcs) with a very long descriptive name", qty: "2", unit: "pkt", rate: "450", amount: "900" },
  ],
  subtotal: "2,300",
  discount: "100",
  total: "2,200",
  payments: [{ label: "Cash", amount: "5,000" }],
  change: "2,800",
};

describe("thermal receipt text", () => {
  it("every line fits the paper (32 / 48 characters)", () => {
    for (const w of [32, 48] as const) for (const l of receiptLines(r, w)) expect(l.text.length).toBeLessThanOrEqual(w);
  });
  it("puts amounts at the right edge and wraps long names", () => {
    expect(twoCol("TOTAL Rs", "2,200", 32)).toBe("TOTAL Rs                   2,200");
    expect(wrap("Chicken Nuggets (21 pcs) with a very long descriptive name", 32)).toEqual(["Chicken Nuggets (21 pcs) with a", "very long descriptive name"]);
    const text = receiptLines(r, 32).map((l) => l.text);
    const fish = text.find((t) => t.startsWith("  1.75kg x 800"))!;
    expect(fish).toHaveLength(32);
    expect(fish.endsWith(" 1,400")).toBe(true);
    expect(text).toContain("Discount                    -100");
  });
  it("removes characters the printer cannot print", () => {
    expect(ascii("رہو Rahu — 1×")).toBe("Rahu - 1x");
  });
  it("produces ESC/POS: init first, cut last when asked", () => {
    const b = escpos(receiptLines(r, 32), { cut: true });
    expect([...b.slice(0, 2)]).toEqual([0x1b, 0x40]);
    expect([...b.slice(-4)]).toEqual([0x1d, 0x56, 0x42, 0x00]);
    expect(b.every((x) => x < 256)).toBe(true);
  });
});
