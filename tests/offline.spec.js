// Offline use: first load, no internet, updates and switching it off. Each test runs its own small web server on a copy
// of the app, so it can really go away and really publish a new version.
const { test, expect } = require("@playwright/test");
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http");
const { makePack } = require("./fixture"), { appFiles, write } = require("../tools/offline-list.js");
const ROOT = path.join(__dirname, "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };

class Site {
  async start() {
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), "ecgainz-")); this.asked = []; this.port = 0;
    for (const f of [...appFiles(), "sw.js"]) { fs.mkdirSync(path.dirname(path.join(this.dir, f)), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), path.join(this.dir, f)); }
    await this.up(); return this;
  }
  up() {
    this.server = http.createServer((q, r) => {
      const name = decodeURIComponent(new URL(q.url, "http://x").pathname).replace(/^\/ecgainz\//, "") || "index.html", file = path.join(this.dir, name);
      this.asked.push(name);
      if (!q.url.startsWith("/ecgainz/") || !fs.existsSync(file)) { r.writeHead(404); return r.end(); }
      r.writeHead(200, { "content-type": TYPES[path.extname(name)] || "text/plain", "cache-control": "max-age=600" }); r.end(fs.readFileSync(file)); // GitHub Pages lets browsers reuse files for 10 minutes
    });
    return new Promise(res => this.server.listen(this.port, "127.0.0.1", () => { this.port = this.server.address().port; res(); }));
  }
  down() { return new Promise(res => { this.server.close(res); this.server.closeAllConnections(); }); }
  get url() { return `http://127.0.0.1:${this.port}/ecgainz/`; }
  edit(f, a, b) { const p = path.join(this.dir, f), s = fs.readFileSync(p, "utf8"); if (!s.includes(a)) throw new Error(`${f} has no ${a}`); fs.writeFileSync(p, s.replace(a, b)); }
  // A new version changes the page and a script together, so a mix of old and new would show.
  release(v, list = true) {
    this.edit("index.html", /<p>v[^<]*<\/p>/.exec(fs.readFileSync(path.join(this.dir, "index.html"), "utf8"))[0], `<p>v${v}</p>`);
    fs.writeFileSync(path.join(this.dir, "matcher.js"), fs.readFileSync(path.join(ROOT, "matcher.js"), "utf8") + `\nwindow.SCRIPT_VERSION = "${v}";\n`);
    if (list) write(this.dir);
  }
}
let site;
test.beforeEach(async ({ context }) => { await context.addInitScript(() => { window.ECGAINZ_OFFLINE_ON_LOCALHOST = true; }); site = await new Site().start(); });
test.afterEach(async () => { await site.down().catch(() => {}); fs.rmSync(site.dir, { recursive: true, force: true }); });

const loaded = page => expect(page.locator("body[data-ready]")).toHaveCount(1);
const open = async page => { await page.goto(site.url); await loaded(page); };
const kept = page => expect(page.locator("#offs")).toContainText("Ready", { timeout: 30000 });
const version = page => page.locator(".brand p").innerText();
const scriptVersion = page => page.evaluate(() => window.SCRIPT_VERSION);
const tab = (page, v) => page.locator(`nav.tabs button[data-v="${v}"]`).click();
const pollUpdate = page => page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()).then(() => {}, () => {}));
const waiting = page => expect.poll(() => page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => !!r.waiting)), { timeout: 30000 }).toBe(true);
async function importPack(page) {
  await tab(page, "packs"); await page.locator("#pkf").setInputFiles({ name: "t.ecgpack", mimeType: "application/octet-stream", buffer: makePack() });
  await expect(page.locator(".pk")).toHaveCount(1);
}
async function answer(page) {
  await page.locator("#fi").fill("Ventricular tachycardia"); await page.locator("#fi").press("Enter"); await page.locator("#cf").click();
  const sets = page.locator("#stage fieldset.dq"), n = await sets.count();
  for (let i = 0; i < n; i++) await sets.nth(i).locator("label.opt").first().click();
  if (n) await page.locator("#cd").click();
  await expect(page.locator("#stage .verdict")).toBeVisible();
}
async function workout(page) {
  await tab(page, "workout"); await page.locator("#go").click();
  const n = +(await page.locator(".casehead .num").innerText()).match(/of (\d+)/)[1];
  for (let k = 0; k < n; k++) { await answer(page); await page.locator("#nx").click(); }
  await expect(page.getByRole("heading", { name: "Workout done" })).toBeVisible();
}

