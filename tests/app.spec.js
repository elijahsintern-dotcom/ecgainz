// End-to-end checks of the pilot app in real browser engines.
// Sign-in is skipped by setting the saved user directly, so no real PIN is needed.
const { test, expect } = require("@playwright/test");
const fs = require("fs");

async function as(page, code) {
  await page.addInitScript(c => { if (!sessionStorage.getItem("seeded")) { localStorage.clear(); localStorage.setItem("ecgainz.user", JSON.stringify({ code: c })); sessionStorage.setItem("seeded", "1"); } }, code);
  const errors = [];
  page.on("pageerror", e => errors.push(String(e)));
  await page.goto("index.html");
  return errors;
}
const tabsShown = page => page.locator("nav.tabs button:not([hidden])").evaluateAll(bs => bs.map(b => b.dataset.v));
const isPhone = testInfo => /iphone|android/.test(testInfo.project.name);

// A seeded random number generator, so a failing run can be repeated.
function rng(seed) { return () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296; }

async function doWorkout(page, r, unsafeTexts, statements, tally) {
  await page.locator("#go").click();
  for (let k = 0; k < 5; k++) {
    await expect(page.locator(".casehead")).toBeVisible();
    // Findings: enter 0 to 3, typed in full and submitted with Enter.
    const n = Math.floor(r() * 4);
    for (let j = 0; j < n; j++) {
      await page.locator("#fi").fill(statements[Math.floor(r() * statements.length)]);
      await page.locator("#fi").press("Enter");
    }
    if (r() < 0.2) { await page.locator("#zoomB").click(); if (await page.locator(".full").count()) await page.locator("#fx").click(); }
    await page.locator("#cf").click();
    // Next-step questions, if any: half the time pick an unsafe option when there is one.
    const sets = page.locator("#stage fieldset.dq");
    const q = await sets.count();
    for (let i = 0; i < q; i++) {
      const opts = sets.nth(i).locator("label.opt");
      const texts = await opts.allInnerTexts();
      const unsafe = texts.map((t, j) => unsafeTexts.has(t.trim()) ? j : -1).filter(j => j >= 0);
      const j = unsafe.length && r() < 0.5 ? unsafe[0] : Math.floor(r() * texts.length);
      if (unsafe.includes(j)) tally.unsafe++;
      await opts.nth(j).click();
    }
    if (q) await page.locator("#cd").click();
    // Feedback must appear, never the error panel.
    await expect(page.locator("#stage .verdict")).toBeVisible();
    await expect(page.getByText("Something went wrong with this case")).toHaveCount(0);
    tally.cases++;
    await page.locator("#nx").click();
  }
  await expect(page.getByRole("heading", { name: "Workout done" })).toBeVisible();
}

test("sign-in rejects an unknown code and a wrong PIN", async ({ page }) => {
  await page.goto("index.html");
  await page.locator("#sic").fill("P99"); await page.locator("#sip").fill("1234");
  await page.locator("#sif button").click();
  await expect(page.locator("#sim")).toContainText("isn't on the pilot list");
  // A PIN that is not four digits can never be right, whatever the real PIN is.
  await page.locator("#sic").fill("P01"); await page.locator("#sip").fill("12a");
  await page.locator("#sif button").click();
  await expect(page.locator("#sim")).toContainText("don't match");
  await expect(page.locator("#v-signin")).toBeVisible();
});

test("each role sees only its own tabs", async ({ browser }) => {
  for (const [code, want] of [["P01", ["workout", "review", "about"]], ["E01", ["editor", "about"]], ["ADMIN", ["workout", "review", "editor", "results", "about"]]]) {
    const ctx = await browser.newContext(); const page = await ctx.newPage();
    const errors = await as(page, code);
    expect(await tabsShown(page)).toEqual(want);
    expect(errors).toEqual([]);
    await ctx.close();
  }
});

test("an editor can't edit keys but can flag and export flags", async ({ page }) => {
  const errors = await as(page, "E01");
  await expect(page.getByRole("heading", { name: "Review the answer keys" })).toBeVisible();
  for (const s of await page.locator("#v-editor select").all()) await expect(s).toBeDisabled();
  await expect(page.locator("#sv")).toBeHidden();
  await page.locator("#flagt").fill("Test flag: please check the tier.");
  await page.locator("#flagb").click();
  await expect(page.locator(".edbar")).toContainText("1 flag saved");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("#edx").click()]);
  const j = JSON.parse(fs.readFileSync(await dl.path(), "utf8"));
  expect(j.code).toBe("E01"); expect(j.kind).toBe("flags"); expect(Object.keys(j.flags).length).toBe(1);
  expect(errors).toEqual([]);
});

