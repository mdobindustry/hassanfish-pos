import { UNIT_LABEL, type UnitKey } from "@/features/catalog/schema";
import { d, formatQty, type Num } from "@/lib/calculations/money";

/** Units the admin may type a quantity in, for an item sold in `unit`. Stock is always kept in the product's own unit. */
export function entryUnits(unit: UnitKey, unitLabel?: string | null): { key: string; label: string; factor: string }[] {
  if (unit === "KG") return [{ key: "KG", label: "kg", factor: "1" }, { key: "G", label: "g", factor: "0.001" }];
  if (unit === "GRAM") return [{ key: "G", label: "g", factor: "1" }, { key: "KG", label: "kg", factor: "1000" }];
  if (unit === "DOZEN") return [{ key: "DOZEN", label: "doz", factor: "1" }];
  return [{ key: unit, label: unit === "CUSTOM" ? unitLabel || "unit" : unit === "PIECE" ? "pcs" : UNIT_LABEL[unit], factor: "1" }];
}

/** Converts a typed quantity to the product's unit. */
export function toBaseUnit(qty: Num, unit: UnitKey, entryUnit: string | undefined) {
  const u = entryUnits(unit).find((x) => x.key === entryUnit) ?? entryUnits(unit)[0];
  return d(qty).times(u.factor);
}

export const unitText = (unit: UnitKey, unitLabel?: string | null) => (unit === "CUSTOM" ? unitLabel || "" : unit === "PIECE" ? "pcs" : UNIT_LABEL[unit]);

/** "35 pcs", "12.5 kg", "-2 kg". */
export function stockQty(v: Num, unit: UnitKey, unitLabel?: string | null) {
  const u = unitText(unit, unitLabel);
  return `${formatQty(d(v).toFixed(3))}${u ? ` ${u}` : ""}`;
}
