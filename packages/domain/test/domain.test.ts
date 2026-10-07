import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  YearError, addKeyframes, chunkOf, addYears, assertYear, astroFloorToYear, astroToU, boundaryAt, citationProblems, compareSide, disambiguate, eventWindow, formatSpan, formatYear,
  fromAstro, indexDataset, isActive, isLand, landAreaMkm2, lerpRing, lineage, nameAt, packMask, parseYear, phaseAt, populationAt, rasterize, recommendStories,
  relationshipsAt, resample, search, shrink, snapshot, temporalProblems, toAstro, uToAstro, unpackMask, within, yearsBetween, inRing, haversineKm, bbox, bboxIntersects, centroid, ccw,
  type Dataset, type LonLat,
} from "../src/index.ts";

const fx = new URL("../../../data/fixtures/", import.meta.url);
const ds: Dataset = JSON.parse(readFileSync(new URL("chronos.json", fx), "utf8"));
const ix = indexDataset(ds);
// keyframes come from the boundary service, one chunk per millennium; load them all
const chunks = Array.from({ length: 13 }, (_, k) => JSON.parse(readFileSync(new URL(`boundaries/${k - 10}.json`, fx), "utf8")));
for (const c of chunks) addKeyframes(ix, c.keyframes);
ds.keyframes = [...new Map(chunks.flatMap((c) => c.keyframes).map((k: { polity: string; year: number }) => [`${k.polity}@${k.year}`, k])).values()] as Dataset["keyframes"];
const A = toAstro;

describe("years: BCE/CE with no year zero", () => {
  it("converts, counts and formats across the era boundary", () => {
    expect(toAstro(-1)).toBe(0);
    expect(toAstro(-500)).toBe(-499);
    expect(fromAstro(0)).toBe(-1);
    expect(fromAstro(1)).toBe(1);
    expect(yearsBetween(-1, 1)).toBe(1);
    expect(yearsBetween(-44, 14)).toBe(57); // Caesar's death to Augustus's death
    expect(yearsBetween(-509, -27)).toBe(482);
    expect(addYears(-1, 1)).toBe(1);
    expect(addYears(1, -1)).toBe(-1);
    expect(addYears(-753, 753)).toBe(1);
    expect(() => assertYear(0)).toThrow(YearError);
    expect(() => toAstro(0)).toThrow(/no year 0/);
    expect(() => fromAstro(0.5)).toThrow();
    expect(() => assertYear(1.5)).toThrow();
    expect(formatYear(-500)).toBe("500 BCE");
    expect(formatYear(-10000)).toBe("10,000 BCE");
    expect(formatYear(14)).toBe("14 CE");
    expect(formatYear(1453, { era: "auto" })).toBe("1453");
    expect(formatSpan(-264, -146)).toBe("264-146 BCE");
    expect(formatSpan(-27, 14)).toBe("27 BCE - 14 CE");
    expect(formatSpan(618, 907, 5)).toBe("c. 618-907 CE");
    expect(formatSpan(-753, undefined, 50)).toBe("c. 753 BCE");
    expect(within(-1, -5, 5)).toBe(true);
  });
  it("parses the usual notations and refuses year 0", () => {
    expect(parseYear("500 BCE")).toBe(-500);
    expect(parseYear("500 bc")).toBe(-500);
    expect(parseYear("AD 14")).toBe(14);
    expect(parseYear("14 CE")).toBe(14);
    expect(parseYear("-221")).toBe(-221);
    expect(parseYear("10,000 BCE")).toBe(-10000);
    expect(() => parseYear("0")).toThrow(YearError);
    expect(() => parseYear("0 BCE")).toThrow(YearError);
    expect(() => parseYear("soon")).toThrow(YearError);
  });
  it("the scrubber scale is monotonic, invertible and never lands on year 0 (property test)", () => {
    let prev = -Infinity;
    for (let i = 0; i <= 2000; i++) {
      const u = i / 2000, x = uToAstro(u);
      expect(x).toBeGreaterThan(prev);
      prev = x;
      expect(astroToU(x)).toBeCloseTo(u, 9);
      expect(astroFloorToYear(x)).not.toBe(0);
    }
    expect(uToAstro(0)).toBeCloseTo(-9999, 6);
    expect(formatYear(astroFloorToYear(uToAstro(0)))).toBe("10,000 BCE");
    expect(Math.round(uToAstro(1))).toBe(2025);
    // the ancient past is compressed: 10,000 BCE to 500 BCE takes less of the slider than 500 BCE to the present
    expect(astroToU(A(-500))).toBeLessThan(0.5);
  });
});

