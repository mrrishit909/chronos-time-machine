// The boundary service goes down: cities, events and text keep working, outlines for unloaded eras are missing and the client
// retries; it recovers. And a lost GPU context falls back to the text timeline and comes back.
import { expect, test } from "@playwright/test";
import { probe, ready, scrubTo, state } from "./helpers.ts";
// Chrome on the Linux CI runner sometimes crashes the tab ("This page couldn't load") right after a WebGL context is
// lost on purpose; the app's own handler only flips a flag. On CI these tests get two retries and must still pass.
test.describe.configure({ retries: process.env.CI ? 2 : 0 });

test("boundary service outage and recovery", async ({ page }) => {
  await ready(page, "/?enter=1&y=-500");
  await expect.poll(async () => (await probe(page)).polities).toBeGreaterThan(0);
  await page.getByRole("button", { name: /Failure lab/ }).click();
  await page.getByRole("menuitem", { name: /Cut the boundary service/ }).click();
  await scrubTo(page, 1683);
  await expect(page.getByRole("alert").filter({ hasText: "Boundary service unavailable" })).toBeVisible({ timeout: 15_000 });
  await expect.poll(async () => ((await state(page)).feed as { status: string }).status).toBe("retrying");
  expect((await probe(page)).polities).toBe(0); // no outlines for an era that was never loaded
  expect((await probe(page)).cities).toBeGreaterThan(5); // the rest of the map still works
  await page.getByRole("button", { name: /Failure lab/ }).click();
  await page.getByRole("menuitem", { name: "Restore the boundary service" }).click();
  await expect(page.getByText(/Boundary service recovered/).first()).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await probe(page)).polities).toBeGreaterThan(0);
});

test("GPU context loss falls back to the text timeline and recovers", async ({ page }) => {
  await ready(page, "/?enter=1");
  await page.evaluate(() => { const ext = document.querySelector<HTMLCanvasElement>(".globe canvas")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!; (window as unknown as { __lose: unknown }).__lose = ext; ext.loseContext(); });
  await expect.poll(async () => (await state(page)).webgl).toBe("lost");
  await expect(page.getByRole("main", { name: "Text timeline" })).toContainText("GPU context was lost");
  await page.evaluate(() => (window as unknown as { __lose: { restoreContext(): void } }).__lose.restoreContext());
  await expect.poll(async () => (await state(page)).webgl).toBe("ok");
});
