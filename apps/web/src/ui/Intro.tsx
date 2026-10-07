"use client";
// The public story, four chapters scrolled over the live globe. Scrolling moves the clock, so the boundaries morph as you read.
// The figures are counted from the loaded dataset.
import { useEffect, useRef } from "react";
import { toAstro, isActive } from "@chronos/domain";
import { get, jump, openCompare, send, useApp } from "../store.ts";
import { introScroll } from "../runtime.ts";
import { INTRO } from "../journey.ts";

export default function Intro() {
  const ref = useRef<HTMLDivElement>(null);
  const ix = useApp((s) => s.ix);
  const view = useApp((s) => s.view);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      const secs = [...el.querySelectorAll<HTMLElement>("[data-chapter]")], mid = el.scrollTop + el.clientHeight * 0.5;
      let f = 0;
      secs.forEach((s, i) => { if (mid >= s.offsetTop) f = Math.min(3, i + Math.min(1, (mid - s.offsetTop) / s.offsetHeight)); });
      introScroll.f = Math.max(0, f - 0.5);
      const ch = Math.min(3, Math.round(introScroll.f));
      if (get().view !== `intro${ch}`) send({ type: "CHAPTER", n: ch });
      // scrolling is a time drag: interpolate the clock between chapter years (snapped to chapters under reduced motion)
      const g = get().reduced ? Math.round(introScroll.f) : introScroll.f, i = Math.min(3, Math.floor(g)), t = g - i;
      const a = toAstro(INTRO[i].year), b = toAstro(INTRO[Math.min(3, i + 1)].year);
      jump(a + (b - a) * t);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => el.removeEventListener("scroll", onScroll);
  }, []);
  const ents = ix?.ds.entities ?? [], pop = ix?.ds.pop ?? [];
  const at = (y: number, type: string) => ents.filter((e) => e.type === type && isActive(e, y)).length;
  const cites = ix ? [...ix.ds.entities, ...ix.ds.events, ...ix.ds.relationships].reduce((s, x) => s + x.cite.length, 0) : 0;
  const go = (n: number) => ref.current?.querySelectorAll<HTMLElement>("[data-chapter]")[n]?.scrollIntoView({ behavior: get().reduced ? "auto" : "smooth" });
  return (
    <div className="intro" ref={ref} aria-label="Introduction" hidden={!view.startsWith("intro")}>
      <section data-chapter="0" className="chapter">
        <p className="kicker">CHRONOS · a time machine for 12,000 years</p>
        <h1>10,000 BCE. No cities, no states, no writing.</h1>
        <p>Scroll to move through time. Every date, place and event here comes from a cited reference ({cites.toLocaleString("en-US")} citations); boundaries are <b>illustrative outlines</b>, drawn for this project and labelled as such.</p>
        <button className="ghost" onClick={() => go(1)}>Start</button>
      </section>
      <section data-chapter="1" className="chapter">
        <h2>3000 BCE: the first cities.</h2>
        <p>Uruk in southern Mesopotamia is the largest settlement on Earth, with about 40,000-45,000 people by the estimates of Morris and Modelski. City sizes on the map are those published estimates ({pop.filter((p) => p.low !== null || p.high !== null).length} figures from Morris, Modelski and Chandler); a hollow ring means the city is listed without a figure.</p>
      </section>
      <section data-chapter="2" className="chapter">
        <h2>500 BCE: empires.</h2>
        <p>The Persian Empire of Darius I reaches from the Indus to Egypt. {ix ? at(-500, "polity") : "–"} states on this map exist in 500 BCE, and {ix ? at(-500, "city") : "–"} cities. A solid outline is a cited keyframe; a dashed one is interpolated between keyframes, only where the sources describe gradual change. The soft band around each outline is its uncertainty.</p>
      </section>
      <section data-chapter="3" className="chapter">
        <h2>117 CE: Rome and Han.</h2>
        <p>Two empires of similar size at either end of the Silk Road. They knew of each other only faintly: one embassy from "Daqin" is recorded at the Han court, in 166 CE.</p>
        <div className="cta">
          <button className="primary" onClick={() => send({ type: "ENTER" })}>Open the time machine</button>
          <button className="ghost" onClick={() => openCompare("roman-empire", "han-dynasty")}>Compare Rome and Han</button>
        </div>
      </section>
    </div>
  );
}
