// Typed client for the CHRONOS API (shapes match docs/openapi.json): bearer token, a W3C traceparent per call, an Idempotency-Key on
// every mutation, structured errors as ApiError.
import type { Dataset, Entity, HEvent, Keyframe, Relationship, Story } from "@chronos/domain";

export class ApiError extends Error {
  status: number; code: string; traceId?: string;
  constructor(status: number, code: string, message: string, traceId?: string) { super(message); this.status = status; this.code = code; this.traceId = traceId; }
}
const hex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");

export interface Annotation { id: string; entityId: string; year: number; text: string; author: string; createdAt: string }

export class ChronosClient {
  private base: string; private token?: string;
  constructor(base: string, token?: string) { this.base = base.replace(/\/$/, ""); this.token = token; }
  private async req<T>(method: string, path: string, body?: unknown, key?: string): Promise<T> {
    const headers: Record<string, string> = { traceparent: `00-${hex(16)}-${hex(8)}-01` };
    if (this.token) headers.authorization = `Bearer ${this.token}`;
    if (body !== undefined) headers["content-type"] = "application/json";
    if (method !== "GET") headers["idempotency-key"] = key ?? crypto.randomUUID();
    const r = await fetch(this.base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = r.status === 204 ? null : await r.json().catch(() => null);
    if (!r.ok) throw new ApiError(r.status, j?.error?.code ?? "http_error", j?.error?.message ?? r.statusText, j?.error?.traceId);
    return j as T;
  }
  dataset() { return this.req<Dataset>("GET", "/v1/dataset"); }
  snapshot(year: number) { return this.req<{ year: number; polities: unknown[]; cities: unknown[]; events: HEvent[]; routes: unknown[] }>("GET", `/v1/time/${year}/snapshot`); }
  entity(id: string) { return this.req<Entity>("GET", `/v1/entities/${encodeURIComponent(id)}`); }
  relationships(id: string, year?: number) { return this.req<{ items: Relationship[] }>("GET", `/v1/entities/${encodeURIComponent(id)}/relationships${year !== undefined ? `?year=${year}` : ""}`); }
  boundaries(q: { year: number; bbox?: [number, number, number, number] }) { return this.req<{ year: number; items: unknown[] }>("GET", `/v1/boundaries?year=${q.year}${q.bbox ? `&bbox=${q.bbox.join(",")}` : ""}`); }
  boundaryChunk(chunk: number) { return this.req<{ chunk: number; keyframes: Keyframe[] }>("GET", `/v1/boundaries/chunks/${chunk}`); }
  events(q: { from?: number; to?: number; region?: string; limit?: number; cursor?: string } = {}) { return this.req<{ items: HEvent[]; nextCursor: string | null }>("GET", `/v1/events?${new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]))}`); }
  story(slug: string) { return this.req<Story>("GET", `/v1/stories/${encodeURIComponent(slug)}`); }
  search(q: string, year?: number) { return this.req<{ items: unknown[] }>("GET", `/v1/search?q=${encodeURIComponent(q)}${year !== undefined ? `&year=${year}` : ""}`); }
  annotations(entityId?: string) { return this.req<{ items: Annotation[] }>("GET", `/v1/annotations${entityId ? `?entity=${encodeURIComponent(entityId)}` : ""}`); }
  addAnnotation(a: { entityId: string; year: number; text: string }, key?: string) { return this.req<Annotation>("POST", "/v1/annotations", a, key); }
}
