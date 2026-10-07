"use client";
// Labels and event cards positioned over the globe. Cards emerge from their map location (scale from the point) and fold back
// when their moment passes; with reduced motion they simply appear.
import { useEffect, useState } from "react";
import { overlay } from "../scene/Map.tsx";
import { select, useApp } from "../store.ts";

export default function Overlay() {
  const [, tick] = useState(0);
  const reduced = useApp((s) => s.reduced);
  useEffect(() => { let last = -1; const iv = setInterval(() => { if (overlay.version !== last) { last = overlay.version; tick((k) => k + 1); } }, 70); return () => clearInterval(iv); }, []);
  return (
    <div className="overlay" aria-hidden>
      {overlay.labels.map((l) => <span key={l.id} className={`plabel ${l.hi ? "hi" : ""}`} style={{ left: l.x, top: l.y }}>{l.text}</span>)}
      {overlay.cards.map((c, i) => (
        <button key={c.id} tabIndex={-1} className={`ecard ${reduced ? "" : "grow"}`} style={{ left: c.x, top: c.y, ["--i" as string]: i }} onClick={() => select(null)}>
          <b>{c.name}</b><span>{c.when}</span>
        </button>
      ))}
    </div>
  );
}
