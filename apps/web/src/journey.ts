// The views as a deterministic machine (packages/motion), plus the camera journey through a polity's key regions as a script.
// The store asks the machine which view follows an event; the scene animates toward that view's camera. Reduced motion changes
// how fast, never where.
import { transition, type MachineDef } from "@chronos/motion";
import { centroid, toAstro, type Index, type LonLat } from "@chronos/domain";

export type View = "intro0" | "intro1" | "intro2" | "intro3" | "explore" | "focus" | "compare" | "story";
export type JourneyEvent = { type: "CHAPTER"; n: number } | { type: "ENTER" } | { type: "SELECT" } | { type: "COMPARE" } | { type: "STORY" } | { type: "BACK" };

const intro = (n: number): View => (["intro0", "intro1", "intro2", "intro3"] as const)[Math.max(0, Math.min(3, n))];
const introOn = { on: { CHAPTER: (e: { n: number }) => intro(e.n), ENTER: "explore" as View, SELECT: "focus" as View, COMPARE: "compare" as View, STORY: "story" as View } };
export const journey: MachineDef<View, JourneyEvent> = {
  initial: "intro0",
  states: {
    intro0: introOn, intro1: introOn, intro2: introOn, intro3: introOn,
    explore: { on: { SELECT: "focus", COMPARE: "compare", STORY: "story", CHAPTER: (e) => intro(e.n) } },
    focus: { on: { SELECT: "focus", COMPARE: "compare", STORY: "story", BACK: "explore" } },
    compare: { on: { SELECT: "focus", STORY: "story", BACK: "focus" } },
    story: { on: { SELECT: "focus", COMPARE: "compare", BACK: "explore", STORY: "story" } },
  },
};
export const next = (v: View, e: JourneyEvent) => transition(journey, v, e);
export const isIntro = (v: View) => v.startsWith("intro");

/** Intro chapters: the year each one shows and where the camera looks. */
export const INTRO = [
  { year: -10000, lon: 40, lat: 30, dist: 3.6, title: "10,000 BCE" },
  { year: -3000, lon: 42, lat: 30, dist: 2.4, title: "The first cities" },
  { year: -500, lon: 45, lat: 32, dist: 3.0, title: "Empires" },
  { year: 117, lon: 60, lat: 35, dist: 3.4, title: "Rome and Han" },
] as const;

/**
 * A polity's camera journey: one stop per boundary keyframe, at the centre of the part that is new at that keyframe (where the
 * expansion happened), with the time set to that keyframe's year. Deterministic from the data.
 */
export interface Stop { year: number; lon: number; lat: number; dist: number; label: string }
export function journeyStops(ix: Index, polity: string): Stop[] {
  const kfs = ix.kfByPolity.get(polity) ?? [];
  const stops: Stop[] = [];
  let seen = new Set<string>();
  for (const k of kfs) {
    const fresh = k.rs.filter((p) => !seen.has(p.id));
    const target = (fresh.length ? fresh : k.rs).reduce((a, b) => (span(b.ring) > span(a.ring) ? b : a));
    const [lon, lat] = centroid(target.ring);
    const all = k.rs.flatMap((p) => p.ring), sp = span(all);
    stops.push({ year: k.year, lon, lat, dist: Math.min(3.4, Math.max(1.7, 1.2 + sp / 30)), label: target.label ?? k.note });
    seen = new Set(k.rs.map((p) => p.id));
  }
  return stops.sort((a, b) => toAstro(a.year) - toAstro(b.year));
}
function span(r: LonLat[]) { let a = 999, b = 999, c = -999, d = -999; for (const [x, y] of r) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return Math.max(c - a, d - b); }