describe("geometry", () => {
  const sq: LonLat[] = [[0, 0], [10, 0], [10, 10], [0, 10]];
  it("resamples rings to a fixed count along the perimeter and morphs them", () => {
    const r = resample(sq, 40);
    expect(r).toHaveLength(40);
    expect(r[0]).toEqual([0, 0]);
    expect(r[10][0]).toBeCloseTo(10, 9);
    const back = resample([...sq].reverse(), 40);
    expect(back[10][0]).toBeCloseTo(10, 9); // orientation normalised
    const m = lerpRing(r, r.map(([x, y]) => [x + 2, y]), 0.5);
    expect(m[0][0]).toBeCloseTo(1, 9);
    expect(shrink(sq, 0)[0]).toEqual([5, 5]);
    expect(centroid(sq)).toEqual([5, 5]);
    expect(ccw(sq)).toEqual(sq);
    expect(inRing(sq, 5, 5)).toBe(true);
    expect(inRing(sq, 15, 5)).toBe(false);
    expect(bbox([sq])).toEqual([0, 0, 10, 10]);
    expect(bboxIntersects([0, 0, 1, 1], [0.5, 0.5, 2, 2])).toBe(true);
    expect(bboxIntersects([0, 0, 1, 1], [2, 2, 3, 3])).toBe(false);
    expect(haversineKm(12.49, 41.89, 28.98, 41.01)).toBeCloseTo(1372, -1); // Rome to Constantinople
  });
  it("land area of a 10 x 10 degree all-land square matches the spherical formula", () => {
    const land = rasterize([[[[-20, -20], [40, -20], [40, 40], [-20, 40]]]], 0.25);
    const ours = landAreaMkm2([sq], land);
    const exact = (6371 ** 2 * (10 * Math.PI / 180) * (Math.sin(10 * Math.PI / 180) - Math.sin(0))) / 1e6;
    expect(Math.abs(ours / exact - 1)).toBeLessThan(0.01);
    expect(isLand(land, 5, 5)).toBe(true);
    expect(isLand(land, 100, 5)).toBe(false);
    const sea = rasterize([], 0.25);
    expect(landAreaMkm2([sq], sea)).toBe(0);
    expect(landAreaMkm2([], land)).toBe(0);
    const round = unpackMask(packMask(land));
    expect(round.data).toEqual(land.data);
  });
});

describe("boundaries", () => {
  it("Rome grows from Latium to Italy by interpolation, then changes in steps where the sources do not support a morph", () => {
    const b509 = boundaryAt(ix, "roman-republic", A(-509))!;
    expect(b509.basis).toBe("interpolated");
    expect(b509.t).toBe(0);
    const mid = boundaryAt(ix, "roman-republic", A(-386))!;
    expect(mid.basis).toBe("interpolated");
    expect(mid.t).toBeGreaterThan(0.4);
    expect(mid.t).toBeLessThan(0.6);
    expect(mid.parts.find((p) => p.id === "core")!.mode).toBe("morph");
    const after44 = boundaryAt(ix, "roman-republic", A(-40))!;
    expect(after44.basis).toBe("keyframe"); // -44 keyframe says no interpolation to the next
    expect(after44.parts.map((p) => p.id)).toContain("gaul");
    // 264 -> 133 BCE was a run of separate conquests, so the outline steps instead of morphing
    expect(boundaryAt(ix, "roman-republic", A(-200))!.basis).toBe("keyframe");
    // parts that appear between interpolable keyframes grow in with alpha = t (Han's Hexi corridor, 202 -> 100 BCE)
    const grow = boundaryAt(ix, "han-dynasty", A(-150))!;
    const gr = grow.parts.find((p) => p.id === "hexi")!;
    expect(gr.mode).toBe("appearing");
    expect(gr.alpha).toBeCloseTo(grow.t, 9);
    expect(boundaryAt(ix, "roman-republic", A(-27) + 1)).toBeNull(); // the Republic has ended
    expect(boundaryAt(ix, "nowhere", 0)).toBeNull();
  });
  it("Han is absent during the Xin interregnum and Xin is present", () => {
    expect(isActive(ix.byId.get("han-dynasty")!, 15)).toBe(false);
    expect(isActive(ix.byId.get("xin-dynasty")!, 15)).toBe(true);
    expect(boundaryAt(ix, "han-dynasty", A(15))).toBeNull();
    expect(boundaryAt(ix, "han-dynasty", A(30))).not.toBeNull();
  });
  it("uses the earliest keyframe, dimmed, before the first one; and every keyframe year lies in its polity's lifespan", () => {
    const e = ix.byId.get("ottoman-empire")!;
    const b = boundaryAt(ix, "ottoman-empire", A(1350))!;
    expect(b.basis).toBe("before-first");
    expect(b.parts[0].alpha).toBe(0.5);
    expect(isActive(e, 1350)).toBe(true);
    expect(ds.keyframes).toHaveLength(80);
    for (const k of ds.keyframes) expect(boundaryAt(ix, k.polity, A(k.year)), `${k.polity}@${k.year}`).not.toBeNull();
    // each chunk holds every keyframe needed for any year inside it (the browser loads one chunk at a time)
    for (const k of ds.keyframes) expect(chunks[chunkOf(A(k.year)) + 10].keyframes.some((x: { polity: string; year: number }) => x.polity === k.polity && x.year === k.year)).toBe(true);
    addKeyframes(ix, chunks[12].keyframes);
    expect(ix.kfByPolity.get("united-states")).toHaveLength(3);
  });
});

