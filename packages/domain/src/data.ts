// The dataset as shipped to the browser and loaded into Postgres, and helpers to index it.
import type { Entity, HEvent, HYear, Keyframe, LonLat, PopRecord, Relationship, Route, Source, Story } from "./types.ts";
import { resample } from "./geo.ts";
import { toAstro, within } from "./years.ts";

export interface AreaEstimate { name: string; polity: string | null; areaMkm2: number[]; years: number[]; table: "peak" | "timelineAtTheTime" }
export interface Dataset {
  version: string;
  sources: Source[];
  entities: Entity[];
  keyframes: Keyframe[];
  events: HEvent[];
  relationships: Relationship[];
  routes: Route[];
  stories: Story[];
  pop: PopRecord[];
  areas: AreaEstimate[];
  /** land area (million km2) of each polity's illustrative boundary, sampled through its lifetime (computed by the generator) */
  areaSeries?: Record<string, [HYear, number][]>;
}

export const RESAMPLE = 48;

export interface Index {
  ds: Dataset;
  byId: Map<string, Entity>;
  kfByPolity: Map<string, (Keyframe & { rs: { id: string; ring: LonLat[]; label?: string }[] })[]>;
  popByCity: Map<string, PopRecord[]>;
  eventsById: Map<string, HEvent>;
}

/** Add keyframes after the fact (the browser loads them per millennium from the boundary service). Idempotent. */
export function addKeyframes(ix: Index, kfs: Keyframe[]) {
  for (const k of kfs) {
    const list = ix.kfByPolity.get(k.polity) ?? [];
    if (list.some((x) => x.year === k.year)) continue;
    list.push({ ...k, rs: k.parts.map((p) => ({ id: p.id, ring: resample(p.ring, RESAMPLE), label: p.label })) });
    list.sort((a, b) => toAstro(a.year) - toAstro(b.year));
    ix.kfByPolity.set(k.polity, list);
  }
}
/** Which boundary chunk (millennium of astronomical years) a time falls in. */
export const chunkOf = (x: number) => Math.floor(x / 1000);

export function indexDataset(ds: Dataset): Index {
  const byId = new Map(ds.entities.map((e) => [e.id, e]));
  const kfByPolity = new Map<string, (Keyframe & { rs: { id: string; ring: LonLat[]; label?: string }[] })[]>();
  for (const k of ds.keyframes) {
    const list = kfByPolity.get(k.polity) ?? [];
    list.push({ ...k, rs: k.parts.map((p) => ({ id: p.id, ring: resample(p.ring, RESAMPLE), label: p.label })) });
    kfByPolity.set(k.polity, list);
  }
  for (const l of kfByPolity.values()) l.sort((a, b) => toAstro(a.year) - toAstro(b.year));
  const popByCity = new Map<string, PopRecord[]>();
  for (const r of ds.pop) { const l = popByCity.get(r.city) ?? []; l.push(r); popByCity.set(r.city, l); }
  for (const l of popByCity.values()) l.sort((a, b) => toAstro(a.year) - toAstro(b.year));
  return { ds, byId, kfByPolity, popByCity, eventsById: new Map(ds.events.map((e) => [e.id, e])) };
}

/** Does an entity exist in year y? Uses its active windows when it has gaps (e.g. Han's Xin interregnum). */
export function isActive(e: Entity, y: HYear): boolean {
  const windows = e.active ?? [[e.start, e.end ?? 9999]];
  return windows.some(([a, b]) => within(y, a, b));
}

/** The name an entity went by in year y (era-specific aliases first). */
export function nameAt(e: Entity, y: HYear): string {
  const a = e.aliases?.find((x) => (x.from !== undefined || x.to !== undefined) && within(y, x.from ?? -99999, x.to ?? 99999));
  return a?.name ?? e.name;
}
