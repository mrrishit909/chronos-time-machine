// Comparison of two polities on synchronised timelines: their periods, events, the area of their illustrative boundaries
// (measured on land), the published area estimates for the same dates, and the population of their capitals.
import type { HYear } from "./types.ts";
import type { Index } from "./data.ts";
import { populationAt } from "./snapshot.ts";
import { fromAstro, toAstro } from "./years.ts";

/** Names in the area compilation -> polity ids in this dataset. */
export const PUBLISHED_TO_POLITY: Record<string, string> = {
  "Akkadian Empire": "akkadian-empire", "Old Kingdom of Egypt": "egypt-old-kingdom", "New Kingdom of Egypt": "egypt-new-kingdom", "Achaemenid Empire": "achaemenid-empire",
  "Macedonian Empire": "macedonian-empire", "Seleucid Empire": "seleucid-empire", "Ptolemaic Kingdom": "ptolemaic-kingdom", "Maurya Empire": "maurya-empire",
  "Ancient Carthage": "carthage", "Qin dynasty": "qin-dynasty", "Han dynasty": "han-dynasty", "Western Han dynasty": "han-dynasty", "Eastern Han dynasty": "han-dynasty",
  "Roman Empire": "roman-empire", "Western Roman Empire": "western-roman-empire", "Byzantine Empire": "byzantine-empire", "Tang dynasty": "tang-dynasty",
  "Abbasid Caliphate": "abbasid-caliphate", "Northern Song dynasty": "song-dynasty", "Southern Song dynasty": "song-dynasty", "Mongol Empire": "mongol-empire",
  "Mali Empire": "mali-empire", "Ottoman Empire": "ottoman-empire", "Ming dynasty": "ming-dynasty", "Aztec Empire": "aztec-empire", "Inca Empire": "inca-empire",
  "Mughal Empire": "mughal-empire", "Qing dynasty": "qing-dynasty",
};

export interface CompareSide {
  id: string;
  name: string;
  windows: [HYear, HYear][];
  events: { id: string; name: string; year: HYear }[];
  area: [HYear, number][]; // illustrative boundary, land only, million km2
  published: { years: number[]; areaMkm2: number[]; table: string }[];
  capitals: { city: string; name: string; from: HYear; to: HYear; pop: [HYear, number, number][] }[]; // year, low, high
}

export function compareSide(ix: Index, id: string, step = 25): CompareSide {
  const e = ix.byId.get(id);
  if (!e || e.type !== "polity") throw new Error(`not a polity: ${id}`);
  const windows = e.active ?? [[e.start, e.end ?? 2025]];
  const events = ix.ds.events.filter((v) => v.entities.includes(id)).map((v) => ({ id: v.id, name: v.name, year: v.start })).sort((a, b) => toAstro(a.year) - toAstro(b.year));
  const published = ix.ds.areas.filter((a) => a.polity === id).map((a) => ({ years: a.years, areaMkm2: a.areaMkm2, table: a.table }));
  const capitals = ix.ds.relationships.filter((r) => r.type === "capital_of" && r.target === id).map((r) => {
    const c = ix.byId.get(r.source)!, pop: [HYear, number, number][] = [];
    for (let x = toAstro(r.from); x <= toAstro(r.to); x += step) {
      const p = populationAt(ix, c.id, x);
      if (p && p.low !== null && p.high !== null) pop.push([fromAstro(x), p.low, p.high]);
    }
    return { city: c.id, name: c.name, from: r.from, to: r.to, pop };
  });
  return { id, name: e.name, windows, events, area: (ix.ds.areaSeries?.[id] ?? []) as [HYear, number][], published, capitals };
}
