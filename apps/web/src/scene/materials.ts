// Shaders and the boundary painter. Boundaries are drawn into an equirectangular canvas (2048 x 1024) whenever they change and
// draped over the globe: fills, a translucent band as wide as the boundary's uncertainty, a solid outline where the boundary is a
// cited keyframe and a dashed one where it is interpolated between keyframes.
import * as THREE from "three";
import type { Boundary } from "@chronos/domain";

/** Unit-sphere direction for a lon/lat (matches three.js SphereGeometry's UV layout). */
export const dirOf = (lon: number, lat: number) => {
  const l = (lon * Math.PI) / 180, p = (lat * Math.PI) / 180;
  return new THREE.Vector3(Math.cos(p) * Math.cos(l), Math.sin(p), -Math.cos(p) * Math.sin(l));
};
export const lonLatOf = (v: THREE.Vector3): [number, number] => [(Math.atan2(-v.z, v.x) * 180) / Math.PI, (Math.asin(Math.max(-1, Math.min(1, v.y / v.length()))) * 180) / Math.PI];

/** Muted, evenly lit Earth (a map of the past, not a photograph of the present), with gentle limb darkening. */
export function earthMaterial(day: THREE.Texture) {
  return new THREE.ShaderMaterial({
    uniforms: { uDay: { value: day } },
    vertexShader: /* glsl */ `varying vec2 vUv; varying vec3 vN; void main(){ vUv = uv; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `uniform sampler2D uDay; varying vec2 vUv; varying vec3 vN;
      void main(){ vec3 c = texture2D(uDay, vUv).rgb; float g = dot(c, vec3(0.3, 0.55, 0.15)); vec3 m = mix(vec3(g), c, 0.35) * vec3(1.0, 0.95, 0.86);
        float l = 0.55 + 0.45 * pow(clamp(vN.z, 0.0, 1.0), 0.6); gl_FragColor = vec4(m * l * 0.95 + vec3(0.03, 0.03, 0.05), 1.0); }`,
  });
}

export function atmosphereMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `varying vec3 vN; varying vec3 vView; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vView = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `varying vec3 vN; varying vec3 vView; void main(){ float rim = pow(1.0 - abs(dot(vN, vView)), 3.0); gl_FragColor = vec4(vec3(0.85, 0.7, 0.45) * rim, rim * 0.55); }`,
  });
}

export const W = 2048, H = 1024;
const px = (lon: number) => ((lon + 180) / 360) * W, py = (lat: number) => ((90 - lat) / 180) * H;

export interface PaintItem { boundary: Boundary; color: string; highlight: boolean; dim: boolean }
const scratch = typeof document !== "undefined" ? [document.createElement("canvas"), document.createElement("canvas")] : [];
/**
 * Paint every boundary into the canvas. A polity's parts overlap (they are separate outlines), so each polity is drawn as a union:
 * fills into one layer, strokes into another with the fill's interior cut out, so only the outer edge and its uncertainty band show.
 */
