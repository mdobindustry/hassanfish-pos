import { d, type Num } from "@/lib/calculations/money";

/** Units a bulk purchase can be entered in. Raw stock is kept in a base unit: kg for weights, pcs for counts. */
export const BULK_UNITS = ["MANN", "KG", "GRAM", "PCS", "DOZEN"] as const;
export type BulkUnitKey = (typeof BULK_UNITS)[number];

/** 1 Mann (maund) = 40 kg — the standard used in Pakistani mandis. */
export const KG_PER_MANN = 40;

export const BULK_UNIT_LABEL: Record<BulkUnitKey, string> = { MANN: "Mann (40 kg)", KG: "KG", GRAM: "Grams", PCS: "PCS (pieces)", DOZEN: "Dozen (12 pcs)" };
export const BULK_UNIT_SHORT: Record<BulkUnitKey, string> = { MANN: "mann", KG: "kg", GRAM: "g", PCS: "pcs", DOZEN: "doz" };

const FACTOR: Record<BulkUnitKey, string> = { MANN: String(KG_PER_MANN), KG: "1", GRAM: "0.001", PCS: "1", DOZEN: "12" };

/** Weight units share the base unit kg; count units share pcs. An item's stock can only use one family. */
export const unitFamily = (u: BulkUnitKey): "weight" | "count" => (u === "PCS" || u === "DOZEN" ? "count" : "weight");
export const baseUnitOf = (u: BulkUnitKey): "KG" | "PCS" => (unitFamily(u) === "weight" ? "KG" : "PCS");
export const sameFamily = (a: BulkUnitKey, b: BulkUnitKey) => unitFamily(a) === unitFamily(b);
export const unitsLike = (u: BulkUnitKey) => BULK_UNITS.filter((x) => sameFamily(x, u));

/** Quantity in `unit` → base unit (kg / pcs). */
export const toBase = (qty: Num, unit: BulkUnitKey) => d(qty).times(FACTOR[unit]);
/** Base unit (kg / pcs) → `unit`. */
export const fromBase = (base: Num, unit: BulkUnitKey) => d(base).dividedBy(FACTOR[unit]);

/** 1200.5 → "1,200.5" (thousands separators, up to 3 decimals, no trailing zeros). */
export function groupQty(v: Num) {
  const x = d(v).toDecimalPlaces(3);
  const [int, frac] = x.abs().toFixed(3).replace(/\.?0+$/, "").split(".");
  return `${x.isNegative() ? "-" : ""}${int.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${frac ? `.${frac}` : ""}`;
}

/** "30 mann", "1,200 kg". */
export const bulkQty = (v: Num, unit: BulkUnitKey) => `${groupQty(v)} ${BULK_UNIT_SHORT[unit]}`;

/** Stock in base units shown in the item's display unit, plus the base amount when they differ: "25 mann (1,000 kg)". */
export function rawStockText(base: Num, unit: BulkUnitKey) {
  const shown = bulkQty(fromBase(base, unit), unit);
  const b = baseUnitOf(unit);
  return unit === b ? shown : `${shown} (${bulkQty(base, b)})`;
}

/** Purchase money: subtotal = qty × rate, total = subtotal + expenses. Rounded to paisa. */
export function purchaseTotals(qty: Num, rate: Num, expenses: Num = 0) {
  const subtotal = d(qty).times(rate).toDecimalPlaces(2);
  const grandTotal = subtotal.plus(d(expenses)).toDecimalPlaces(2);
  return { subtotal, grandTotal };
}

export const purchaseNo = (n: number) => `BP-${String(n).padStart(6, "0")}`;
export const issueNo = (n: number) => `RI-${String(n).padStart(6, "0")}`;
