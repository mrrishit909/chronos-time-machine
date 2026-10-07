// Temporal graph queries (every edge has a validity window), name disambiguation, search, story recommendation, and the
// dataset checks the generator and the tests run: citations on every fact, no temporal paradoxes, edges inside lifespans.
import type { Entity, EntityType, HYear, Relationship, Story } from "./types.ts";
import { isActive, nameAt, type Dataset, type Index } from "./data.ts";
import { haversineKm } from "./geo.ts";
import { toAstro, within, yearsBetween } from "./years.ts";

export function relationshipsAt(ix: Index, id: string, y?: HYear): (Relationship & { other: string; direction: "out" | "in" })[] {
  return ix.ds.relationships
    .filter((r) => (r.source === id || r.target === id) && (y === undefined || within(y, r.from, r.to)))
    .map((r) => ({ ...r, other: r.source === id ? r.target : r.source, direction: r.source === id ? "out" as const : "in" as const }))
    .sort((a, b) => toAstro(a.from) - toAstro(b.from));
}

/** Follow succeeded_by / split_into edges forward from an entity (its successors through time). */
export function lineage(ix: Index, id: string): string[] {
  const out: string[] = [id], seen = new Set(out);
  for (let i = 0; i < out.length; i++)
    for (const r of ix.ds.relationships) if (r.source === out[i] && (r.type === "succeeded_by" || r.type === "split_into") && !seen.has(r.target)) { seen.add(r.target); out.push(r.target); }
  return out;
}

