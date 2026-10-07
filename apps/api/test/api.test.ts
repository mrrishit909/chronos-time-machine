// API contract (every JSON body validated against the published OpenAPI 3.1), BCE/CE handling, PostGIS boundary queries,
// temporal relationships, citations, authorization matrix, tenant isolation under row-level security, idempotency, audit, rate limits.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Ajv } from "ajv";
import pg from "pg";
import { migrate } from "../src/migrate.ts";
import { seed } from "../src/seed.ts";
import { build } from "../src/server.ts";
import { pool } from "../src/db.ts";

type App = Awaited<ReturnType<typeof build>>;
let app: App;
let spec: { paths: Record<string, Record<string, { responses: Record<string, { content?: { "application/json"?: { schema: object } } }> }>> };
const ajv = new Ajv({ strict: false, allErrors: true });
ajv.addFormat("uuid", /^[0-9a-f-]{36}$/).addFormat("date-time", (s: string) => !Number.isNaN(Date.parse(s)));
const CUR = { authorization: "Bearer museum-curator-demo" }, VIEW = { authorization: "Bearer museum-viewer-demo" }, OTHER = { authorization: "Bearer school-teacher-demo" };

async function call(method: "GET" | "POST", url: string, headers: Record<string, string> = {}, body?: unknown, route?: string) {
  const r = await app.inject({ method, url, headers: body ? { "content-type": "application/json", ...headers } : headers, payload: body ? JSON.stringify(body) : undefined });
  const schema = spec.paths[route ?? url.split("?")[0]]?.[method.toLowerCase()]?.responses?.[String(r.statusCode)]?.content?.["application/json"]?.schema;
  if (schema && String(r.headers["content-type"]).includes("json") && !ajv.validate(schema, r.json())) throw new Error(`${method} ${url} ${r.statusCode} does not match its OpenAPI schema: ${ajv.errorsText()}`);
  return r;
}

beforeAll(async () => {
  await migrate();
  await seed(undefined, true);
  app = await build({ logger: false, rateLimit: 60 });
  await app.ready();
  spec = app.swagger() as unknown as typeof spec;
}, 120_000);
afterAll(async () => { await app.close(); await pool.end(); });

describe("contract and time", () => {
  it("is OpenAPI 3.1 and covers the blueprint's endpoints", () => {
    const s = app.swagger() as { openapi: string; paths: Record<string, unknown> };
    expect(s.openapi).toBe("3.1.0");
    for (const p of ["/v1/time/{year}/snapshot", "/v1/entities/{id}", "/v1/entities/{id}/relationships", "/v1/boundaries", "/v1/events", "/v1/stories/{slug}", "/v1/search"]) expect(Object.keys(s.paths)).toContain(p);
  });
  it("rejects year 0 everywhere and reads negative years as BCE", async () => {
    for (const url of ["/v1/time/0/snapshot", "/v1/boundaries?year=0", "/v1/events?from=0", "/v1/entities/rome/relationships?year=0"]) {
      const r = await call("GET", url, {}, undefined, url.startsWith("/v1/time") ? "/v1/time/{year}/snapshot" : url.startsWith("/v1/entities") ? "/v1/entities/{id}/relationships" : undefined);
      expect(r.statusCode, url).toBe(400);
      expect(r.json().error.code).toBe("no_year_zero");
    }
    const s = (await call("GET", "/v1/time/-500/snapshot", {}, undefined, "/v1/time/{year}/snapshot")).json();
    expect(s.year).toBe(-500);
    expect(s.polities.map((p: { id: string }) => p.id)).toEqual(expect.arrayContaining(["achaemenid-empire", "roman-republic", "carthage"]));
    const one = (await call("GET", "/v1/time/-1/snapshot", {}, undefined, "/v1/time/{year}/snapshot")).json(), two = (await call("GET", "/v1/time/1/snapshot", {}, undefined, "/v1/time/{year}/snapshot")).json();
    expect(one.polities.map((p: { id: string }) => p.id)).toContain("roman-empire");
    expect(two.polities.map((p: { id: string }) => p.id)).toContain("roman-empire");
    expect((await call("GET", "/v1/time/abc/snapshot", {}, undefined, "/v1/time/{year}/snapshot")).statusCode).toBe(400);
  });
  it("events by range, region slug and bbox, with pagination; every event is cited", async () => {
    const r = (await call("GET", "/v1/events?from=-300&to=-100&region=china")).json();
    expect(r.items.map((e: { id: string }) => e.id)).toEqual(["qin-unification", "han-founded", "zhang-qian-mission"]);
    const box = (await call("GET", "/v1/events?region=10,35,15,43")).json();
    expect(box.items.map((e: { id: string }) => e.id)).toEqual(expect.arrayContaining(["rome-founded", "caesar-killed"]));
    expect(box.items.every((e: { lon: number; lat: number }) => e.lon >= 10 && e.lon <= 15 && e.lat >= 35 && e.lat <= 43)).toBe(true);
    const p1 = (await call("GET", "/v1/events?limit=10")).json(), p2 = (await call("GET", `/v1/events?limit=10&cursor=${p1.nextCursor}`)).json();
    expect(p2.items[0].id).not.toBe(p1.items[0].id);
    expect([...p1.items, ...p2.items].every((e: { cite: unknown[] }) => e.cite.length > 0)).toBe(true);
    expect((await call("GET", "/v1/events?from=100&to=-100")).json().error.code).toBe("invalid_range");
  });
});

