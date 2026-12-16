// Run with: node --test tests/
// Checks the case data, the answer keys and the finding matcher. No browser needed.
const test = require("node:test"), assert = require("node:assert/strict");
const crypto = require("crypto");
const { loadData, M, loadSignin } = require("./load");

const D = loadData();
const FBY = new Map(D.findings.map(f => [f.id, f]));
const IDX = M.build(D.findings);
const LEADS = ["I", "II", "III", "AVR", "AVL", "AVF", "V1", "V2", "V3", "V4", "V5", "V6"];

test("findings: unique ids, valid tiers, statement present", () => {
  assert.equal(FBY.size, D.findings.length, "duplicate finding id");
  for (const f of D.findings) {
    assert.ok(["C", "I", "M"].includes(f.tier), `${f.id}: bad tier ${f.tier}`);
    assert.ok(f.statement && f.statement.trim(), `${f.id}: no statement`);
    assert.ok(f.topic, `${f.id}: no topic`);
  }
});

test("cases: unique PTB ids, known kind, complete ECG", () => {
  const ids = new Set(D.cases.map(c => c.ptb));
  assert.equal(ids.size, D.cases.length, "duplicate case");
  for (const c of D.cases) {
    assert.ok(["normal", "borderline", "abnormal"].includes(c.kind), `${c.ptb}: kind ${c.kind}`);
    assert.ok(c.title && c.stem, `${c.ptb}: missing title or stem`);
    assert.ok(c.fs > 0, `${c.ptb}: no sample rate`);
    for (const ld of LEADS) {
      assert.ok(Array.isArray(c.seg[ld]) && c.seg[ld].length > 0, `${c.ptb}: lead ${ld} missing`);
      assert.ok(c.seg[ld].every(Number.isFinite), `${c.ptb}: lead ${ld} has non-numbers`);
    }
    assert.ok(Array.isArray(c.strip) && c.strip.length > 0 && c.strip.every(Number.isFinite), `${c.ptb}: rhythm strip bad`);
    assert.ok(Array.isArray(c.notes), `${c.ptb}: notes not a list`);
    assert.ok(Array.isArray(c.stmts), `${c.ptb}: stmts not a list`);
  }
});

test("case mix: 20 abnormal, 4 normal, 6 borderline", () => {
  const n = k => D.cases.filter(c => c.kind === k).length;
  assert.deepEqual([n("abnormal"), n("normal"), n("borderline")], [20, 4, 6]);
});

test("answer keys: every finding id exists, tiers valid, no duplicates", () => {
  for (const c of D.cases) {
    assert.ok(c.key.length > 0, `${c.ptb}: empty key`);
    const seen = new Set();
    for (const it of c.key) {
      assert.ok(FBY.has(it.id), `${c.ptb}: key finding ${it.id} not in findings list`);
      assert.ok(["C", "I", "M"].includes(it.tier), `${c.ptb}: ${it.id} bad tier`);
      assert.ok(!seen.has(it.id), `${c.ptb}: ${it.id} twice in key`); seen.add(it.id);
      assert.ok(Array.isArray(it.accept) && it.accept.includes(it.id), `${c.ptb}: ${it.id} does not accept itself`);
      assert.ok(Array.isArray(it.partial), `${c.ptb}: ${it.id} partial not a list`);
      for (const x of [...it.accept, ...it.partial]) assert.ok(FBY.has(x), `${c.ptb}: ${it.id} accepts unknown ${x}`);
      const both = it.accept.filter(x => it.partial.includes(x));
      assert.equal(both.length, 0, `${c.ptb}: ${it.id} lists ${both} as both full and half credit`);
    }
    assert.ok(Array.isArray(c.extras_ok), `${c.ptb}: extras_ok not a list`);
    for (const x of c.extras_ok) assert.ok(FBY.has(x), `${c.ptb}: extras_ok has unknown ${x}`);
  }
});

test("abnormal cases have at least one non-minor key finding", () => {
  for (const c of D.cases.filter(c => c.kind === "abnormal"))
    assert.ok(c.key.some(k => k.tier !== "M"), `${c.ptb}: only minor findings in key`);
});

test("next-step questions: answer and unsafe options are valid (guards the v0.4 crash)", () => {
  for (const c of D.cases) {
    assert.ok(Array.isArray(c.decisions), `${c.ptb}: decisions not a list`);
    c.decisions.forEach((d, i) => {
      const where = `${c.ptb} question ${i + 1}`;
      assert.ok(d.q && Array.isArray(d.options) && d.options.length >= 2, `${where}: needs a question and 2+ options`);
      assert.ok(Number.isInteger(d.answer) && d.answer >= 0 && d.answer < d.options.length, `${where}: answer out of range`);
      assert.ok(["critical", "high", "moderate"].includes(d.weight), `${where}: weight ${d.weight}`);
      assert.ok(d.explain, `${where}: no explanation`);
      if (d.unsafe !== undefined) {
        assert.ok(Array.isArray(d.unsafe), `${where}: unsafe must be a list`);
        for (const u of d.unsafe) {
          assert.ok(Number.isInteger(u) && u >= 0 && u < d.options.length, `${where}: unsafe option ${u} out of range`);
          assert.notEqual(u, d.answer, `${where}: the right answer is marked unsafe`);
        }
      }
    });
  }
});

