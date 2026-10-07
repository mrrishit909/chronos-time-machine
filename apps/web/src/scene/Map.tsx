"use client";
// The globe: a muted Earth, polity boundaries painted for the current moment, cities sized by their published population
// estimates, trade routes flowing in the phases the sources give them, event pins, and a camera whose targets come from the view.
// The canvas only draws state; labels and event cards are DOM overlays positioned from here (see Overlay.tsx).
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { shortestAngle } from "@chronos/motion";
import { astroFloorToYear, centroid, snapshot, toAstro, type Snapshot } from "@chronos/domain";
import { clock, get, select, set, useApp } from "../store.ts";
import { advance, introScroll, orchestrator, sceneProbe, syncClock, telemetry } from "../runtime.ts";
import { INTRO, isIntro } from "../journey.ts";
import { H, W, atmosphereMaterial, cityMaterial, dirOf, earthMaterial, lonLatOf, paintBoundaries, routeMaterial } from "./materials.ts";

type Cam = [number, number, number]; // lon, lat, distance from the centre (Earth radius 1)
export const overlay = { labels: [] as { id: string; text: string; x: number; y: number; hi: boolean }[], cards: [] as { id: string; name: string; when: string; x: number; y: number; age: number }[], version: 0 };

/** The current snapshot, recomputed only when the time (to 1/20 of a year) or the loaded boundary chunks change. */
const snap = { key: "", s: null as Snapshot | null };
function current(): Snapshot | null {
  const s = get();
  if (!s.ix) return null;
  const key = `${Math.round(clock.x * 20)}:${s.chunks.length}`;
  if (snap.key !== key) { snap.s = snapshot(s.ix, clock.x); snap.key = key; }
  return snap.s;
}

function camTarget(): Cam | null {
  const s = get();
  if (isIntro(s.view)) {
    const f = s.reduced ? Math.round(introScroll.f) : introScroll.f, i = Math.min(3, Math.floor(f)), t = f - i, a = INTRO[i], b = INTRO[Math.min(3, i + 1)], w = t * t * (3 - 2 * t);
    return [a.lon + (b.lon - a.lon) * w, a.lat + (b.lat - a.lat) * w, a.dist + (b.dist - a.dist) * w];
  }
  if (s.view === "story" && s.story && s.ix) {
    const c = s.ix.ds.stories.find((x) => x.slug === s.story!.slug)?.chapters[s.story.chapter];
    if (c) return [c.camera.lon, c.camera.lat, c.camera.dist];
  }
  if (s.view === "compare" && s.compare && s.ix) {
    const pts = s.compare.map((id) => polityCenter(id)).filter((p): p is [number, number] => !!p);
    if (pts.length === 2) {
      const a = dirOf(...pts[0]), b = dirOf(...pts[1]), m = a.clone().add(b).normalize(), ang = a.angleTo(b);
      const [lon, lat] = lonLatOf(m);
      return [lon, lat, Math.min(4.2, 1.8 + ang * 1.6)];
    }
  }
  if (s.view === "focus" && s.selected && s.ix) {
    const e = s.ix.byId.get(s.selected);
    if (e?.lon !== undefined && e.lat !== undefined) return [e.lon, e.lat, 1.7];
    const c = polityCenter(s.selected);
    if (c) return [c[0], c[1], 2.2];
  }
  return null;
}
function polityCenter(id: string): [number, number] | null {
  const b = current()?.polities.find((p) => p.id === id)?.boundary;
  if (!b?.parts.length) {
    const kfs = get().ix?.kfByPolity.get(id);
    return kfs?.length ? centroid(kfs[Math.floor(kfs.length / 2)].rs.flatMap((p) => p.ring)) : null;
  }
  // area-weighted centre of the parts (Rome's lands sit around the Mediterranean, so this falls near Italy, not in Africa)
  let sx = 0, sy = 0, sw = 0;
  for (const p of b.parts) { const w = area(p.ring) * p.alpha, c = centroid(p.ring); sx += c[0] * w; sy += c[1] * w; sw += w; }
  return sw ? [sx / sw, sy / sw] : centroid(b.parts[0].ring);
}
const area = (r: [number, number][]) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return Math.abs(s / 2); };

