import { describe, expect, it } from "vitest";
import { ascii, escpos, receiptLines, slipLines, twoCol, wrap, type ReceiptData } from "@/features/printing/receipt-text";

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

describe("delivery slip text", () => {
  const s = {
    storeName: "Hassan Fish Store",
    branchName: "Lahore Main",
    orderNo: "LHR-D00012",
    dateTime: "04-Dec-2026, 6:10 pm",
    service: "Bykea",
    customerName: "Ayesha Khan",
    customerPhone: "0300 1234567",
    receiverPhone: "0321 7654321",
    address: "House 12, Street 4, Shaukat Town, near the green mosque, Lahore",
    locationUrl: "https://maps.app.goo.gl/AbCdEf123",
    riderName: "Imran",
    riderPhone: "0333 1112223",
    riderVehicle: "LEA-1234",
    pickupAddress: "Lahore Main, Ghazi Road",
    pickupLocationUrl: "https://maps.app.goo.gl/Shop1",
    items: [{ name: "Rahu Fish", qty: "1.5", unit: "kg", amount: "1,200" }],
    total: "2,100",
    paymentStatus: "COLLECT" as const,
    paymentMethod: "Cash",
  };
  it("has customer, phones, address, link, items, amount to collect; fits the paper", async () => {
    const { slipLines } = await import("@/features/printing/receipt-text");
    for (const w of [32, 48] as const) {
      const lines = slipLines(s, w);
      for (const l of lines) expect(l.text.length).toBeLessThanOrEqual(w);
      const t = lines.map((l) => l.text).join(" "); // wrapped lines joined back
      for (const part of ["LHR-D00012", "Bykea", "Ayesha Khan", "0300 1234567", "Receiver: 0321 7654321", "Shaukat Town", "Rahu Fish", "COLLECT Rs 2,100", "RIDER", "Imran", "0333 1112223", "LEA-1234", "PICKUP FROM", "Ghazi Road"]) expect(t).toContain(part);
      expect(lines.map((l) => l.text).join("")).toContain("https://maps.app.goo.gl/AbCdEf123"); // long links wrap mid-word
      expect(lines.some((l) => l.qr === s.locationUrl)).toBe(true);
      expect(lines.filter((l) => l.qr).length).toBe(1); // only the customer's location as QR
    }
  });
  it("encodes the location as an ESC/POS QR code", async () => {
    const { slipLines } = await import("@/features/printing/receipt-text");
    const bytes = [...escpos(slipLines(s, 32))];
    const store = bytes.findIndex((b, i) => b === 0x1d && bytes[i + 1] === 0x28 && bytes[i + 2] === 0x6b && bytes[i + 5] === 0x31 && bytes[i + 6] === 0x50);
    expect(store).toBeGreaterThan(0);
    expect(String.fromCharCode(...bytes.slice(store + 8, store + 8 + s.locationUrl.length))).toBe(s.locationUrl);
  });
});

describe("rider slip payment section", () => {
  const base = { storeName: "Hassan Fish Store", branchName: "Lahore", orderNo: "LHR-D00001", dateTime: "now", service: "Bykea", customerName: "A", customerPhone: "0300", address: "Lahore", items: [{ name: "Rahu", qty: "1", unit: "kg", amount: "2,500" }], total: "2,500" };
  it("COD: product amount, fare, total to collect, cash on delivery, unpaid", () => {
    const t = slipLines({ ...base, paymentStatus: "COLLECT", paymentMethod: "Cash on Delivery", cod: true, deliveryFare: "200", collect: "2,700" }, 32).map((l) => l.text).join("\n");
    for (const s of ["Product total", "Delivery fare", "TOTAL TO COLLECT Rs", "2,700", "Payment: Cash on Delivery", "Status: COD - UNPAID", "COLLECT Rs 2,700"]) expect(t).toContain(s);
  });
  it("advance paid: product already paid, method, PAID, fare, collect only the fare", () => {
    const t = slipLines({ ...base, paymentStatus: "PAID", paymentMethod: "Bank transfer", cod: false, deliveryFare: "200", collect: "200" }, 32).map((l) => l.text).join("\n");
    for (const s of ["(ALREADY PAID)", "Payment: Bank transfer", "Status: PAID", "Delivery fare", "COLLECT ONLY Rs 200"]) expect(t).toContain(s);
    expect(t).not.toContain("2,700");
  });
  it("advance paid with no fare: nothing to collect", () => {
    const t = slipLines({ ...base, paymentStatus: "PAID", paymentMethod: "JazzCash", cod: false, deliveryFare: "0", collect: "0" }, 32).map((l) => l.text).join("\n");
    expect(t).toContain("NOTHING TO COLLECT");
  });
  it("phone-only order: no name or address lines, phone in bold, pickup still printed", () => {
    const lines = slipLines({ ...base, customerName: "", address: "", pickupAddress: "Hassan Fish Store, Ghazi Road", paymentStatus: "COLLECT", paymentMethod: "Cash on Delivery", cod: true, deliveryFare: "200", collect: "2,700" }, 32);
    const i = lines.findIndex((l) => l.text === "DELIVER TO");
    expect(lines[i + 1]).toMatchObject({ text: "Phone: 0300", bold: true });
    expect(lines[i + 2].text).toBe("-".repeat(32)); // no empty name / address lines
    expect(lines.some((l) => l.text.includes("Ghazi Road"))).toBe(true);
  });
});
