# CHRONOS: a time machine for 12,000 years

A map of human history arranged by time, place and relationship rather than by article. Scrolling starts in 10,000 BCE and
drags the clock forward. States appear and their borders morph, and cities grow according to published population estimates.
The story then hands over to the time machine on the same globe. There you can:

- drag one continuous timeline from 10,000 BCE to today;
- select the Roman Republic and watch its expansion as a camera journey;
- compare Rome and Han on two synchronised timelines;
- follow the Silk Road as a guided story whose chapters move the camera and the clock;
- read everything as a text-only timeline with a citation on every line.

Built from blueprint 08 of the *Motion-First Interactive Product Engineering Build Book (Volume V)* as a **vertical slice**. The
demo scenario is built end to end on the book's stack, and what is not built is listed under [Not built, and why](#not-built-and-why).

**The facts are real and cited; the borders are not a historical map.** Every entity, date, event, relationship, route and story
chapter names its source: 507 citations, mostly to Encyclopaedia Britannica entries, plus the Oxford History of Ancient Egypt,
the Book of Han and the Book of the Later Han, Cline (2014) and the SlaveVoyages database. City sizes are the published estimates of
Morris (2010), Modelski (2003) and Chandler (1987). The **boundaries are illustrative outlines drawn for this project**: rough
polygons of the territory the cited entries describe, labelled illustrative wherever they appear. Their land areas are checked
against published estimates below.

- Live sandbox (static, runs in your browser): https://mrrishit909.github.io/projects/chronos-time-machine/demo/
- 2 min 12 s captioned recording: [`docs/video/demo.mp4`](docs/video/demo.mp4)
- Case study: https://mrrishit909.github.io/projects/chronos-time-machine/

## Run it

```bash
docker compose up --build -d --wait     # web :8501, API :8500, PostGIS :55500, OTel collector, dataset builder
make test                               # 35 unit + API contract tests in Docker against a throwaway PostGIS
make e2e                                # 11 Playwright journeys against the static export (needs Google Chrome)
make load-test                          # HTTP concurrency against a running API
make seed | make reset | make record    # rebuild + load the dataset / wipe and reseed / re-record the demo video
```

Open http://localhost:8501. This is the same site as the public sandbox, but it reads the dataset and boundaries from the API, and
curator notes are stored per institution in Postgres. Demo tokens (local only): `museum-curator-demo`, `museum-viewer-demo` and
`school-teacher-demo` (a second institution, used for the isolation tests). The static sandbox needs no backend:
`npm ci && node data/simulators/generate.ts && npm run build -w @chronos/web && PORT=8509 node scripts/serve.ts`.

## The demo, step by step (blueprint section 17)

1. **10,000 BCE.** No states and no cities. Scrolling the four intro chapters drags the clock (10,000 BCE → 3000 BCE → 500 BCE →
   117 CE), so the map changes as you read. By 3000 BCE Uruk is the largest settlement, at 45,000 people by Morris and 40,000 by
   Modelski.
2. **Drag to 500 BCE.** One slider covers 12,000 years on a log scale of time before the present, so the deep past is
   compressed. At 500 BCE the Achaemenid Empire of Darius I reaches from the Indus to Egypt, alongside Carthage and the Roman
   Republic. Babylon is listed at 150,000 (Morris) to 200,000 (Modelski).
   - A **solid** outline is a cited keyframe. A **dashed** outline is interpolated, which happens only where the keyframe says the
     sources describe gradual change.
   - The soft band around each outline is as wide as that boundary's uncertainty: ±100 to ±350 km.
3. **Select the Roman Republic.** Search knows what a name meant at the time: in 500 BCE "Rome" ranks the Republic first, and in
   100 CE the Empire. The camera flies to it. The inspector shows the dates, the boundary's basis and uncertainty, the
   relationships valid in the current year, the events, curator notes and sources.
4. **Its expansion across periods.** "Play its expansion" is a camera journey with one stop per keyframe (509, 264, 133 and
   44 BCE). Each stop goes to the region that was new and moves the clock to that keyframe's year.
   - 509 → 264 BCE morphs, because the conquest of Italy was gradual.
   - 264 → 133 → 44 BCE are steps, because those additions were separate conquests.