function Stars() {
  const g = useMemo(() => {
    const n = 2500, pos = new Float32Array(n * 3);
    let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < n; i++) { const u = rnd() * 2 - 1, t = rnd() * 6.283, r = Math.sqrt(1 - u * u), R = 300 + rnd() * 300; pos.set([R * r * Math.cos(t), R * u, R * r * Math.sin(t)], i * 3); }
    return new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(pos, 3));
  }, []);
  return <points geometry={g}><pointsMaterial size={1.3} sizeAttenuation={false} color="#d8d0c0" transparent opacity={0.6} depthWrite={false} /></points>;
}

function Earth({ low }: { low: boolean }) {
  const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  const mats = useMemo(() => {
    const day = new THREE.TextureLoader().load(`${base}/textures/earth-day-${low ? "1k" : "2k"}.jpg`);
    day.colorSpace = THREE.SRGBColorSpace; day.anisotropy = 4;
    return { earth: earthMaterial(day), atmo: atmosphereMaterial() };
  }, [base, low]);
  return (
    <>
      <mesh material={mats.earth}><sphereGeometry args={[1, low ? 96 : 160, low ? 48 : 80]} /></mesh>
      <mesh material={mats.atmo} scale={1.03}><sphereGeometry args={[1, 64, 32]} /></mesh>
    </>
  );
}

/** Boundaries: painted into a canvas texture whenever the snapshot changes. */
function Boundaries({ low }: { low: boolean }) {
  const paint = useMemo(() => {
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    return { ctx: c.getContext("2d")!, tex, key: "" };
  }, []);
  useFrame(() => {
    const s = get(), sn = current();
    if (!sn || !s.ix) return;
    const hi = new Set([s.selected, ...(s.compare ?? []), ...(s.story ? s.ix.ds.stories.find((x) => x.slug === s.story!.slug)?.chapters[s.story.chapter].entities ?? [] : [])]);
    const key = `${snap.key}:${[...hi].join(",")}:${s.view}`;
    if (key === paint.key) return;
    paint.key = key;
    const focus = s.view === "compare" || s.view === "focus" || s.view === "story";
    const items = sn.polities.filter((p) => p.boundary && p.id !== "warring-state-han").map((p) => ({ boundary: p.boundary!, color: p.color ?? "#c9a66b", highlight: hi.has(p.id), dim: focus && hi.size > 0 && !hi.has(p.id) }));
    sceneProbe.parts = paintBoundaries(paint.ctx, items);
    sceneProbe.polities = items.length;
    sceneProbe.interpolated = items.filter((i) => i.boundary.basis === "interpolated").length;
    paint.tex.needsUpdate = true;
  });
  return <mesh scale={1.002} renderOrder={2}><sphereGeometry args={[1, low ? 96 : 160, low ? 48 : 80]} /><meshBasicMaterial map={paint.tex} transparent depthWrite={false} /></mesh>;
}

function Cities() {
  const ix = useApp((s) => s.ix);
  const mat = useMemo(() => cityMaterial(), []);
  const geo = useMemo(() => {
    const cs = ix?.ds.entities.filter((e) => e.type === "city") ?? [], n = cs.length;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    cs.forEach((c, i) => { const p = dirOf(c.lon!, c.lat!).multiplyScalar(1.004); pos.set([p.x, p.y, p.z], i * 3); });
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    for (const k of ["size", "ring", "known", "sel"]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage));
    return { g, cs };
  }, [ix]);
  useFrame(({ gl }) => {
    const sn = current(), s = get();
    if (!sn) return;
    const active = new Map(sn.cities.map((c) => [c.id, c]));
    const [size, ring, known, sel] = (["size", "ring", "known", "sel"] as const).map((k) => geo.g.getAttribute(k) as THREE.BufferAttribute);
    geo.cs.forEach((c, i) => {
      const st = active.get(c.id), p = st?.pop;
      const mid = p?.mid ?? null, hi = p?.high ?? p?.low ?? null;
      // disc radius ~ log(midpoint), ring ~ log(upper bound): 1,000 people -> small, 1,000,000 -> large
      const r = (v: number) => Math.max(0.15, (Math.log10(v) - 2.5) / 4);
      size.array[i] = st ? (hi ? 6 + 26 * r(hi) : 5) : 0;
      ring.array[i] = mid && hi ? Math.min(0.9, r(mid) / r(hi) * 0.86) : 0;
      known.array[i] = mid ? 1 : 0;
      sel.array[i] = c.id === s.selected ? 1 : 0;
    });
    for (const a of [size, ring, known, sel]) a.needsUpdate = true;
    mat.uniforms.uScale.value = Math.min(2, gl.getPixelRatio());
    sceneProbe.cities = sn.cities.length;
  });
  return <points geometry={geo.g} material={mat} renderOrder={4} />;
}