describe("city populations", () => {
  it("uses the published figures, interpolates between nearby ones, and says nothing across long silences", () => {
    const r = populationAt(ix, "rome", A(1))!;
    expect(r.basis).toBe("record");
    expect(r.low).toBe(800000);
    expect(r.high).toBe(1000000);
    expect(r.sources).toEqual(expect.arrayContaining(["morris2010", "modelski2003"]));
    const recs = ix.popByCity.get("babylon")!.filter((p) => p.low !== null);
    const a = recs[0], b = recs.find((p) => A(p.year) > A(a.year) + 50 && A(p.year) - A(a.year) <= 700)!;
    const mid = populationAt(ix, "babylon", (A(a.year) + A(b.year)) / 2)!;
    expect(mid.basis).toBe("interpolated");
    expect(populationAt(ix, "jericho", A(-5000))).toBeNull(); // nothing published for Jericho then
    expect(populationAt(ix, "athens", 0)).toBeNull(); // not in the compilation
    const held = populationAt(ix, "tokyo", A(2000) + 100)!;
    expect(held.basis).toBe("held");
    for (const p of ds.pop) if (p.low !== null && p.high !== null) expect(p.low).toBeLessThanOrEqual(p.high);
  });
});

describe("snapshots", () => {
  it("500 BCE: Persia at its height, Carthage and the Roman Republic, Babylon among the largest cities", () => {
    const s = snapshot(ix, A(-500));
    const ids = s.polities.map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining(["achaemenid-empire", "carthage", "roman-republic"]));
    expect(ids).not.toContain("han-dynasty");
    expect(s.cities.find((c) => c.id === "babylon")!.pop!.high).toBe(200000);
    expect(s.year).toBe(-500);
    expect(s.routes.map((r) => r.id)).toContain("royal-road");
    expect(eventWindow(-500)).toBeGreaterThan(40);
  });
  it("10,000 BCE has no polities; the modern era has the United States; names follow the era", () => {
    expect(snapshot(ix, A(-10000)).polities).toHaveLength(0);
    expect(snapshot(ix, 1990).polities.map((p) => p.id)).toContain("united-states");
    const c = ix.byId.get("constantinople")!;
    expect(nameAt(c, -400)).toBe("Byzantium");
    expect(nameAt(c, 1000)).toBe("Constantinople");
    expect(nameAt(c, 1950)).toBe("Istanbul");
    expect(nameAt(ix.byId.get("tokyo")!, 1700)).toBe("Edo");
    const silk = ds.routes.find((r) => r.id === "silk-road")!;
    expect(phaseAt(silk, 1300)!.label).toBe("Pax Mongolica");
    expect(phaseAt(silk, -500)).toBeNull();
  });
});