test("random workouts finish with no errors, export, and load in the admin Results tab", async ({ browser }, testInfo) => {
  test.slow();
  const ctx = await browser.newContext({ ...testInfo.project.use }); const page = await ctx.newPage();
  const errors = await as(page, "P01");
  const { unsafe, statements } = await page.evaluate(() => {
    const D = window.ECGAINZ;
    return { unsafe: D.cases.flatMap(c => c.decisions.flatMap(d => (d.unsafe || []).map(u => d.options[u]))), statements: D.findings.map(f => f.statement) };
  });
  const r = rng(20261216 + testInfo.project.name.length), tally = { cases: 0, unsafe: 0 };
  const workouts = isPhone(testInfo) ? 2 : 4;
  for (let w = 0; w < workouts; w++) {
    await doWorkout(page, r, new Set(unsafe), statements, tally);
    if (w < workouts - 1) await page.locator("#again").click();
  }
  expect(tally.cases).toBe(workouts * 5);
  expect(tally.unsafe).toBeGreaterThan(0);
  expect(errors).toEqual([]);

  // Review lists every workout, and a past workout opens with its ECGs.
  await page.locator('nav.tabs button[data-v="review"]').click();
  await expect(page.locator("#v-review ol.hist .hrow")).toHaveCount(workouts);
  await page.locator("#v-review ol.hist .hrow").first().click();
  await page.locator("#v-review details[data-p] summary").first().click();
  await expect(page.locator("#v-review .rv-ecg svg").first()).toBeVisible();
  await page.locator("#rvb").click();

  // Progress survives a reload.
  await page.reload();
  await page.locator('nav.tabs button[data-v="review"]').click();
  await expect(page.locator("#v-review ol.hist .hrow")).toHaveCount(workouts);

  // Export (desktop only: phones open the share sheet instead of downloading).
  if (!isPhone(testInfo)) {
    const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("#exp").click()]);
    const file = testInfo.outputPath("P01.json"); await dl.saveAs(file);
    const j = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(j.app).toBe("ECGainz"); expect(j.code).toBe("P01"); expect(j.kind).toBe("results");
    expect(j.sessions.length).toBe(workouts);
    expect(j.sessions.flatMap(s => s.results).length).toBe(workouts * 5);

    // Admin loads the file and gets the learner row and a CSV with one line per case.
    const actx = await browser.newContext(); const admin = await actx.newPage();
    const aerr = await as(admin, "ADMIN");
    await admin.locator('nav.tabs button[data-v="results"]').click();
    await admin.locator("#rf").setInputFiles(file);
    await expect(admin.locator("#v-results")).toContainText("P01");
    const [csv] = await Promise.all([admin.waitForEvent("download"), admin.locator("#csv").click()]);
    const lines = fs.readFileSync(await csv.path(), "utf8").trim().split("\n");
    expect(lines.length).toBe(1 + workouts * 5);
    expect(aerr).toEqual([]);
    await actx.close();
  }
  await ctx.close();
});

test("no workout has more than one normal or borderline ECG", async ({ page }) => {
  const errors = await as(page, "P02");
  const nbTitles = await page.evaluate(() => window.ECGAINZ.cases.filter(c => c.kind !== "abnormal").map(c => c.title));
  const r = rng(7), tally = { cases: 0, unsafe: 0 };
  const { statements } = await page.evaluate(() => ({ statements: window.ECGAINZ.findings.map(f => f.statement) }));
  for (let w = 0; w < 3; w++) {
    await doWorkout(page, r, new Set(), statements, tally);
    const titles = await page.locator("ol.sess .t").allInnerTexts();
    expect(titles.filter(t => nbTitles.includes(t)).length).toBeLessThanOrEqual(1);
    await page.locator("#again").click();
  }
  expect(errors).toEqual([]);
});

test("on a phone, tapping the ECG opens it full screen and it closes again", async ({ page }, testInfo) => {
  test.skip(!isPhone(testInfo), "phone only");
  const errors = await as(page, "P03");
  await page.locator("#go").click();
  await page.locator("#ecg").click();
  await expect(page.locator(".full")).toBeVisible();
  await page.locator("#fzi").click();
  await page.locator("#fx").click();
  await expect(page.locator(".full")).toHaveCount(0);
  // The findings box must be reachable below the ECG (the Firefox "no button" report).
  await page.locator("#cf").scrollIntoViewIfNeeded();
  await expect(page.locator("#cf")).toBeVisible();
  expect(errors).toEqual([]);
});

// Answers one case with no findings and the first option of each next-step question.
async function doCase(page) {
  await expect(page.locator(".casehead")).toBeVisible();
  await page.locator("#cf").click();
  const sets = page.locator("#stage fieldset.dq"), q = await sets.count();
  for (let i = 0; i < q; i++) await sets.nth(i).locator("label.opt").first().click();
  if (q) await page.locator("#cd").click();
  await expect(page.locator("#stage .verdict")).toBeVisible();
}