function Routes() {
  const ix = useApp((s) => s.ix);
  const lines = useMemo(() => (ix?.ds.routes ?? []).map((r) => {
    const pts: THREE.Vector3[] = [], along: number[] = [];
    let d = 0;
    for (let k = 0; k < r.waypoints.length - 1; k++) {
      const a = dirOf(...r.waypoints[k]), b = dirOf(...r.waypoints[k + 1]), ang = a.angleTo(b), n = Math.max(2, Math.ceil(ang / 0.02));
      for (let i = k ? 1 : 0; i <= n; i++) {
        const t = i / n, v = new THREE.Vector3().copy(a).multiplyScalar(Math.sin((1 - t) * ang) / Math.sin(ang)).add(b.clone().multiplyScalar(Math.sin(t * ang) / Math.sin(ang))).normalize();
        if (pts.length) d += pts[pts.length - 1].angleTo(v) * 6371;
        pts.push(v.multiplyScalar(1.006)); along.push(d);
      }
    }
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    g.setAttribute("along", new THREE.BufferAttribute(new Float32Array(along), 1));
    const color = r.id === "atlantic-slave-trade" ? "#c98c8c" : r.id === "maritime-silk" || r.id === "manila-galleon" ? "#8fd0ff" : "#ffd27a";
    const m = routeMaterial(color);
    const line = new THREE.Line(g, m);
    line.renderOrder = 5;
    return { id: r.id, line, m };
  }), [ix]);
  useFrame((st) => {
    const sn = current(), s = get();
    if (!sn) return;
    const active = new Map(sn.routes.map((r) => [r.id, r.phase]));
    const story = s.story && s.ix ? s.ix.ds.stories.find((x) => x.slug === s.story!.slug)?.chapters[s.story.chapter].routes ?? [] : [];
    let n = 0;
    for (const l of lines) {
      const ph = active.get(l.id);
      l.line.visible = !!ph;
      if (!ph) continue;
      n++;
      l.m.uniforms.uIntensity.value = ph.intensity;
      l.m.uniforms.uHi.value = story.includes(l.id) ? 1 : 0;
      // flows move only with time; reduced motion or pause freezes them in place
      if (!s.reduced && !s.motionPaused) l.m.uniforms.uTime.value = st.clock.elapsedTime;
      sceneProbe.routePhase = l.m.uniforms.uTime.value;
    }
    sceneProbe.routes = n;
  });
  return <>{lines.map((l) => <primitive key={l.id} object={l.line} />)}</>;
}

