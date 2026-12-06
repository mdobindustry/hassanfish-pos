import { param, type RawSearchParams } from "@/lib/search-params";
import { reportRange, type ReportRange } from "@/features/reports/period";

/** Reads the purchase filter values. Period "all" (or none, when allowed) means no date limit. */
export function purchaseParams(sp: RawSearchParams, defaultPeriod: "all" | "monthly" = "all") {
  const values = {
    q: param(sp, "q", 60) ?? "",
    item: param(sp, "item", 40) ?? "",
    supplier: param(sp, "supplier", 60) ?? "",
    period: param(sp, "period", 10) ?? defaultPeriod,
    date: param(sp, "date", 10) ?? "",
    month: param(sp, "month", 7) ?? "",
    from: param(sp, "from", 10) ?? "",
    to: param(sp, "to", 10) ?? "",
    status: param(sp, "status", 10) ?? "active",
  };
  const range: ReportRange | null = values.period === "all" ? null : reportRange(values);
  if (range) Object.assign(values, { period: range.period, date: range.date, month: range.month, from: range.fromDay, to: range.toDay });
  const status = (["active", "voided", "all"] as const).find((s) => s === values.status) ?? "active";
  return { values, range, status };
}
