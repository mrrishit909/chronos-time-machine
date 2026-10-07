// The state of the world at a moment: polities with their boundaries, cities with population estimates, events, routes, people.
// Boundaries are interpolated between keyframes only where the keyframe says the sources describe gradual change; otherwise the
// earlier keyframe holds until the next one (a step). Uncertainty travels with every geometry and estimate.
import type { Entity, HEvent, HYear, LonLat, PopRecord, Route, RoutePhase } from "./types.ts";
import { isActive, nameAt, type Index } from "./data.ts";
import { lerpRing, shrink } from "./geo.ts";
import { astroFloorToYear, toAstro, within } from "./years.ts";

export interface BoundaryPart { id: string; ring: LonLat[]; label?: string; mode: "fixed" | "morph" | "appearing" | "vanishing"; alpha: number }
export interface Boundary {
  polity: string;
  parts: BoundaryPart[];
  uncKm: number;
  /** "interpolated" between two keyframes, "keyframe" held, or "before-first" (the earliest drawn outline, shown dimmed) */
  basis: "interpolated" | "keyframe" | "before-first";
  from: HYear;
  to: HYear | null;
  t: number;
  note: string;
}

/** Boundary of a polity at continuous astronomical time x (fractional years allowed, for smooth scrubbing). */
export function boundaryAt(ix: Index, polity: string, x: number): Boundary | null {
  const e = ix.byId.get(polity), kfs = ix.kfByPolity.get(polity);
  if (!e || !kfs?.length || !isActive(e, astroFloorToYear(x))) return null;
  let k = -1;
  for (let i = 0; i < kfs.length; i++) if (toAstro(kfs[i].year) <= x) k = i;
  if (k === -1) {
    const f = kfs[0];
    return { polity, parts: f.rs.map((p) => ({ ...p, mode: "fixed", alpha: 0.5 })), uncKm: f.uncKm * 1.5, basis: "before-first", from: f.year, to: null, t: 0, note: f.note };
  }
  const a = kfs[k], b = kfs[k + 1];
  if (!b || !a.interpolate) return { polity, parts: a.rs.map((p) => ({ ...p, mode: "fixed", alpha: 1 })), uncKm: a.uncKm, basis: "keyframe", from: a.year, to: b?.year ?? null, t: 0, note: a.note };
  const t = Math.min(1, Math.max(0, (x - toAstro(a.year)) / (toAstro(b.year) - toAstro(a.year))));
  const parts: BoundaryPart[] = [];
  for (const p of a.rs) {
    const q = b.rs.find((r) => r.id === p.id);
    if (q) parts.push({ id: p.id, ring: lerpRing(p.ring, q.ring, t), label: t < 0.5 ? p.label : q.label, mode: "morph", alpha: 1 });
    else parts.push({ id: p.id, ring: shrink(p.ring, 1 - t), label: p.label, mode: "vanishing", alpha: 1 - t });
  }
  for (const q of b.rs) if (!a.rs.some((p) => p.id === q.id)) parts.push({ id: q.id, ring: shrink(q.ring, Math.max(0.02, t)), label: q.label, mode: "appearing", alpha: t });
  return { polity, parts, uncKm: a.uncKm + (b.uncKm - a.uncKm) * t, basis: "interpolated", from: a.year, to: b.year, t, note: `${a.note} -> ${b.note}` };
}

// ---------- city populations ----------
export interface PopEstimate { low: number | null; high: number | null; mid: number | null; basis: "record" | "interpolated" | "held" | "listed-no-figure"; sources: string[]; year0: HYear; year1: HYear }
export const MAX_GAP = 700; // years: no interpolation across longer silences in the sources
export const HOLD = 150; // years an estimate is held before the first or after the last record

/** Merge the records at one date: the range spans every source's figure. */
function merged(rs: PopRecord[]) {
  const lows = rs.map((r) => r.low ?? r.high).filter((v): v is number => v !== null), highs = rs.map((r) => r.high ?? r.low).filter((v): v is number => v !== null);
  return { year: rs[0].year, low: lows.length ? Math.min(...lows) : null, high: highs.length ? Math.max(...highs) : null, sources: [...new Set(rs.map((r) => r.source))] };
}