// ---------- disambiguation ----------
export const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/['’`]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

export interface Candidate { id: string; name: string; type: EntityType; score: number; reasons: string[] }
export interface Context { year?: HYear; lon?: number; lat?: number; type?: EntityType }

/**
 * Rank the entities a name could refer to. Name match (canonical name, or an alias valid in the context year), then whether the
 * entity existed at that time, then distance from a place given in the context, then the expected type.
 */
export function disambiguate(ix: Index, name: string, ctx: Context = {}): Candidate[] {
  const q = norm(name);
  if (!q) return [];
  const out: Candidate[] = [];
  for (const e of ix.ds.entities) {
    const reasons: string[] = [];
    let s = 0;
    const names = [{ name: e.name, from: undefined as number | undefined, to: undefined as number | undefined }, ...(e.aliases ?? [])];
    let best = 0;
    for (const n of names) {
      const v = norm(n.name);
      let m = v === q ? 1 : v.split(" ")[0] === q ? 0.8 : v.startsWith(q) || v.includes(` ${q}`) ? 0.5 : 0;
      if (m && ctx.year !== undefined && (n.from !== undefined || n.to !== undefined)) m *= within(ctx.year, n.from ?? -99999, n.to ?? 99999) ? 1.1 : 0.6;
      if (m > best) { best = m; reasons[0] = `name "${n.name}"${n.from !== undefined || n.to !== undefined ? " (era-specific)" : ""}`; }
    }
    if (best === 0) continue;
    s += best * 2;
    if (ctx.year !== undefined) {
      if (isActive(e, ctx.year)) { s += 1.5; reasons.push(`existed in ${ctx.year}`); }
      else {
        const d = Math.min(Math.abs(yearsBetween(e.start, ctx.year)), e.end !== undefined ? Math.abs(yearsBetween(e.end, ctx.year)) : Infinity);
        s += 1.5 * Math.exp(-d / 150);
        reasons.push(`${Math.round(d)} years from its lifespan`);
      }
    }
    if (ctx.lon !== undefined && ctx.lat !== undefined && e.lon !== undefined && e.lat !== undefined) {
      const d = haversineKm(ctx.lon, ctx.lat, e.lon, e.lat);
      s += Math.exp(-d / 800);
      reasons.push(`${Math.round(d)} km from the place`);
    }
    if (ctx.type) { if (e.type === ctx.type) { s += 0.75; reasons.push(`is a ${e.type}`); } }
    out.push({ id: e.id, name: ctx.year !== undefined ? nameAt(e, ctx.year) : e.name, type: e.type, score: +s.toFixed(3), reasons });
  }
  return out.sort((a, b) => b.score - a.score);
}

export interface SearchHit { kind: "entity" | "event" | "route" | "story"; id: string; title: string; when: string; score: number }
export function search(ix: Index, query: string, ctx: Context = {}, limit = 12): SearchHit[] {
  const q = norm(query);
  if (q.length < 2) return [];
  const hits: SearchHit[] = disambiguate(ix, query, ctx).slice(0, limit).map((c) => {
    const e = ix.byId.get(c.id)!;
    return { kind: "entity" as const, id: c.id, title: c.name, when: `${e.start}${e.end !== undefined ? `..${e.end}` : ""}`, score: c.score };
  });
  const text = (s: string) => norm(s).includes(q);
  for (const e of ix.ds.events) if (text(e.name) || text(e.summary)) hits.push({ kind: "event", id: e.id, title: e.name, when: String(e.start), score: text(e.name) ? 1.5 : 0.8 });
  for (const r of ix.ds.routes) if (text(r.name)) hits.push({ kind: "route", id: r.id, title: r.name, when: `${r.phases[0].from}..${r.phases.at(-1)!.to}`, score: 1.6 });
  for (const s of ix.ds.stories) if (text(s.title) || text(s.summary)) hits.push({ kind: "story", id: s.slug, title: s.title, when: `${s.from}..${s.to}`, score: 1.4 });
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

// ---------- story recommendation ----------
export interface Explored { year: HYear; region?: string; concepts?: string[] }
/** Score stories by overlap with what the visitor has looked at: shared concepts, shared regions, closeness in time. */
export function recommendStories(stories: Story[], explored: Explored[], seen: string[] = []): { slug: string; score: number; why: string[] }[] {
  return stories.filter((s) => !seen.includes(s.slug)).map((s) => {
    let score = 0;
    const why = new Set<string>();
    for (const x of explored) {
      if (x.region && s.regions.includes(x.region)) { score += 1; why.add(`region ${x.region}`); }
      for (const c of x.concepts ?? []) if (s.concepts.includes(c)) { score += 0.7; why.add(`concept ${c}`); }
      const d = within(x.year, s.from, s.to) ? 0 : Math.min(Math.abs(yearsBetween(s.from, x.year)), Math.abs(yearsBetween(s.to, x.year)));
      score += Math.exp(-d / 500);
      if (d === 0) why.add("same era");
    }
    return { slug: s.slug, score: +score.toFixed(3), why: [...why] };
  }).sort((a, b) => b.score - a.score);
}

// ---------- dataset checks ----------
export interface Problem { kind: string; id: string; message: string }

/** Every fact has at least one citation to a known source; Britannica citations name their entry. */
export function citationProblems(ds: Dataset): Problem[] {
  const known = new Set(ds.sources.map((s) => s.id)), out: Problem[] = [];
  const check = (kind: string, id: string, cite: { s: string; e?: string }[] | undefined) => {
    if (!cite?.length) out.push({ kind, id, message: "no citation" });
    for (const c of cite ?? []) {
      if (!known.has(c.s)) out.push({ kind, id, message: `unknown source ${c.s}` });
      if (c.s === "britannica" && !c.e) out.push({ kind, id, message: "Britannica citation without an entry" });
    }
  };
  ds.entities.forEach((e) => check("entity", e.id, e.cite));
  ds.keyframes.forEach((k) => check("geometry", `${k.polity}@${k.year}`, k.cite));
  ds.events.forEach((e) => check("event", e.id, e.cite));
  ds.relationships.forEach((r) => check("relationship", r.id, r.cite));
  ds.routes.forEach((r) => check("route", r.id, r.cite));
  ds.stories.forEach((s) => s.chapters.forEach((c, i) => check("story", `${s.slug}#${i}`, c.cite)));
  for (const p of ds.pop) if (!known.has(p.source)) out.push({ kind: "population", id: `${p.city}@${p.year}`, message: `unknown source ${p.source}` });
  return out;
}

/** Temporal consistency: no year 0, start before end, edges inside both lifespans, children not before parents, events inside the lives they involve. */
export function temporalProblems(ds: Dataset): Problem[] {
  const out: Problem[] = [], byId = new Map(ds.entities.map((e) => [e.id, e]));
  const years = (id: string, ys: (number | undefined)[]) => { for (const y of ys) if (y === 0) out.push({ kind: "year-zero", id, message: "year 0 does not exist" }); };
  const span = (e: Entity) => [toAstro(e.start) - (e.uncStart ?? 0), e.end !== undefined ? toAstro(e.end) + (e.uncEnd ?? 0) : 99999] as const;
  for (const e of ds.entities) {
    years(e.id, [e.start, e.end, ...(e.aliases ?? []).flatMap((a) => [a.from, a.to]), ...(e.active ?? []).flat()]);
    if (e.end !== undefined && toAstro(e.end) < toAstro(e.start)) out.push({ kind: "lifespan", id: e.id, message: "ends before it starts" });
  }
  for (const r of ds.relationships) {
    years(r.id, [r.from, r.to]);
    const a = byId.get(r.source), b = byId.get(r.target);
    if (!a || !b) { out.push({ kind: "dangling", id: r.id, message: "unknown endpoint" }); continue; }
    if (toAstro(r.to) < toAstro(r.from)) out.push({ kind: "window", id: r.id, message: "ends before it starts" });
    if (r.type === "succeeded_by" || r.type === "split_into" || r.type === "conquered") {
      // a transition: the source exists (or has just ended) when it starts, the target exists (or is about to begin) when it ends
      const near = (e: Entity, y: HYear) => isActive(e, y) || [e.start, e.end].some((z) => z !== undefined && Math.abs(yearsBetween(z, y)) <= 15 + (e.uncStart ?? 0) + (e.uncEnd ?? 0));
      if (!near(a, r.from)) out.push({ kind: "paradox", id: r.id, message: `${a.id} does not exist when the ${r.type} begins (${r.from})` });
      if (!near(b, r.to)) out.push({ kind: "paradox", id: r.id, message: `${b.id} does not exist when the ${r.type} ends (${r.to})` });
      if (r.type !== "conquered" && toAstro(b.start) < toAstro(a.start) && !(b.active && b.active.length > 1)) out.push({ kind: "paradox", id: r.id, message: `${b.id} starts before its predecessor ${a.id}` });
    } else {
      for (const e of [a, b]) {
        const [s, t] = span(e);
        if (toAstro(r.from) < s || toAstro(r.to) > t) out.push({ kind: "outside-lifespan", id: r.id, message: `${r.from}..${r.to} outside ${e.id} (${e.start}..${e.end ?? "now"})` });
      }
    }
  }
  for (const k of ds.keyframes) {
    years(`${k.polity}@${k.year}`, [k.year]);
    const e = byId.get(k.polity);
    if (!e) out.push({ kind: "dangling", id: `${k.polity}@${k.year}`, message: "unknown polity" });
    else { const [s, t] = span(e); if (toAstro(k.year) < s || toAstro(k.year) > t) out.push({ kind: "outside-lifespan", id: `${k.polity}@${k.year}`, message: "keyframe outside the polity's lifespan" }); }
  }
  for (const ev of ds.events) {
    years(ev.id, [ev.start, ev.end]);
    for (const id of ev.entities) {
      const e = byId.get(id);
      if (!e) { out.push({ kind: "dangling", id: ev.id, message: `unknown entity ${id}` }); continue; }
      const [s, t] = span(e), u = ev.unc ?? 0;
      // an event may mark a founding or an end, so its year may sit on the lifespan's edge
      if (toAstro(ev.start) + u < s - 1 || toAstro(ev.start) - u > t + 1) out.push({ kind: "outside-lifespan", id: ev.id, message: `event ${ev.start} outside ${id} (${e.start}..${e.end ?? "now"})` });
    }
  }
  for (const s of ds.stories) for (const c of s.chapters) {
    years(s.slug, [c.from, c.to]);
    for (const id of c.entities) if (!byId.has(id)) out.push({ kind: "dangling", id: s.slug, message: `unknown entity ${id}` });
    for (const id of c.events) if (!ds.events.some((e) => e.id === id)) out.push({ kind: "dangling", id: s.slug, message: `unknown event ${id}` });
    for (const id of c.routes) if (!ds.routes.some((r) => r.id === id)) out.push({ kind: "dangling", id: s.slug, message: `unknown route ${id}` });
  }
  return out;
}