test("a workout left half-way still shows in Review and the export", async ({ page }, testInfo) => {
  const errors = await as(page, "P01");
  await page.locator("#go").click();
  await doCase(page); await page.locator("#nx").click();
  await doCase(page);
  // Leave mid-workout: reload drops the workout in progress.
  await page.reload();
  await page.locator('nav.tabs button[data-v="review"]').click();
  const rows = page.locator("#v-review ol.hist .hrow");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("stopped after 2 of 5");
  await rows.first().click();
  await expect(page.locator("#v-review ol.sess > li")).toHaveCount(2);
  await page.locator("#rvb").click();
  // A finished workout after it is logged once, with all its cases.
  await page.locator('nav.tabs button[data-v="workout"]').click();
  await page.locator("#go").click();
  for (let k = 0; k < 5; k++) { await doCase(page); await page.locator("#nx").click(); }
  await expect(page.getByRole("heading", { name: "Workout done" })).toBeVisible();
  await page.locator('nav.tabs button[data-v="review"]').click();
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).not.toContainText("stopped after");
  if (!isPhone(testInfo)) {
    const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("#exp").click()]);
    const j = JSON.parse(fs.readFileSync(await dl.path(), "utf8"));
    expect(j.sessions.map(s => s.results.length)).toEqual([2, 5]);
  }
  expect(errors).toEqual([]);
});

// Gets a learner's export file: the real download on desktop, the same fields from storage on phones.
async function exportFile(page, testInfo, name) {
  const file = testInfo.outputPath(name);
  if (!isPhone(testInfo)) {
    const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("#exp").click()]);
    await dl.saveAs(file);
  } else {
    const j = await page.evaluate(() => { const S = JSON.parse(localStorage.getItem("ecgainz.pilot.P01")); return { app: "ECGainz", version: "0.5", kind: "results", code: "P01", exported: new Date().toISOString(), start: S.start, day: S.day, sessions: S.sessions, cards: S.cards, flags: S.flags }; });
    fs.writeFileSync(file, JSON.stringify(j));
  }
  return file;
}

test("a learner can restore their progress from an exported file", async ({ page }, testInfo) => {
  const errors = await as(page, "P01");
  await page.locator("#go").click();
  for (let k = 0; k < 5; k++) { await doCase(page); await page.locator("#nx").click(); }
  await page.locator('nav.tabs button[data-v="review"]').click();
  const file = await exportFile(page, testInfo, "P01.json");
  const rows = page.locator("#v-review ol.hist .hrow");

  // Browser data cleared: nothing left on the device.
  await page.evaluate(() => localStorage.removeItem("ecgainz.pilot.P01"));
  await page.reload();
  await page.locator('nav.tabs button[data-v="review"]').click();
  await expect(rows).toHaveCount(0);

  // Restore onto an empty device needs no confirmation.
  await page.locator("#rsf").setInputFiles(file);
  await expect(page.locator("#rsm")).toContainText("Restored 1 workout");
  await expect(rows).toHaveCount(1);
  await page.locator('nav.tabs button[data-v="workout"]').click();
  await expect(page.locator("#v-workout")).toContainText("1 workout done");

  // Someone else's file is refused.
  const other = testInfo.outputPath("P02.json");
  fs.writeFileSync(other, fs.readFileSync(file, "utf8").replace('"code":"P01"', '"code":"P02"'));
  await page.locator('nav.tabs button[data-v="review"]').click();
  await page.locator("#rsf").setInputFiles(other);
  await expect(page.locator("#rsm")).toContainText("belongs to P02");
  // Not an export file at all.
  const junk = testInfo.outputPath("junk.json"); fs.writeFileSync(junk, "{\"hello\":1}");
  await page.locator("#rsf").setInputFiles(junk);
  await expect(page.locator("#rsm")).toContainText("isn't an ECGainz export file");
  await expect(rows).toHaveCount(1);

  // With progress on the device, restore asks first; saying no changes nothing.
  let asked = "";
  page.once("dialog", d => { asked = d.message(); d.dismiss(); });
  await page.locator("#rsf").setInputFiles(file);
  await expect(page.locator("#rsm")).toContainText("Nothing changed");
  expect(asked).toContain("Replace this device's progress");
  page.once("dialog", d => d.accept());
  await page.locator("#rsf").setInputFiles(file);
  await expect(page.locator("#rsm")).toContainText("Restored 1 workout");
  await expect(rows).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("an editor can restore their flags from an exported file", async ({ page }, testInfo) => {
  test.skip(isPhone(testInfo), "Export downloads only on desktop");
  const errors = await as(page, "E01");
  await page.locator("#flagt").fill("Test flag for restore.");
  await page.locator("#flagb").click();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("#edx").click()]);
  const file = testInfo.outputPath("E01.json"); await dl.saveAs(file);
  await page.evaluate(() => localStorage.removeItem("ecgainz.pilot.E01"));
  await page.reload();
  await expect(page.locator(".edbar")).toContainText("0 flags saved");
  await page.locator("#rsf").setInputFiles(file);
  await expect(page.locator("#rsm")).toContainText("Restored 1 flag");
  await expect(page.locator(".edbar")).toContainText("1 flag saved");
  await expect(page.locator("#flagt")).toHaveValue("Test flag for restore.");
  expect(errors).toEqual([]);
});
