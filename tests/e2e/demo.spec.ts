// Blueprint 08, section 17: the demo scenario end to end.
import { expect, test } from "@playwright/test";
import { probe, ready, scrubTo, state, year } from "./helpers.ts";

test("10,000 BCE -> drag to 500 BCE -> Rome -> expansion -> Rome vs Han -> trade-route story -> modern era", async ({ page }) => {
  await ready(page);
  // 1. start at 10,000 BCE
  await expect(page.getByRole("heading", { name: /10,000 BCE/ })).toBeVisible();
  expect(await year(page)).toBe(-10000);
  expect((await probe(page)).polities).toBe(0);
  // scrolling the story is a time drag: the clock moves with it
  const intro = page.getByLabel("Introduction");
  await intro.evaluate((el) => el.querySelectorAll("[data-chapter]")[1].scrollIntoView());
  await expect.poll(async () => (await state(page)).view).toBe("intro1");
  await expect.poll(() => year(page)).toBe(-3000);
  await page.getByRole("button", { name: "Open the time machine" }).click({ trial: true }).catch(() => {});
  await intro.evaluate((el) => el.querySelectorAll("[data-chapter]")[3].scrollIntoView());
  await page.getByRole("button", { name: "Open the time machine" }).click();
  await expect.poll(async () => (await state(page)).view).toBe("explore");

  // 2. drag the continuous timeline to 500 BCE: Persia at its height, boundaries and cities update
  await scrubTo(page, -500);
  await expect.poll(() => year(page)).toBe(-500);
  await expect(page.locator(".clock")).toHaveText("500 BCE");
  await expect.poll(async () => (await probe(page)).polities).toBeGreaterThanOrEqual(3);
  await expect(page.locator(".plabel", { hasText: "Achaemenid Persian Empire" })).toBeVisible();

  // 3. select the Roman Republic (search, disambiguated by the year): the camera flies to it
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder(/Search states/).fill("Rome");
  await expect(page.getByRole("option").first()).toContainText("Roman Republic");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await state(page)).selected).toBe("roman-republic");
  const insp = page.getByRole("complementary", { name: "Inspector" });
  await expect(insp).toContainText("509 BCE");
  await expect(insp).toContainText("Illustrative".toLowerCase());

  // 4. animate its expansion across periods: the journey visits each keyframe and moves the clock
  await insp.getByRole("button", { name: "Play its expansion" }).click();
  await expect.poll(async () => ((await state(page)).tour as { stop: number } | null)?.stop ?? 0, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  await expect(page.locator(".phase")).toContainText(/Stop \d of 4/);
  await expect.poll(() => year(page), { timeout: 30_000 }).toBeGreaterThanOrEqual(-133);

  // 5. compare Rome and Han on two synchronised timelines
  await page.keyboard.press("c");
  await expect.poll(async () => (await state(page)).view).toBe("compare");
  const cmp = page.getByRole("complementary", { name: "Comparison" });
  await expect(cmp.getByRole("region", { name: "Roman Empire timeline" })).toBeVisible();
  await expect(cmp.getByRole("region", { name: "Han dynasty timeline" })).toBeVisible();
  await scrubTo(page, 117);
  await expect(cmp).toContainText("Side by side at 117 CE");
  await expect(cmp.locator("table.side")).toContainText("M km² (outline)");

  // 6. open the trade-route story: chapters drive the camera and the clock
  await cmp.getByRole("button", { name: "Open the Silk Road story" }).click();
  await expect.poll(async () => (await state(page)).view).toBe("story");
  const story = page.getByRole("complementary", { name: /Story: The Silk Road/ });
  await expect(story).toContainText("Rome and Han at either end");
  await story.locator(".chap.on").getByRole("button", { name: "Next chapter" }).click();
  await expect.poll(async () => ((await state(page)).story as { chapter: number }).chapter).toBe(2);
  await expect.poll(() => year(page)).toBe(618);
  await expect.poll(async () => (await probe(page)).routes).toBeGreaterThan(0);
  await expect.poll(() => page.url()).toContain("story=silk-road");
  await expect.poll(() => page.url()).toContain("ch=2");
  const link = page.url();

  // 7. jump to the modern era along the same continuous timeline
  await page.getByRole("button", { name: "Today" }).click();
  await expect.poll(() => year(page)).toBe(2025);
  // the story camera rests on Central Asia, where the United States is behind the globe (its label only showed while the camera
  // was still flying there), so select it: the camera turns to it
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder(/Search states/).fill("United States");
  await expect(page.getByRole("option").first()).toContainText("United States");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await state(page)).selected).toBe("united-states");
  await expect(page.locator(".plabel", { hasText: "United States" })).toBeVisible();

  // deep link restores the story chapter
  await ready(page, link.replace("http://127.0.0.1:8509", ""));
  await expect.poll(async () => (await state(page)).story).toEqual({ slug: "silk-road", chapter: 2 });
});
