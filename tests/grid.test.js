// How often grid.js finds the right large square, on made-up scans whose true size is known (tests/scans.js), plus the
// calipers' sums. Run more scans, and see the counts for each kind, with: SCANS=30 node --test tests/grid.test.js
const { test } = require("node:test"), assert = require("node:assert/strict");
const G = require("../grid.js"), C = require("../calipers.js"), { ecgScan, randomScan, KINDS } = require("./scans");

const N = +process.env.SCANS || 3, FROM = +process.env.FROM || 2001;
const right = (d, o) => Math.max(Math.abs(d.w / o.sq - 1), Math.abs(d.h / o.sq - 1)) < .02;

test("a square is never called sure when it's wrong, and most readable grids are found", () => {
  const all = { found: 0, readable: 0 }, rows = [];
  for (const kind of Object.keys(KINDS)) {
    const t = { sure: 0, check: 0, none: 0, wrong: 0 };
    for (let s = FROM; s < FROM + N; s++) {
      const o = randomScan(kind, s), d = G.detect(ecgScan(o)); t[d.status]++;
      if (d.status === "sure") assert.ok(right(d, o) && !o.trap && !o.unsure, `${kind} scan ${s}: sure of ${d.w} x ${d.h} px, true size ${o.sq}`);
      if (d.status === "check" && (!right(d, o) || o.trap)) t.wrong++;
      if (!o.trap) { all.readable++; if (d.status !== "none" && right(d, o)) all.found++; }
    }
    rows.push(`${kind.padEnd(12)} sure ${t.sure}, check with care ${t.check} (wrong ${t.wrong}), no suggestion ${t.none}`);
  }
  if (process.env.SCANS) console.log(rows.join("\n") + `\nfound ${all.found} of ${all.readable} readable grids`);
  assert.ok(all.found / all.readable >= .7, `found only ${all.found} of ${all.readable}\n${rows.join("\n")}`);
});

test("the outlined square sits on heavy lines, clear of a half-square shift", () => {
  for (const [sq, seed] of [[30, 1], [41.3, 2], [24.6, 3]]) {
    const d = G.detect(ecgScan({ seed, w: Math.round(sq * 40), h: Math.round(sq * 18), sq, noise: 3, ox: 0, oy: 0 }));
    for (const x of [d.box.x, d.box.y]) { const k = (x - .5) / sq; assert.ok(Math.abs(k - Math.round(k)) < .06, `edge at ${k} squares`); }
  }
});

test("a square marked by hand is fine-tuned to the lines around it, and left alone where there are none", () => {
  const scan = ecgScan({ seed: 9, w: 1200, h: 600, sq: 32.4, noise: 4 }), r = G.refine(scan, { x: 300, y: 200, w: 33.9, h: 31.2 });
  assert.ok(r && Math.abs(r.w - 32.4) < .15 && Math.abs(r.h - 32.4) < .15, JSON.stringify(r));
  assert.equal(G.refine(ecgScan({ seed: 9, w: 800, h: 500, sq: 30, grid: false, noise: 4 }), { x: 300, y: 200, w: 33, h: 31 }), null);
});

test("intervals, rates and heights", () => {
  const mm = { w: 5, h: 5, speed: 25, gain: 10 };
  assert.deepEqual(C.measure(mm, "time", 10, 30, true), { ms: 800, rate: 75, mm: 20 });
  assert.deepEqual(C.measure(mm, "time", 30, 10, true), { ms: 800, rate: 75, mm: 20 });
  assert.deepEqual(C.measure({ ...mm, speed: 50 }, "time", 10, 30, true), { ms: 400, rate: 150, mm: 20 });
  assert.equal(C.measure(mm, "time", 10, 12, true).rate, null); // a QRS width is no heart rate
  assert.deepEqual(C.measure(mm, "volt", 10, 12, true), { mv: .2, mm: 2 });
  assert.deepEqual(C.measure({ ...mm, gain: 20 }, "volt", 10, 12, true), { mv: .1, mm: 2 });
  // A coarse scan, where a pixel is 14 ms, isn't read to the nearest 10 ms.
  assert.equal(C.measure({ w: 14, h: 14, speed: 25, gain: 10 }, "time", 0, 9).ms % 20, 0);
});

test("a hand-marked square that disagrees with the grid is noticed, and a saved scale knows its picture", () => {
  const det = { w: 30, h: 30 };
  assert.equal(C.disagree({ w: 31, h: 29 }, det), null);
  assert.ok(Math.abs(C.disagree({ w: 6, h: 6 }, det) - .2) < 1e-9); assert.ok(C.disagree({ w: 60, h: 60 }, det) > 1.9);
  const a = new Uint8Array([1, 2, 3]), b = new Uint8Array([1, 2, 4]);
  assert.equal(C.printOf(a), C.printOf(new Uint8Array(a))); assert.notEqual(C.printOf(a), C.printOf(b));
});
