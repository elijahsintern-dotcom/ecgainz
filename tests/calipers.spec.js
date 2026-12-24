// The calipers in real browser engines: measuring, setting a scan's scale, zoom, phones. Everything here is made up.
const { test, expect } = require("@playwright/test");
const { makePack } = require("./fixture");
const { ecgScan, toPng } = require("./scans");

const isPhone = t => /iphone|android/.test(t.project.name);
const SQ = 30, scan = toPng(ecgScan({ seed: 5, w: 1500, h: 700, sq: SQ, noise: 3, ox: 0, oy: 0 }));
const other = toPng(ecgScan({ seed: 6, w: 1200, h: 600, sq: 24, noise: 3 })), gridless = toPng(ecgScan({ seed: 7, w: 900, h: 500, sq: 24, grid: false }));
const one = (img, version = 1) => makePack({ version, abnormal: 1, normal: 0, borderline: 0, cases: cs => cs.map(c => img ? { ...c, media: { type: "image", bytes: img, mime: "image/png" } } : c) });

async function load(page, pack) {
  await page.locator('nav.tabs button[data-v="packs"]').click();
  const n = await page.locator("#pkm").getAttribute("data-n");
  await page.locator("#pkf").setInputFiles({ name: "t.ecgpack", mimeType: "application/octet-stream", buffer: pack });
  await page.waitForFunction(n => { const a = document.querySelector("#pkm")?.getAttribute("data-n"); return a && a !== n; }, n);
}
async function begin(page, pack) {
  const errors = []; page.on("pageerror", e => errors.push(String(e)));
  await page.goto("index.html"); await expect(page.locator("body[data-ready]")).toHaveCount(1);
  if (pack) await load(page, pack);
  await page.locator('nav.tabs button[data-v="workout"]').click(); await page.locator("#go").click();
  return errors;
}
// Turns calipers on; a phone opens them full screen. Returns the controls and the ECG they act on.
async function calipers(page) {
  await page.locator("#calB").click();
  const full = await page.locator(".full").count(); return { panel: page.locator(full ? "#fcalP" : "#calP"), view: page.locator(full ? "#fecg .ecgw" : "#ecg .ecgw") };
}
// Moves one line to x, given as a share of the picture's width, by dragging its handle.
async function lineTo(page, view, k, x, touch) {
  const v = await view.boundingBox(), l = await view.locator(".cline." + k).boundingBox(), h = await view.locator(".cknob." + k).boundingBox();
  const from = { x: h.x + 22, y: h.y + 22 }, by = v.x + x * v.width - (l.x + l.width / 2);
  if (!touch) { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + by / 2, from.y, { steps: 3 }); await page.mouse.move(from.x + by, from.y); await page.mouse.up(); return; }
  await view.locator(".cknob." + k).evaluate((el, [x, y, d]) => { const f = (t, X) => el.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 7, pointerType: "touch", clientX: X, clientY: y })); f("pointerdown", x); f("pointermove", x + d / 2); f("pointermove", x + d); f("pointerup", x + d); }, [from.x, from.y, by]);
}
const ms = async panel => +(await panel.locator(".calout b").innerText()).match(/^(\d+) ms/)[1];