export function paintBoundaries(ctx: CanvasRenderingContext2D, items: PaintItem[]): number {
  ctx.clearRect(0, 0, W, H);
  const [fc, sc] = scratch;
  if (fc.width !== W) for (const c of scratch) { c.width = W; c.height = H; }
  const f = fc.getContext("2d")!, k = sc.getContext("2d")!;
  const kmPx = (W / 360) / 111;
  let n = 0;
  for (const { boundary: b, color, highlight, dim } of items) {
    const parts = b.parts.filter((p) => p.alpha >= 0.02 && p.ring.length > 2);
    if (!parts.length) continue;
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (const p of parts) for (const [lon, lat] of p.ring) { x0 = Math.min(x0, px(lon)); x1 = Math.max(x1, px(lon)); y0 = Math.min(y0, py(lat)); y1 = Math.max(y1, py(lat)); }
    const band = Math.max(2, 2 * b.uncKm * kmPx), m = band + 4;
    const rx = Math.max(0, Math.floor(x0 - m)), ry = Math.max(0, Math.floor(y0 - m)), rw = Math.min(W, Math.ceil(x1 + m)) - rx, rh = Math.min(H, Math.ceil(y1 + m)) - ry;
    const path = (g: CanvasRenderingContext2D, p: (typeof parts)[number]) => { g.beginPath(); p.ring.forEach(([lon, lat], i) => (i ? g.lineTo(px(lon), py(lat)) : g.moveTo(px(lon), py(lat)))); g.closePath(); };
    f.clearRect(rx, ry, rw, rh); k.clearRect(rx, ry, rw, rh);
    for (const p of parts) { f.globalAlpha = p.alpha; f.fillStyle = color; path(f, p); f.fill(); }
    k.strokeStyle = color; k.lineJoin = "round";
    for (const p of parts) { path(k, p); k.globalAlpha = 0.3 * p.alpha; k.lineWidth = band; k.setLineDash([]); k.stroke(); }
    for (const p of parts) { path(k, p); k.globalAlpha = p.alpha; k.lineWidth = (highlight ? 1.8 : 1.2) * 2; k.strokeStyle = highlight ? "#fff3d6" : color; k.setLineDash(b.basis === "keyframe" ? [] : [14, 10]); k.stroke(); k.strokeStyle = color; }
    // cut the strokes inside the union, so neighbouring parts do not show internal edges
    k.globalCompositeOperation = "destination-out"; k.globalAlpha = 1; k.setLineDash([]);
    for (const p of parts) { path(k, p); k.fill(); }
    k.globalCompositeOperation = "source-over";
    const a = (dim ? 0.35 : 1) * (b.basis === "before-first" ? 0.5 : 1);
    ctx.globalAlpha = a * (highlight ? 0.45 : 0.28); ctx.drawImage(fc, rx, ry, rw, rh, rx, ry, rw, rh);
    ctx.globalAlpha = a * (highlight ? 1 : 0.85); ctx.drawImage(sc, rx, ry, rw, rh, rx, ry, rw, rh);
    n += parts.length;
  }
  ctx.globalAlpha = 1;
  return n;
}

/** Route flows: dashes that travel along the route; speed and opacity carry the phase's intensity. Static under reduced motion. */
export function routeMaterial(color: string) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uIntensity: { value: 1 }, uColor: { value: new THREE.Color(color) }, uHi: { value: 0 } },
    vertexShader: /* glsl */ `attribute float along; varying float vA; void main(){ vA = along; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `uniform float uTime, uIntensity, uHi; uniform vec3 uColor; varying float vA;
      void main(){ float d = fract(vA / 400.0 - uTime * (0.25 + 0.5 * uIntensity)); float dash = smoothstep(0.0, 0.08, d) * (1.0 - smoothstep(0.38, 0.46, d));
        float a = (0.25 + 0.75 * dash) * (0.35 + 0.65 * uIntensity) * (0.7 + 0.3 * uHi); gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.35 * uHi), a); }`,
  });
}

/** Cities: a disc sized by the population estimate's midpoint, a ring at its upper bound; hollow when no figure is published. */
export function cityMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uScale: { value: 1 } },
    vertexShader: /* glsl */ `attribute float size; attribute float ring; attribute float known; attribute float sel; varying float vRing; varying float vKnown; varying float vSel;
      uniform float uScale; void main(){ vRing = ring; vKnown = known; vSel = sel; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
        // hide the far side: fade with the angle to the camera
        gl_PointSize = size * uScale * (sel > 0.5 ? 1.4 : 1.0); }`,
    fragmentShader: /* glsl */ `varying float vRing; varying float vKnown; varying float vSel;
      void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard;
        vec3 c = vSel > 0.5 ? vec3(1.0, 0.92, 0.6) : vec3(1.0, 0.82, 0.45);
        float disc = vKnown > 0.5 ? smoothstep(vRing + 0.05, vRing - 0.05, r) : 0.0;
        float edge = smoothstep(0.88, 0.96, r) * (1.0 - smoothstep(0.96, 1.0, r));
        float a = max(disc * 0.9, edge * 0.85); if (a < 0.02) discard; gl_FragColor = vec4(c, a); }`,
  });
}