/** Event pins in the scene, and the screen positions of labels and event cards for the DOM overlay. */
function Pins() {
  const { camera, size } = useThree();
  const pinGeo = useMemo(() => new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(60 * 3), 3)), []);
  const seen = useRef(new Map<string, number>());
  const last = useRef(0);
  useFrame(() => {
    const sn = current(), s = get();
    if (!sn) return;
    const now = performance.now();
    const project = (lon: number, lat: number) => {
      const p = dirOf(lon, lat), cam = camera.position.clone().normalize();
      if (p.dot(cam) < 0.15) return null; // behind the globe
      const v = p.clone().multiplyScalar(1.01).project(camera);
      return { x: ((v.x + 1) / 2) * size.width, y: ((1 - v.y) / 2) * size.height };
    };
    const evs = [...sn.events].sort((a, b) => Math.abs(toAstro(a.start) - clock.x) - Math.abs(toAstro(b.start) - clock.x)).slice(0, 20);
    const pos = pinGeo.getAttribute("position") as THREE.BufferAttribute;
    evs.forEach((e, i) => { const p = dirOf(e.lon, e.lat).multiplyScalar(1.008); pos.setXYZ(i, p.x, p.y, p.z); });
    pinGeo.setDrawRange(0, evs.length);
    pos.needsUpdate = true;
    if (now - last.current < 66) return;
    last.current = now;
    const cards = [];
    for (const e of isIntro(s.view) ? [] : evs.slice(0, 5)) {
      const p = project(e.lon, e.lat);
      if (!p) continue;
      if (!seen.current.has(e.id)) seen.current.set(e.id, now);
      cards.push({ id: e.id, name: e.name, when: e.start < 0 ? `${-e.start} BCE` : `${e.start} CE`, x: p.x, y: p.y, age: now - seen.current.get(e.id)! });
    }
    for (const id of [...seen.current.keys()]) if (!cards.some((c) => c.id === id)) seen.current.delete(id);
    const labels = [];
    const hi = new Set([s.selected, ...(s.compare ?? [])]);
    for (const p of sn.polities) {
      if (!p.boundary || p.id === "warring-state-han") continue;
      const c = polityCenter(p.id);
      const q = c && project(c[0], c[1]);
      if (q) labels.push({ id: p.id, text: p.name, x: q.x, y: q.y, hi: hi.has(p.id) });
    }
    overlay.cards = cards; overlay.labels = labels; overlay.version++;
    sceneProbe.eventCards = cards.length;
  });
  return <points geometry={pinGeo} renderOrder={6}><pointsMaterial size={7} sizeAttenuation={false} color="#fff3d6" transparent opacity={0.9} depthWrite={false} /></points>;
}

function Rig() {
  const { camera, gl } = useThree();
  const drag = useRef<{ x: number; y: number; moved: number } | null>(null);
  const lastKey = useRef("");
  useEffect(() => {
    const el = gl.domElement;
    const down = (e: PointerEvent) => { drag.current = { x: e.clientX, y: e.clientY, moved: 0 }; };
    const move = (e: PointerEvent) => {
      if (!drag.current || isIntro(get().view)) return;
      const c = (orchestrator.get("cam") ?? [40, 30, 3.2]) as Cam, dx = e.clientX - drag.current.x, dy = e.clientY - drag.current.y;
      drag.current = { x: e.clientX, y: e.clientY, moved: drag.current.moved + Math.abs(dx) + Math.abs(dy) };
      const k = 0.25 * Math.min(1, (c[2] - 1) / 2);
      orchestrator.set("cam", [c[0] - dx * k, Math.max(-80, Math.min(80, c[1] + dy * k)), c[2]]);
    };
    const up = (e: PointerEvent) => {
      const d = drag.current; drag.current = null;
      if (!d || d.moved > 4 || isIntro(get().view)) return;
      const r = el.getBoundingClientRect(), ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const hit = ray.ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(), 1), new THREE.Vector3());
      if (!hit) return;
      const [lon, lat] = lonLatOf(hit), sn = current();
      if (!sn) return;
      // nearest city within 300 km, else the polity under the point
      let best: string | null = null, bd = 300;
      for (const c of sn.cities) { const dd = 6371 * dirOf(c.lon, c.lat).angleTo(dirOf(lon, lat)); if (dd < bd) { bd = dd; best = c.id; } }
      if (!best) for (const p of sn.polities) if (p.boundary?.parts.some((q) => inside(q.ring, lon, lat))) { best = p.id; break; }
      if (best) select(best);
    };
    const wheel = (e: WheelEvent) => {
      if (isIntro(get().view)) return;
      e.preventDefault();
      const c = (orchestrator.get("cam") ?? [40, 30, 3.2]) as Cam;
      orchestrator.set("cam", [c[0], c[1], Math.max(1.15, Math.min(6, 1 + (c[2] - 1) * Math.exp(e.deltaY * 0.001)))]);
    };
    const key = (e: KeyboardEvent) => {
      if (!e.altKey || isIntro(get().view)) return;
      const c = (orchestrator.get("cam") ?? [40, 30, 3.2]) as Cam;
      const d = ({ ArrowLeft: [-5, 0, 1], ArrowRight: [5, 0, 1], ArrowUp: [0, 4, 1], ArrowDown: [0, -4, 1], "=": [0, 0, 0.9], "-": [0, 0, 1.1] } as Record<string, number[]>)[e.key];
      if (!d) return;
      e.preventDefault();
      orchestrator.set("cam", [c[0] + d[0], Math.max(-80, Math.min(80, c[1] + d[1])), Math.max(1.15, Math.min(6, 1 + (c[2] - 1) * d[2]))]);
    };
    el.addEventListener("pointerdown", down); window.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("wheel", wheel, { passive: false }); window.addEventListener("keydown", key);
    return () => { el.removeEventListener("pointerdown", down); window.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("wheel", wheel); window.removeEventListener("keydown", key); };
  }, [gl, camera]);
  useFrame((_, dt) => {
    const s = get();
    orchestrator.policy.reduced = s.reduced; orchestrator.policy.paused = s.motionPaused;
    orchestrator.tick(Math.min(100, dt * 1000));
    const stop = advance(dt * 1000);
    syncClock(performance.now());
    telemetry.frame(performance.now());
    if (isIntro(s.view)) { const t = camTarget()!; orchestrator.set("cam", t); }
    else {
      const t: Cam | null = stop ? [stop.lon, stop.lat, stop.dist] : camTarget();
      const key = stop ? `tour:${s.tour?.stop}` : `${s.view}:${s.selected}:${s.compare}:${s.story?.slug}:${s.story?.chapter}`;
      if (t && key !== lastKey.current) {
        const from = (orchestrator.get("cam") as Cam | undefined) ?? t;
        t[0] = (shortestAngle((from[0] * Math.PI) / 180, (t[0] * Math.PI) / 180) * 180) / Math.PI;
        orchestrator.to("cam", t, stop ? 2200 : 1600);
        lastKey.current = key;
      } else if (!t) lastKey.current = key;
    }
    const [lon, lat, d] = (orchestrator.get("cam") ?? [40, 30, 3.6]) as Cam;
    camera.position.copy(dirOf(lon, lat).multiplyScalar(d));
    camera.lookAt(0, 0, 0);
    sceneProbe.camDistance = d; sceneProbe.camLonLat = [lon, lat]; sceneProbe.frames++;
  });
  return null;
}
function inside(r: [number, number][], lon: number, lat: number) {
  let s = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) s = !s; }
  return s;
}

