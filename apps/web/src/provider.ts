// Data providers. StaticProvider reads the bundled fixtures (the public sandbox); ApiProvider reads the same data from the Docker
// stack's API. Boundaries come from a separate "boundary service" (one chunk per millennium) that can be told to fail, so the
// outage and recovery path can be shown: the map keeps every chunk it already has and retries with backoff.
import { traceparent } from "@chronos/telemetry";
import { ChronosClient, type Annotation } from "@chronos/sdk";
import type { Dataset, Keyframe } from "@chronos/domain";

export class FeedError extends Error { status: number; constructor(status: number, msg: string) { super(msg); this.status = status; } }

export interface DataProvider {
  readonly kind: "static" | "api";
  down: boolean;
  load(): Promise<Dataset>;
  chunk(c: number): Promise<Keyframe[]>;
  annotations(entityId: string): Promise<Annotation[]>;
  addAnnotation(a: { entityId: string; year: number; text: string }, key: string): Promise<Annotation>;
}

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { headers: { traceparent: traceparent() } });
  if (!r.ok) throw new FeedError(r.status, `${r.status} ${r.statusText}`);
  return r.json() as Promise<T>;
}
const outage = () => new FeedError(503, "boundary service unavailable (simulated outage)");

export class StaticProvider implements DataProvider {
  readonly kind = "static" as const;
  down = false;
  private notes: Annotation[] = [];
  load() { return getJson<Dataset>(`${base}/data/chronos.json`); }
  async chunk(c: number) {
    if (this.down) { await new Promise((r) => setTimeout(r, 300)); throw outage(); }
    return (await getJson<{ keyframes: Keyframe[] }>(`${base}/data/boundaries/${c}.json`)).keyframes;
  }
  async annotations(entityId: string) { return this.notes.filter((n) => n.entityId === entityId); }
  async addAnnotation(a: { entityId: string; year: number; text: string }, key: string) {
    const prior = this.notes.find((n) => n.id === key);
    if (prior) return prior;
    const n = { ...a, id: key, author: "you (this browser only)", createdAt: new Date().toISOString() };
    this.notes.push(n);
    return n;
  }
}

export class ApiProvider implements DataProvider {
  readonly kind = "api" as const;
  down = false;
  private client: ChronosClient;
  constructor(url: string, token: string) { this.client = new ChronosClient(url, token); }
  load() { return this.client.dataset(); }
  async chunk(c: number) { if (this.down) throw outage(); return (await this.client.boundaryChunk(c)).keyframes; }
  async annotations(entityId: string) { return (await this.client.annotations(entityId)).items; }
  addAnnotation(a: { entityId: string; year: number; text: string }, key: string) { return this.client.addAnnotation(a, key); }
}

export function makeProvider(): DataProvider {
  const api = process.env.NEXT_PUBLIC_API_URL;
  return api ? new ApiProvider(api, process.env.NEXT_PUBLIC_DEMO_TOKEN ?? "museum-curator-demo") : new StaticProvider();
}

export async function withRetry<T>(fn: () => Promise<T>, onWait: (attempt: number, ms: number, err: Error) => void, max = 9): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try { return await fn(); } catch (e) {
      if (attempt >= max) throw e;
      const ms = Math.min(16000, 1000 * 2 ** (attempt - 1));
      onWait(attempt, ms, e as Error);
      await new Promise((r) => setTimeout(r, ms));
    }
  }
}
