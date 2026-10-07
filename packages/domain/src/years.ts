// Historical years. The data uses historical numbering (-500 = 500 BCE, 1 = 1 CE) and there is no year 0: 1 BCE is followed
// directly by 1 CE. Arithmetic goes through astronomical numbering (1 BCE = 0, 2 BCE = -1), where ordinary subtraction works.
import type { HYear } from "./types.ts";

export class YearError extends Error {}

export function assertYear(y: number): HYear {
  if (!Number.isInteger(y)) throw new YearError(`year must be an integer, got ${y}`);
  if (y === 0) throw new YearError("there is no year 0: 1 BCE is followed by 1 CE");
  return y;
}

/** historical -> astronomical: -1 (1 BCE) -> 0, -500 -> -499, 14 -> 14 */
export const toAstro = (y: HYear) => (assertYear(y) < 0 ? y + 1 : y);
/** astronomical -> historical: 0 -> -1 (1 BCE) */
export function fromAstro(a: number): HYear {
  if (!Number.isInteger(a)) throw new YearError(`astronomical year must be an integer, got ${a}`);
  return a <= 0 ? a - 1 : a;
}
/** Elapsed years from a to b (b - a), correct across the BCE/CE boundary: yearsBetween(-1, 1) = 1. */
export const yearsBetween = (a: HYear, b: HYear) => toAstro(b) - toAstro(a);
/** Add n years, skipping the non-existent year 0. */
export const addYears = (y: HYear, n: number) => fromAstro(toAstro(y) + n);
/** a <= y <= b on the historical calendar (works because the mapping is monotonic). */
export const within = (y: HYear, a: HYear, b: HYear) => toAstro(a) <= toAstro(y) && toAstro(y) <= toAstro(b);

/** "500 BCE", "1 BCE", "14 CE"; c. and ranges via formatSpan */
export function formatYear(y: HYear, opts: { era?: "always" | "auto" } = {}): string {
  assertYear(y);
  if (y < 0) return `${(-y).toLocaleString("en-US")} BCE`;
  return opts.era === "auto" && y > 1000 ? String(y) : `${y} CE`;
}
export function formatSpan(a: HYear, b?: HYear, unc?: number): string {
  const c = unc ? "c. " : "";
  if (b === undefined) return `${c}${formatYear(a)}`;
  if (a < 0 && b < 0) return `${c}${(-a).toLocaleString("en-US")}-${(-b).toLocaleString("en-US")} BCE`;
  if (a > 0 && b > 0) return `${c}${a}-${b} CE`;
  return `${c}${formatYear(a)} - ${formatYear(b)}`;
}

/** Parse "500 BCE", "500 BC", "-500", "AD 14", "14 CE", "14". Throws on year 0. */
export function parseYear(s: string): HYear {
  const t = s.trim().toUpperCase().replace(/,/g, "");
  let m = /^(-?\d+)$/.exec(t);
  if (m) return assertYear(Number(m[1]));
  m = /^(\d+)\s*(BCE|BC)$/.exec(t);
  if (m) return assertYear(-Number(m[1]));
  m = /^(?:AD\s*(\d+)|(\d+)\s*(CE|AD))$/.exec(t);
  if (m) return assertYear(Number(m[1] ?? m[2]));
  throw new YearError(`cannot read "${s}" as a year`);
}

// ---------- the scrubber's non-linear scale ----------
// 12,000 years on one slider: older millennia are compressed (log of years before 2100), so 10,000 BCE, 500 BCE and the
// modern era all get usable room. u in [0, 1] maps to a continuous astronomical year.
export const SCALE = { min: -9999 /* 10,000 BCE astronomical */, max: 2025, anchor: 2100 };
export function uToAstro(u: number): number {
  const a = Math.log(SCALE.anchor - SCALE.min), b = Math.log(SCALE.anchor - SCALE.max);
  return Math.min(SCALE.max, Math.max(SCALE.min, SCALE.anchor - Math.exp(a + (b - a) * Math.min(1, Math.max(0, u)))));
}
export function astroToU(x: number): number {
  const a = Math.log(SCALE.anchor - SCALE.min), b = Math.log(SCALE.anchor - SCALE.max);
  return (Math.log(SCALE.anchor - Math.min(SCALE.max, Math.max(SCALE.min, x))) - a) / (b - a);
}
/** Continuous astronomical time -> the historical year it falls in (floor), never 0. */
export const astroFloorToYear = (x: number) => fromAstro(Math.floor(x));
