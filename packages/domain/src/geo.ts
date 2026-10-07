// Spherical geometry on lon/lat: distances, point-in-polygon, ring resampling for boundary morphs, areas, and a land mask
// raster (Natural Earth) used to clip illustrative outlines to coastlines when measuring them.
import type { LonLat } from "./types.ts";

export const DEG = Math.PI / 180;
export const R_EARTH_KM = 6371;

export function haversineKm(lon1: number, lat1: number, lon2: number, lat2: number) {
  const a = Math.sin(((lat2 - lat1) * DEG) / 2) ** 2 + Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(((lon2 - lon1) * DEG) / 2) ** 2;
  return 2 * R_EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Ray-casting point-in-ring on lon/lat (fine for the regional outlines here, none of which crosses the antimeridian or a pole). */
export function inRing(ring: LonLat[], lon: number, lat: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function bbox(rings: LonLat[][]): [number, number, number, number] {
  let a = 180, b = 90, c = -180, d = -90;
  for (const r of rings) for (const [x, y] of r) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
  return [a, b, c, d];
}
export const bboxIntersects = (p: [number, number, number, number], q: [number, number, number, number]) => p[0] <= q[2] && q[0] <= p[2] && p[1] <= q[3] && q[1] <= p[3];

/** Signed area in lon/lat degrees (positive = counter-clockwise). */
function signedArea(r: LonLat[]) { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return s / 2; }
export const ccw = (r: LonLat[]): LonLat[] => (signedArea(r) < 0 ? [...r].reverse() : [...r]);

/** Resample a closed ring to n points evenly spaced along its perimeter, starting at its westernmost vertex, counter-clockwise. */
export function resample(ring: LonLat[], n: number): LonLat[] {
  const r = ccw(ring);
  let s = 0; for (let i = 1; i < r.length; i++) if (r[i][0] < r[s][0] || (r[i][0] === r[s][0] && r[i][1] < r[s][1])) s = i;
  const pts = [...r.slice(s), ...r.slice(0, s)];
  pts.push(pts[0]);
  const seg: number[] = [0];
  for (let i = 1; i < pts.length; i++) seg.push(seg[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = seg[seg.length - 1], out: LonLat[] = [];
  for (let k = 0, j = 1; k < n; k++) {
    const d = (k / n) * total;
    while (j < seg.length - 1 && seg[j] < d) j++;
    const f = (d - seg[j - 1]) / (seg[j] - seg[j - 1] || 1);
    out.push([pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * f, pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * f]);
  }
  return out;
}

/** Linear morph between two resampled rings of equal length. */
export const lerpRing = (a: LonLat[], b: LonLat[], t: number): LonLat[] => a.map((p, i) => [p[0] + (b[i][0] - p[0]) * t, p[1] + (b[i][1] - p[1]) * t]);
/** Shrink a ring towards its centroid (for parts that appear or disappear between keyframes). */
export function shrink(r: LonLat[], t: number): LonLat[] {
  const cx = r.reduce((s, p) => s + p[0], 0) / r.length, cy = r.reduce((s, p) => s + p[1], 0) / r.length;
  return r.map(([x, y]) => [cx + (x - cx) * t, cy + (y - cy) * t]);
}
export const centroid = (r: LonLat[]): LonLat => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];

// ---------- land mask ----------
/** A land/sea raster: 1 byte per cell, row 0 = northernmost, cells of `res` degrees. */
export interface LandMask { res: number; w: number; h: number; data: Uint8Array }

/** Scanline-fill polygons (rings with holes, even-odd) into a mask. */
export function rasterize(polys: LonLat[][][], res = 0.25): LandMask {
  const w = Math.round(360 / res), h = Math.round(180 / res), data = new Uint8Array(w * h);
  for (let row = 0; row < h; row++) {
    const lat = 90 - (row + 0.5) * res, xs: number[] = [];
    for (const poly of polys) for (const ring of poly) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [x1, y1] = ring[j], [x2, y2] = ring[i];
        if (y1 > lat !== y2 > lat) xs.push(x1 + ((lat - y1) * (x2 - x1)) / (y2 - y1));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] + 180) / res - 0.5)), c1 = Math.min(w - 1, Math.floor((xs[k + 1] + 180) / res - 0.5));
      for (let c = c0; c <= c1; c++) data[row * w + c] ^= 1;
    }
  }
  return { res, w, h, data };
}
export function isLand(m: LandMask, lon: number, lat: number) {
  const c = Math.floor((((lon + 180) % 360) + 360) % 360 / m.res), r = Math.floor((90 - lat) / m.res);
  return r >= 0 && r < m.h ? m.data[r * m.w + Math.min(m.w - 1, c)] === 1 : false;
}

/**
 * Area (million km2) of the union of rings, counting only land cells of the mask (the outlines are rough and spill over the sea).
 * Scanline: each row's crossings per ring (even-odd) mark covered cells, so overlapping parts are counted once.
 */
export function landAreaMkm2(rings: LonLat[][], m: LandMask): number {
  if (!rings.length) return 0;
  const [a, b, c, d] = bbox(rings);
  const r0 = Math.max(0, Math.floor((90 - d) / m.res)), r1 = Math.min(m.h - 1, Math.ceil((90 - b) / m.res));
  const c0 = Math.max(0, Math.floor((a + 180) / m.res)), c1 = Math.min(m.w - 1, Math.ceil((c + 180) / m.res));
  const row = new Uint8Array(c1 - c0 + 1);
  let s = 0;
  for (let r = r0; r <= r1; r++) {
    const lat = 90 - (r + 0.5) * m.res;
    row.fill(0);
    for (const ring of rings) {
      const xs: number[] = [];
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [x1, y1] = ring[j], [x2, y2] = ring[i];
        if (y1 > lat !== y2 > lat) xs.push(x1 + ((lat - y1) * (x2 - x1)) / (y2 - y1));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const k0 = Math.max(c0, Math.ceil((xs[k] + 180) / m.res - 0.5)), k1 = Math.min(c1, Math.floor((xs[k + 1] + 180) / m.res - 0.5));
        for (let col = k0; col <= k1; col++) row[col - c0] = 1;
      }
    }
    let n = 0;
    for (let col = c0; col <= c1; col++) if (row[col - c0] && m.data[r * m.w + col]) n++;
    s += n * (m.res * DEG * R_EARTH_KM) ** 2 * Math.cos(lat * DEG);
  }
  return s / 1e6;
}

/** Pack a mask into a bitset (for shipping to the browser) and back. */
export function packMask(m: LandMask): { res: number; w: number; h: number; bits: string } {
  const out = new Uint8Array(Math.ceil(m.data.length / 8));
  for (let i = 0; i < m.data.length; i++) if (m.data[i]) out[i >> 3] |= 1 << (i & 7);
  let s = ""; for (let i = 0; i < out.length; i += 0x8000) s += String.fromCharCode(...out.subarray(i, i + 0x8000));
  return { res: m.res, w: m.w, h: m.h, bits: btoa(s) };
}
export function unpackMask(p: { res: number; w: number; h: number; bits: string }): LandMask {
  const b = atob(p.bits), data = new Uint8Array(p.w * p.h);
  for (let i = 0; i < data.length; i++) data[i] = (b.charCodeAt(i >> 3) >> (i & 7)) & 1;
  return { res: p.res, w: p.w, h: p.h, data };
}
