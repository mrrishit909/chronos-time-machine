import { astroFloorToYear, formatSpan, formatYear, type Cite, type Entity, type Source } from "@chronos/domain";
export const yr = (x: number) => formatYear(astroFloorToYear(x));
export const span = (e: Entity) => formatSpan(e.start, e.end, e.uncStart || e.uncEnd ? Math.max(e.uncStart ?? 0, e.uncEnd ?? 0) : undefined) + (e.end === undefined ? " - present" : "");
export const people = (v: number | null) => (v === null ? "–" : v >= 1e6 ? `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)} million` : v >= 1000 ? `${Math.round(v / 1000).toLocaleString("en-US")},000` : String(Math.round(v)));
export const SRC_SHORT: Record<string, string> = { morris2010: "Morris 2010", modelski2003: "Modelski 2003", chandler1987: "Chandler 1987" };
export function citeText(c: Cite, sources: Source[]) {
  const s = sources.find((x) => x.id === c.s);
  if (c.s === "britannica") return `Encyclopaedia Britannica, "${c.e}"`;
  if (c.s === "illustrative") return "Illustrative outline (this project)";
  return `${s?.citation.split(". ")[0] ?? c.s}${c.e ? `: ${c.e}` : ""}`;
}