test("a drawn ECG is already to scale: beat to beat reads 800 ms and 75/min, at every zoom", async ({ page }, testInfo) => {
  const errors = await begin(page, one()), { panel, view } = await calipers(page), touch = isPhone(testInfo);
  // The made-up signal has an R wave at 0.2 s, then every 0.8 s; the ECG starts 6 mm in, 25 mm to the second.
  const R = k => (6 + 25 * (.2 + .8 * k)) / 256;
  await lineTo(page, view, "a", R(0), touch); await lineTo(page, view, "b", R(1), touch);
  await expect(panel.locator(".calout")).toContainText("800 ms"); await expect(panel.locator(".calout")).toContainText("75/min"); await expect(panel.locator(".calout")).toContainText("20 small squares");
  await expect(view.locator(".clab")).toHaveText("800 ms · 75/min");
  // Zoom: same reading, lines still on the same waves.
  await page.locator(touch ? "#fzi" : "#zoomB").click();
  expect(await ms(panel)).toBe(800);
  const v = await view.boundingBox(), l = await view.locator(".cline.a").boundingBox(); expect(Math.abs((l.x + l.width / 2 - v.x) / v.width - R(0))).toBeLessThan(.002);
  const box = await view.locator(".clab").boundingBox(), seen = await page.locator(touch ? ".full .fwrap" : "#ecg").boundingBox(); // and still in view
  expect(box.x).toBeGreaterThanOrEqual(seen.x - 1); expect(box.x + box.width).toBeLessThanOrEqual(seen.x + seen.width + 1);
  // Arrow keys move a line 10 ms at a time.
  await view.locator(".cknob.b").focus(); await page.keyboard.press("ArrowRight"); expect(await ms(panel)).toBe(810);
  await page.keyboard.press("Shift+ArrowLeft"); expect(await ms(panel)).toBe(770);
  await panel.getByRole("button", { name: "Height" }).click(); await expect(panel.locator(".calout b")).toContainText("mV");
  await page.locator(touch ? "#fcal" : "#calB").click(); await expect(page.locator(".cal")).toHaveCount(0); await expect(panel).toBeHidden();
  expect(errors).toEqual([]);
});

test("a scan: the app outlines one large square, measures only once it's confirmed, and remembers it for that picture", async ({ page }, testInfo) => {
  const touch = isPhone(testInfo), errors = await begin(page, one(scan)); let { panel, view } = await calipers(page);
  await expect(panel.getByRole("heading")).toHaveText("Is this one large square?");
  await expect(view.locator(".cline")).toHaveCount(0);
  const v = await view.boundingBox(), b = await view.locator(".cbox").evaluate(e => [parseFloat(e.style.left), parseFloat(e.style.width)]);
  expect(Math.abs(b[1] / 100 * 1500 - SQ)).toBeLessThan(.3); // the right size,
  const off = (b[0] / 100 * 1500 - .5) / SQ; expect(Math.abs(off - Math.round(off))).toBeLessThan(.06); // sitting on a heavy line
  await expect(panel.locator(".wide")).toContainText(/is (10|10\.0|9\.9) seconds wide/);
  await panel.getByRole("button", { name: "Yes, one large square" }).click();
  await lineTo(page, view, "a", 300 / 1500, touch); await lineTo(page, view, "b", 420 / 1500, touch); // 4 large squares
  // Firefox and Safari report whole screen pixels only, so a dragged line can be one pixel out.
  const pixel = 10000 / v.width; expect(Math.abs(await ms(panel) - 800)).toBeLessThanOrEqual(Math.max(10, pixel));
  // It's kept on reload, and asked again when the picture changes.
  await page.reload(); await expect(page.locator("body[data-ready]")).toHaveCount(1);
  await page.locator("#go").click(); ({ panel, view } = await calipers(page));
  await expect(view.locator(".cline")).toHaveCount(2); await expect(panel.locator(".calout b")).toContainText("ms");
  await page.reload(); await expect(page.locator("body[data-ready]")).toHaveCount(1);
  await load(page, one(other, 2)); await page.locator('nav.tabs button[data-v="workout"]').click(); await page.locator("#go").click();
  ({ panel, view } = await calipers(page)); await expect(panel.getByRole("heading")).toHaveText("Is this one large square?");
  expect(errors).toEqual([]);
});

