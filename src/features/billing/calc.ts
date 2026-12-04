import { Decimal, d, lineAmount, money, qty, roundTotal, type RoundingRule } from "@/lib/calculations/money";
import type { PaymentMethodKey } from "@/lib/payment-methods";

/**
 * Bill arithmetic shared by the till (live totals) and the server (authoritative totals).
 * The server always recomputes from database prices; client numbers are never trusted.
 */
export type CalcLine = { quantity: string; unitPrice: string };
export type BillDiscount = { type: "AMOUNT" | "PERCENT"; value: string } | null;

export type BillTotals = {
  lineTotals: Decimal[];
  subtotal: Decimal;
  discount: Decimal;
  tax: Decimal;
  rounding: Decimal;
  grandTotal: Decimal;
};

export function computeBill(lines: CalcLine[], discount: BillDiscount, opts: { taxPercent: number; rounding: RoundingRule }): BillTotals {
  const lineTotals = lines.map((l) => lineAmount(l.quantity, l.unitPrice));
  const subtotal = money(lineTotals.reduce((a, b) => a.plus(b), d(0)));
  let disc = d(0);
  if (discount) {
    const v = d(discount.value);
    disc = discount.type === "PERCENT" ? money(subtotal.times(Decimal.min(Decimal.max(v, 0), 100)).dividedBy(100)) : money(Decimal.max(v, 0));
    disc = Decimal.min(disc, subtotal);
  }
  const taxable = subtotal.minus(disc);
  const tax = opts.taxPercent > 0 ? money(taxable.times(opts.taxPercent).dividedBy(100)) : d(0);
  const before = money(taxable.plus(tax));
  const grandTotal = roundTotal(before, opts.rounding);
  return { lineTotals, subtotal, discount: disc, tax, rounding: grandTotal.minus(before), grandTotal };
}

export type PayLine = { method: PaymentMethodKey; amount: string };

/**
 * Validates tendered payments against the total. Only cash can be over-tendered (giving change);
 * non-cash amounts may not exceed what is still due.
 */
export function settle(grandTotal: Decimal, payments: PayLine[]): { ok: true; paid: Decimal; change: Decimal } | { ok: false; reason: string } {
  if (payments.length === 0) return { ok: false, reason: "Add a payment." };
  if (payments.some((p) => !(d(p.amount).greaterThan(0)))) return { ok: false, reason: "Payment amounts must be more than zero." };
  const nonCash = money(payments.filter((p) => p.method !== "CASH").reduce((a, p) => a.plus(p.amount), d(0)));
  const cash = money(payments.filter((p) => p.method === "CASH").reduce((a, p) => a.plus(p.amount), d(0)));
  if (nonCash.greaterThan(grandTotal)) return { ok: false, reason: "Card/bank/wallet payments cannot be more than the bill." };
  const paid = nonCash.plus(cash);
  if (paid.lessThan(grandTotal)) return { ok: false, reason: `Still due: ${grandTotal.minus(paid).toFixed(2)}` };
  return { ok: true, paid, change: paid.minus(grandTotal) };
}

/** Quantity rules: weight items up to 3 decimals, count items whole numbers; 0 < q ≤ 9,999. */
export function validQuantity(input: string, allowDecimal: boolean): string | null {
  const s = input.trim();
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const raw = d(s);
  if (raw.decimalPlaces() > 3) return null; // never silently round a weight
  if (!allowDecimal && !raw.isInteger()) return null;
  const q = qty(raw);
  if (q.lessThanOrEqualTo(0) || q.greaterThan(9999)) return null;
  return q.toFixed(3);
}
