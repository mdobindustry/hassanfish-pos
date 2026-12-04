import { param, type RawSearchParams } from "@/lib/search-params";
import { periodRange } from "./report";

/** Report filters from the URL (period presets in Pakistan time). */
export function reportParams(sp: RawSearchParams) {
  const v = {
    branch: param(sp, "branch", 40),
    period: param(sp, "period", 10),
    from: param(sp, "from", 10),
    to: param(sp, "to", 10),
    category: param(sp, "category", 40),
    q: param(sp, "q", 60),
    type: param(sp, "type", 20),
  };
  const range = periodRange(v.period === "custom" ? undefined : v.period, v.period && v.period !== "custom" ? undefined : v.from, v.period && v.period !== "custom" ? undefined : v.to);
  return { v, range, hasPeriod: !!(range.from || range.to) };
}