test("marking a small square by mistake is caught, and the paper speed can be changed", async ({ page }) => {
  const errors = await begin(page, one(scan)), { panel, view } = await calipers(page);
  await panel.getByRole("button", { name: "No, I'll mark it" }).click(); await expect(panel.getByRole("heading")).toHaveText("Mark one large square");
  // Drag the bottom right corner in, to one small square. The enlarged view shows three squares across 240 pixels.
  const c = panel.locator("canvas"); await c.scrollIntoViewIfNeeded(); const q = await c.boundingBox(), sq = q.width / 3;
  await page.mouse.move(q.x + 2 * sq, q.y + 2 * sq); await page.mouse.down(); await page.mouse.move(q.x + 1.5 * sq, q.y + 1.5 * sq); await page.mouse.move(q.x + 1.2 * sq, q.y + 1.2 * sq); await page.mouse.up();
  await panel.getByRole("button", { name: "Use this square" }).click();
  await expect(panel.locator(".warn")).toContainText("5 times as wide"); await expect(panel.locator(".warn")).toContainText("You may have marked a small square"); await expect(view.locator(".cline")).toHaveCount(0);
  await panel.getByRole("button", { name: "Use the suggested square" }).click();
  await panel.locator("[data-speed]").selectOption("50"); await expect(panel.locator(".wide")).toContainText("5.0 seconds");
  await panel.getByRole("button", { name: "Yes, one large square" }).click();
  await expect(panel.locator(".calnote")).toContainText("50 mm/s"); expect(await ms(panel)).toBe(400); // the lines start 4 large squares apart
  expect(errors).toEqual([]);
});

test("a scan with no readable grid gets no suggestion; the user marks a square, or cancels", async ({ page }) => {
  const errors = await begin(page, one(gridless)); let { panel, view } = await calipers(page);
  await expect(panel.locator(".asktext")).toContainText("couldn't be read"); await expect(panel.getByRole("button", { name: /^Yes/ })).toHaveCount(0);
  await panel.getByRole("button", { name: "Use this square" }).click(); await expect(view.locator(".cline")).toHaveCount(2);
  await panel.getByRole("button", { name: "Set the scale again" }).click(); await panel.getByRole("button", { name: "Cancel" }).click();
  await expect(view.locator(".cline")).toHaveCount(2);
  expect(errors).toEqual([]);
});

test("with a mouse, dragging on the ECG draws new lines and a click brings them over", async ({ page }, testInfo) => {
  test.skip(isPhone(testInfo), "A finger drag scrolls instead");
  const errors = await begin(page, one()), { panel, view } = await calipers(page), v = await view.boundingBox(), mm = v.width / 256, y = v.y + v.height * .2;
  await page.mouse.move(v.x + 100 * mm, y); await page.mouse.down(); await page.mouse.move(v.x + 104 * mm, y, { steps: 4 }); await page.mouse.up();
  expect(Math.abs(await ms(panel) - 160)).toBeLessThanOrEqual(10);
  const was = await ms(panel); await page.mouse.click(v.x + 200 * mm, y); expect(await ms(panel)).toBe(was);
  const a = await view.locator(".cline.a").boundingBox(); expect(Math.abs((a.x + a.width / 2 - v.x) / mm - 198)).toBeLessThan(1);
  expect(errors).toEqual([]);
});

test("replacing the picture while its case is open asks for the scale again", async ({ page }, testInfo) => {
  const errors = await begin(page, one(scan)); let { panel, view } = await calipers(page);
  await panel.getByRole("button", { name: "Yes, one large square" }).click(); await expect(view.locator(".cline")).toHaveCount(2);
  if (await page.locator("#fx").count()) await page.locator("#fx").click();
  await load(page, one(other, 2)); await page.locator('nav.tabs button[data-v="workout"]').click(); // the workout stays open
  // On a laptop the calipers are still on; on a phone they come back with the full screen.
  ({ panel, view } = isPhone(testInfo) ? await calipers(page) : { panel: page.locator("#calP"), view: page.locator("#ecg .ecgw") });
  await expect(panel.getByRole("heading")).toHaveText("Is this one large square?"); await expect(view.locator(".cline")).toHaveCount(0);
  const w = await view.locator(".cbox").evaluate(e => parseFloat(e.style.width) / 100 * 1200); expect(Math.abs(w - 24)).toBeLessThan(.3);
  expect(errors).toEqual([]);
});
