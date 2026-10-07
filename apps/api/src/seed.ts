// Loads data/fixtures into PostGIS as the owner: sources, entities, geometries (one row per keyframe, valid until the polity's
// next keyframe), relationships, events, population estimates, routes, stories, two demo institutions and their tokens.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import pg from "pg";
import type { Dataset, Keyframe } from "../../../packages/domain/src/index.ts";
import { toAstro } from "../../../packages/domain/src/index.ts";
import { sha256 } from "./db.ts";

export const uid = (s: string) => { const h = createHash("sha256").update(s).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };
export const ORGS = [
  { id: uid("org:museum"), slug: "city-museum", name: "City History Museum (demo)", plan: "professional" },
  { id: uid("org:school"), slug: "district-school", name: "District School Board (demo)", plan: "enterprise" },
] as const;
export const TOKENS = [
  { token: "museum-curator-demo", org: "city-museum", role: "operator" },
  { token: "museum-viewer-demo", org: "city-museum", role: "viewer" },
  { token: "school-teacher-demo", org: "district-school", role: "operator" },
] as const;

export function loadFixtures() {
  const dir = new URL("../../../data/fixtures/", import.meta.url);
  const ds = JSON.parse(readFileSync(new URL("chronos.json", dir), "utf8")) as Dataset;
  const chunks = new Map<number, Keyframe[]>();
  for (const f of readdirSync(new URL("boundaries/", dir))) { const j = JSON.parse(readFileSync(new URL(`boundaries/${f}`, dir), "utf8")); chunks.set(j.chunk, j.keyframes); }
  const all = new Map<string, Keyframe>();
  for (const l of chunks.values()) for (const k of l) all.set(`${k.polity}@${k.year}`, k);
  ds.keyframes = [...all.values()];
  return { ds, chunks };
}
const wkt = (k: Keyframe) => `MULTIPOLYGON(${k.parts.map((p) => `((${[...p.ring, p.ring[0]].map(([x, y]) => `${x} ${y}`).join(",")}))`).join(",")})`;

export async function seed(url = process.env.OWNER_DATABASE_URL ?? "postgresql://chronos:owner-dev-only@127.0.0.1:55500/chronos", reset = false) {
  const { ds } = loadFixtures();
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  await c.query("BEGIN");
  if (reset) await c.query("TRUNCATE annotations, population_estimates, temporal_geometries, historical_relationships, events, historical_entities, sources, stories, routes, api_tokens, idempotency_keys, audit_log, client_telemetry, organizations CASCADE");
  if ((await c.query("SELECT count(*)::int n FROM historical_entities")).rows[0].n > 0 && !reset) { await c.query("ROLLBACK"); await c.end(); console.log(JSON.stringify({ msg: "already seeded" })); return; }
  for (const o of ORGS) await c.query("INSERT INTO organizations (id, slug, name, plan) VALUES ($1,$2,$3,$4)", [o.id, o.slug, o.name, o.plan]);
  for (const t of TOKENS) await c.query("INSERT INTO api_tokens (token_sha256, organization_id, role, label) VALUES ($1,$2,$3,$4)", [sha256(t.token), ORGS.find((o) => o.slug === t.org)!.id, t.role, t.token]);
  for (const s of ds.sources) await c.query("INSERT INTO sources VALUES ($1,$2,$3,$4)", [s.id, s.kind, s.citation, s.licence ?? null]);
  const ref = (cite: { s: string; e?: string }[]) => cite.map((x) => (x.e ? `${x.s}: ${x.e}` : x.s)).join("; ");
  for (const e of ds.entities)
    await c.query(`INSERT INTO historical_entities (id, slug, entity_type, name, start_year, end_year, uncertainty_start, uncertainty_end, metadata, location)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, CASE WHEN $10::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($10, $11), 4326)::geography END)`,
      [uid(`entity:${e.id}`), e.id, e.type, e.name, e.start, e.end ?? null, e.uncStart ?? 0, e.uncEnd ?? 0,
        { aliases: e.aliases ?? [], active: e.active ?? null, region: e.region, tags: e.tags, summary: e.summary, color: e.color ?? null, locUncKm: e.locUncKm ?? null, cite: e.cite }, e.lon ?? null, e.lat ?? null]);
  const byPolity = new Map<string, Keyframe[]>();
  for (const k of ds.keyframes) { const l = byPolity.get(k.polity) ?? []; l.push(k); byPolity.set(k.polity, l); }
  for (const [polity, kfs] of byPolity) {
    kfs.sort((a, b) => toAstro(a.year) - toAstro(b.year));
    const e = ds.entities.find((x) => x.id === polity)!;
    for (const [i, k] of kfs.entries())
      await c.query(`INSERT INTO temporal_geometries (id, entity_id, valid_from_year, valid_to_year, geom, source_reference, metadata) VALUES ($1,$2,$3,$4, ST_MakeValid(ST_GeomFromText($5, 4326)), $6, $7)`,
        [uid(`geom:${polity}:${k.year}`), uid(`entity:${polity}`), k.year, kfs[i + 1]?.year ?? e.end ?? null, wkt(k), ref(k.cite), { parts: k.parts, uncKm: k.uncKm, interpolate: k.interpolate, note: k.note, cite: k.cite, illustrative: true }]);
  }
  for (const r of ds.relationships)
    await c.query("INSERT INTO historical_relationships VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [uid(`rel:${r.id}`), r.id, uid(`entity:${r.source}`), uid(`entity:${r.target}`), r.type, r.from, r.to, r.confidence, ref(r.cite), { note: r.note ?? null, cite: r.cite }]);
  for (const v of ds.events)
    await c.query("INSERT INTO events VALUES ($1,$2,$3,$4,$5, ST_SetSRID(ST_MakePoint($6,$7),4326)::geography, $8,$9,$10,$11)", [uid(`event:${v.id}`), v.id, v.name, v.start, v.end ?? null, v.lon, v.lat, v.kind, v.summary, ref(v.cite), { entities: v.entities, unc: v.unc ?? 0, cite: v.cite }]);
  for (const p of ds.pop) await c.query("INSERT INTO population_estimates (entity_id, year, source_id, low, high, raw) VALUES ($1,$2,$3,$4,$5,$6)", [uid(`entity:${p.city}`), p.year, p.source, p.low, p.high, p.raw]);
  for (const r of ds.routes) await c.query("INSERT INTO routes VALUES ($1,$2, ST_GeomFromText($3, 4326), $4)", [r.id, r.name, `LINESTRING(${r.waypoints.map(([x, y]) => `${x} ${y}`).join(",")})`, r]);
  for (const s of ds.stories) await c.query("INSERT INTO stories VALUES ($1,$2,$3)", [s.slug, s.title, s]);
  await c.query("COMMIT");
  await c.end();
  console.log(JSON.stringify({ msg: "seeded", entities: ds.entities.length, geometries: ds.keyframes.length, events: ds.events.length }));
}

if (import.meta.url === `file://${process.argv[1]}`) await seed(undefined, process.argv.includes("--reset"));
