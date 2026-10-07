// CHRONOS API: one Fastify process standing in for the blueprint's timeline, historical-entity, boundary, knowledge-graph,
// map-tile, story, search, citation and education services (see README "Not built" for why it is one process).
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import swagger from "@fastify/swagger";
import { randomBytes } from "node:crypto";
import {
  YearError, addKeyframes, assertYear, boundaryAt, chunkOf, indexDataset, isActive, relationshipsAt, search, snapshot, toAstro, within,
  type Dataset,
} from "../../../packages/domain/src/index.ts";
import { audit, canonical, pool, sha256, withTenant } from "./db.ts";
import { loadFixtures, uid } from "./seed.ts";

interface Auth { org: string; slug: string; role: "viewer" | "operator" | "admin"; label: string }
declare module "fastify" { interface FastifyRequest { auth?: Auth; traceId: string; t0: bigint } }
class ApiError extends Error {
  status: number; code: string; details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) { super(message); this.status = status; this.code = code; this.details = details; }
}

const Err = { type: "object", required: ["error"], properties: { error: { type: "object", required: ["code", "message"], properties: { code: { type: "string" }, message: { type: "string" }, traceId: { type: "string" }, details: {} } } } };
const Obj = { type: "object", additionalProperties: true };
const Arr = { type: "array", items: Obj };
const idem = { type: "object", properties: { "idempotency-key": { type: "string", minLength: 8, maxLength: 128 } }, required: ["idempotency-key"] };
const sec = [{ bearer: [] }];

function limiter(capacity: number, perSec: number) {
  const b = new Map<string, { tokens: number; at: number }>();
  return (key: string) => {
    const now = Date.now(), s = b.get(key) ?? { tokens: capacity, at: now };
    s.tokens = Math.min(capacity, s.tokens + ((now - s.at) / 1000) * perSec); s.at = now;
    const ok = s.tokens >= 1; if (ok) s.tokens -= 1; b.set(key, s);
    return { ok, remaining: Math.floor(s.tokens), resetS: Math.ceil((capacity - s.tokens) / perSec) };
  };
}