describe("boundaries (PostGIS)", () => {
  it("returns the keyframe valid in a year, filtered by bbox, with the interpolated outline and its basis", async () => {
    const w = (await call("GET", "/v1/boundaries?year=117&bbox=-10,35,20,50")).json();
    expect(w.illustrative).toBe(true);
    expect(w.items.map((i: { polity: string }) => i.polity)).toEqual(["roman-empire"]);
    expect(w.items[0].keyframe.from).toBe(117);
    const china = (await call("GET", "/v1/boundaries?year=-150&bbox=100,25,120,40")).json();
    const han = china.items.find((i: { polity: string }) => i.polity === "han-dynasty");
    expect(han.basis).toBe("interpolated");
    expect(han.keyframe.from).toBe(-202);
    expect(han.t).toBeGreaterThan(0.4);
    // the Xin interregnum: no Han outline in 15 CE, Xin instead
    const xin = (await call("GET", "/v1/boundaries?year=15&bbox=100,25,120,40")).json();
    expect(xin.items.map((i: { polity: string }) => i.polity)).toEqual(["xin-dynasty"]);
    expect((await call("GET", "/v1/boundaries?year=117&bbox=20,10,-10,5")).json().error.code).toBe("invalid_bbox");
    const chunk = (await call("GET", "/v1/boundaries/chunks/0", {}, undefined, "/v1/boundaries/chunks/{chunk}")).json();
    expect(chunk.keyframes.length).toBeGreaterThan(10);
  });
  it("PostGIS geometry matches the keyframe parts (a point in Gaul is inside Rome in 14 CE, outside in 100 BCE)", async () => {
    const q = (y: number) => pool.query("SELECT e.slug FROM temporal_geometries g JOIN historical_entities e ON e.id = g.entity_id WHERE g.valid_from_year <= $1 AND (g.valid_to_year IS NULL OR g.valid_to_year > $1) AND ST_Contains(g.geom, ST_SetSRID(ST_MakePoint(2.35, 47.0), 4326))", [y]);
    expect((await q(14)).rows.map((r) => r.slug)).toContain("roman-empire");
    expect((await q(-100)).rows.map((r) => r.slug)).not.toContain("roman-republic");
  });
});

describe("entities, relationships, stories, search", () => {
  it("entities and time-valid relationships", async () => {
    const e = (await call("GET", "/v1/entities/han-dynasty", {}, undefined, "/v1/entities/{id}")).json();
    expect(e.active).toEqual([[-202, 9], [25, 220]]);
    expect((await call("GET", "/v1/entities/atlantis", {}, undefined, "/v1/entities/{id}")).statusCode).toBe(404);
    const at166 = (await call("GET", "/v1/entities/han-dynasty/relationships?year=166", {}, undefined, "/v1/entities/{id}/relationships")).json();
    expect(at166.items.map((r: { id: string }) => r.id)).toEqual(expect.arrayContaining(["rome-han-trade", "rome-han-envoy", "luoyang-capital-han"]));
    const at100 = (await call("GET", "/v1/entities/han-dynasty/relationships?year=100", {}, undefined, "/v1/entities/{id}/relationships")).json();
    expect(at100.items.map((r: { id: string }) => r.id)).not.toContain("rome-han-envoy");
  });
  it("stories and disambiguated search", async () => {
    const s = (await call("GET", "/v1/stories/silk-road", {}, undefined, "/v1/stories/{slug}")).json();
    expect(s.chapters).toHaveLength(5);
    expect((await call("GET", "/v1/stories/none", {}, undefined, "/v1/stories/{slug}")).statusCode).toBe(404);
    expect((await call("GET", "/v1/search?q=Han&year=-300")).json().items[0].id).toBe("warring-state-han");
    expect((await call("GET", "/v1/search?q=Han&year=100")).json().items[0].id).toBe("han-dynasty");
    expect((await call("GET", "/v1/search?q=Byzantium&year=-400")).json().items[0].id).toBe("constantinople");
  });
  it("citations are stored with every fact, and the database refuses year 0", async () => {
    const missing = await pool.query("SELECT (SELECT count(*) FROM events WHERE source_reference = '') + (SELECT count(*) FROM historical_relationships WHERE source_reference = '') + (SELECT count(*) FROM temporal_geometries WHERE source_reference = '') AS n");
    expect(Number(missing.rows[0].n)).toBe(0);
    await expect(pool.query("INSERT INTO events (id, slug, name, year_start, source_reference) VALUES (gen_random_uuid(), 'bad', 'bad', 0, 'x')")).rejects.toThrow();
  });
});