5. **Compare Rome and Han.** One cursor drives two lanes: their periods (Han's two windows around the Xin interregnum, 9-25 CE),
   their events, the land area of our outlines against published estimates, and their capitals' populations.
   - At 117 CE our Roman outline covers 4.9 million km² of land, against Taagepera's 5.0.
   - Our Han outline covers 4.1, against 6.5 for Eastern Han in 100 CE.
6. **A trade-route story.** The Silk Road in five chapters, from Zhang Qian's mission in 138 BCE to da Gama in 1498. Scrolling a
   chapter (or pressing Next chapter) sets the camera and the clock. Routes flow only in the phases the sources give them, for
   example "Han and Rome at either end", "Pax Mongolica" and "decline". At the end the panel recommends the next story from what
   you looked at.
7. **Jump to the modern era** along the same timeline: the United States after 1783, the Ottoman Empire until 1922, and Tokyo as
   the largest city in 2000.

The URL tracks the state, for example `?story=silk-road&ch=2` or `?y=117&cmp=roman-empire,han-dynasty`.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js + React UI<br/>store = source of truth] --> MO[packages/motion<br/>state machines + tweens]
    MO --> SC[three.js globe<br/>boundaries painted to a canvas texture,<br/>cities, route flows, event pins]
    UI --> OV[DOM overlay<br/>labels, event cards]
    UI --> TEL[packages/telemetry]
  end
  UI -- static mode --> FX[(chronos.json +<br/>boundaries/&lt;millennium&gt;.json)]
  UI -- api mode, packages/sdk --> API
  subgraph Docker
    API[Fastify API<br/>OpenAPI 3.1, idempotency,<br/>rate limits, audit] --> PG[(PostGIS 16<br/>RLS for tenant notes)]
    API --> OTEL[OTel collector]
    GEN[dataset builder<br/>checks citations + time] --> FX
  end
  CUR[data/curated: cited facts,<br/>illustrative outlines] --> GEN
  RAW[data/raw: Morris / Modelski / Chandler<br/>and Taagepera compilations] --> GEN
  SC & API --> DOM[packages/domain<br/>years, snapshot, boundaries,<br/>temporal graph, disambiguation]