test("every key is still marked as a draft pending cardiologist review (until approved keys are locked in)", () => {
  const notDraft = [...D.cases.filter(c => !/^Draft/.test(c.status)).map(c => c.ptb)];
  // When approved keys are locked into the build, change this test to expect "Approved".
  assert.deepEqual(notDraft, []);
});

test("matcher: every finding's own statement matches back to it", () => {
  const bad = [];
  for (const f of D.findings) { const m = M.match(IDX, f.statement); if (m.status !== "ACCEPT" || m.id !== f.id) bad.push(`${f.id} "${f.statement}" -> ${m.status} ${m.id || ""}`); }
  assert.deepEqual(bad, []);
});

test("matcher: every alias matches back to its own finding", () => {
  const bad = [];
  for (const f of D.findings) for (const a of f.aliases || []) {
    const m = M.match(IDX, a); if (m.status !== "ACCEPT" || m.id !== f.id) bad.push(`${f.id} alias "${a}" -> ${m.status} ${m.id || ""}`);
  }
  assert.deepEqual(bad, []);
});

test("matcher: no alias is shared by two findings", () => {
  const owner = new Map(), clash = [];
  for (const f of D.findings) for (const a of [f.statement, ...(f.aliases || [])]) {
    const k = M.normalise(a); if (!k) continue;
    if (owner.has(k) && owner.get(k) !== f.id) clash.push(`"${a}": ${owner.get(k)} and ${f.id}`); else owner.set(k, f.id);
  }
  assert.deepEqual(clash, []);
});

test("matcher: common abbreviations and typos are accepted", () => {
  const want = { "LBBB": /left bundle.branch block/i, "rbbb": /right bundle.branch block/i, "PVC": /ventricular/i, "CHB": /complete|third/i, "atrial fibrilation": /atrial fibrillation/i, "left bundel branch block": /left bundle.branch block/i };
  for (const [typed, re] of Object.entries(want)) {
    const m = M.match(IDX, typed);
    assert.equal(m.status, "ACCEPT", `"${typed}" -> ${m.status}`);
    assert.match(m.statement, re, `"${typed}" matched "${m.statement}"`);
  }
});

test("matcher: a typo can't flip a paired word into the opposite diagnosis", () => {
  const pairs = [["left bundle branch block", "right bundle branch block"], ["left anterior fascicular block", "left posterior fascicular block"], ["inferior stemi", "anterior stemi"], ["mobitz i", "mobitz ii"], ["hyperkalaemia", "hypokalaemia"]];
  for (const [a, b] of pairs) {
    const ma = M.match(IDX, a), mb = M.match(IDX, b);
    if (ma.status === "ACCEPT" && mb.status === "ACCEPT") assert.notEqual(ma.id, mb.id, `"${a}" and "${b}" matched the same finding`);
  }
  for (const [typed, notRe] of [["vf", /tachycardia/i], ["vt", /fibrillation/i], ["lafb", /posterior/i], ["lpfb", /anterior/i]]) {
    const m = M.match(IDX, typed);
    if (m.status === "ACCEPT") assert.doesNotMatch(m.statement, notRe, `"${typed}" matched "${m.statement}"`);
  }
});

test("matcher: suggestions appear after two letters and are capped at six", () => {
  assert.ok(M.suggest(IDX, "st").length > 0);
  assert.ok(M.suggest(IDX, "st").length <= 6);
  assert.equal(M.suggest(IDX, "s").length, 0);
});

test("sign-in: the app's built-in SHA-256 matches Node's", () => {
  const { sha256 } = loadSignin();
  for (const s of ["", "abc", "ecgainz-v05:P01:1234", "x".repeat(200), "naïve ✓"]) {
    assert.equal(sha256(s), crypto.createHash("sha256").update(s, "utf8").digest("hex"), `mismatch for ${JSON.stringify(s)}`);
  }
});

test("sign-in: the code list is P01-P10, E01-E05 and ADMIN", () => {
  const { PINH } = loadSignin();
  const want = [...Array(10)].map((_, i) => "P" + String(i + 1).padStart(2, "0")).concat([...Array(5)].map((_, i) => "E0" + (i + 1)), ["ADMIN"]);
  assert.deepEqual(Object.keys(PINH).sort(), want.sort());
  for (const h of Object.values(PINH)) assert.match(h, /^[0-9a-f]{24}$/);
});
