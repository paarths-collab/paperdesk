// Safe readers for rows that come from a file, another device or an older version: the value when it has
// the right type, else a default.
export const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);
export const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
export const bool = (v: unknown, d = false) => (typeof v === "boolean" ? v : d);
export const obj = (v: unknown): Record<string, any> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : {});
/** A whole number of zero or more. */
export const count = (v: unknown) => Math.max(0, Math.round(num(v)));
export const oneOf = <T extends string>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
/** A number kept between two limits, or the default when it isn't a number. */
export const between = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
/** Binary search: the first i from lo up to hi where ok(i) holds, for ok false…false true…true (hi when it never does). */
export function firstWhere(lo: number, hi: number, ok: (i: number) => boolean): number {
  while (lo < hi) { const m = (lo + hi) >> 1; if (ok(m)) hi = m; else lo = m + 1; }
  return lo;
}
