import { expect, type Page } from "@playwright/test";

type H = { state: () => Record<string, unknown>; probe: () => Record<string, unknown>; clock: { x: number }; telemetry: () => Record<string, unknown> };
export const state = (page: Page) => page.evaluate(() => {
  const h = (window as unknown as { __chronos?: H }).__chronos;
  if (!h) return { view: null, load: { status: "booting" } } as Record<string, unknown>;
  const s = h.state() as Record<string, unknown>;
  return { view: s.view, x: h.clock.x, selected: s.selected, compare: s.compare, story: s.story, tour: s.tour, load: s.load, feed: s.feed, reduced: s.reduced, listView: s.listView, webgl: s.webgl, chunks: s.chunks };
});
export const probe = (page: Page) => page.evaluate(() => (window as unknown as { __chronos: H }).__chronos.probe());
export async function ready(page: Page, url = "/") {
  await page.goto(url);
  await expect.poll(async () => (await state(page)).load, { timeout: 30_000 }).toMatchObject({ status: "ready" });
}
/** astronomical year -> historical (1 BCE = 0) */
export const hist = (x: number) => { const a = Math.floor(x); return a <= 0 ? a - 1 : a; };
export const year = async (page: Page) => hist((await state(page)).x as number);
/** set the timeline slider to a historical year through the keyboard-accessible range input's value */
export async function scrubTo(page: Page, y: number) {
  await page.evaluate((yy) => {
    const astro = yy < 0 ? yy + 1 : yy, a = Math.log(2100 + 9999), b = Math.log(2100 - 2025);
    const u = (Math.log(2100 - Math.min(2025, Math.max(-9999, astro))) - a) / (b - a);
    const el = document.querySelector<HTMLInputElement>('input[aria-label="Year"]')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(el, String(Math.round(u * 10000)));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, y);
}