function Telemetry() {
  const { gl } = useThree();
  useEffect(() => {
    requestAnimationFrame(() => telemetry.mark("sceneLoadMs", performance.now()));
    const el = gl.domElement;
    const lost = (e: Event) => { e.preventDefault(); telemetry.contextLost(); set({ webgl: "lost" }); };
    const restored = () => set({ webgl: "ok" });
    el.addEventListener("webglcontextlost", lost); el.addEventListener("webglcontextrestored", restored);
    const iv = setInterval(() => { const i = gl.info; telemetry.sample({ calls: i.render.calls, triangles: i.render.triangles, points: i.render.points, geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs?.length ?? 0 }, sceneProbe.parts); }, 500);
    const fl = setInterval(() => telemetry.flush(), 30000);
    return () => { clearInterval(iv); clearInterval(fl); el.removeEventListener("webglcontextlost", lost); el.removeEventListener("webglcontextrestored", restored); };
  }, [gl]);
  return null;
}

export default function MapScene() {
  const low = typeof window !== "undefined" && (window.innerWidth < 700 || (navigator.hardwareConcurrency ?? 8) <= 4);
  return (
    <Canvas className="globe" aria-hidden dpr={[1, low ? 1.5 : 2]} gl={{ antialias: !low, powerPreference: "high-performance", preserveDrawingBuffer: true }}
      camera={{ fov: 40, near: 0.01, far: 2000, position: [0, 0, 4] }}
      onCreated={({ gl, scene, camera }) => { gl.setClearColor("#05040a"); const t0 = performance.now(); gl.compile(scene, camera); telemetry.mark("shaderCompileMs", performance.now() - t0); }}>
      <Telemetry />
      <Stars />
      <Earth low={low} />
      <Boundaries low={low} />
      <Routes />
      <Cities />
      <Pins />
      <Rig />
    </Canvas>
  );
}

export { current as currentSnapshot, astroFloorToYear };
