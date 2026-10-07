// Builds the shipped dataset from the curated files and the raw compilations, checks it, and writes fixtures with provenance.
// node data/simulators/generate.ts   (deterministic; fails on a missing citation or a temporal inconsistency)
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  PUBLISHED_TO_POLITY, boundaryAt, citationProblems, fromAstro, indexDataset, landAreaMkm2, packMask, rasterize, temporalProblems, toAstro,
  type AreaEstimate, type Dataset, type LonLat, type PopRecord,
} from "../../packages/domain/src/index.ts";
import { SOURCES } from "../curated/sources.ts";
import { KEYFRAMES, POLITIES } from "../curated/polities.ts";
import { CITIES, PEOPLE, RECORD_NAMES, TECHNOLOGIES } from "../curated/places.ts";
import { EVENTS, RELATIONSHIPS, ROUTES, STORIES } from "../curated/history.ts";

const t0 = Date.now();
const raw = (f: string) => JSON.parse(readFileSync(new URL(`../raw/${f}`, import.meta.url), "utf8"));
const out = new URL("../fixtures/", import.meta.url);
mkdirSync(out, { recursive: true });

// ---- population records (Morris / Modelski / Chandler via the compilation) ----
const srcId: Record<string, string> = { "Morris (2010)": "morris2010", "Modelski (2003)": "modelski2003", "Chandler (1987)": "chandler1987" };
const num = (s: string) => Number(s.replace(/[^\d]/g, ""));
/** "5,000-10,000" -> range; "< 10,000" -> upper bound; "> 30,000" -> lower bound; "" -> listed without a figure */
export function parsePop(s: string): { low: number | null; high: number | null } {
  const t = s.replace(/\s+/g, " ").trim();
  if (!t) return { low: null, high: null };
  const r = /([\d,]+)\s*[–-]\s*([\d,]+)/.exec(t);
  if (r) return { low: num(r[1]), high: num(r[2]) };
  if (t.startsWith("<")) return { low: null, high: num(t) };
  if (t.startsWith(">")) return { low: num(t), high: null };
  const v = num(t);
  return Number.isFinite(v) && v > 0 ? { low: v, high: v } : { low: null, high: null };
}
const unmatched = new Map<string, number>();
const pop: PopRecord[] = [];
for (const r of raw("cities_records.json") as { year: number; source: string; population: string; city: string }[]) {
  const id = RECORD_NAMES[r.city];
  if (!id) { unmatched.set(r.city, (unmatched.get(r.city) ?? 0) + 1); continue; }
  const p = parsePop(r.population);
  pop.push({ city: id, year: r.year, source: srcId[r.source], low: p.low, high: p.high, raw: r.population });
}

// ---- published area estimates ----
const er = raw("empires_area.json") as { peak: { name: string; areaMkm2: number[]; years: number[] }[]; timelineAtTheTime: { name: string; areaMkm2: number[]; years: number[] }[] };
const areas: AreaEstimate[] = [
  ...er.peak.map((a) => ({ ...a, polity: PUBLISHED_TO_POLITY[a.name] ?? null, table: "peak" as const })),
  ...er.timelineAtTheTime.map((a) => ({ ...a, polity: PUBLISHED_TO_POLITY[a.name] ?? null, table: "timelineAtTheTime" as const })),
].filter((a) => a.polity !== null);

const ds: Dataset = {
  version: "chronos-v1", sources: SOURCES, entities: [...POLITIES, ...CITIES, ...PEOPLE, ...TECHNOLOGIES], keyframes: KEYFRAMES,
  events: EVENTS, relationships: RELATIONSHIPS, routes: ROUTES, stories: STORIES, pop, areas,
};

// ---- checks: these must pass or nothing is written ----
const cp = citationProblems(ds), tp = temporalProblems(ds);
if (cp.length || tp.length) { console.error(JSON.stringify({ citationProblems: cp, temporalProblems: tp }, null, 1)); process.exit(1); }
const ids = new Set(ds.entities.map((e) => e.id));
if (ids.size !== ds.entities.length) throw new Error("duplicate entity ids");

// ---- land mask and the area of every illustrative boundary ----
const geo = JSON.parse(readFileSync(new URL("../sources/ne_50m_land.geojson", import.meta.url), "utf8")) as { features: { geometry: { type: string; coordinates: number[][][] | number[][][][] } }[] };
const polys: LonLat[][][] = geo.features.flatMap((f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates as LonLat[][]] : (f.geometry.coordinates as LonLat[][][])));
const mask = rasterize(polys, 0.25);
const ix = indexDataset(ds);
const areaAt = (polity: string, y: number) => { const b = boundaryAt(ix, polity, toAstro(y)); return b ? landAreaMkm2(b.parts.filter((p) => p.alpha > 0.5).map((p) => p.ring), mask) : null; };
ds.areaSeries = {};
for (const p of POLITIES) {
  const kfs = KEYFRAMES.filter((k) => k.polity === p.id);
  if (!kfs.length) continue;
  const s0 = toAstro(p.start), s1 = toAstro(p.end ?? 2025), series: [number, number][] = [];
  const years = new Set<number>([s0, s1, ...kfs.map((k) => toAstro(k.year))]);
  for (let x = Math.ceil(s0 / 25) * 25; x < s1; x += 25) years.add(x);
  for (const x of [...years].sort((a, b) => a - b)) { const a = areaAt(p.id, fromAstro(x)); if (a !== null) series.push([fromAstro(x), +a.toFixed(3)]); }
  ds.areaSeries[p.id] = series;
}
// how far the illustrative outlines are from the published peak areas
const areaCheck = areas.filter((a) => a.table === "peak").map((a) => {
  const y = a.years[0], ours = areaAt(a.polity!, y), pub = a.areaMkm2.length > 1 ? (a.areaMkm2[0] + a.areaMkm2[1]) / 2 : a.areaMkm2[0];
  return { name: a.name, polity: a.polity, year: y, publishedMkm2: a.areaMkm2, oursMkm2: ours === null ? null : +ours.toFixed(2), ratio: ours === null ? null : +(ours / pub).toFixed(2) };
});
const ratios = areaCheck.filter((r) => r.ratio !== null).map((r) => r.ratio!);
const logErr = ratios.map((r) => Math.abs(Math.log(r)));
const areaSummary = { compared: ratios.length, medianRatio: +[...ratios].sort((a, b) => a - b)[Math.floor(ratios.length / 2)].toFixed(2), within25pct: ratios.filter((r) => r >= 0.75 && r <= 1.25).length, within50pct: ratios.filter((r) => r >= 0.5 && r <= 1.5).length, meanAbsLogError: +(logErr.reduce((s, v) => s + v, 0) / logErr.length).toFixed(3) };

