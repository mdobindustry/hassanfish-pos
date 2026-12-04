import { d, money, type Num } from "@/lib/calculations/money";
import type { PaymentMethodKey } from "@/lib/payment-methods";

/**
 * How the customer pays for a delivery order (client-safe).
 * COD: the rider collects the products and the fare. The others: the products are already paid, so the rider collects the fare only.
 */
export const PAY_MODES = ["COD", "BANK_TRANSFER", "EASYPAISA", "JAZZCASH", "CASH_PAID"] as const;
export type PayMode = (typeof PAY_MODES)[number];

export const PAY_MODE: Record<PayMode, { label: string; hint: string; method: PaymentMethodKey; status: "PAID" | "COLLECT" }> = {
  COD: { label: "Cash on delivery", hint: "Rider collects order + fare", method: "CASH", status: "COLLECT" },
  BANK_TRANSFER: { label: "Bank transfer", hint: "Order paid in advance", method: "BANK_TRANSFER", status: "PAID" },
  EASYPAISA: { label: "EasyPaisa", hint: "Order paid in advance", method: "EASYPAISA", status: "PAID" },
  JAZZCASH: { label: "JazzCash", hint: "Order paid in advance", method: "JAZZCASH", status: "PAID" },
  CASH_PAID: { label: "Cash at shop", hint: "Order paid at the counter", method: "CASH", status: "PAID" },
};

/** Maps a saved method/status back to the mode (for display). */
export function payModeOf(method: string, status: string): PayMode | null {
  if (status === "COLLECT") return "COD";
  for (const m of PAY_MODES) if (PAY_MODE[m].status === status && PAY_MODE[m].method === method) return m;
  return null;
}

/** Accepted fare text: whole rupees or up to 2 decimals, at most Rs 99,999. */
export const FARE_RE = /^\d{1,5}(\.\d{1,2})?$/;

/**
 * What the rider must collect from the customer.
 * Cash on delivery → order total + fare. Order already paid (or to be settled later) → fare only; products are never charged twice.
 */
export function collectAmount(cashOnDelivery: boolean, orderTotal: Num, fare: Num) {
  return money(cashOnDelivery ? d(orderTotal).plus(d(fare)) : d(fare));
}
