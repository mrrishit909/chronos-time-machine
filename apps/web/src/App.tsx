"use client";
import dynamic from "next/dynamic";
import { useEffect, useRef } from "react";
import { prefersReducedMotion } from "@chronos/motion";
import { astroFloorToYear, toAstro } from "@chronos/domain";
import { clock, get, jump, loadAll, openCompare, openStory, select, send, set, useApp } from "./store.ts";
import { readLink, writeLink } from "./url.ts";
import { isIntro } from "./journey.ts";
import { sceneProbe, telemetry } from "./runtime.ts";
import Intro from "./ui/Intro.tsx";
import Overlay from "./ui/Overlay.tsx";
import { Banner, Inspector, Timeline, TopBar } from "./ui/Sandbox.tsx";
import { Help, Palette } from "./ui/Dialogs.tsx";
import ListView from "./ui/ListView.tsx";
import Hud from "./ui/Hud.tsx";

const MapView = dynamic(() => import("./scene/Map.tsx"), { ssr: false });
const hasWebGL = () => { try { return !!document.createElement("canvas").getContext("webgl2"); } catch { return false; } };

function useKeyboard() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (["INPUT", "SELECT", "TEXTAREA"].includes(t?.tagName) || t?.closest?.("dialog")) return;
      const s = get();
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || e.key === "/") { e.preventDefault(); set({ palette: true }); return; }
      if (isIntro(s.view) || e.altKey || e.metaKey || e.ctrlKey) return;
      // arrow steps grow with distance from the present: 1 year near today, centuries in the deep past
      const step = (sign: number) => { const d = Math.max(1, Math.round(Math.abs(2025 - clock.x) / 100)) * (e.shiftKey ? 10 : 1); set({ playing: false, tour: null }); jump(clock.x + sign * d); };
      switch (e.key) {
        case " ": e.preventDefault(); set({ playing: !s.playing, motionPaused: false, tour: null }); break;
        case "ArrowRight": step(1); break;
        case "ArrowLeft": step(-1); break;
        case "l": case "L": set({ listView: !s.listView }); break;
        case "m": case "M": set({ reduced: !s.reduced }); break;
        case "p": case "P": set({ motionPaused: !s.motionPaused, playing: false }); break;
        case "c": case "C": openCompare("roman-empire", "han-dynasty"); break;
        case "?": set({ help: true }); break;
        case "Escape": if (s.view !== "explore") { if (s.view === "focus") select(null); else send({ type: "BACK" }); } break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** Restore state from the URL once data is loaded, then keep the URL in step. */
function useDeepLink() {
  const ready = useApp((s) => s.load.status === "ready");
  const applied = useRef(false);
  useEffect(() => {
    if (!ready || applied.current) return;
    applied.current = true;
    const l = readLink(location.search);
    if (l.rm) set({ reduced: true });
    if (l.view) set({ listView: true });
    if (l.year !== undefined || l.enter || l.sel || l.cmp || l.story) send({ type: "ENTER" });
    if (l.year !== undefined) jump(toAstro(l.year));
    if (l.story) openStory(l.story, l.ch ?? 0);
    else if (l.cmp) { if (l.sel) select(l.sel); openCompare(l.cmp[0], l.cmp[1]); }
    else if (l.sel) select(l.sel);
    if (l.year !== undefined && !l.story) jump(toAstro(l.year));
    let last = "";
    setInterval(() => {
      const s = get();
      if (isIntro(s.view)) return;
      const link = writeLink({ year: s.playing || s.tour ? undefined : astroFloorToYear(clock.x), sel: s.view === "focus" || s.view === "compare" ? s.selected ?? undefined : undefined,
        cmp: s.view === "compare" ? s.compare ?? undefined : undefined, story: s.view === "story" ? s.story?.slug : undefined, ch: s.view === "story" ? s.story?.chapter : undefined,
        view: s.listView ? "list" : undefined, rm: s.reduced || undefined, enter: true });
      if (link !== last) { last = link; history.replaceState(null, "", link); }
    }, 400);
  }, [ready]);
}

export default function App() {
  const view = useApp((s) => s.view), listView = useApp((s) => s.listView), webgl = useApp((s) => s.webgl), load = useApp((s) => s.load), announce = useApp((s) => s.announce), reduced = useApp((s) => s.reduced);
  useKeyboard();
  useDeepLink();
  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    set({ reduced: prefersReducedMotion() || readLink(location.search).rm === true, webgl: hasWebGL() ? "ok" : "unsupported" });
    const onChange = () => set({ reduced: mq.matches });
    mq.addEventListener("change", onChange);
    telemetry.start();
    loadAll();
    (window as unknown as { __chronos: unknown }).__chronos = { state: get, clock, telemetry: () => telemetry.s, probe: () => ({ ...sceneProbe }) }; // read-only handle for e2e tests and the recorder
    return () => mq.removeEventListener("change", onChange);
  }, []);
  useEffect(() => { document.documentElement.dataset.reduced = reduced ? "1" : "0"; }, [reduced]);
  const intro = isIntro(view), show3d = !listView && webgl === "ok";
  return (
    <div className={`app view-${view} ${intro ? "is-intro" : "is-sandbox"}`}>
      <a className="skip" href="#main-panels">Skip to the panels</a>
      {webgl !== "unsupported" ? <div className="globe-wrap" aria-hidden={!show3d} style={{ visibility: show3d || intro ? "visible" : "hidden" }}><MapView /></div> : null}
      {show3d ? <Overlay /> : null}
      <div className="sr-only" role="status" aria-live="polite">{announce}</div>
      {load.status === "error" ? <div className="banner warn" role="alert">Could not load the dataset: {load.message}. <button onClick={() => loadAll()}>Retry</button></div> : null}
      {load.status === "loading" ? <div className="loading" role="status">Loading…</div> : null}
      <Intro />
      {!intro ? (
        <>
          <TopBar />
          <Banner />
          <div id="main-panels" className="panels">
            {listView || webgl !== "ok" ? <ListView /> : null}
            <Inspector />
          </div>
          <Timeline />
          <Hud />
        </>
      ) : null}
      <Palette />
      <Help />
    </div>
  );
}