export async function build(opts: { rateLimit?: number; logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? true, genReqId: () => randomBytes(8).toString("hex"), bodyLimit: 128 * 1024 });
  const { ds, chunks } = loadFixtures();
  const ix = indexDataset({ ...ds, keyframes: [] });
  addKeyframes(ix, ds.keyframes);
  const publicDs: Dataset = { ...ds, keyframes: [] };
  const limit = limiter(opts.rateLimit ?? 240, (opts.rateLimit ?? 240) / 60);
  const metrics = new Map<string, { n: number; errors: number; lat: number[] }>();

  await app.register(swagger, { openapi: { openapi: "3.1.0", info: { title: "CHRONOS API", version: "1.0.0", description: "Spatial-temporal history: entities, illustrative boundaries, relationships, events, stories. Years are historical integers (-500 = 500 BCE) and year 0 is rejected. Mutations need an Idempotency-Key. Errors are {error:{code,message,traceId}}. Lists are paginated with ?limit and ?cursor." }, components: { securitySchemes: { bearer: { type: "http", scheme: "bearer" } } }, servers: [{ url: "http://localhost:8500" }] } });

  app.addHook("onRequest", async (req, reply) => {
    req.t0 = process.hrtime.bigint();
    const m = /^00-([0-9a-f]{32})-([0-9a-f]{16})-0[01]$/.exec(String(req.headers.traceparent ?? ""));
    req.traceId = m ? m[1] : randomBytes(16).toString("hex");
    reply.header("traceparent", `00-${req.traceId}-${randomBytes(8).toString("hex")}-01`).header("x-content-type-options", "nosniff").header("referrer-policy", "no-referrer");
    const origin = String(req.headers.origin ?? ""), allowed = (process.env.CORS_ORIGINS ?? "http://localhost:8501,http://127.0.0.1:8501,http://localhost:3000").split(",");
    if (allowed.includes(origin)) reply.header("access-control-allow-origin", origin).header("vary", "origin").header("access-control-allow-headers", "authorization,content-type,idempotency-key,traceparent").header("access-control-expose-headers", "traceparent,ratelimit-limit,ratelimit-remaining,ratelimit-reset");
    if (req.method === "OPTIONS") return reply.code(204).send();
    const h = String(req.headers.authorization ?? "");
    if (h.startsWith("Bearer ")) {
      const r = await pool.query("SELECT t.role, t.label, o.id, o.slug FROM api_tokens t JOIN organizations o ON o.id = t.organization_id WHERE t.token_sha256 = $1", [sha256(h.slice(7))]);
      if (!r.rows[0]) throw new ApiError(401, "unauthenticated", "unknown token");
      req.auth = { org: r.rows[0].id, slug: r.rows[0].slug, role: r.rows[0].role, label: r.rows[0].label };
    }
    const rl = limit(req.auth?.label ?? req.ip);
    reply.header("ratelimit-limit", opts.rateLimit ?? 240).header("ratelimit-remaining", rl.remaining).header("ratelimit-reset", rl.resetS);
    if (!rl.ok) { reply.header("retry-after", rl.resetS); throw new ApiError(429, "rate_limited", "too many requests"); }
  });
  app.addHook("onResponse", async (req, reply) => {
    const route = `${req.method} ${req.routeOptions.url ?? "unmatched"}`, m = metrics.get(route) ?? { n: 0, errors: 0, lat: [] };
    m.n++; if (reply.statusCode >= 500) m.errors++; m.lat.push(Number(process.hrtime.bigint() - req.t0) / 1e6); if (m.lat.length > 2000) m.lat.shift();
    metrics.set(route, m);
    req.log.info({ traceId: req.traceId, route, status: reply.statusCode, tenant: req.auth?.slug }, "request");
  });
  app.setErrorHandler((e: Error & { statusCode?: number; validation?: unknown }, req, reply) => {
    if (e instanceof ApiError) return reply.code(e.status).send({ error: { code: e.code, message: e.message, traceId: req.traceId, details: e.details } });
    if (e.validation) return reply.code(400).send({ error: { code: "invalid_request", message: e.message, traceId: req.traceId } });
    req.log.error({ err: e, traceId: req.traceId }, "unhandled");
    return reply.code(e.statusCode && e.statusCode < 500 ? e.statusCode : 500).send({ error: { code: "internal", message: e.statusCode && e.statusCode < 500 ? e.message : "internal error", traceId: req.traceId } });
  });
  const need = (req: FastifyRequest, role?: "operator"): Auth => {
    if (!req.auth) throw new ApiError(401, "unauthenticated", "Bearer token required");
    if (role && req.auth.role === "viewer") throw new ApiError(403, "forbidden", "viewer tokens cannot change anything");
    return req.auth;
  };
  async function idempotent(req: FastifyRequest, reply: FastifyReply, run: () => Promise<{ status: number; body: unknown }>) {
    const a = need(req, "operator"), key = String(req.headers["idempotency-key"]), hash = sha256(JSON.stringify(req.body ?? null));
    const prior = await withTenant(a.org, (c) => c.query("SELECT request_sha256, status, response FROM idempotency_keys WHERE key = $1", [key]));
    if (prior.rows[0]) {
      if (prior.rows[0].request_sha256 !== hash) throw new ApiError(409, "idempotency_conflict", "this Idempotency-Key was used with a different request");
      return reply.code(prior.rows[0].status).header("idempotent-replayed", "true").send(prior.rows[0].response);
    }
    const out = await run();
    await withTenant(a.org, (c) => c.query("INSERT INTO idempotency_keys (tenant_id, key, method, path, request_sha256, status, response) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING", [a.org, key, req.method, req.url, hash, out.status, out.body]));
    return reply.code(out.status).send(out.body);
  }
  /** Path/query year in historical numbering; year 0 does not exist. */
  const yearOf = (v: unknown, name = "year") => {
    const n = Number(v);
    try { return assertYear(n); } catch (e) { throw new ApiError(400, e instanceof YearError && n === 0 ? "no_year_zero" : "invalid_year", e instanceof YearError && n === 0 ? `${name}=0 does not exist: 1 BCE (-1) is followed by 1 CE (1)` : `${name} must be a non-zero integer (negative = BCE)`); }
  };
  const ent = (id: string) => { const e = ix.byId.get(id); if (!e) throw new ApiError(404, "not_found", `no entity ${id}`); return e; };
  const page = <T,>(rows: T[], limit: number, cursor: string | undefined) => { const start = cursor ? Number(Buffer.from(cursor, "base64url").toString()) : 0; const items = rows.slice(start, start + limit); return { items, nextCursor: start + limit < rows.length ? Buffer.from(String(start + limit)).toString("base64url") : null }; };
  const Ent = { type: "object", required: ["id", "type", "name", "start", "cite"], additionalProperties: true, properties: { id: { type: "string" }, type: { type: "string", enum: ["polity", "city", "person", "technology"] }, name: { type: "string" }, start: { type: "integer" }, end: { type: "integer" }, cite: Arr } };
  const EventS = { type: "object", required: ["id", "name", "start", "lon", "lat", "cite"], additionalProperties: true, properties: { id: { type: "string" }, name: { type: "string" }, start: { type: "integer" }, end: { type: "integer" }, lon: { type: "number" }, lat: { type: "number" }, cite: Arr } };
  const yearParam = { type: "object", properties: { year: { type: "string", pattern: "^-?\\d+$" } }, required: ["year"] };

  app.get("/healthz", { schema: { hide: true } }, async () => { await pool.query("SELECT 1"); return { ok: true, entities: ds.entities.length, keyframes: ds.keyframes.length }; });
  app.get("/openapi.json", { schema: { hide: true } }, async () => app.swagger());
  app.get("/metrics", { schema: { hide: true } }, async (_, reply) => {
    const q = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };
    const lines = ["# TYPE chronos_requests_total counter", "# TYPE chronos_request_errors_total counter", "# TYPE chronos_request_latency_ms summary"];
    for (const [r, m] of metrics) { lines.push(`chronos_requests_total{route="${r}"} ${m.n}`, `chronos_request_errors_total{route="${r}"} ${m.errors}`); for (const p of [0.5, 0.95, 0.99]) lines.push(`chronos_request_latency_ms{route="${r}",quantile="${p}"} ${q(m.lat, p).toFixed(2)}`); }
    lines.push(`chronos_db_pool_total ${pool.totalCount}`, `chronos_db_pool_waiting ${pool.waitingCount}`);
    return reply.type("text/plain; version=0.0.4").send(lines.join("\n") + "\n");
  });

  app.get("/v1/dataset", { schema: { tags: ["catalog"], summary: "Entities, events, relationships, routes, stories, sources and population estimates (boundaries come from /v1/boundaries)", response: { 200: Obj } } }, async () => publicDs);

  app.get("/v1/time/:year/snapshot", { schema: { tags: ["timeline"], summary: "The world in one year: polities with their (illustrative) boundary, cities with published population estimates, events, routes, people", params: yearParam,
    response: { 200: { type: "object", required: ["year", "polities", "cities", "events", "routes"], properties: { year: { type: "integer" }, polities: Arr, cities: Arr, events: { type: "array", items: EventS }, routes: Arr, people: Arr } }, 400: Err } } }, async (req) => {
    const y = yearOf((req.params as { year: string }).year);
    const s = snapshot(ix, toAstro(y));
    return { ...s, people: s.people.map((p) => ({ id: p.id, name: p.name })) };
  });

  app.get("/v1/entities/:id", { schema: { tags: ["entities"], params: { type: "object", properties: { id: { type: "string" } } }, response: { 200: Ent, 404: Err } } }, async (req) => ent((req.params as { id: string }).id));

  app.get("/v1/entities/:id/relationships", { schema: { tags: ["entities"], summary: "Relationships, optionally only those valid in a year", params: { type: "object", properties: { id: { type: "string" } } }, querystring: { type: "object", properties: { year: { type: "string", pattern: "^-?\\d+$" } } },
    response: { 200: { type: "object", properties: { items: { type: "array", items: { type: "object", required: ["id", "type", "from", "to", "other"], additionalProperties: true, properties: { id: { type: "string" }, type: { type: "string" }, from: { type: "integer" }, to: { type: "integer" }, other: { type: "string" } } } } } }, 400: Err, 404: Err } } }, async (req) => {
    const { id } = req.params as { id: string }, q = req.query as { year?: string };
    ent(id);
    return { items: relationshipsAt(ix, id, q.year !== undefined ? yearOf(q.year) : undefined) };
  });

  app.get("/v1/boundaries", { schema: { tags: ["boundaries"], summary: "Illustrative boundaries valid in a year (PostGIS), optionally intersecting a bbox; each with the keyframe it comes from and the interpolated outline",
    querystring: { type: "object", required: ["year"], properties: { year: { type: "string", pattern: "^-?\\d+$" }, bbox: { type: "string", pattern: "^-?[\\d.]+,-?[\\d.]+,-?[\\d.]+,-?[\\d.]+$" } } },
    response: { 200: { type: "object", properties: { year: { type: "integer" }, illustrative: { type: "boolean" }, items: Arr } }, 400: Err } } }, async (req) => {
    const q = req.query as { year: string; bbox?: string }, y = yearOf(q.year);
    const box = q.bbox?.split(",").map(Number);
    if (box && !(box[0] < box[2] && box[1] < box[3])) throw new ApiError(400, "invalid_bbox", "bbox is minLon,minLat,maxLon,maxLat");
    // historical integers sort like time (there is no 0), so year comparisons work directly in SQL
    const r = await pool.query(`SELECT e.slug, g.valid_from_year, g.valid_to_year, g.source_reference, g.metadata->>'uncKm' AS unc, g.metadata->>'interpolate' AS interp
      FROM temporal_geometries g JOIN historical_entities e ON e.id = g.entity_id
      WHERE g.valid_from_year <= $1 AND (g.valid_to_year IS NULL OR g.valid_to_year > $1)
        AND ($2::float8 IS NULL OR ST_Intersects(g.geom, ST_MakeEnvelope($2, $3, $4, $5, 4326)))
      ORDER BY e.slug`, [y, box?.[0] ?? null, box?.[1] ?? null, box?.[2] ?? null, box?.[3] ?? null]);
    const items = r.rows.filter((x) => isActive(ix.byId.get(x.slug)!, y)).map((x) => {
      const b = boundaryAt(ix, x.slug, toAstro(y));
      return { polity: x.slug, keyframe: { from: x.valid_from_year, to: x.valid_to_year, uncKm: Number(x.unc), interpolate: x.interp === "true", source: x.source_reference }, basis: b?.basis, t: b?.t, parts: b?.parts.map((p) => ({ id: p.id, mode: p.mode, alpha: p.alpha, ring: p.ring.map(([lo, la]) => [+lo.toFixed(3), +la.toFixed(3)]) })) };
    });
    return { year: y, illustrative: true, items };
  });

  app.get("/v1/boundaries/chunks/:chunk", { schema: { tags: ["boundaries"], summary: "Keyframes for one millennium of astronomical years (what the web map loads)", params: { type: "object", properties: { chunk: { type: "integer", minimum: -10, maximum: 2 } } }, response: { 200: Obj, 400: Err } } }, async (req) => {
    if (process.env.FAIL_BOUNDARIES === "1") throw new ApiError(503, "boundaries_unavailable", "boundary service unavailable (simulated outage)");
    const c = (req.params as { chunk: number }).chunk;
    return { chunk: c, keyframes: chunks.get(c) ?? [] };
  });

  app.get("/v1/events", { schema: { tags: ["events"], summary: "Events in a year range; region is a region slug (e.g. china) or a bbox minLon,minLat,maxLon,maxLat",
    querystring: { type: "object", properties: { from: { type: "string", pattern: "^-?\\d+$" }, to: { type: "string", pattern: "^-?\\d+$" }, region: { type: "string", maxLength: 80 }, limit: { type: "integer", minimum: 1, maximum: 200, default: 50 }, cursor: { type: "string" } } },
    response: { 200: { type: "object", properties: { items: { type: "array", items: EventS }, nextCursor: { type: ["string", "null"] } } }, 400: Err } } }, async (req) => {
    const q = req.query as { from?: string; to?: string; region?: string; limit: number; cursor?: string };
    const a = q.from !== undefined ? yearOf(q.from, "from") : -99999, b = q.to !== undefined ? yearOf(q.to, "to") : 99999;
    if (toAstro(b === 99999 ? 9999 : b) < toAstro(a === -99999 ? -9999 : a)) throw new ApiError(400, "invalid_range", "`to` is before `from`");
    let ids: Set<string> | null = null;
    if (q.region && /^-?[\d.]+,-?[\d.]+,-?[\d.]+,-?[\d.]+$/.test(q.region)) {
      const [x0, y0, x1, y1] = q.region.split(",").map(Number);
      ids = new Set((await pool.query("SELECT slug FROM events WHERE ST_Intersects(location, ST_MakeEnvelope($1,$2,$3,$4,4326)::geography)", [x0, y0, x1, y1])).rows.map((r) => r.slug));
    }
    const rows = ds.events.filter((e) => within(e.start, a, b) && (ids ? ids.has(e.id) : !q.region || e.entities.some((id) => ix.byId.get(id)?.region === q.region))).sort((m, n) => toAstro(m.start) - toAstro(n.start));
    return page(rows, q.limit, q.cursor);
  });

  app.get("/v1/stories/:slug", { schema: { tags: ["stories"], params: { type: "object", properties: { slug: { type: "string" } } }, response: { 200: { type: "object", required: ["slug", "title", "chapters"], additionalProperties: true, properties: { slug: { type: "string" }, title: { type: "string" }, chapters: Arr } }, 404: Err } } }, async (req) => {
    const s = ds.stories.find((x) => x.slug === (req.params as { slug: string }).slug);
    if (!s) throw new ApiError(404, "not_found", "no such story");
    return s;
  });

  app.get("/v1/search", { schema: { tags: ["search"], summary: "Search entities (disambiguated by year), events, routes and stories", querystring: { type: "object", required: ["q"], properties: { q: { type: "string", minLength: 1, maxLength: 80 }, year: { type: "string", pattern: "^-?\\d+$" } } }, response: { 200: { type: "object", properties: { items: Arr } }, 400: Err } } }, async (req) => {
    const q = req.query as { q: string; year?: string };
    return { items: search(ix, q.q, q.year !== undefined ? { year: yearOf(q.year) } : {}) };
  });

  app.get("/v1/annotations", { schema: { tags: ["annotations"], security: sec, querystring: { type: "object", properties: { entity: { type: "string" } } }, response: { 200: { type: "object", properties: { items: Arr } }, 401: Err } } }, async (req) => {
    const a = need(req), q = req.query as { entity?: string };
    const r = await withTenant(a.org, (c) => c.query("SELECT n.id, e.slug AS entity, n.year, n.text, n.created_by, n.created_at FROM annotations n JOIN historical_entities e ON e.id = n.entity_id WHERE n.deleted_at IS NULL AND ($1::text IS NULL OR e.slug = $1) ORDER BY n.created_at", [q.entity ?? null]));
    return { items: r.rows.map((x) => ({ id: x.id, entityId: x.entity, year: x.year, text: x.text, author: x.created_by, createdAt: x.created_at })) };
  });

  app.post("/v1/annotations", { schema: { tags: ["annotations"], security: sec, summary: "An institution's private curator note on an entity at a year", headers: idem,
    body: { type: "object", required: ["entityId", "year", "text"], additionalProperties: false, properties: { entityId: { type: "string" }, year: { type: "integer" }, text: { type: "string", minLength: 1, maxLength: 500 } } },
    response: { 201: { type: "object", additionalProperties: true, properties: { id: { type: "string" }, entityId: { type: "string" }, year: { type: "integer" }, text: { type: "string" } } }, 400: Err, 401: Err, 403: Err, 404: Err, 409: Err } } }, async (req, reply) =>
    idempotent(req, reply, async () => {
      const a = need(req, "operator"), b = req.body as { entityId: string; year: number; text: string };
      const y = yearOf(b.year), e = ent(b.entityId);
      if (!isActive(e, y) && e.type !== "person") throw new ApiError(400, "out_of_lifespan", `${e.name} did not exist in ${y}`);
      const id = uid(`note:${a.org}:${req.headers["idempotency-key"]}`);
      await withTenant(a.org, async (c) => {
        await c.query("INSERT INTO annotations (id, tenant_id, entity_id, year, text, created_by) VALUES ($1,$2,$3,$4,$5,$6)", [id, a.org, uid(`entity:${e.id}`), y, b.text, a.label]);
        await audit(c, a.org, a.label, "annotation.create", id, { entity: e.id, year: y }, req.traceId);
      });
      return { status: 201, body: { id, entityId: e.id, year: y, text: b.text, author: a.label, createdAt: new Date().toISOString() } };
    }));

  app.get("/v1/audit", { schema: { tags: ["admin"], security: sec, response: { 200: { type: "object", properties: { items: Arr, chainValid: { type: "boolean" } } }, 401: Err } } }, async (req) => {
    const a = need(req);
    const r = await withTenant(a.org, (c) => c.query("SELECT tenant_id, actor, action, target, detail, prev_hash, hash, at FROM audit_log ORDER BY id"));
    let prev = "genesis", ok = true;
    for (const x of r.rows) { if (x.prev_hash !== prev || sha256(prev + canonical({ tenant: x.tenant_id, actor: x.actor, action: x.action, target: x.target, detail: x.detail })) !== x.hash) ok = false; prev = x.hash; }
    return { items: r.rows.map((x) => ({ actor: x.actor, action: x.action, target: x.target, at: x.at })), chainValid: ok };
  });

  app.post("/v1/telemetry", { schema: { hide: true } }, async (req, reply) => {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    if (!body || typeof body !== "object") throw new ApiError(400, "invalid_request", "telemetry sample must be an object");
    await pool.query("INSERT INTO client_telemetry (sample) VALUES ($1)", [body]);
    return reply.code(204).send();
  });
  app.addContentTypeParser("text/plain", { parseAs: "string" }, (_r, b, done) => done(null, b));
  return app;
}
export { chunkOf };
