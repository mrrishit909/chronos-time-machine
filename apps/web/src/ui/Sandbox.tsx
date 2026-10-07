"use client";
// The time machine's controls: top bar (search, modes, failure lab), the continuous timeline, the inspector for the selected
// entity, the Rome-Han style comparison on synchronised timelines, and authored stories with scroll-controlled chapters.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  astroFloorToYear, astroToU, compareSide, formatSpan, formatYear, isActive, nameAt, populationAt, relationshipsAt, toAstro, uToAstro, boundaryAt,
  type Entity, type HYear,
} from "@chronos/domain";
import { clock, dropChunksExcept, get, jump, openCompare, openStory, provider, recommendations, select, send, set, useApp } from "../store.ts";
import { startTour, } from "../store.ts";
import { stepTour } from "../runtime.ts";
import { journeyStops } from "../journey.ts";
import { citeText, people, span, SRC_SHORT, yr } from "./fmt.ts";

export function TopBar() {
  const list = useApp((s) => s.listView), reduced = useApp((s) => s.reduced), paused = useApp((s) => s.motionPaused), hud = useApp((s) => s.hud);
  const [ops, setOps] = useState(false);
  return (
    <header className="topbar">
      <div className="brand"><b>CHRONOS</b><span className="badge" title="Facts are cited; boundaries are illustrative outlines drawn for this project">CITED FACTS · ILLUSTRATIVE BORDERS</span></div>
      <FeedPill />
      <nav aria-label="View controls">
        <button onClick={() => set({ palette: true })} aria-keyshortcuts="Control+K Meta+K">Search <kbd>⌘K</kbd></button>
        <button aria-pressed={list} onClick={() => set({ listView: !list })} aria-keyshortcuts="L">Text timeline</button>
        <button aria-pressed={reduced} onClick={() => set({ reduced: !reduced })} aria-keyshortcuts="M">Reduced motion</button>
        <button aria-pressed={paused} onClick={() => set({ motionPaused: !paused, playing: false })}>{paused ? "Resume motion" : "Pause motion"}</button>
        <button aria-pressed={hud} onClick={() => set({ hud: !hud })}>Telemetry</button>
        <button onClick={() => set({ help: true })} aria-keyshortcuts="?">Keys</button>
        <div className="menu">
          <button aria-expanded={ops} onClick={() => setOps(!ops)}>Failure lab ▾</button>
          {ops ? (
            <div className="menu-pop" role="menu">
              <button role="menuitem" onClick={() => { setOps(false); provider.down = true; dropChunksExcept(clock.x); }}>Cut the boundary service (and empty the cache of other eras)</button>
              <button role="menuitem" onClick={() => { setOps(false); provider.down = false; }}>Restore the boundary service</button>
              <button role="menuitem" onClick={() => { setOps(false); document.querySelector<HTMLCanvasElement>(".globe canvas")?.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext(); }}>Lose the GPU context</button>
            </div>
          ) : null}
        </div>
      </nav>
    </header>
  );
}

function FeedPill() {
  const f = useApp((s) => s.feed);
  const text = f.status === "ok" ? "Boundaries live" : f.status === "recovered" ? "Boundaries recovered" : `Boundary service down · retry ${f.attempt} in ${Math.round(f.waitMs / 1000)} s`;
  return <span className={`pill feed-${f.status === "retrying" ? "down" : "ok"}`} role="status">{f.status === "retrying" ? "▲" : "●"} {text}</span>;
}

export function Banner() {
  const f = useApp((s) => s.feed), x = useApp((s) => s.x);
  if (f.status === "ok") return null;
  if (f.status === "recovered") return <div className="banner ok" role="status">Boundary service recovered: outlines for every era are back. <button onClick={() => set((s) => ({ feed: { ...s.feed, status: "ok" } }))}>Dismiss</button></div>;
  const eras = f.missing.map((c) => `${formatYear(astroFloorToYear(c * 1000 || 1))}-${formatYear(astroFloorToYear(c * 1000 + 999))}`);
  return (
    <div className="banner warn" role="alert">
      <b>Boundary service unavailable</b> ({f.message}). Cities, events, routes and every text still work; outlines are shown only for eras already loaded. Missing: {eras.join(", ")}.
      Retrying with backoff (attempt {f.attempt}). <span className="muted">Now: {yr(x)}</span>
    </div>
  );
}

