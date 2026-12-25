// First interactive time, and the cost of a continuous drag across 12,000 years (boundaries repainted on every step).
import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { ready } from "./helpers.ts";

test("continuous scrub across 12,000 years stays responsive", async ({ page }) => {
  const t0 = Date.now();
  await ready(page, "/?enter=1&y=-10000");
  const loadMs = Date.now() - t0;
  const r = await page.evaluate(async () => {
    const el = document.querySelector<HTMLInputElement>('input[aria-label="Year"]')!, setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    const frames: number[] = [];
    let last = performance.now();
    for (let v = 0; v <= 10000; v += 40) {
      setter.call(el, String(v)); el.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise(requestAnimationFrame);
      const now = performance.now(); frames.push(now - last); last = now;
    }
    frames.sort((a, b) => a - b);
    return { steps: frames.length, p50: frames[Math.floor(frames.length / 2)], p95: frames[Math.floor(frames.length * 0.95)], max: frames[frames.length - 1] };
  });
  const tel = await page.evaluate(() => (window as unknown as { __chronos: { telemetry: () => Record<string, unknown> } }).__chronos.telemetry());
  const js = await page.evaluate(() => performance.getEntriesByType("resource").filter((x) => x.name.endsWith(".js")).reduce((s, x) => s + (x as PerformanceResourceTiming).encodedBodySize, 0));
  mkdirSync("docs", { recursive: true });
  writeFileSync("docs/performance-e2e.json", JSON.stringify({ note: "headless Chrome on this machine's GPU (Metal); localhost", loadToReadyMs: loadMs, scrub: r, telemetry: tel, jsBytes: js }, null, 1));
  expect(r.steps).toBe(251);
  if (process.env.CI) test.info().annotations.push({ type: "skipped on CI", description: "Frame time and load time depend on the hardware: CI draws WebGL in software on a shared runner, so these budgets are measured and enforced on local macOS runs." });
  else {
    expect(r.p95).toBeLessThan(100);
    expect(loadMs).toBeLessThan(3500);
  }
});
