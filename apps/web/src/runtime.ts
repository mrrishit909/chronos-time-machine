// Per-frame runtime outside React: the motion orchestrator, telemetry, the intro scroll position, time playback and the camera
// journey (a deterministic script of stops: move the time and camera to a stop, hold, go on).
import { Orchestrator } from "@chronos/motion";
import { Telemetry } from "@chronos/telemetry";
import { astroToU, uToAstro, toAstro } from "@chronos/domain";
import { clock, ensureChunks, get, set, say } from "./store.ts";
import { journeyStops, type Stop } from "./journey.ts";

export const orchestrator = new Orchestrator();
export const telemetry = new Telemetry((s) => {
  const api = process.env.NEXT_PUBLIC_API_URL;
  if (api && typeof navigator !== "undefined") navigator.sendBeacon?.(`${api}/v1/telemetry`, new Blob([JSON.stringify(s)], { type: "application/json" }));
});
/** fractional intro chapter 0..3, written by the Intro component */
export const introScroll = { f: 0 };

export const TOUR = { moveMs: 2600, holdMs: 1400 };
const tourState = { t: 0, from: 0, stops: [] as Stop[], polity: "" };

/** Advance playback (a constant rate along the slider's scale) and the journey. Returns the camera stop the journey wants, if any. */
export function advance(dtMs: number): Stop | null {
  const s = get();
  if (s.motionPaused) return null;
  if (s.playing) {
    const u = astroToU(clock.x) + (dtMs / 1000) * 0.03;
    clock.x = uToAstro(Math.min(1, u));
    if (u >= 1) set({ playing: false });
  }
  if (s.tour && s.ix) {
    if (tourState.polity !== s.tour.polity) { tourState.polity = s.tour.polity; tourState.stops = journeyStops(s.ix, s.tour.polity); tourState.t = 0; tourState.from = clock.x; }
    const stops = tourState.stops, k = s.tour.stop, stop = stops[k];
    if (!stop) { set({ tour: { ...s.tour, phase: "done" } }); return null; }
    if (s.reduced) {
      // reduced motion: each stop is an instant state; the user steps through with Next stop
      clock.x = toAstro(stop.year);
      if (s.tour.phase !== "holding") set({ tour: { ...s.tour, phase: "holding" } });
      return stop;
    }
    tourState.t += dtMs;
    if (s.tour.phase === "moving") {
      const f = Math.min(1, tourState.t / TOUR.moveMs), w = f * f * (3 - 2 * f);
      clock.x = tourState.from + (toAstro(stop.year) - tourState.from) * w;
      if (f >= 1) { tourState.t = 0; set({ tour: { ...s.tour, phase: "holding" } }); say(`${stop.year < 0 ? -stop.year + " BCE" : stop.year + " CE"}: ${stop.label}`); }
    } else if (s.tour.phase === "holding" && tourState.t >= TOUR.holdMs) {
      tourState.t = 0; tourState.from = clock.x;
      if (k + 1 < stops.length) set({ tour: { ...s.tour, stop: k + 1, phase: "moving" } });
      else set({ tour: { ...s.tour, phase: "done" } });
    }
    ensureChunks(clock.x);
    return stop;
  }
  return null;
}
/** Step a reduced-motion (or paused) journey by hand. */
export function stepTour(d: 1 | -1) {
  const s = get();
  if (!s.tour) return;
  const n = Math.max(0, Math.min(tourState.stops.length - 1, s.tour.stop + d));
  tourState.t = 0; tourState.from = clock.x;
  set({ tour: { ...s.tour, stop: n, phase: s.reduced ? "holding" : "moving" } });
}

/** Copy the clock into the store at most every 80 ms (the UI's year readout, panels, URL). */
export function syncClock(now: number) {
  if (Math.abs(get().x - clock.x) > 1e-6 && now - clock.lastSync > 80) { clock.lastSync = now; set({ x: clock.x }); ensureChunks(clock.x); }
}

/** What the scene is drawing (read by the e2e tests). */
export const sceneProbe = { polities: 0, parts: 0, interpolated: 0, routes: 0, cities: 0, eventCards: 0, camDistance: 0, camLonLat: [0, 0] as number[], frames: 0, routePhase: 0 };
