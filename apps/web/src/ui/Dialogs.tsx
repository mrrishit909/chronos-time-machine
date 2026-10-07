"use client";
// Command palette (search across entities, events, routes and stories, disambiguated by the current year) and keyboard help.
import { useEffect, useMemo, useRef, useState } from "react";
import { astroFloorToYear, search, toAstro } from "@chronos/domain";
import { get, jump, openStory, select, set, useApp } from "../store.ts";

function useDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
    const c = () => onClose();
    d.addEventListener("close", c);
    return () => d.removeEventListener("close", c);
  }, [open, onClose]);
  return ref;
}

export function Palette() {
  const open = useApp((s) => s.palette), ix = useApp((s) => s.ix);
  const close = useMemo(() => () => set({ palette: false }), []);
  const ref = useDialog(open, close);
  const [q, setQ] = useState(""), [k, setK] = useState(0);
  const items = useMemo(() => {
    if (!ix) return [];
    const y = astroFloorToYear(get().x);
    return search(ix, q, { year: y }).map((h) => ({ label: `${h.title} · ${h.kind}${h.kind === "entity" ? ` · ${ix.byId.get(h.id)?.type}` : ""}`, run: () => {
      if (h.kind === "entity") select(h.id);
      else if (h.kind === "event") jump(toAstro(ix.eventsById.get(h.id)!.start));
      else if (h.kind === "story") openStory(h.id);
      else if (h.kind === "route") jump(toAstro(ix.ds.routes.find((r) => r.id === h.id)!.phases[0].from));
    } }));
  }, [q, ix]);
  const run = (i: number) => { items[i]?.run(); set({ palette: false }); setQ(""); };
  return (
    <dialog ref={ref} className="dialog palette" aria-label="Search">
      <input autoFocus placeholder="Search states, cities, people, events, routes, stories…" value={q} role="combobox" aria-expanded aria-controls="palette-list" aria-activedescendant={`pi-${k}`}
        onChange={(e) => { setQ(e.target.value); setK(0); }}
        onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setK(Math.min(items.length - 1, k + 1)); } if (e.key === "ArrowUp") { e.preventDefault(); setK(Math.max(0, k - 1)); } if (e.key === "Enter") { e.preventDefault(); run(k); } }} />
      <p className="small muted">Names are matched to what they meant at the current year: "Han" in 300 BCE is the Warring State, in 100 CE the dynasty.</p>
      <ul id="palette-list" role="listbox">{items.map((it, i) => <li key={i} id={`pi-${i}`} role="option" aria-selected={i === k}><button onClick={() => run(i)}>{it.label}</button></li>)}</ul>
    </dialog>
  );
}

export function Help() {
  const open = useApp((s) => s.help);
  const close = useMemo(() => () => set({ help: false }), []);
  const ref = useDialog(open, close);
  const keys = [["⌘K / Ctrl K / /", "search"], ["Space", "play / pause time"], ["← →", "back / forward (Shift: bigger steps)"], ["L", "text timeline"], ["M", "reduced motion"], ["P", "pause all motion"], ["C", "compare Rome and Han"], ["Esc", "back"], ["Alt + arrows, Alt + = / -", "turn and zoom the globe"]];
  return (
    <dialog ref={ref} className="dialog" aria-labelledby="help-title">
      <h2 id="help-title">Keyboard</h2>
      <table><tbody>{keys.map(([a, b]) => <tr key={a}><th scope="row"><kbd>{a}</kbd></th><td>{b}</td></tr>)}</tbody></table>
      <button onClick={close}>Close</button>
    </dialog>
  );
}
