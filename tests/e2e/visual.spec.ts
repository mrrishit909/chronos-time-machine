// Visual regression across representative eras (reduced motion so each is a settled state).
import { expect, test } from "@playwright/test";
import { probe, ready } from "./helpers.ts";

test.use({ reducedMotion: "reduce" });

for (const [y, lon] of [[-3000, 42], [-500, 45], [117, 60], [1279, 90], [1900, 20]] as const) {
  test(`era ${y}`, async ({ page }) => {
    await ready(page, `/?enter=1&y=${y}&rm=1`);
    await expect.poll(async () => (await probe(page)).frames).toBeGreaterThan(5);
    await page.waitForTimeout(1200);
    await expect(page.locator(".globe-wrap")).toHaveScreenshot(`era-${y < 0 ? `${-y}bce` : `${y}ce`}.png`, { mask: [page.locator(".panel"), page.locator(".timeline")] });
    void lon;
  });
}