// ---- write ----
// boundaries are served separately, one file per millennium of astronomical years (the "boundary service"); a keyframe goes in
// its own chunk and the previous one, so any year's chunk holds the keyframes needed to draw it
const chunkOf = (y: number) => Math.floor(toAstro(y) / 1000);
const chunks = new Map<number, typeof KEYFRAMES>();
for (const p of POLITIES) {
  const kfs = KEYFRAMES.filter((k) => k.polity === p.id).sort((a, b) => toAstro(a.year) - toAstro(b.year));
  kfs.forEach((k, i) => {
    const end = kfs[i + 1] ? toAstro(kfs[i + 1].year) : toAstro(p.end ?? 2025);
    for (let c = chunkOf(k.year); c <= Math.floor(end / 1000); c++) { const l = chunks.get(c) ?? []; if (!l.includes(k)) l.push(k); chunks.set(c, l); }
    // the before-first outline is shown from the polity's start
    if (i === 0) for (let c = chunkOf(p.start); c < chunkOf(k.year); c++) { const l = chunks.get(c) ?? []; if (!l.includes(k)) l.push(k); chunks.set(c, l); }
  });
}
mkdirSync(new URL("boundaries/", out), { recursive: true });
for (let c = -10; c <= 2; c++) writeFileSync(new URL(`boundaries/${c}.json`, out), JSON.stringify({ chunk: c, from: c * 1000, to: c * 1000 + 999, keyframes: chunks.get(c) ?? [] }));
const files: Record<string, unknown> = { "chronos.json": { ...ds, keyframes: [] }, "land-mask.json": packMask(mask) };
const sha: Record<string, string> = {};
for (const [name, body] of Object.entries(files)) { const s = JSON.stringify(body); writeFileSync(new URL(name, out), s); sha[name] = createHash("sha256").update(s).digest("hex"); }
const counts = { polities: POLITIES.length, keyframes: KEYFRAMES.length, cities: CITIES.length, people: PEOPLE.length, technologies: TECHNOLOGIES.length, events: EVENTS.length, relationships: RELATIONSHIPS.length, routes: ROUTES.length, stories: STORIES.length, storyChapters: STORIES.reduce((s, x) => s + x.chapters.length, 0), popRecords: pop.length, popRecordsWithFigure: pop.filter((p) => p.low !== null || p.high !== null).length, areaEstimates: areas.length };
const citations = [...ds.entities.map((e) => e.cite), ...ds.keyframes.map((k) => k.cite), ...ds.events.map((e) => e.cite), ...ds.relationships.map((r) => r.cite), ...ds.routes.map((r) => r.cite), ...ds.stories.flatMap((s) => s.chapters.map((c) => c.cite))];
writeFileSync(new URL("provenance.json", out), JSON.stringify({
  datasets: [
    { name: "curated historical entities, events, relationships, routes, stories", provider: "this repository (data/curated), each fact citing data/curated/sources.ts", licence: "MIT for the compilation; facts from the cited works", version: ds.version, sha256: sha["chronos.json"] },
    { name: "illustrative boundaries", provider: "this repository (data/curated/polities.ts)", note: "rough hand-drawn outlines of the territory the cited entries describe; not a historical map", keyframes: KEYFRAMES.length },
    { name: "city population estimates", provider: "Wikipedia 'List of largest cities throughout history' (CC BY-SA 4.0), tabulating Morris (2010), Modelski (2003), Chandler (1987)", file: "data/raw/cities_records.json (parsed by data/ingest/parse_cities.py from the wikitext snapshot)", fetched: "2026-10-06", records: pop.length, unmatchedNames: Object.fromEntries(unmatched) },
    { name: "empire area estimates", provider: "Wikipedia 'List of largest empires' (CC BY-SA 4.0), tabulating Taagepera and others", file: "data/raw/empires_area.json (data/ingest/parse_empires.py)", fetched: "2026-10-06", records: areas.length },
    { name: "land mask", provider: "Natural Earth 1:50m land polygons (public domain), rasterised at 0.25 degrees", sha256: sha["land-mask.json"] },
  ],
  counts, citationsTotal: citations.reduce((s, c) => s + c.length, 0), checks: { citationProblems: cp.length, temporalProblems: tp.length },
  areaCheck, areaSummary, generatedInMs: Date.now() - t0,
}, null, 1));
console.log(JSON.stringify({ counts, unmatched: Object.fromEntries(unmatched), areaSummary, ms: Date.now() - t0 }));
