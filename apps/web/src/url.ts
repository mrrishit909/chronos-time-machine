// Deep links: the year, selection, comparison, story chapter and modes live in the query string.
export interface LinkState { year?: number; sel?: string; cmp?: [string, string]; story?: string; ch?: number; view?: "list"; rm?: boolean; enter?: boolean }
const ID = /^[a-z0-9-]{2,40}$/;

export function readLink(search: string): LinkState {
  const q = new URLSearchParams(search), s: LinkState = {};
  const y = q.get("y");
  if (y !== null && /^-?\d+$/.test(y) && Number(y) !== 0 && Number(y) >= -10000 && Number(y) <= 2025) s.year = Number(y);
  const sel = q.get("sel"); if (sel && ID.test(sel)) s.sel = sel;
  const cmp = q.get("cmp")?.split(","); if (cmp?.length === 2 && cmp.every((c) => ID.test(c))) s.cmp = [cmp[0], cmp[1]];
  const st = q.get("story"); if (st && ID.test(st)) s.story = st;
  const ch = q.get("ch"); if (ch !== null && /^\d$/.test(ch)) s.ch = Number(ch);
  if (q.get("view") === "list") s.view = "list";
  if (q.get("rm") === "1") s.rm = true;
  if (q.get("enter") === "1") s.enter = true;
  return s;
}

export function writeLink(s: LinkState): string {
  const q = new URLSearchParams();
  if (s.year !== undefined) q.set("y", String(s.year));
  if (s.sel) q.set("sel", s.sel);
  if (s.cmp) q.set("cmp", s.cmp.join(","));
  if (s.story) q.set("story", s.story);
  if (s.ch !== undefined) q.set("ch", String(s.ch));
  if (s.view) q.set("view", s.view);
  if (s.rm) q.set("rm", "1");
  if (s.enter) q.set("enter", "1");
  const str = q.toString();
  return str ? `?${str}` : "";
}
