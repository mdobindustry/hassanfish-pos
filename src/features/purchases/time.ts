/** Instant → "YYYY-MM-DDTHH:mm" in Pakistan time, for <input type="datetime-local">. */
export const pktInput = (t: Date = new Date()) => new Date(t.getTime() + 5 * 3600_000).toISOString().slice(0, 16);