test("after one visit the app opens with no internet: import, a full workout, and history that lasts", async ({ page, context }) => {
  const errors = []; page.on("pageerror", e => errors.push(String(e)));
  await open(page); await kept(page);
  await site.down();
  await page.reload(); await loaded(page);
  await importPack(page); await workout(page);
  await page.reload(); await loaded(page);
  await expect(page.locator(".pk")).toHaveCount(0); // back on the workout tab
  await expect(page.locator("#v-workout")).toContainText("1 workout done");
  // Everything the app can load is there, including the PDF reader and the font.
  const bad = await page.evaluate(async fs => { const out = []; for (const f of fs) { try { if (!(await fetch(f)).ok) out.push(f); } catch (e) { out.push(f); } } return out; }, appFiles());
  expect(bad).toEqual([]);
  // A fresh tab, and the address with something after it, open too.
  const p2 = await context.newPage(); await p2.goto(site.url + "?from=link"); await loaded(p2);
  expect(errors).toEqual([]);
});

test("the first visit doesn't reload the page while the copy is being made", async ({ page }) => {
  await open(page); await page.evaluate(() => { window.samePage = true; });
  await kept(page); await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.samePage)).toBe(true);
});

test("packs and progress are never put in the offline copy", async ({ page }) => {
  await open(page); await kept(page); await importPack(page); await workout(page);
  const names = await page.evaluate(async () => { const out = []; for (const k of await caches.keys()) for (const q of await (await caches.open(k)).keys()) out.push(new URL(q.url).pathname.replace("/ecgainz/", "")); return out.sort(); });
  expect(names).toEqual(appFiles());
});

test("opening the app online brings in a new version by itself, whole, with packs and progress untouched", async ({ page }) => {
  await open(page); await kept(page); await importPack(page); await workout(page);
  const before = await page.evaluate(() => localStorage.getItem("ecgainz.v1"));
  site.release("9.9"); site.asked = [];
  await page.goto(site.url);
  await expect(page.locator(".brand p")).toHaveText("v9.9", { timeout: 30000 }); await loaded(page);
  expect(await scriptVersion(page)).toBe("9.9");
  expect([...new Set(site.asked)].sort()).toEqual(["index.html", "matcher.js", "sw.js"]); // only what changed
  expect(await page.evaluate(() => localStorage.getItem("ecgainz.v1"))).toBe(before);
  await tab(page, "packs"); await expect(page.locator(".pk")).toHaveCount(1);
  await expect.poll(() => page.evaluate(async () => (await (await caches.open("ecgainz-app")).keys()).length)).toBe(appFiles().length); // the old files are gone
  await site.down(); await page.reload(); await loaded(page);
  expect(await version(page)).toBe("v9.9");
});

test("an update never interrupts a workout: it is offered afterwards", async ({ page }) => {
  await open(page); await kept(page); await page.reload(); await loaded(page); await importPack(page);
  await tab(page, "workout"); await page.locator("#go").click(); await answer(page);
  site.release("9.9"); await pollUpdate(page); await waiting(page);
  await page.waitForTimeout(2500);
  await expect(page.locator("#newv")).toBeHidden(); await expect(page.locator("#stage .verdict")).toBeVisible();
  expect(await version(page)).not.toBe("v9.9");
  const n = +(await page.locator(".casehead .num").innerText()).match(/of (\d+)/)[1];
  await page.locator("#nx").click();
  for (let k = 1; k < n; k++) { await answer(page); await page.locator("#nx").click(); }
  await expect(page.locator("#newv")).toContainText("A new version is ready");
  await page.locator("#newv button").click();
  await expect(page.locator(".brand p")).toHaveText("v9.9", { timeout: 30000 });
  await expect(page.locator("#v-workout")).toContainText("1 workout done");
});

test("an update during the very first visit leaves the page alone and is there next time", async ({ page }) => {
  await open(page); await kept(page); await importPack(page); await tab(page, "workout"); await page.locator("#go").click(); await answer(page);
  let loads = 0; page.on("load", () => loads++);
  site.release("9.9"); await pollUpdate(page); await page.waitForTimeout(2500);
  expect(loads).toBe(0); await expect(page.locator("#stage .verdict")).toBeVisible();
  await page.reload(); await loaded(page);
  await expect(page.locator(".brand p")).toHaveText("v9.9", { timeout: 30000 }); expect(await scriptVersion(page)).toBe("9.9");
});