describe("tenants, authorization, idempotency, audit", () => {
  const note = { entityId: "roman-empire", year: 117, text: "Gallery 3: the Trajan column cast." };
  it("authorization matrix", async () => {
    expect((await call("GET", "/v1/annotations")).statusCode).toBe(401);
    expect((await call("GET", "/v1/annotations", { authorization: "Bearer nope" })).statusCode).toBe(401);
    expect((await call("POST", "/v1/annotations", { ...VIEW, "idempotency-key": "viewer-note-1" }, note)).statusCode).toBe(403);
    expect((await call("POST", "/v1/annotations", CUR, note)).statusCode).toBe(400); // no Idempotency-Key
  });
  it("idempotent create, replay, conflict, validation", async () => {
    const a = await call("POST", "/v1/annotations", { ...CUR, "idempotency-key": "note-key-0001" }, note);
    expect(a.statusCode).toBe(201);
    const b = await call("POST", "/v1/annotations", { ...CUR, "idempotency-key": "note-key-0001" }, note);
    expect(b.headers["idempotent-replayed"]).toBe("true");
    expect(b.json().id).toBe(a.json().id);
    expect((await call("POST", "/v1/annotations", { ...CUR, "idempotency-key": "note-key-0001" }, { ...note, text: "x" })).statusCode).toBe(409);
    expect((await call("POST", "/v1/annotations", { ...CUR, "idempotency-key": "note-key-0002" }, { ...note, year: 0 })).json().error.code).toBe("no_year_zero");
    expect((await call("POST", "/v1/annotations", { ...CUR, "idempotency-key": "note-key-0003" }, { ...note, year: 500 })).json().error.code).toBe("out_of_lifespan");
    expect((await call("GET", "/v1/annotations?entity=roman-empire", CUR)).json().items).toHaveLength(1);
  });
  it("another institution cannot see the notes; RLS blocks a query with no tenant and a cross-tenant insert", async () => {
    expect((await call("GET", "/v1/annotations", OTHER)).json().items).toHaveLength(0);
    const c = new pg.Client({ connectionString: process.env.DATABASE_URL ?? "postgresql://chronos_app:app-dev-only@127.0.0.1:55500/chronos" });
    await c.connect();
    expect((await c.query("SELECT count(*)::int n FROM annotations")).rows[0].n).toBe(0);
    const school = (await c.query("SELECT id FROM organizations WHERE slug = 'district-school'")).rows[0].id;
    await c.query("BEGIN"); await c.query("SELECT set_config('app.tenant', $1, true)", [school]);
    expect((await c.query("SELECT count(*)::int n FROM annotations")).rows[0].n).toBe(0);
    await expect(c.query("INSERT INTO annotations (id, tenant_id, year, text) SELECT gen_random_uuid(), id, 1, 'x' FROM organizations WHERE slug = 'city-museum'")).rejects.toThrow(/row-level security/);
    await c.query("ROLLBACK");
    await expect(c.query("INSERT INTO historical_entities (id, slug, entity_type, name) VALUES (gen_random_uuid(), 'x', 'city', 'x')")).rejects.toThrow(/permission denied/);
    await c.end();
  });
  it("keeps a valid hash-chained audit log per tenant", async () => {
    const a = (await call("GET", "/v1/audit", CUR)).json();
    expect(a.items.map((x: { action: string }) => x.action)).toEqual(["annotation.create"]);
    expect(a.chainValid).toBe(true);
    expect((await call("GET", "/v1/audit", OTHER)).json().items).toHaveLength(0);
  });
});

describe("operations", () => {
  it("propagates the caller's trace id, exposes RED metrics, simulates the boundary outage", async () => {
    const tp = "00-0123456789abcdef0123456789abcdef-0123456789abcdef-01";
    const r = await app.inject({ method: "GET", url: "/v1/stories/silk-road", headers: { traceparent: tp } });
    expect(String(r.headers.traceparent)).toContain("0123456789abcdef0123456789abcdef");
    expect((await app.inject({ method: "GET", url: "/metrics" })).body).toMatch(/chronos_request_latency_ms\{route="GET \/v1\/events",quantile="0.95"\}/);
    process.env.FAIL_BOUNDARIES = "1";
    const o = await app.inject({ method: "GET", url: "/v1/boundaries/chunks/0" });
    delete process.env.FAIL_BOUNDARIES;
    expect(o.statusCode).toBe(503);
    expect(o.json().error.code).toBe("boundaries_unavailable");
    expect((await app.inject({ method: "POST", url: "/v1/telemetry", payload: JSON.stringify({ fps: 60 }), headers: { "content-type": "application/json" } })).statusCode).toBe(204);
  });
  it("rate-limits per credential with headers", async () => {
    let last = 200;
    for (let i = 0; i < 90 && last !== 429; i++) last = (await app.inject({ method: "GET", url: "/v1/stories/silk-road", headers: VIEW })).statusCode;
    expect(last).toBe(429);
    const r = await app.inject({ method: "GET", url: "/v1/stories/silk-road", headers: VIEW });
    expect(r.headers["retry-after"]).toBeDefined();
  });
});