// ---------- timeline ----------
const TICKS: HYear[] = [-10000, -5000, -3000, -1000, 1, 500, 1000, 1500, 1800, 2000];
export function Timeline() {
  const x = useApp((s) => s.x), playing = useApp((s) => s.playing), ix = useApp((s) => s.ix);
  const evU = useMemo(() => (ix?.ds.events ?? []).map((e) => astroToU(toAstro(e.start))), [ix]);
  const bins = useMemo(() => { const b = new Array(60).fill(0); for (const u of evU) b[Math.min(59, Math.floor(u * 60))]++; return b; }, [evU]);
  const max = Math.max(1, ...bins);
  const u = astroToU(x);
  return (
    <footer className="timeline" aria-label="Time">
      <div className="transport">
        <button onClick={() => set({ playing: !playing, motionPaused: false, tour: null })} aria-keyshortcuts="Space">{playing ? "Pause" : "Play"}</button>
        <button onClick={() => jump(toAstro(-500))}>500 BCE</button>
        <button onClick={() => jump(toAstro(117))}>117 CE</button>
        <button onClick={() => jump(2025)}>Today</button>
        <output className="clock" aria-live="off">{yr(x)}</output>
      </div>
      <div className="track">
        <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden>
          {bins.map((v, i) => <rect key={i} x={(i / 60) * 100 + 0.1} width={100 / 60 - 0.2} y={30 - (v / max) * 12} height={(v / max) * 12} className="hist" />)}
          {TICKS.map((t) => <line key={t} x1={astroToU(toAstro(t)) * 100} x2={astroToU(toAstro(t)) * 100} y1={14} y2={18} className="tick" />)}
          <line x1={u * 100} x2={u * 100} y1={0} y2={30} className="cursor" />
        </svg>
        <input type="range" min={0} max={10000} step={1} value={Math.round(u * 10000)} aria-label="Year" aria-valuetext={yr(x)}
          onChange={(e) => { set({ playing: false, tour: null }); jump(uToAstro(+e.target.value / 10000)); }} />
        <div className="hours" aria-hidden>{TICKS.map((t) => <span key={t} style={{ left: `${astroToU(toAstro(t)) * 100}%` }}>{t === 1 ? "1 CE" : t < 0 ? `${(-t).toLocaleString("en-US")} BCE` : t}</span>)}</div>
      </div>
      <p className="tl-legend">The scale compresses the deep past (equal steps of time-before-present on a log scale). Bars: events per stretch of the slider. There is no year 0: 1 BCE is followed by 1 CE.</p>
    </footer>
  );
}

