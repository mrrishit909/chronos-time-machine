// Records the CHRONOS demo scenario as a captioned video (docs/video/demo.webm -> mp4 with ffmpeg). Drives the static export served by
// scripts/serve.ts on :8509. Captions are an overlay injected for the recording only.
import { chromium, type Page } from "@playwright/test";
import { mkdirSync, renameSync } from "node:fs";

const url = process.env.URL ?? "http://127.0.0.1:8509/";
const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
mkdirSync("docs/video", { recursive: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: "docs/video", size: { width: 1280, height: 720 } }, acceptDownloads: true });
const page = await ctx.newPage();
const wait = (ms: number) => page.waitForTimeout(ms);
async function caption(p: Page, text: string, ms = 3500) {
  await p.evaluate((t) => {
    let el = document.getElementById("rec-caption");
    if (!el) { el = document.createElement("div"); el.id = "rec-caption"; el.style.cssText = "position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:99;max-width:820px;padding:10px 16px;border-radius:10px;background:rgba(3,5,10,.88);border:1px solid #ffc46b;color:#e6ebf2;font:15px/1.4 system-ui;text-align:center;pointer-events:none"; document.body.appendChild(el); }
    el.textContent = t;
  }, text);
  await wait(ms);
}
const st = () => page.evaluate(() => (window as unknown as { __chronos: { state: () => Record<string, unknown> } }).__chronos.state());

await page.goto(url);
await page.waitForFunction(() => (window as unknown as { __chronos?: { state: () => { load: { status: string } } } }).__chronos?.state().load.status === "ready", null, { timeout: 60_000 });
await caption(page, "CHRONOS: 12,000 years on one continuous timeline. Every fact is cited; boundaries are illustrative outlines, labelled as such.", 5500);
const intro = page.getByLabel("Introduction");
const toChapter = async (k: number, ms: number) => { await intro.evaluate((el, i) => { const c = el.querySelectorAll<HTMLElement>("[data-chapter]")[i]; el.scrollTo({ top: c.offsetTop + c.offsetHeight / 2 - el.clientHeight / 2, behavior: "smooth" }); }, k); await wait(ms); };
await caption(page, "Scrolling is a time drag. From 10,000 BCE to 3000 BCE: the first cities, sized by published estimates (Morris, Modelski, Chandler).", 200);
await toChapter(1, 7000);
await caption(page, "To 500 BCE: states appear and their outlines morph. Solid outlines are cited keyframes; dashed ones are interpolated; the soft band is the uncertainty.", 200);
await toChapter(2, 8000);
await caption(page, "117 CE: Rome and Han, two empires of similar size at either end of the Silk Road.", 200);
await toChapter(3, 5000);
await page.getByRole("button", { name: "Open the time machine" }).click();
await caption(page, "The story hands over to the time machine on the same globe. Drag the timeline: here, back to 500 BCE.", 2500);
const slider = page.locator('input[aria-label="Year"]');
for (let v = 3800; v >= 3330; v -= 10) { await slider.evaluate((el, val) => { const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!; s.call(el, String(val)); el.dispatchEvent(new Event("input", { bubbles: true })); }, v); await wait(40); }
await caption(page, "500 BCE: the Persian Empire of Darius I from the Indus to Egypt; Carthage and the young Roman Republic in the west; Babylon still one of the largest cities.", 6000);
await page.keyboard.press("Control+k");
await page.getByPlaceholder(/Search states/).pressSequentially("Rome", { delay: 120 });
await caption(page, "Search knows what a name meant at the time: in 500 BCE, 'Rome' is the Republic.", 2500);
await page.keyboard.press("Enter");
await caption(page, "Selecting it flies the camera there. The inspector gives dates, the boundary's basis and uncertainty, relationships valid at this date, and sources.", 6000);
await page.getByRole("complementary", { name: "Inspector" }).getByRole("button", { name: "Play its expansion" }).click();
await caption(page, "Its expansion as a camera journey: one stop per keyframe, at the region that was new, with the clock moving to that keyframe's year.", 16000);
await page.keyboard.press("c");
await caption(page, "Rome and Han side by side: one cursor drives both timelines. The line is the land area of our outline; white marks are published estimates (Taagepera).", 7000);
await page.evaluate(() => { const el = document.querySelector<HTMLInputElement>('input[aria-label="Year"]')!; const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!; const a = Math.log(2100 + 9999), b = Math.log(75); s.call(el, String(Math.round(((Math.log(2100 - 117) - a) / (b - a)) * 10000))); el.dispatchEvent(new Event("input", { bubbles: true })); });
await caption(page, "At 117 CE our Roman outline covers 4.9 million km2 of land against Taagepera's 5.0; the Han outline is 4.1 against 6.5. The borders are rough, and the page says so.", 7500);
await page.getByRole("button", { name: "Open the Silk Road story" }).click();
await caption(page, "A trade-route story. Chapters drive the camera and the clock; the Silk Road and the Indian Ocean routes flow only in the phases the sources give them.", 7000);
for (let k = 0; k < 3; k++) { await page.locator(".chap.on").getByRole("button", { name: "Next chapter" }).click(); await caption(page, ["Tang Chang'an and Abbasid Baghdad; after Talas in 751 papermaking spreads west.", "From the 1250s the Mongol khanates span the route.", "Zheng He's fleets, then da Gama in 1498: the trade moves to the sea."][k], 5500); }
await page.getByRole("button", { name: "Jump to the present" }).click();
await caption(page, "And on, along the same continuous timeline, to the present.", 4000);
await page.getByRole("button", { name: /Failure lab/ }).click();
await page.getByRole("menuitem", { name: /Cut the boundary service/ }).click();
await page.evaluate(() => { const el = document.querySelector<HTMLInputElement>('input[aria-label="Year"]')!; const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!; s.call(el, "5600"); el.dispatchEvent(new Event("input", { bubbles: true })); });
await caption(page, "Failure: the boundary service goes down. Cities, events and text still work; outlines for eras not yet loaded are missing, and the client retries with backoff.", 7000);
await page.getByRole("button", { name: /Failure lab/ }).click();
await page.getByRole("menuitem", { name: "Restore the boundary service" }).click();
await page.getByText(/Boundary service recovered/).first().waitFor({ timeout: 40_000 });
await caption(page, "Service back: the outlines return.", 3500);
await page.keyboard.press("l");
await caption(page, "The text timeline carries every fact without WebGL or motion, each with its citation.", 5500);
await page.keyboard.press("l");
await page.keyboard.press("m");
await caption(page, "Reduced motion: journeys and stories become instant states; nothing travels, nothing is lost.", 4500);
await caption(page, "Code, tests and the write-up: github.com/mrrishit909/chronos-time-machine.", 4000);
const v = page.video();
await ctx.close(); await browser.close();
if (v) renameSync(await v.path(), "docs/video/demo.webm");
console.log("wrote docs/video/demo.webm");