```

| Piece | What it does |
|---|---|
| `data/curated` | The hand-curated dataset: 30 polities, 80 boundary keyframes, 63 cities, 14 people, 5 technologies, 90 events, 52 relationships, 7 trade routes and 3 stories (13 chapters). Every fact carries a citation (`{s: source, e: entry}`). |
| `data/raw` + `data/ingest` | Wikitext snapshots of two Wikipedia compilations (CC BY-SA 4.0), fetched 2026-10-06, plus the parsers. "List of largest cities throughout history" gives 264 estimates by Morris, Modelski and Chandler, 201 with a figure. "List of largest empires" gives 42 area estimates (Taagepera and others) for these polities. Six settlement names in the compilation are not in this dataset (Basta, Tell Brak, Dobrovody, Maydanets, Talianki, Xiadu); provenance lists them. |
| `data/simulators/generate.ts` | Builds the shipped dataset and **refuses to write it** if any fact lacks a citation, if year 0 appears, if a relationship falls outside either party's lifespan, or if a successor starts before its predecessor (a temporal paradox). It measures each outline's land area on a Natural Earth land mask and writes the boundary chunks, one per millennium. |
| `packages/domain` | **Years**: historical numbering with no year 0, converted to astronomical years for arithmetic (`yearsBetween(-44, 14) = 57`), plus the slider's log scale. **Boundaries**: rings resampled to 48 points so they can be morphed, and parts that appear or vanish grow or shrink about their centre. **Populations**: log-interpolated between published figures no more than 700 years apart; outside that, no figure is given. **Temporal graph**: relationships with validity windows, plus lineage. **Disambiguation**: name or era-specific alias, existence at the date, distance, type. **Search**, **story recommendation**, **comparison**. |
| `packages/motion` | Deterministic state machines and clocked tweens. Business state never lives here; reduced motion sets every duration to 0. |
| `apps/web` | Next.js 16 static export. The globe paints every polity into a 2048 × 1024 canvas as a union: fills in one layer, strokes in another with the interior cut out, so overlapping parts show no internal edges. Cities are points sized by their estimate's midpoint, with a ring at the upper bound. Routes are great-circle lines with travelling dashes. Event cards emerge from their map point. Also: the camera journey script, the comparison lanes, story chapters, the text timeline, a command palette, deep links, the failure lab and a telemetry HUD. |
| `apps/api` | One Fastify process implementing the section 6 contract. Snapshot, entity, relationships (by year), boundaries (a PostGIS query by year and bbox, returning the keyframe and the interpolated outline), events (by range, region or bbox, paginated), stories and search. Curator notes (`/v1/annotations`) are private to each institution under row-level security, need an Idempotency-Key, and are recorded in a hash-chained audit log. Year 0 is rejected with `no_year_zero`. |
| PostGIS | The section 5 tables (`historical_entities`, `temporal_geometries` with a GIST index, `historical_relationships`, `events`), with `CHECK (year <> 0)` on every year column. Additions: sources, population estimates, routes, stories and annotations. |

## What the tests check

| Test | Result |
|---|---|
| BCE/CE arithmetic, parsing, formatting; scrubber scale monotonic and never on year 0 (2,001-point property test) | pass |
| Dataset checks: every fact cited, no year 0, edges inside lifespans, no succession paradox, all keyframes and chunks consistent; the checks catch deliberately broken data | pass |
| Boundaries: Rome 509 → 264 BCE morphs (t = 0.5 at 386 BCE), 264 → 133 BCE steps; Han absent during the Xin interregnum; every keyframe in its chunk | pass |
| Disambiguation: Alexandria (Egypt vs Eschate), Han (Warring State vs dynasty), Rome (city, Republic, Empire), Byzantium/Constantinople/Istanbul, Carthage | pass |
| Coverage of the domain and motion code | 96.9% statements, 99.1% lines (threshold 85%) |
| API (14 tests, every body validated against the OpenAPI document) | year 0 rejected on every endpoint; PostGIS bbox and point-in-boundary queries; time-valid relationships; citations stored with every fact and the database refusing year 0; authorization matrix; idempotent replay and 409; RLS against a WHERE-less query and a cross-tenant insert; audit chain; boundary outage 503; trace propagation; 429 |
| Playwright (11 journeys) | the section 17 walk with deep-link restore; reduced motion (journeys and stories as instant states); keyboard only and the text timeline; boundary-service outage and recovery; GPU context loss; a continuous 12,000-year scrub; visual baselines for 3000 BCE, 500 BCE, 117 CE, 1279 CE and 1900 CE |

The frame-time and load-time budgets in `tests/e2e/performance.spec.ts` depend on the hardware, so they are enforced on local macOS runs only; on CI (software WebGL on a shared runner) the spec still runs and records them.

### How illustrative are the borders?

Each outline's land area at the year of a published peak-area estimate, compared for 27 polities:

- The median ratio of ours to published is 0.77. 14 are within ±25% and 24 within ±50%; the mean |log error| is 0.35.
- Closest: Roman Empire 117 CE (4.90 vs 5.0 million km²), Achaemenid 500 BCE (5.17 vs 5.5), Alexander 323 BCE (5.42 vs 5.2), Qin
  220 BCE (2.47 vs 2.3), Carthage 220 BCE (0.31 vs 0.3).
- Furthest: Old Kingdom Egypt (0.10 vs 0.4: we drew only the Nile valley), Akkadian (0.33 vs 0.8), New Kingdom Egypt (0.44 vs 1.0),
  Mongol Empire (13.4 vs 24.0), Ming (3.8 vs 6.5), Han (4.1 vs 6.0-6.5).
- The outlines lean small for empires whose estimates count steppe, desert or tributary land.

Every ratio is in `data/fixtures/provenance.json`.

## Performance and observability

- **Browser** (headless Chrome on this machine's GPU, localhost):
  - 237 ms from navigation to the dataset loaded; first frame at 228 ms.
  - 60 FPS with 6 draw calls.
  - A continuous drag across the whole timeline (251 steps, boundaries repainted at each): p50 16.6 ms and p95 18.3 ms per step.
  - See `docs/performance-e2e.json`.
- **API** (same machine, 32 clients for 10 s, `docs/load-test.json`): 3,311 requests a second at p50 8.2 ms, p95 16.8 ms and
  p99 25.5 ms, with 0 errors. The PostGIS boundary query has the highest p95, 21.5 ms.
- **Traces**: the browser sends `traceparent`; the API logs the trace id, returns it in error bodies, and exports HTTP and
  Postgres spans to the collector.

## Tradeoffs

- **Painted boundaries instead of triangulated meshes.** Large outlines (the Mongol Empire spans 100° of longitude) would need
  heavy subdivision as sphere meshes. A canvas texture repainted per time step handles any size, plus dashes and uncertainty
  bands, in under a frame. The cost is texture resolution (about 20 km per pixel).
- **Hand-drawn outlines, not a historical GIS.** This build did not use an open historical-boundary dataset. Drawing the outlines
  kept licensing simple and covers 2334 BCE to 1848 CE, but costs accuracy, so the outlines are labelled illustrative and their
  error against published areas is measured and shown.
- **City sizes only where the compilation has them.** The tables list a city only while it was among the largest, so most
  cities have figures for a few centuries at most. Between figures more than 700 years apart, and outside them, the map shows a
  hollow marker rather than an invented number.
- **One API process instead of nine services**, and no Web Worker: a whole-world snapshot takes 0.063 ms on average (measured over 2,000 calls in Node).

## Not built, and why

- Real historical GIS boundaries, and boundary interpolation from source maps. The outlines here are illustrative.
- MapLibre/Cesium: the globe is three.js with a painted texture. Tiles, a graph database, a search index and object storage:
  the dataset is small enough to serve whole.
- The microservice split, Kafka, Redis, a CDN for media; Terraform, Kubernetes and cloud deployment (the deployment is the static
  export on GitHub Pages); SSO and billing (demo tokens with roles); educational content licensing.
- Entity disambiguation from free text: the pipeline ranks named candidates from context, but does not read documents.
- A mail sink: this blueprint has no notifications.

## Layout

```
data/curated   cited facts and illustrative outlines        data/raw, data/ingest   compilation snapshots and parsers
data/simulators/generate.ts   checked dataset builder     data/fixtures           shipped dataset, chunks, provenance
packages/domain   years, geometry, snapshot, graph         packages/motion, telemetry, sdk
apps/web   Next.js time machine                            apps/api   Fastify + PostGIS
tests/e2e  Playwright                                      tests/performance       load test
```