// ---------- inspector ----------
export function Inspector() {
  const view = useApp((s) => s.view), sel = useApp((s) => s.selected), ix = useApp((s) => s.ix), x = useApp((s) => s.x), tour = useApp((s) => s.tour);
  useApp((s) => s.chunks.length); // re-render when boundary chunks arrive (keyframes are added to the index in place)
  if (!ix) return null;
  const e = sel ? ix.byId.get(sel) : undefined;
  if (view === "compare") return <ComparePanel />;
  if (view === "story") return <StoryPanel />;
  if (!e || view !== "focus") return <Hint />;
  const y = astroFloorToYear(x);
  const rels = relationshipsAt(ix, e.id, y);
  const allRels = relationshipsAt(ix, e.id);
  const b = e.type === "polity" ? boundaryAt(ix, e.id, x) : null;
  const pop = e.type === "city" ? populationAt(ix, e.id, x) : null;
  const ours = e.type === "polity" ? ix.ds.areaSeries?.[e.id] : undefined;
  const nearest = ours?.length ? ours.reduce((a, p) => (Math.abs(toAstro(p[0]) - x) < Math.abs(toAstro(a[0]) - x) ? p : a)) : null;
  const pub = ix.ds.areas.filter((a) => a.polity === e.id);
  const stops = e.type === "polity" ? journeyStops(ix, e.id) : [];
  const evs = ix.ds.events.filter((v) => v.entities.includes(e.id));
  const name = (id: string) => ix.byId.get(id)?.name ?? id;
  return (
    <aside className="panel right" aria-label="Inspector">
      <p className="kicker">{e.type}{isActive(e, y) ? "" : " · not in existence at this date"}</p>
      <h2>{nameAt(e, y)}</h2>
      {nameAt(e, y) !== e.name ? <p className="muted small">Also known as {e.name}</p> : null}
      <dl className="kv">
        <dt>Dates</dt><dd>{span(e)}</dd>
        {e.active && e.active.length > 1 ? <><dt>Active</dt><dd>{e.active.map(([a, c]) => formatSpan(a, c)).join("; ")}</dd></> : null}
        {e.lon !== undefined ? <><dt>Place</dt><dd>{e.lat!.toFixed(2)}°, {e.lon.toFixed(2)}°{e.locUncKm ? ` (site uncertain, ±${e.locUncKm} km)` : ""}</dd></> : null}
      </dl>
      <p>{e.summary}</p>
      {b ? (
        <div className="box">
          <h3>Boundary at {yr(x)} <small>(illustrative)</small></h3>
          <p className="small">{b.basis === "keyframe" ? `Held from the ${formatYear(b.from)} keyframe${b.to !== null ? ` until ${formatYear(b.to)}` : ""} (the sources describe a change, not a gradual one)` : b.basis === "interpolated" ? `Interpolated ${Math.round(b.t * 100)}% of the way from ${formatYear(b.from)} to ${formatYear(b.to!)}` : `Before the first drawn keyframe (${formatYear(b.from)}), shown dimmed`}. Uncertainty ±{Math.round(b.uncKm)} km.</p>
          <p className="small muted">{b.note}</p>
          {nearest ? <p className="small">Land area of this outline in {formatYear(nearest[0])}: <b>{nearest[1].toFixed(2)} million km²</b>{pub.length ? <>; published estimates: {pub.map((p) => `${p.areaMkm2.join("-")} M km² (${p.years.map((v) => formatYear(v)).join("-")})`).join("; ")}</> : null}.</p> : null}
          {stops.length > 1 ? (
            <div className="row">
              <button className="primary" onClick={() => startTour(e.id)}>{tour?.polity === e.id && tour.phase !== "done" ? "Journey running…" : "Play its expansion"}</button>
              {tour?.polity === e.id ? <><button onClick={() => stepTour(-1)}>Previous stop</button><button onClick={() => stepTour(1)}>Next stop</button></> : null}
            </div>
          ) : null}
          {tour?.polity === e.id ? <p className="phase" aria-live="polite">Stop {tour.stop + 1} of {stops.length}: {formatYear(stops[tour.stop].year)}, {stops[tour.stop].label}</p> : null}
        </div>
      ) : null}
      {e.type === "city" ? (
        <div className="box">
          <h3>Population at {yr(x)}</h3>
          {pop?.mid ? <p>{pop.low === pop.high ? people(pop.low) : `${people(pop.low)} - ${people(pop.high)}`} <small>({pop.basis === "record" ? "published figure" : pop.basis === "interpolated" ? `interpolated between ${formatYear(pop.year0)} and ${formatYear(pop.year1)}` : `held from ${formatYear(pop.year0)}`}; {pop.sources.map((s) => SRC_SHORT[s] ?? s).join(", ")})</small></p>
            : <p className="muted small">{pop?.basis === "listed-no-figure" ? "Listed among the largest cities without a figure." : "No published estimate for this date (the compilation lists cities only when they were among the largest)."}</p>}
        </div>
      ) : null}
      {e.type === "polity" ? (
        <div className="row">
          <label>Compare with <select aria-label="Compare with" value="" onChange={(ev) => ev.target.value && openCompare(e.id, ev.target.value)}>
            <option value="">choose…</option>
            {ix.ds.entities.filter((o) => o.type === "polity" && o.id !== e.id && o.id !== "warring-state-han").map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select></label>
        </div>
      ) : null}
      <h3>Relationships at {yr(x)}</h3>
      {rels.length ? <ul className="mini">{rels.map((r) => <li key={r.id}><button onClick={() => select(r.other)}>{r.direction === "out" ? `${label(r.type)} ${name(r.other)}` : `${name(r.other)} ${label(r.type)} this`}</button> <small>{formatSpan(r.from, r.from === r.to ? undefined : r.to)}{r.note ? ` · ${r.note}` : ""}</small></li>)}</ul> : <p className="muted small">None valid at this date{allRels.length ? ` (${allRels.length} at other dates)` : ""}.</p>}
      {evs.length ? <><h3>Events</h3><ul className="mini">{evs.map((v) => <li key={v.id}><button onClick={() => jump(toAstro(v.start))}>{formatYear(v.start)}: {v.name}</button></li>)}</ul></> : null}
      <Notes entity={e} />
      <h3>Sources</h3>
      <ul className="cites">{e.cite.map((c, i) => <li key={i}>{citeText(c, ix.ds.sources)}</li>)}</ul>
      <button className="ghost" onClick={() => select(null)}>Back to the map</button>
    </aside>
  );
}
const label = (t: string) => ({ succeeded_by: "succeeded by", conquered: "conquered", war: "at war with", trade: "traded with", diplomacy: "contact with", capital_of: "capital of", treaty: "treaty with", split_into: "split into" } as Record<string, string>)[t] ?? t;

function Notes({ entity }: { entity: Entity }) {
  const [notes, setNotes] = useState<{ id: string; text: string; author: string; year: number }[]>([]);
  const [text, setText] = useState("");
  useEffect(() => { provider.annotations(entity.id).then(setNotes).catch(() => setNotes([])); }, [entity.id]);
  return (
    <div className="notes">
      <h3>Curator notes <small>{provider.kind === "api" ? "(your institution only)" : "(kept in this browser only)"}</small></h3>
      {notes.length ? <ul className="mini">{notes.map((n) => <li key={n.id}>{formatYear(n.year)}: {n.text} <small>· {n.author}</small></li>)}</ul> : null}
      <form className="row" onSubmit={async (e) => { e.preventDefault(); if (!text.trim()) return; const n = await provider.addAnnotation({ entityId: entity.id, year: astroFloorToYear(get().x), text: text.trim() }, crypto.randomUUID()); setNotes((l) => [...l, n]); setText(""); }}>
        <input aria-label="Note" value={text} maxLength={500} placeholder="Add a note for this date" onChange={(e) => setText(e.target.value)} />
        <button type="submit">Add</button>
      </form>
    </div>
  );
}

function Hint() {
  const recs = recommendations().slice(0, 3), ix = useApp((s) => s.ix), explored = useApp((s) => s.explored);
  return (
    <aside className="panel right hint" aria-label="Inspector">
      <h2>Time machine</h2>
      <p>Drag the timeline, click a state or a city, or search with <kbd>⌘K</kbd>. Drag to turn the globe, scroll to zoom.</p>
      <p className="legend"><span className="sw solid" /> cited keyframe outline <span className="sw dashed" /> interpolated <span className="sw band" /> uncertainty <span className="sw city" /> city (size = published estimate) <span className="sw route" /> trade route</p>
      <h3>Stories {explored.length ? <small>(ranked by what you explored)</small> : null}</h3>
      <ul className="mini">{(recs.length ? recs.map((r) => ix!.ds.stories.find((s) => s.slug === r.slug)!) : ix?.ds.stories ?? []).map((s) => <li key={s.slug}><button onClick={() => openStory(s.slug)}>{s.title}</button> <small>{formatSpan(s.from, s.to)}</small></li>)}</ul>
    </aside>
  );
}

// ---------- comparison ----------
function ComparePanel() {
  const cmp = useApp((s) => s.compare), ix = useApp((s) => s.ix), x = useApp((s) => s.x);
  if (!cmp || !ix) return null;
  const sides = cmp.map((id) => compareSide(ix, id));
  const a0 = Math.min(...sides.map((s) => toAstro(s.windows[0][0]))), a1 = Math.max(...sides.map((s) => toAstro(s.windows.at(-1)![1])));
  const pad = (a1 - a0) * 0.05, lo = a0 - pad, hi = a1 + pad, X = (y: number) => ((toAstro(y) - lo) / (hi - lo)) * 100;
  const maxArea = Math.max(1, ...sides.flatMap((s) => [...s.area.map((p) => p[1]), ...s.published.flatMap((p) => p.areaMkm2)]));
  const maxPop = Math.max(1, ...sides.flatMap((s) => s.capitals.flatMap((c) => c.pop.map((p) => p[2]))));
  const cursor = ((x - lo) / (hi - lo)) * 100;
  const COLORS = ["#ff8a6b", "#ffc46b"];
  return (
    <aside className="panel compare" aria-label="Comparison">
      <h2>{sides[0].name} <i>and</i> {sides[1].name}</h2>
      <p className="small muted">One cursor drives both timelines (the year {yr(x)}). Drag on a timeline to move it.</p>
      {sides.map((s, k) => (
        <section key={s.id} className="lane" aria-label={`${s.name} timeline`}>
          <h3 style={{ color: COLORS[k] }}>{s.name} <small>{s.windows.map(([a, b]) => formatSpan(a, b)).join("; ")}</small></h3>
          <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="lanesvg"
            onPointerDown={(e) => { const r = (e.currentTarget as SVGElement).getBoundingClientRect(); jump(lo + ((e.clientX - r.left) / r.width) * (hi - lo)); }}>
            {s.windows.map(([a, b], i) => <rect key={i} x={X(a)} width={X(b) - X(a)} y={1} height={4} fill={COLORS[k]} opacity={0.6} />)}
            <polyline fill="none" stroke={COLORS[k]} strokeWidth={0.8} vectorEffect="non-scaling-stroke" points={s.area.map(([y, v]) => `${X(y)},${38 - (v / maxArea) * 28}`).join(" ")} />
            {s.published.map((p, i) => p.years.length === 2 && p.table === "timelineAtTheTime"
              ? <rect key={i} x={X(p.years[0])} width={Math.max(0.6, X(p.years[1]) - X(p.years[0]))} y={38 - (Math.max(...p.areaMkm2) / maxArea) * 28} height={Math.max(0.8, ((Math.max(...p.areaMkm2) - Math.min(...p.areaMkm2)) / maxArea) * 28)} fill="none" stroke="#fff" strokeWidth={0.6} vectorEffect="non-scaling-stroke" />
              : <circle key={i} cx={X(p.years[0])} cy={38 - (p.areaMkm2[0] / maxArea) * 28} r={1.1} fill="#fff" />)}
            {s.events.map((e) => <line key={e.id} x1={X(e.year)} x2={X(e.year)} y1={6} y2={9} stroke="#fff3d6" strokeWidth={0.4} vectorEffect="non-scaling-stroke" />)}
            <line x1={cursor} x2={cursor} y1={0} y2={40} stroke="#fff" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
          </svg>
          <p className="small">Area of the illustrative outline (line) against published estimates (white dots and boxes), max {maxArea.toFixed(1)} M km². Ticks: events.</p>
          {s.capitals.filter((c) => c.pop.length).map((c) => (
            <div key={c.city} className="small">Capital {c.name} ({formatSpan(c.from, c.to)}): {(() => { const p = c.pop.reduce((a, q) => (Math.abs(toAstro(q[0]) - x) < Math.abs(toAstro(a[0]) - x) ? q : a)); return `${people(p[1])}${p[2] !== p[1] ? ` - ${people(p[2])}` : ""} around ${formatYear(p[0])}`; })()}
              <svg viewBox="0 0 100 10" preserveAspectRatio="none" className="popsvg" aria-hidden>{c.pop.map(([y, l, h], i) => <rect key={i} x={X(y)} width={0.8} y={10 - (h / maxPop) * 10} height={Math.max(0.3, ((h - l) / maxPop) * 10)} fill={COLORS[k]} />)}</svg>
            </div>
          ))}
        </section>
      ))}
      <h3>Side by side at {yr(x)}</h3>
      <table className="side"><tbody>
        {sides.map((s) => { const nb = s.area.reduce<[HYear, number] | null>((a, p) => (!a || Math.abs(toAstro(p[0]) - x) < Math.abs(toAstro(a[0]) - x) ? p : a), null); const e = ix.byId.get(s.id)!; const live = isActive(e, astroFloorToYear(x)); const ev = s.events.reduce<{ name: string; year: number } | null>((a, v) => (toAstro(v.year) <= x && (!a || toAstro(v.year) > toAstro(a.year)) ? v : a), null);
          return <tr key={s.id}><th scope="row">{s.name}</th><td>{live ? `${nb ? nb[1].toFixed(1) : "–"} M km² (outline)` : "not in existence"}</td><td>{ev ? `last: ${ev.name} (${formatYear(ev.year)})` : "–"}</td></tr>; })}
      </tbody></table>
      <div className="row"><button onClick={() => send({ type: "BACK" })}>Close comparison</button><button onClick={() => openStory("silk-road", 1)}>Open the Silk Road story</button></div>
    </aside>
  );
}

// ---------- stories ----------
function StoryPanel() {
  const st = useApp((s) => s.story), ix = useApp((s) => s.ix), reduced = useApp((s) => s.reduced);
  const ref = useRef<HTMLDivElement>(null);
  const story = st && ix ? ix.ds.stories.find((s) => s.slug === st.slug) : undefined;
  useEffect(() => {
    const el = ref.current;
    if (!el || !story) return;
    // scroll-controlled camera: the chapter in the middle of the panel drives the camera and the clock
    const onScroll = () => {
      const secs = [...el.querySelectorAll<HTMLElement>("[data-ch]")], mid = el.scrollTop + 1; // the chapter at the top of the panel is current
      let k = 0, f = 0;
      secs.forEach((s, i) => { if (mid >= s.offsetTop) { k = i; f = Math.min(1, (mid - s.offsetTop) / s.offsetHeight); } });
      const c = story.chapters[k];
      if (get().story?.chapter !== k) set({ story: { slug: story.slug, chapter: k } });
      const a = toAstro(c.from), b = toAstro(c.to);
      jump(get().reduced ? a : a + (b - a) * f);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [story]);
  // a chapter chosen by button or deep link scrolls into view (a chapter reached by scrolling already is)
  useEffect(() => {
    const el = ref.current, k = st?.chapter ?? 0, sec = el?.querySelectorAll<HTMLElement>("[data-ch]")[k];
    if (!el || !sec) return;
    const mid = el.scrollTop + 1;
    if (mid < sec.offsetTop || mid >= sec.offsetTop + sec.offsetHeight) el.scrollTop = sec.offsetTop;
  }, [story?.slug, st?.chapter]);
  if (!story || !ix) return null;
  const recs = recommendations().slice(0, 2);
  return (
    <aside className="panel right story" aria-label={`Story: ${story.title}`}>
      <p className="kicker">Story · {formatSpan(story.from, story.to)}</p>
      <h2>{story.title}</h2>
      <div className="chapters" ref={ref}>
        {story.chapters.map((c, i) => (
          <section key={i} data-ch={i} className={`chap ${st!.chapter === i ? "on" : ""}`} aria-current={st!.chapter === i}>
            <h3>{i + 1}. {c.title} <small>{formatSpan(c.from, c.to)}</small></h3>
            <p>{c.text}</p>
            <p className="small muted">{c.cite.map((x) => citeText(x, ix.ds.sources)).join("; ")}</p>
            <div className="row">
              {c.entities.slice(0, 3).map((id) => <button key={id} onClick={() => select(id)}>{ix.byId.get(id)?.name}</button>)}
              {i + 1 < story.chapters.length ? <button className="primary" onClick={() => openStory(story.slug, i + 1)}>Next chapter</button> : null}
            </div>
          </section>
        ))}
        <section className="chap end">
          <h3>Next</h3>
          <ul className="mini">{recs.map((r) => <li key={r.slug}><button onClick={() => openStory(r.slug)}>{ix.ds.stories.find((s) => s.slug === r.slug)!.title}</button> <small>{r.why.join(", ")}</small></li>)}</ul>
          <button onClick={() => { jump(2025); send({ type: "BACK" }); }}>Jump to the present</button>
        </section>
      </div>
      <p className="small muted">{reduced ? "Reduced motion: each chapter shows its first year; no camera travel." : "Scrolling the chapters moves the camera and the clock."}</p>
      <button className="ghost" onClick={() => send({ type: "BACK" })}>Close story</button>
    </aside>
  );
}

export { journeyStops };
