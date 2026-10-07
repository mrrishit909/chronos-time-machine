// Shapes of the curated historical dataset. Years are historical signed integers: -500 is 500 BCE, 14 is 14 CE, and 0 never
// occurs (there is no year zero); see years.ts for arithmetic.

export type HYear = number;
export type LonLat = [number, number];

/** A citation: a source id from SOURCES plus the entry, chapter or table it supports. */
export interface Cite { s: string; e?: string }

export interface Source { id: string; citation: string; licence?: string; kind: "reference" | "primary" | "dataset" | "compilation" | "repository" }

export type EntityType = "polity" | "city" | "person" | "technology";

export interface Alias { name: string; from?: HYear; to?: HYear }

export interface Entity {
  id: string;
  type: EntityType;
  name: string;
  aliases?: Alias[];
  start: HYear;
  end?: HYear; // undefined = still exists
  uncStart?: number; // +- years on the start date
  uncEnd?: number;
  /** for polities with interruptions: the windows in which it existed (default [start, end]) */
  active?: [HYear, HYear][];
  region: string;
  tags: string[];
  summary: string;
  lon?: number; // cities (and people/technologies at their place of origin)
  lat?: number;
  locUncKm?: number; // where the location itself is uncertain
  color?: string;
  cite: Cite[];
}

/** One illustrative boundary keyframe of a polity, as named parts (so parts can be morphed, added and removed independently). */
export interface Keyframe {
  polity: string;
  year: HYear;
  parts: { id: string; ring: LonLat[]; label?: string }[];
  uncKm: number;
  /** may the boundary be interpolated from this keyframe to the polity's next one? false = step change at the next date */
  interpolate: boolean;
  note: string;
  cite: Cite[];
}

export interface HEvent {
  id: string;
  name: string;
  start: HYear;
  end?: HYear;
  unc?: number;
  lon: number;
  lat: number;
  kind: "politics" | "war" | "culture" | "science" | "trade" | "disaster" | "founding";
  entities: string[];
  summary: string;
  cite: Cite[];
}

export interface Relationship {
  id: string;
  source: string;
  target: string;
  type: "succeeded_by" | "conquered" | "war" | "trade" | "diplomacy" | "capital_of" | "treaty" | "split_into";
  from: HYear;
  to: HYear;
  confidence: number;
  note?: string;
  cite: Cite[];
}

export interface RoutePhase { from: HYear; to: HYear; label: string; intensity: number }
export interface Route { id: string; name: string; waypoints: LonLat[]; via: string[]; phases: RoutePhase[]; goods: string[]; cite: Cite[] }

export interface StoryChapter { title: string; text: string; from: HYear; to: HYear; camera: { lon: number; lat: number; dist: number }; entities: string[]; routes: string[]; events: string[]; cite: Cite[] }
export interface Story { slug: string; title: string; summary: string; concepts: string[]; regions: string[]; from: HYear; to: HYear; chapters: StoryChapter[] }

/** One published population estimate of a city at a date (Morris 2010, Modelski 2003 or Chandler 1987, via the compilation). */
export interface PopRecord { city: string; year: HYear; source: string; low: number | null; high: number | null; raw: string }