test("with two tabs open, a new version waits until the other is closed", async ({ page, context }) => {
  await open(page); await kept(page); await importPack(page); await tab(page, "workout"); await page.locator("#go").click();
  const p2 = await context.newPage(); await open(p2);
  site.release("9.9"); await p2.reload(); await waiting(p2);
  await expect(p2.locator("#newv")).toContainText("Close your other ECGainz tabs", { timeout: 15000 });
  expect(await version(p2)).not.toBe("v9.9");
  await expect(page.locator(".casehead")).toBeVisible(); // the workout in the first tab carries on
  await page.close(); // nothing pressed in the second tab yet, so it switches by itself
  await expect(p2.locator(".brand p")).toHaveText("v9.9", { timeout: 30000 });
});

test("a half-published version is refused, the old one keeps working, and the finished one arrives", async ({ page }) => {
  await open(page); await kept(page); const old = await version(page);
  site.release("9.9"); site.edit("matcher.js", '"9.9"', '"half"'); // the script on the server isn't the one listed
  await page.reload(); await loaded(page); await pollUpdate(page); await page.waitForTimeout(1500);
  expect(await version(page)).toBe(old); expect(await scriptVersion(page)).toBeUndefined();
  site.edit("matcher.js", '"half"', '"9.9"');
  await page.reload();
  await expect(page.locator(".brand p")).toHaveText("v9.9", { timeout: 30000 }); expect(await scriptVersion(page)).toBe("9.9");
});

test("a version whose own script is broken can still be replaced by a fixed one", async ({ page }) => {
  await open(page); await kept(page);
  site.edit("index.html", "M = window.ECGMatcher", "M = = window.ECGMatcher"); site.release("9.8");
  await page.goto(site.url); await expect(page.locator(".brand p")).toHaveText("v9.8", { timeout: 30000 });
  await expect(page.locator("#v-workout")).toContainText("Loading");
  site.edit("index.html", "M = = window.ECGMatcher", "M = window.ECGMatcher"); site.release("9.9");
  await page.goto(site.url); await expect(page.locator(".brand p")).toHaveText("v9.9", { timeout: 30000 }); await loaded(page);
});

test("switching offline use off drops the copy, goes back to the website, and keeps packs and progress", async ({ page }) => {
  await open(page); await kept(page); await importPack(page); await workout(page);
  site.release("9.9", false); site.edit("sw.js", "const OFF = false", "const OFF = true");
  await page.goto(site.url); await loaded(page);
  // An untouched page may reload itself once here, as for any new version.
  await expect.poll(() => page.evaluate(() => caches.keys()).catch(() => "reloading"), { timeout: 30000 }).toEqual([]);
  await page.reload(); await loaded(page); // a reload, because the browser itself may reuse a page for 10 minutes
  expect(await version(page)).toBe("v9.9"); // straight from the website, though the offline list was never updated
  await expect(page.locator("#v-workout")).toContainText("1 workout done");
  await tab(page, "packs"); await expect(page.locator(".pk")).toHaveCount(1);
});

test("the card gives each device its own steps, and an installed Apple app says it starts empty", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chrome", "same page code everywhere; the device is imitated");
  const see = async (userAgent, standalone) => {
    const cx = await browser.newContext({ userAgent }); await cx.addInitScript(s => { window.ECGAINZ_OFFLINE_ON_LOCALHOST = true; if (s) Object.defineProperty(navigator, "standalone", { value: true }); }, standalone);
    const p = await cx.newPage(); await open(p); const out = { empty: await p.locator("#v-workout").innerText() }; await tab(p, "about"); out.card = await p.locator("#offl").innerText(); await cx.close(); return out;
  };
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
  const a = await see(iphone, false);
  expect(a.card).toContain("Add to Home Screen"); expect(a.card).toContain("it starts empty"); expect(a.card).toContain("7 days"); expect(a.empty).not.toContain("in Safari before");
  const b = await see(iphone, true);
  expect(b.empty).toContain("Used ECGainz in Safari before?"); expect(b.card).toContain("You're using the installed app"); expect(b.card).not.toContain("7 days");
  const m = await see("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15", false);
  expect(m.card).toContain("Add to Dock");
});
