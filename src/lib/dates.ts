/** Pakistan Standard Time is UTC+5 all year (no daylight saving). */
const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
export const TIME_ZONE = "Asia/Karachi";

/** Start of the given day in Pakistan, as a UTC Date. */
export function startOfPktDay(at = new Date()): Date {
  const local = new Date(at.getTime() + PKT_OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - PKT_OFFSET_MS);
}

export const dateTime = new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE });
export const dateOnly = new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeZone: TIME_ZONE });

/** The calendar date in Pakistan as "YYYY-MM-DD" (used for "not available today" on the Daily Menu). */
export function pktDate(at = new Date()): string {
  return new Date(at.getTime() + PKT_OFFSET_MS).toISOString().slice(0, 10);
}
