/** Client-safe helpers for hotel / restaurant accounts. */
import { TIME_ZONE } from "@/lib/dates";

export const accountNo = (n: number) => `HR-${String(n).padStart(4, "0")}`;
export const orderNo = (n: number) => `AO-${String(n).padStart(6, "0")}`;
export const paymentNo = (n: number) => `AP-${String(n).padStart(6, "0")}`;

export const ACCOUNT_KINDS = ["HOTEL", "RESTAURANT", "SHOP", "OTHER"] as const;
export type AccountKindKey = (typeof ACCOUNT_KINDS)[number];
export const KIND_LABEL: Record<AccountKindKey, string> = { HOTEL: "Hotel", RESTAURANT: "Restaurant", SHOP: "Shop / caterer", OTHER: "Other" };

export const ORDER_STATUS_LABEL: Record<string, string> = { PENDING: "Pending (not delivered)", FULFILLED: "Delivered", CANCELLED: "Cancelled" };
export const ORDER_STATUS_TONE: Record<string, "green" | "gray" | "amber" | "red" | "blue"> = { PENDING: "amber", FULFILLED: "green", CANCELLED: "gray" };

export type PayState = "PAID" | "PARTLY" | "UNPAID" | "NONE";
export const PAY_STATE_LABEL: Record<PayState, string> = { PAID: "Paid", PARTLY: "Partly paid", UNPAID: "Unpaid (credit)", NONE: "—" };
export const PAY_STATE_TONE: Record<PayState, "green" | "gray" | "amber" | "red" | "blue"> = { PAID: "green", PARTLY: "amber", UNPAID: "red", NONE: "gray" };

/** "2026-12-06" for today in Pakistan. */
export function todayPkt(at = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

export const isDay = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** A @db.Date value for a "YYYY-MM-DD" day. */
export const dayToDate = (s: string) => new Date(`${s}T00:00:00Z`);
/** "YYYY-MM-DD" of a @db.Date value. */
export const dateToDay = (dt: Date) => dt.toISOString().slice(0, 10);

/** "06 Dec 2026" for a "YYYY-MM-DD" day (no time-zone shift). */
export function niceDay(s: string | Date): string {
  const day = typeof s === "string" ? s : dateToDay(s);
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(dayToDate(day));
}

export function addDays(day: string, n: number): string {
  const t = dayToDate(day);
  t.setUTCDate(t.getUTCDate() + n);
  return dateToDay(t);
}

export type RangePreset = "today" | "yesterday" | "week" | "month" | "lastMonth" | "all" | "custom";
/** Resolves a report preset to an inclusive day range (week = Monday–today). */
export function presetRange(preset: string | undefined, from?: string, to?: string, today = todayPkt()): { preset: RangePreset; from: string | null; to: string | null } {
  switch (preset) {
    case "today":
      return { preset, from: today, to: today };
    case "yesterday": {
      const y = addDays(today, -1);
      return { preset, from: y, to: y };
    }
    case "week": {
      const dow = (dayToDate(today).getUTCDay() + 6) % 7; // Monday = 0
      return { preset, from: addDays(today, -dow), to: today };
    }
    case "lastMonth": {
      const t = dayToDate(today);
      const first = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - 1, 1));
      const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 0));
      return { preset, from: dateToDay(first), to: dateToDay(last) };
    }
    case "all":
      return { preset, from: null, to: null };
    case "custom":
      if (isDay(from) && isDay(to)) return from <= to ? { preset, from, to } : { preset, from: to, to: from };
      return { preset: "month", from: `${today.slice(0, 8)}01`, to: today };
    default:
      return { preset: "month", from: `${today.slice(0, 8)}01`, to: today };
  }
}
export const PRESET_LABEL: Record<RangePreset, string> = { today: "Today", yesterday: "Yesterday", week: "This week", month: "This month", lastMonth: "Last month", all: "All time", custom: "Custom" };
