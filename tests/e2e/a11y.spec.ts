// Reduced motion keeps every fact and task; keyboard alone works; the text timeline carries everything with citations.
import { expect, test } from "@playwright/test";
import { ready, state, year } from "./helpers.ts";

test.use({ reducedMotion: "reduce" });

test("reduced motion: journeys and stories become instant states, cards appear without animation", async ({ page }) => {
  await ready(page, "/?y=-500&sel=roman-republic");
  expect((await state(page)).reduced).toBe(true);
  const insp = page.getByRole("complementary", { name: "Inspector" });
  await insp.getByRole("button", { name: "Play its expansion" }).click();
  await expect.poll(() => year(page)).toBe(-509); // first stop, held
  await page.waitForTimeout(1500);
  expect(await year(page)).toBe(-509); // no automatic travel under reduced motion
  await insp.getByRole("button", { name: "Next stop" }).click();
  await expect.poll(() => year(page)).toBe(-264);
  expect(await page.locator(".ecard.grow").count()).toBe(0);
  await ready(page, "/?story=silk-road&ch=1&rm=1");
  await expect(page.getByText(/Reduced motion: each chapter shows its first year/)).toBeVisible();
  expect(await year(page)).toBe(-27);
});

test("keyboard only, and the text-only timeline", async ({ page }) => {
  await ready(page, "/?enter=1&y=-500");
  await expect.poll(async () => (await state(page)).view).toBe("explore");
  const y0 = await year(page);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => year(page)).toBeGreaterThan(y0);
  await page.keyboard.press("l");
  const tl = page.getByRole("main", { name: "Text timeline" });
  await expect(tl).toContainText("States on the map");
  await expect(tl.getByRole("listitem").first()).toContainText("Source:");
  await tl.getByRole("button", { name: "1-500 CE" }).click();
  await expect(tl).toContainText("Envoys from 'Daqin' reach the Han court");
  const unnamed = await page.locator("button:visible").evaluateAll((bs) => bs.filter((b) => !(b.textContent ?? "").trim() && !b.getAttribute("aria-label")).length);
  expect(unnamed).toBe(0);
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "Keyboard" })).toBeVisible();
});
