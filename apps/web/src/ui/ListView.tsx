"use client";
// The text-only timeline: everything the map shows for a period, in order, with its citation. Works without WebGL or motion.
import { useMemo, useState } from "react";
import { astroFloorToYear, formatSpan, formatYear, isActive, populationAt, toAstro } from "@chronos/domain";
import { jump, select, useApp } from "../store.ts";
import { citeText, people } from "./fmt.ts";

const PERIODS: [string, number, number][] = [["10,000-3001 BCE", -10000, -3001], ["3000-1001 BCE", -3000, -1001], ["1000-1 BCE", -1000, -1], ["1-500 CE", 1, 500], ["501-1500 CE", 501, 1500], ["1501 CE-today", 1501, 2025]];

export default function ListView() {
  const ix = useApp((s) => s.ix), x = useApp((s) => s.x), webgl = useApp((s) => s.webgl);
  const y = astroFloorToYear(x);
  const [p, setP] = useState(() => Math.max(0, PERIODS.findIndex(([, a, b]) => toAstro(a) <= x && x <= toAstro(b))));
  const [, a, b] = PERIODS[p];
  const rows = useMemo(() => {
    if (!ix) return [];
    const evs = ix.ds.events.filter((e) => toAstro(e.start) >= toAstro(a) && toAstro(e.start) <= toAstro(b)).map((e) => ({ y: e.start, kind: e.kind, title: e.name, text: e.summary, cite: e.cite, id: e.id, when: formatSpan(e.start, e.end, e.unc), entity: false }));
    const ents = ix.ds.entities.filter((e) => e.type !== "city" && toAstro(e.start) >= toAstro(a) && toAstro(e.start) <= toAstro(b)).map((e) => ({ y: e.start, kind: e.type, title: `${e.name} begins`, text: e.summary, cite: e.cite, id: e.id, when: formatSpan(e.start, e.end, e.uncStart), entity: true }));
    return [...evs, ...ents].sort((m, n) => toAstro(m.y) - toAstro(n.y));
  }, [ix, a, b]);
  if (!ix) return null;
  const now = ix.ds.entities.filter((e) => e.type === "polity" && isActive(e, y));
  const cities = ix.ds.entities.filter((e) => e.type === "city" && isActive(e, y)).map((c) => ({ c, p: populationAt(ix, c.id, x) })).filter((r) => r.p?.mid).sort((m, n) => n.p!.mid! - m.p!.mid!).slice(0, 8);
  return (
    <main className="listview" aria-label="Text timeline">
      {webgl !== "ok" ? <p className="banner warn" role="status">{webgl === "lost" ? "The GPU context was lost. The map returns when the browser restores it; everything is here meanwhile." : "No WebGL in this browser, so the time machine runs as text."}</p> : null}
      <h2>In {formatYear(y)}</h2>
      <p>{now.length ? `States on the map: ${now.map((e) => e.name).join(", ")}.` : "No states in this dataset at this date."} {cities.length ? `Largest cities with published estimates: ${cities.map(({ c, p }) => `${c.name} (${people(p!.low)}${p!.high !== p!.low ? `-${people(p!.high)}` : ""})`).join(", ")}.` : ""}</p>
      <div className="chips" role="group" aria-label="Period">
        {PERIODS.map(([l], i) => <button key={l} className="chip" aria-pressed={p === i} onClick={() => setP(i)}>{l}</button>)}
      </div>
      <ol className="tline">
        {rows.map((r) => (
          <li key={`${r.entity ? "e" : "v"}-${r.id}`}>
            <p><b>{r.when}</b> · <span className="muted">{r.kind}</span></p>
            <h3><button className="link" onClick={() => { jump(toAstro(r.y)); if (r.entity) select(r.id); }}>{r.title}</button></h3>
            <p>{r.text}</p>
            <p className="small muted">Source: {r.cite.map((c) => citeText(c, ix.ds.sources)).join("; ")}</p>
          </li>
        ))}
      </ol>
    </main>
  );
}