export function populationAt(ix: Index, city: string, x: number): PopEstimate | null {
  const rs = ix.popByCity.get(city);
  if (!rs?.length) return null;
  const byYear = new Map<number, PopRecord[]>();
  for (const r of rs) { const l = byYear.get(r.year) ?? []; l.push(r); byYear.set(r.year, l); }
  const pts = [...byYear.values()].map(merged).filter((p) => p.low !== null || p.high !== null).sort((a, b) => toAstro(a.year) - toAstro(b.year));
  if (!pts.length) return { low: null, high: null, mid: null, basis: "listed-no-figure", sources: [...new Set(rs.map((r) => r.source))], year0: rs[0].year, year1: rs[rs.length - 1].year };
  const mid = (lo: number | null, hi: number | null) => (lo !== null && hi !== null ? Math.sqrt(lo * hi) : lo ?? hi);
  const first = pts[0], last = pts[pts.length - 1];
  if (x < toAstro(first.year)) return toAstro(first.year) - x <= HOLD ? { low: first.low, high: first.high, mid: mid(first.low, first.high), basis: "held", sources: first.sources, year0: first.year, year1: first.year } : null;
  if (x > toAstro(last.year)) return x - toAstro(last.year) <= HOLD ? { low: last.low, high: last.high, mid: mid(last.low, last.high), basis: "held", sources: last.sources, year0: last.year, year1: last.year } : null;
  let i = 0; while (i < pts.length - 1 && toAstro(pts[i + 1].year) <= x) i++;
  const a = pts[i], b = pts[i + 1];
  if (!b || toAstro(a.year) === x) return { low: a.low, high: a.high, mid: mid(a.low, a.high), basis: "record", sources: a.sources, year0: a.year, year1: a.year };
  const gap = toAstro(b.year) - toAstro(a.year);
  if (gap > MAX_GAP) return null; // the sources are silent: no figure rather than an invented one
  const t = (x - toAstro(a.year)) / gap;
  const lg = (p: number | null, q: number | null) => (p !== null && q !== null ? Math.exp(Math.log(p) * (1 - t) + Math.log(q) * t) : null);
  const lo = lg(a.low, b.low), hi = lg(a.high, b.high);
  return { low: lo, high: hi, mid: mid(lo, hi), basis: "interpolated", sources: [...new Set([...a.sources, ...b.sources])], year0: a.year, year1: b.year };
}

// ---------- routes ----------
export const phaseAt = (r: Route, y: HYear): RoutePhase | null => r.phases.find((p) => within(y, p.from, p.to)) ?? null;

// ---------- the snapshot ----------
export interface CityState { id: string; name: string; lon: number; lat: number; locUncKm?: number; pop: PopEstimate | null }
export interface Snapshot {
  year: HYear;
  polities: { id: string; name: string; color?: string; boundary: Boundary | null }[];
  cities: CityState[];
  events: HEvent[];
  routes: { id: string; name: string; phase: RoutePhase }[];
  people: Entity[];
}

/** Event window: about 2% of the distance to the present, at least 5 and at most 500 years either side. */
export const eventWindow = (y: HYear) => Math.min(500, Math.max(5, Math.abs(2025 - toAstro(y)) * 0.02));

export function snapshot(ix: Index, x: number): Snapshot {
  const y = astroFloorToYear(x);
  const w = eventWindow(y);
  const ents = ix.ds.entities;
  return {
    year: y,
    polities: ents.filter((e) => e.type === "polity" && isActive(e, y)).map((e) => ({ id: e.id, name: nameAt(e, y), color: e.color, boundary: boundaryAt(ix, e.id, x) })),
    cities: ents.filter((e) => e.type === "city" && isActive(e, y)).map((e) => ({ id: e.id, name: nameAt(e, y), lon: e.lon!, lat: e.lat!, locUncKm: e.locUncKm, pop: populationAt(ix, e.id, x) })),
    events: ix.ds.events.filter((e) => Math.abs(toAstro(e.start) - x) <= w || (e.end !== undefined && within(y, e.start, e.end))),
    routes: ix.ds.routes.map((r) => ({ id: r.id, name: r.name, phase: phaseAt(r, y) })).filter((r): r is { id: string; name: string; phase: RoutePhase } => r.phase !== null),
    people: ents.filter((e) => e.type === "person" && isActive(e, y)),
  };
}
