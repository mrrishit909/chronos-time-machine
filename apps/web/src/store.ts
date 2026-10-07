// Application state, the source of truth. Continuous time lives in `clock.x` (astronomical years, fractional while scrubbing or
// playing) and is copied to the store a few times a second for the UI; the scene reads the clock directly.
import { useSyncExternalStore } from "react";
import {
  addKeyframes, astroFloorToYear, chunkOf, indexDataset, toAstro, recommendStories, type Dataset, type Explored, type Index,
} from "@chronos/domain";
import { next, type JourneyEvent, type View } from "./journey.ts";
import { makeProvider, withRetry, type DataProvider } from "./provider.ts";

export interface AppState {
  view: View;
  ix: Index | null;
  load: { status: "idle" | "loading" | "ready" | "error"; message?: string };
  feed: { status: "ok" | "retrying" | "recovered"; attempt: number; waitMs: number; message?: string; missing: number[] };
  chunks: number[];
  x: number; // astronomical year, continuous
  playing: boolean;
  selected: string | null;
  compare: [string, string] | null;
  story: { slug: string; chapter: number } | null;
  tour: { polity: string; stop: number; phase: "moving" | "holding" | "done" } | null;
  explored: Explored[];
  listView: boolean; reduced: boolean; motionPaused: boolean; hud: boolean; palette: boolean; help: boolean;
  webgl: "ok" | "lost" | "unsupported";
  announce: string;
}

const initial: AppState = {
  view: "intro0", ix: null, load: { status: "idle" }, feed: { status: "ok", attempt: 0, waitMs: 0, missing: [] }, chunks: [],
  x: toAstro(-10000), playing: false, selected: null, compare: null, story: null, tour: null, explored: [],
  listView: false, reduced: false, motionPaused: false, hud: false, palette: false, help: false, webgl: "ok", announce: "",
};

let state: AppState = initial;
const subs = new Set<() => void>();
export const get = () => state;
export function set(p: Partial<AppState> | ((s: AppState) => Partial<AppState>)) { state = { ...state, ...(typeof p === "function" ? p(state) : p) }; for (const s of subs) s(); }
export function useApp<T>(sel: (s: AppState) => T): T {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => sel(state), () => sel(initial));
}
export const send = (e: JourneyEvent) => set((s) => ({ view: next(s.view, e) }));
export const say = (announce: string) => set({ announce });
export const provider: DataProvider = makeProvider();

/** The rendered clock. `jump` is the only way the UI moves time; playback and tours advance it per frame. */
export const clock = { x: initial.x, lastSync: 0 };
export function jump(x: number) {
  clock.x = Math.max(toAstro(-10000), Math.min(2025, x));
  set({ x: clock.x });
  ensureChunks(clock.x);
}
export const year = () => astroFloorToYear(clock.x);

export async function loadAll() {
  set({ load: { status: "loading" } });
  try {
    const ds = await provider.load();
    const ix = indexDataset(ds);
    set({ ix, load: { status: "ready" } });
    await ensureChunks(clock.x);
  } catch (e) {
    set({ load: { status: "error", message: (e as Error).message } });
  }
}

const inflight = new Map<number, Promise<void>>();
/** Make sure the boundary chunks around a time are loaded (this millennium and its neighbours), retrying while the service is down. */
export function ensureChunks(x: number): Promise<void> {
  const ix = get().ix;
  if (!ix) return Promise.resolve();
  const want = [chunkOf(x) - 1, chunkOf(x), chunkOf(x) + 1].filter((c) => c >= -10 && c <= 2);
  return Promise.all(want.map((c) => {
    if (get().chunks.includes(c)) return Promise.resolve();
    const p0 = inflight.get(c);
    if (p0) return p0;
    const p = withRetry(() => provider.chunk(c), (attempt, ms, err) => {
      set((s) => ({ feed: { status: "retrying", attempt, waitMs: ms, message: err.message, missing: [...new Set([...s.feed.missing, c])] } }));
      say(`Boundary service unavailable. Outlines for this era are not loaded; retrying in ${Math.round(ms / 1000)} seconds.`);
    }).then((kfs) => {
      addKeyframes(ix, kfs);
      set((s) => {
        const missing = s.feed.missing.filter((m) => m !== c);
        const recovered = s.feed.status === "retrying" && missing.length === 0;
        if (recovered) say("Boundary service recovered; outlines restored.");
        return { chunks: [...s.chunks, c], feed: { ...s.feed, status: recovered ? "recovered" : s.feed.status, missing } };
      });
    }).catch(() => {}).finally(() => inflight.delete(c));
    inflight.set(c, p);
    return p;
  })).then(() => {});
}

/** Forget cached boundary chunks except those around time x (the failure lab uses this so the outage shows on the next era). */
export function dropChunksExcept(x: number) {
  const ix = get().ix;
  if (!ix) return;
  const keep = new Set([chunkOf(x) - 1, chunkOf(x), chunkOf(x) + 1]);
  for (const [id, list] of ix.kfByPolity) ix.kfByPolity.set(id, list.filter((k) => keep.has(chunkOf(toAstro(k.year)))));
  set((s) => ({ chunks: s.chunks.filter((c) => keep.has(c)) }));
  ensureChunks(x);
}

export function select(id: string | null) {
  if (!id) { set({ selected: null, tour: null }); send({ type: "BACK" }); return; }
  const e = get().ix?.byId.get(id);
  if (!e) return;
  set((s) => ({ selected: id, tour: null, explored: [...s.explored.slice(-20), { year: year(), region: e.region, concepts: e.tags }] }));
  send({ type: "SELECT" });
  say(`${e.name} selected.`);
}

export function startTour(polity: string) {
  const s = get();
  if (!s.ix) return;
  if (s.selected !== polity) select(polity);
  set({ tour: { polity, stop: 0, phase: "moving" }, playing: false });
}

export function openCompare(a: string, b: string) {
  set({ compare: [a, b], tour: null });
  send({ type: "COMPARE" });
  const ix = get().ix!;
  say(`Comparing ${ix.byId.get(a)?.name} and ${ix.byId.get(b)?.name} on synchronised timelines.`);
}

export function openStory(slug: string, chapter = 0) {
  const st = get().ix?.ds.stories.find((x) => x.slug === slug);
  if (!st) return;
  set((s) => ({ story: { slug, chapter }, tour: null, playing: false, explored: [...s.explored.slice(-20), { year: st.from, region: st.regions[0], concepts: st.concepts }] }));
  send({ type: "STORY" });
  jump(toAstro(st.chapters[chapter].from));
  say(`Story: ${st.title}, chapter ${chapter + 1}: ${st.chapters[chapter].title}.`);
}

export const recommendations = () => {
  const s = get();
  return s.ix ? recommendStories(s.ix.ds.stories, s.explored, s.story ? [s.story.slug] : []) : [];
};

export type { Dataset };