describe("temporal graph", () => {
  it("relationships respect their validity windows", () => {
    expect(relationshipsAt(ix, "han-dynasty", 100).map((r) => r.id)).toContain("rome-han-trade");
    expect(relationshipsAt(ix, "han-dynasty", 166).map((r) => r.id)).toContain("rome-han-envoy");
    expect(relationshipsAt(ix, "han-dynasty", 167).map((r) => r.id)).not.toContain("rome-han-envoy");
    expect(relationshipsAt(ix, "rome", 400).map((r) => r.id)).toHaveLength(0);
    expect(relationshipsAt(ix, "constantinople").length).toBeGreaterThan(1);
    expect(lineage(ix, "roman-republic")).toEqual(["roman-republic", "roman-empire", "western-roman-empire", "byzantine-empire"]);
  });
  it("the dataset passes its citation and temporal checks, and the checks catch broken data", () => {
    expect(citationProblems(ds)).toEqual([]);
    expect(temporalProblems(ds)).toEqual([]);
    const broken: Dataset = {
      ...ds,
      entities: [...ds.entities, { id: "x", type: "polity", name: "X", start: 0, region: "", tags: [], summary: "", cite: [] }, { id: "y", type: "polity", name: "Y", start: 500, end: 400, region: "", tags: [], summary: "", cite: [{ s: "britannica" }] }],
      relationships: [...ds.relationships, { id: "p", source: "byzantine-empire", target: "roman-republic", type: "succeeded_by", from: 1453, to: 1453, confidence: 1, cite: [{ s: "nope" }] }],
      events: [...ds.events, { id: "e", name: "e", start: 1500, lon: 0, lat: 0, kind: "war", entities: ["carthage", "ghost"], summary: "", cite: [{ s: "britannica", e: "x" }] }],
    };
    const c = citationProblems(broken).map((p) => p.message), t = temporalProblems(broken).map((p) => p.kind);
    expect(c).toEqual(expect.arrayContaining(["no citation", "Britannica citation without an entry", "unknown source nope"]));
    expect(t).toEqual(expect.arrayContaining(["year-zero", "lifespan", "paradox", "outside-lifespan", "dangling"]));
  });
});

describe("disambiguation, search, recommendation", () => {
  it("picks the entity a reused name means in context", () => {
    expect(disambiguate(ix, "Alexandria", { year: -200, lon: 30, lat: 31 })[0].id).toBe("alexandria");
    expect(disambiguate(ix, "Alexandria", { year: -320, lon: 69, lat: 40 })[0].id).toBe("alexandria-eschate");
    expect(disambiguate(ix, "Han", { year: -300 })[0].id).toBe("warring-state-han");
    expect(disambiguate(ix, "Han", { year: 100 })[0].id).toBe("han-dynasty");
    expect(disambiguate(ix, "Rome", { year: -200, type: "polity" })[0].id).toBe("roman-republic");
    expect(disambiguate(ix, "Rome", { year: 100, type: "polity" })[0].id).toBe("roman-empire");
    expect(disambiguate(ix, "Rome", { type: "city" })[0].id).toBe("rome");
    expect(disambiguate(ix, "Byzantium", { year: -400 })[0].id).toBe("constantinople");
    expect(disambiguate(ix, "Byzantium", { year: 900, type: "polity" })[0].id).toBe("byzantine-empire");
    expect(disambiguate(ix, "Istanbul", { year: 1600 })[0].id).toBe("constantinople");
    expect(disambiguate(ix, "Carthage", { year: -300, type: "city" })[0].id).toBe("carthage-city");
    expect(disambiguate(ix, "")).toEqual([]);
    expect(disambiguate(ix, "Atlantis")).toEqual([]);
  });
  it("searches entities, events, routes and stories", () => {
    const hits = search(ix, "silk");
    expect(hits.map((h) => h.kind)).toEqual(expect.arrayContaining(["route", "story"]));
    expect(search(ix, "marathon")[0].id).toBe("marathon");
    expect(search(ix, "x")).toEqual([]);
    expect(search(ix, "Han", { year: 100 })[0].id).toBe("han-dynasty");
  });
  it("recommends the story closest to what was explored", () => {
    const r = recommendStories(ds.stories, [{ year: -100, region: "china", concepts: ["trade"] }, { year: 166, region: "mediterranean" }]);
    expect(r[0].slug).toBe("silk-road");
    expect(recommendStories(ds.stories, [{ year: -3000, region: "mesopotamia", concepts: ["cities"] }])[0].slug).toBe("first-cities");
    expect(recommendStories(ds.stories, [{ year: -100, region: "china" }], ["silk-road"]).map((x) => x.slug)).not.toContain("silk-road");
  });
});

describe("comparison", () => {
  it("Rome and Han: synchronised periods, area of the illustrative outlines vs published estimates, capitals' population", () => {
    const r = compareSide(ix, "roman-empire"), h = compareSide(ix, "han-dynasty");
    expect(h.windows).toEqual([[-202, 9], [25, 220]]);
    const at117 = r.area.find(([y]) => y === 117)![1];
    const pub = r.published.find((p) => p.table === "peak")!;
    expect(pub.areaMkm2[0]).toBe(5);
    expect(Math.abs(at117 / 5 - 1)).toBeLessThan(0.15);
    expect(r.capitals.find((c) => c.city === "rome")!.pop.length).toBeGreaterThan(3);
    expect(h.capitals.map((c) => c.city)).toEqual(expect.arrayContaining(["changan", "luoyang"]));
    expect(h.events.map((e) => e.id)).toContain("daqin-envoy");
    expect(() => compareSide(ix, "rome")).toThrow(/not a polity/);
  });
});
