/** Report periods in Pakistan time (UTC+5, no daylight saving). All ranges are [from, to). */
export const REPORT_PERIODS = ["daily", "date", "weekly", "monthly", "custom"] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];
export const PERIOD_LABEL: Record<ReportPeriod, string> = { daily: "Daily (today)", date: "Date-wise (one day)", weekly: "Weekly (7 days)", monthly: "Monthly", custom: "Custom date range" };

const PKT = 5 * 3600_000;
const DAY = 86400_000;
const isDay = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const isMonth = (s?: string) => !!s && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
/** Midnight (PKT) of a YYYY-MM-DD day, as a UTC instant. */
const startOf = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) - PKT);
};
/** YYYY-MM-DD of an instant in PKT. */
export const pktDay = (t: Date) => new Date(t.getTime() + PKT).toISOString().slice(0, 10);
const nice = (t: Date) => new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Karachi" }).format(t);

export type ReportRange = { period: ReportPeriod; from: Date; to: Date; label: string; title: string; days: number; date: string; month: string; fromDay: string; toDay: string };

/** Turns the filter values into an exact range. Bad or missing values fall back to today / this month. */
export function reportRange(v: { period?: string; date?: string; month?: string; from?: string; to?: string }, now = new Date()): ReportRange {
  const period: ReportPeriod = (REPORT_PERIODS as readonly string[]).includes(v.period ?? "") ? (v.period as ReportPeriod) : "daily";
  const today = pktDay(now);
  const date = isDay(v.date) ? v.date! : today;
  const month = isMonth(v.month) ? v.month! : today.slice(0, 7);
  let from: Date;
  let to: Date;
  let title: string;
  if (period === "daily" || period === "date") {
    from = startOf(period === "daily" ? today : date);
    to = new Date(from.getTime() + DAY);
    title = period === "daily" ? "Daily report" : "Date-wise report";
  } else if (period === "weekly") {
    to = new Date(startOf(date).getTime() + DAY);
    from = new Date(to.getTime() - 7 * DAY);
    title = "Weekly report";
  } else if (period === "monthly") {
    const [y, m] = month.split("-").map(Number);
    from = new Date(Date.UTC(y, m - 1, 1) - PKT);
    to = new Date(Date.UTC(y, m, 1) - PKT);
    title = "Monthly report";
  } else {
    let a = isDay(v.from) ? v.from! : isDay(v.to) ? v.to! : today;
    let b = isDay(v.to) ? v.to! : a;
    if (a > b) [a, b] = [b, a];
    from = startOf(a);
    to = new Date(startOf(b).getTime() + DAY);
    title = "Custom date range report";
  }
  const last = new Date(to.getTime() - DAY);
  const days = Math.round((to.getTime() - from.getTime()) / DAY);
  const label =
    period === "monthly"
      ? new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "Asia/Karachi" }).format(from)
      : days === 1
        ? nice(from)
        : `${nice(from)} – ${nice(last)}`;
  return { period, from, to, label, title, days, date, month, fromDay: pktDay(from), toDay: pktDay(last) };
}

/** Trend grouping: by day for short ranges, by week up to ~4 months, else by month (unless chosen). */
export function trendUnit(days: number, chosen?: string): "day" | "week" | "month" {
  if (chosen === "day" || chosen === "week" || chosen === "month") return chosen;
  return days <= 31 ? "day" : days <= 124 ? "week" : "month";
}
