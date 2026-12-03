export type RawSearchParams = Record<string, string | string[] | undefined>;

/** First value of a query param, trimmed and length-limited. */
export function param(sp: RawSearchParams, key: string, max = 100): string | undefined {
  const v = sp[key];
  const s = (Array.isArray(v) ? v[0] : v)?.trim();
  return s ? s.slice(0, max) : undefined;
}

export function pageParam(sp: RawSearchParams): number {
  const n = Number(param(sp, "page", 6));
  return Number.isInteger(n) && n > 0 && n < 10000 ? n : 1;
}

/** Builds a query string, dropping empty values. */
export function qs(values: Record<string, string | number | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) if (v !== undefined && v !== "" && v !== 1) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}
