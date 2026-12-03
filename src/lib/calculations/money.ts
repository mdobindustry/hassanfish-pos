import Decimal from "decimal.js";

/**
 * All money and quantity arithmetic goes through decimal.js — never JavaScript floats.
 * Money is held to 2 decimal places, quantities (weights) to 3.
 */
Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

export { Decimal };
export type Num = Decimal.Value;

export const d = (v: Num | null | undefined) => new Decimal(v ?? 0);
export const money = (v: Num) => new Decimal(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
export const qty = (v: Num) => new Decimal(v).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);

/** Line amount = quantity × unit price, rounded to paisa (2 dp). */
export function lineAmount(quantity: Num, unitPrice: Num): Decimal {
  return money(qty(quantity).times(unitPrice));
}

export type RoundingRule = "NONE" | "NEAREST_1" | "NEAREST_5" | "NEAREST_10";

/** Rounds a payable total to the configured step (half-up). Returns the rounded total. */
export function roundTotal(total: Num, rule: RoundingRule): Decimal {
  const t = money(total);
  const step = rule === "NEAREST_1" ? 1 : rule === "NEAREST_5" ? 5 : rule === "NEAREST_10" ? 10 : 0;
  if (!step) return t;
  return t.dividedBy(step).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).times(step).toDecimalPlaces(2);
}

/** "Rs 1,400" / "Rs 1,400.50" — Pakistani grouping is not used on receipts (keeps 58 mm lines short). */
export function formatRs(v: Num, opts: { symbol?: boolean } = {}): string {
  const m = money(v);
  const neg = m.isNegative();
  const [int, frac] = m.abs().toFixed(2).split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const body = frac === "00" ? grouped : `${grouped}.${frac}`;
  return `${neg ? "-" : ""}${opts.symbol === false ? "" : "Rs "}${body}`;
}

/** Quantity for display: trailing zeros removed (1.750 → 1.75, 2.000 → 2). */
export function formatQty(v: Num): string {
  return qty(v).toFixed(3).replace(/\.?0+$/, "");
}
