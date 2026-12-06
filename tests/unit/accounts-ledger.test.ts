import { describe, expect, it } from "vitest";
import { accountBalance, buildStatement, orderPayStates, type LedgerOrder, type LedgerPayment } from "@/features/accounts/ledger-calc";
import { presetRange } from "@/features/accounts/format";

const t = (s: string) => new Date(`${s}T10:00:00Z`);
const o = (id: string, day: string, total: string, status: LedgerOrder["status"] = "FULFILLED"): LedgerOrder => ({ id, number: Number(id.replace(/\D/g, "")), day, createdAt: t(day), total, status });
const p = (id: string, day: string, amount: string, voided = false): LedgerPayment => ({ id, number: Number(id.replace(/\D/g, "")), day, createdAt: t(day), amount, method: "CASH", voided });

describe("account ledger maths", () => {
  const orders = [o("o1", "2026-11-01", "10000"), o("o2", "2026-11-10", "5000"), o("o3", "2026-11-20", "3000", "PENDING"), o("o4", "2026-11-25", "8000", "CANCELLED"), o("o5", "2026-12-02", "2500")];
  const payments = [p("p1", "2026-11-05", "6000"), p("p2", "2026-11-28", "4000"), p("p3", "2026-11-29", "999", true)];

  it("balance = previous balance + delivered orders − payments (pending, cancelled and voided are ignored)", () => {
    const b = accountBalance("2000", orders, payments);
    expect(b.purchases.toFixed(2)).toBe("17500.00");
    expect(b.paid.toFixed(2)).toBe("10000.00");
    expect(b.balance.toFixed(2)).toBe("9500.00");
  });

  it("statement for a date range carries the earlier balance forward and runs the balance per entry", () => {
    const s = buildStatement("2000", orders, payments, "2026-11-06", "2026-11-30");
    expect(s.previous.toFixed(2)).toBe("6000.00"); // 2000 + 10000 − 6000
    expect(s.entries.map((e) => e.id)).toEqual(["o2", "p2"]);
    expect(s.entries.map((e) => e.balance.toFixed(2))).toEqual(["11000.00", "7000.00"]);
    expect(s.purchases.toFixed(2)).toBe("5000.00");
    expect(s.paid.toFixed(2)).toBe("4000.00");
    expect(s.closing.toFixed(2)).toBe("7000.00");
    const all = buildStatement("2000", orders, payments, null, null);
    expect(all.closing.toFixed(2)).toBe("9500.00");
    expect(all.previous.toFixed(2)).toBe("2000.00");
  });

  it("same-day entries keep the order they were recorded in", () => {
    const s = buildStatement("0", [{ ...o("o1", "2026-11-01", "500"), createdAt: new Date("2026-11-01T12:00:00Z") }], [{ ...p("p1", "2026-11-01", "500"), createdAt: new Date("2026-11-01T09:00:00Z") }], null, null);
    expect(s.entries.map((e) => [e.id, e.balance.toFixed(2)])).toEqual([
      ["p1", "-500.00"],
      ["o1", "0.00"],
    ]);
  });

  it("payments clear the oldest dues first (previous balance, then orders by date)", () => {
    const st = orderPayStates("2000", orders, payments);
    // 10000 received: 2000 clears the previous balance, 8000 goes to o1 (10000) → partly paid
    expect(st.get("o1")?.state).toBe("PARTLY");
    expect(st.get("o1")?.due.toFixed(2)).toBe("2000.00");
    expect(st.get("o2")?.state).toBe("UNPAID");
    expect(st.get("o3")?.state).toBe("NONE");
    expect(st.get("o4")?.state).toBe("NONE");
    const paidUp = orderPayStates("0", orders, [...payments, p("p4", "2026-12-03", "20000")]);
    expect([...paidUp.values()].filter((x) => x.state !== "NONE").every((x) => x.state === "PAID")).toBe(true);
    // An opening advance pays for the first order
    expect(orderPayStates("-10000", [o("o1", "2026-11-01", "10000")], []).get("o1")?.state).toBe("PAID");
  });
});

describe("report date presets", () => {
  it("resolve to inclusive day ranges", () => {
    expect(presetRange("today", undefined, undefined, "2026-12-06")).toMatchObject({ from: "2026-12-06", to: "2026-12-06" });
    expect(presetRange("yesterday", undefined, undefined, "2026-12-01")).toMatchObject({ from: "2026-11-30", to: "2026-11-30" });
    expect(presetRange("week", undefined, undefined, "2026-12-06")).toMatchObject({ from: "2026-11-30", to: "2026-12-06" }); // Sunday → Monday 30 Nov
    expect(presetRange("month", undefined, undefined, "2026-12-06")).toMatchObject({ from: "2026-12-01", to: "2026-12-06" });
    expect(presetRange("lastMonth", undefined, undefined, "2026-03-15")).toMatchObject({ from: "2026-02-01", to: "2026-02-28" });
    expect(presetRange("custom", "2026-12-05", "2026-11-01", "2026-12-06")).toMatchObject({ from: "2026-11-01", to: "2026-12-05" });
    expect(presetRange("all")).toMatchObject({ from: null, to: null });
  });
});
