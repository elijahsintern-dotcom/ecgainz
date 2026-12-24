// Run with: node --test tests/
// Checks the core findings list, the finding matcher and the pack file format. No browser needed.
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const { FINDINGS, M, P, fflate, ROOT } = require("./load");
const { makePack } = require("./fixture");

const D = { findings: FINDINGS };
const FBY = new Map(D.findings.map(f => [f.id, f]));
const IDX = M.build(D.findings);
const unzip = b => fflate.unzipSync(new Uint8Array(b));
const rezip = (files, edit) => { const j = JSON.parse(new TextDecoder().decode(files["pack.json"])); edit(j); return fflate.zipSync({ ...files, "pack.json": new TextEncoder().encode(JSON.stringify(j)) }); };
const read = b => P.read(b, fflate, FINDINGS);

test("findings: unique ids, valid tiers, statement present", () => {
  assert.equal(FBY.size, D.findings.length, "duplicate finding id");
  for (const f of D.findings) {
    assert.ok(["C", "I", "M"].includes(f.tier), `${f.id}: bad tier ${f.tier}`);
    assert.ok(f.statement && f.statement.trim(), `${f.id}: no statement`);
    assert.ok(f.topic, `${f.id}: no topic`);
  }
});

test("the app ships no packs: no pack files or case data in the repo outside the tests", () => {
  const bad = [];
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if ([".git", "node_modules", "test-results", "playwright-report"].includes(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else if (/\.ecgpack$/i.test(e.name) || e.name === "data.js") bad.push(path.relative(ROOT, p));
  } };
  walk(ROOT);
  assert.deepEqual(bad, []);
});

test("pack: a made-up pack writes and reads back with every case and its signal", () => {
  const r = read(makePack());
  assert.ok(r.ok, (r.errors || []).join("; "));
  assert.equal(r.pack.cases.length, 10);
  for (const c of r.pack.cases) { assert.equal(c.media.type, "signal"); assert.equal(c.media.seg.V6.length, 250); }
});

test("pack: an image case keeps its picture", () => {
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a1b30000000049454e44ae426082", "hex");
  const b = makePack({ cases: cs => [{ ...cs[0], id: "img1", media: { type: "image", bytes: png, mime: "image/png" } }] });
  const r = read(b);
  assert.ok(r.ok, (r.errors || []).join("; "));
  assert.equal(r.pack.cases[0].media.mime, "image/png");
  assert.deepEqual(Buffer.from(r.pack.cases[0].media.bytes), png);
});

test("pack: a case's answer image (e.g. a book's answer page) is kept, and must be in the pack", () => {
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a1b30000000049454e44ae426082", "hex");
  const b = makePack({ cases: cs => cs.map((c, i) => i ? c : { ...c, answerImage: { bytes: png, mime: "image/png" } }) });
  const files = unzip(b);
  assert.ok(files["images/ta1-answer.png"], "answer image written into the pack");
  const r = read(b);
  assert.ok(r.ok, (r.errors || []).join("; "));
  assert.equal(r.pack.cases[0].answerImage.mime, "image/png");
  assert.deepEqual(Buffer.from(r.pack.cases[0].answerImage.bytes), png);
  assert.equal(r.pack.cases[1].answerImage, undefined);
  const again = read(Buffer.from(P.write(r.pack, fflate)));
  assert.ok(again.ok); assert.deepEqual(Buffer.from(again.pack.cases[0].answerImage.bytes), png);
  const missing = read(rezip(files, j => { j.cases[0].answerImage = "images/nope.png"; }));
  assert.ok(!missing.ok && missing.errors.some(e => /images\/nope.png is missing/.test(e)));
  const badPath = read(rezip(files, j => { j.cases[0].answerImage = "answers/x.gif"; }));
  assert.ok(!badPath.ok && badPath.errors.some(e => /answerImage must be/.test(e)));
});

test("pack: files that aren't packs are refused with a reason", () => {
  assert.match(read(Buffer.from("hello")).errors[0], /couldn't be opened/);
  assert.match(read(fflate.zipSync({ "x.txt": new Uint8Array([1]) })).errors[0], /no pack.json/);
});

test("pack: a pack can't redefine a core finding, but may add its own", () => {
  const redefine = read(makePack({ findings: [{ id: "M70", statement: "Something else", topic: "Rhythm", tier: "M" }] }));
  assert.equal(redefine.ok, false);
  assert.ok(redefine.errors.some(e => /reuses a core finding/.test(e)));
  const add = read(makePack({ findings: [{ id: "TP1", statement: "Test pack finding", topic: "Rhythm", tier: "I" }], cases: cs => cs.map((c, i) => i ? c : { ...c, key: [...c.key, { id: "TP1", tier: "I", accept: ["TP1"], partial: [], note: "" }] }) }));
  assert.ok(add.ok, (add.errors || []).join("; "));
});

test("pack: the checks catch broken keys, questions, status and media", () => {
  const files = unzip(makePack());
  const cases = [
    [j => { j.cases[0].key[0].id = "NOPE"; j.cases[0].key[0].accept = ["NOPE"]; }, /isn't in the findings list/],
    [j => { j.cases[0].key[0].partial = [j.cases[0].key[0].id]; }, /both full and half credit/],
    [j => { j.cases[0].decisions[0].answer = 9; }, /answer out of range/],
    [j => { j.cases[0].decisions[0].unsafe = [0]; }, /right answer is marked unsafe/],
    [j => { j.cases[0].status = { state: "approved", draftedBy: "x" }; }, /approved key needs/],
    [j => { j.cases[1].id = j.cases[0].id; }, /id used twice/],
    [j => { j.cases[0].media.file = "signals/missing.json"; }, /missing from the pack file/],
    [j => { j.cases[0].kind = "weird"; }, /kind must be/],
    [j => { j.formatVersion = 99; }, /isn't supported/],
    [j => { delete j.licence; }, /licence is missing/],
  ];
  for (const [edit, re] of cases) {
    const r = read(rezip(files, edit));
    assert.equal(r.ok, false, `expected failure for ${re}`);
    assert.ok(r.errors.some(e => re.test(e)), `${re} not in: ${r.errors.join("; ")}`);
  }
});

test("pack: importing tells add, update (new, changed, retired cases), same and older apart", () => {
  const v1 = read(makePack()).pack;
  assert.equal(P.importPlan(v1, {}).action, "add");
  assert.equal(P.importPlan(v1, { [v1.id]: v1 }).action, "same");
  const v2 = read(makePack({ version: 2, cases: cs => [...cs.slice(1).map((c, i) => i === 0 ? { ...c, key: [{ id: "M85", tier: "C", accept: ["M85"], partial: [], note: "" }] } : i === 1 ? { ...c, notes: ["changed note only"], decisions: [] } : c), { ...cs[0], id: "brand-new" }] })).pack;
  const plan = P.importPlan(v2, { [v1.id]: v1 });
  assert.equal(plan.action, "update");
  assert.deepEqual(plan.added, ["brand-new"]);
  assert.deepEqual(plan.retired, ["ta1"]);
  assert.deepEqual(plan.changed, ["ta2", "ta3"]);
  assert.deepEqual(plan.criticalChanged, ["ta2"]);
  assert.equal(P.importPlan(v1, { [v1.id]: v2 }).action, "older");
});

test("matcher: every finding's own statement matches back to it", () => {
  const bad = [];
  for (const f of D.findings) { const m = M.match(IDX, f.statement); if (m.status !== "ACCEPT" || m.id !== f.id) bad.push(`${f.id} "${f.statement}" -> ${m.status} ${m.id || ""}`); }
  assert.deepEqual(bad, []);
});

test("matcher: every alias matches back to its own finding", () => {
  const bad = [];
  for (const f of D.findings) for (const a of [...(f.aliases || []), ...(f.typed || [])]) {
    const m = M.match(IDX, a); if (m.status !== "ACCEPT" || m.id !== f.id) bad.push(`${f.id} alias "${a}" -> ${m.status} ${m.id || ""}`);
  }
  assert.deepEqual(bad, []);
});

test("matcher: no alias is shared by two findings", () => {
  const owner = new Map(), clash = [];
  for (const f of D.findings) for (const a of [f.statement, ...(f.aliases || []), ...(f.typed || [])]) {
    const k = M.normalise(a).join(" "); if (!k) continue;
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

// What a doctor might really type, by the finding it should give.
const TYPED = {
  M1: ["Normal EKG", "WNL", "within normal limits", "no abnormalities detected", "nomal ECG"],
  M20: ["NSR", "sinus rythm", "regular sinus rhythm"],
  M50: ["A.F.", "a-fib", "AF w/ RVR", "fast atrial fibrillation", "atrial fibrillation with rapid ventricular response", "rate-controlled AF", "slow AF", "artial fibrillation"],
  M51: ["atrial flutter with variable block", "atrial flutter with 2:1 conduction", "flutter 4:1 block", "atrial fluter"],
  M60: ["PVC's", "frequent PVCs", "multifocal ventricular ectopics"],
  M70: ["V.T.", "v tach", "ventricular tachycarda"],
  M76: ["broad complex tachy", "regular broad complex tachycardia"],
  M82: ["1° AV block", "1st deg heart block", "first degree AV blk", "1st degree HB", "PR prolongation"],
  M83: ["2nd degree AV block type 1", "Mobitz one", "type I second degree block"],
  M84: ["2° AV block Mobitz II", "type 2 second-degree AV block"],
  M87: ["3:1 AV block", "3:1 block", "4:1 AV block"],
  M88: ["C.H.B.", "3rd degree block", "third degree atrioventricular block", "complete HB"],
  M101: ["left ant hemiblock", "left anterior fasicular block", "LAFB"],
  M104: ["lt BBB", "l bbb", "complete left bundle branch block", "new LBBB"],
  M106: ["rt bundle branch block", "complete right bundle branch block"],
  M108: ["Wolff-Parkinson-White syndrome", "wolf parkinson white"],
  M142: ["LVH by voltage criteria", "left ventricle hypertrophy", "left ventricular hypertophy"],
  M147: ["biphasic T waves", "T waves inverted"],
  M160: ["anterior infarct", "old anterior myocardial infarction", "anterior myocardial infraction"],
  M161: ["inferior infarction", "Q waves in the inferior leads", "previous inferior MI"],
  M180: ["a-paced", "a paced"], M181: ["V-paced rhythm", "there is a paced rhythm"],
  M208: ["hyperkalemia", "hyperkalaemic changes", "tall tented T waves"], M211: ["hypokalemia", "low K"],
  X01: ["ant STEMI", "acute anterior myocardial infarction", "ST elevation in the anterior leads"],
  X04: ["inf STEMI", "STE II, III, aVF", "ST elevation inferiorly", "ST segment elevation in leads II, III and aVF", "acute inferior infarct"],
  X08: ["antero-lateral STEMI", "anterolat STEMI"],
  X12: ["Wellen's syndrome", "Wellens\u2019 syndrome"],
  X14: ["ST elevation in aVR with diffuse ST depression", "diffuse ST depression with STE in aVR"],
};
test("matcher: abbreviations, spellings and phrasings doctors use give the right finding", () => {
  const bad = [];
  for (const [id, list] of Object.entries(TYPED)) for (const t of list) { const m = M.match(IDX, t); if (m.id !== id) bad.push(`"${t}" -> ${m.status} ${m.id || ""}, wanted ${id}`); }
  assert.deepEqual(bad, []);
});

test("matcher: a finding typed as absent never counts", () => {
  const bad = [], nots = [s => "no " + s, s => "not " + s, s => "without " + s, s => "w/o " + s, s => "no evidence of " + s, s => "absent " + s, s => s + " absent", s => "rule out " + s, s => "r/o " + s, s => s + " excluded"];
  for (const f of D.findings) for (const a of [f.statement, ...f.aliases]) for (const n of nots) { const m = M.match(IDX, n(a)); if (m.status === "ACCEPT" && n(a) !== "no abnormality") bad.push(`"${n(a)}" -> ${m.statement}`); }
  assert.deepEqual(bad.filter(b => !/^"no abnormalit/.test(b)), []);
  assert.match(M.match(IDX, "no ST elevation").hint, /absent/);
});

test("matcher: similar-looking phrases don't earn a different diagnosis", () => {
  const never = {
    "trifascicular block": /./, "fascicular block": /./, "incomplete LBBB": /./, "partial left bundle branch block": /./, "fib": /./, "5:1 block": /./, "heart block": /./, "bundle branch block": /./, "MI": /./,
    "3:1 AV block": /^2:1/, "4:1 AV block": /^2:1/, "a paced": /^Ventricular/, "atrial paced ventricular sensed": /./, "NSTEMI": /./, "non-ST elevation MI": /./, "non-STEMI": /./,
    "diffuse ST elevation with ST depression in aVR": /./, "ST depression in aVR with diffuse ST elevation": /./, "old anterolateral MI": /Acute/, "post MI": /./, "brugada type 2": /./, "hyperthermia": /./,
    // Leads on their own are not turned into a bare "ST elevation", which would earn half credit in the wrong territory.
    "ST elevation V1-V4": /./, "inferior T wave inversion": /./, "lateral ST depression": /./,
  };
  for (const [t, re] of Object.entries(never)) { const m = M.match(IDX, t); if (m.status === "ACCEPT") assert.doesNotMatch(m.statement, re, `"${t}" matched "${m.statement}"`); }
  // Swapping a paired word anywhere, in any term, never gives back the finding it was swapped from.
  const swap = [["left", "right"], ["anterior", "inferior"], ["anterior", "posterior"], ["inferior", "lateral"], ["elevation", "depression"], ["atrial", "ventricular"], ["tachycardia", "bradycardia"], ["flutter", "fibrillation"], ["short", "long"], ["short", "prolonged"], ["acute", "old"], ["complete", "incomplete"], ["type 1", "type 2"], ["mobitz 1", "mobitz 2"], ["2:1", "3:1"]];
  const bad = [];
  for (const f of D.findings) for (const a of [f.statement, ...f.aliases, ...(f.typed || [])]) for (const [x, y] of [...swap, ...swap.map(([p, q]) => [q, p])]) {
    const re = new RegExp(`\\b${x}\\b`, "i"); if (!re.test(a)) continue;
    const t = a.replace(re, y), m = M.match(IDX, t);
    if (m.status === "ACCEPT" && m.id === f.id && !(f.id === "M51" && /:1/.test(t))) bad.push(`"${a}" -> "${t}" still ${m.statement}`);
  }
  assert.deepEqual(bad, []);
});

test("matcher: terms that are right but too vague say what's missing", () => {
  for (const t of ["heart block", "2nd degree AV block", "BBB", "tachycardia", "ectopics", "myocardial infarction", "NSTEMI", "hemiblock"]) {
    const m = M.match(IDX, t); assert.equal(m.status, "AMBIGUOUS", t); assert.ok(m.hint, `"${t}" has no hint`);
  }
  assert.match(M.match(IDX, "ST elevation V1-V4").hint, /territory/);
  assert.match(M.match(IDX, "inferior ST depression").hint, /on its own/);
});

test("matcher: several findings in one line are each read, or none are", () => {
  const ids = t => M.matchList(IDX, t)?.ids?.slice().sort() || null;
  assert.deepEqual(ids("sinus rhythm, LBBB"), ["M104", "M20"]);
  assert.deepEqual(ids("AF with LBBB"), ["M104", "M50"]);
  assert.deepEqual(ids("RBBB, LAFB and first degree AV block"), ["M101", "M106", "M82"]);
  assert.deepEqual(ids("RBBB + LAFB"), ["M101", "M106"]); assert.deepEqual(ids("RBBB LPFB"), ["M102", "M106"]); assert.equal(ids("bifascicular block"), null);
  assert.deepEqual(ids("normal ECG, sinus rhythm"), ["M1", "M20"]);
  for (const t of ["LBBB", "flutter with 2:1 block", "LVH with strain", "AF with RVR", "ST elevation in II, III and aVF", "no AF, LBBB", "LBBB, no AF", "sinus rhythm without LBBB", "diffuse ST elevation with ST depression in aVR", "anterior and lateral ST depression", "anterolateral T wave inversion"]) assert.equal(ids(t), null, t);
  assert.match(M.matchList(IDX, "LBBB, blah").hint, /"blah" wasn't recognised/);
});

test("matcher: one word or phrase for two infarcts is read as both, with the same age", () => {
  const ids = t => M.matchList(IDX, t)?.ids?.slice().sort().join() || null;
  for (const t of ["anterolateral MI", "old anterolateral MI", "antero-lateral infarct", "anteriolateral MI", "anterior and lateral MI", "old anterior, lateral MI", "anterolateral Q waves"]) assert.equal(ids(t), "M160,M163", t);
  assert.equal(ids("inferoposterior MI"), "M161,M162"); assert.equal(ids("biatrial enlargement"), "M140,M141");
  assert.equal(ids("anterior and inferior STEMI"), "X01,X04"); assert.equal(ids("acute anterior and inferior MI"), "X01,X04");
  assert.equal(ids("acute anterior and old inferior MI"), "M161,X01"); assert.equal(ids("inferoposterolateral STEMI"), "X04,X05,X06");
  assert.equal(ids("RBBB, old anterior and lateral MI"), "M106,M160,M163");
  assert.equal(M.match(IDX, "anterolateral STEMI").id, "X08"); // has its own finding, so it stays one
  for (const t of ["anterolateral", "interolateral MI", "anterior and lateral", "no anterolateral MI", "anterolateral ST depression", "anterolateral ischaemia", "old anterior and inferior STEMI"]) assert.equal(ids(t), null, t);
});

const X = require("../combos.js");
// What each finding says, worked out by hand and separately from the table: a finding may only follow from others that already say all of it.
const SAYS = { M106: "rbbb", M101: "lafb fascicle", M102: "lpfb fascicle", X16: "rbbb fascicle", M104: "lbbb", M173: "lbbb mi", X07: "mi",
  X01: "mi ant", X02: "mi antsept", X03: "mi extant", X04: "mi inf", X05: "mi lat", X06: "mi post", X08: "mi ant lat", X09: "mi inf lat", X10: "mi inf post",
  M142: "lvh", M143: "rvh", M144: "lvh rvh", M153: "strain", M503: "lvh strain", M145: "stdev", M501: "stdev ste", M502: "stdev std", M147: "twave", M146: "stdev twave", M180: "apace", M181: "vpace", M184: "apace vpace" };
const says = id => (SAYS[id] || "only-" + id).split(" ");

test("combinations: every pair and triple of findings gives exactly what it adds up to, and nothing else", () => {
  const all = FINDINGS.map(f => f.id), mine = Object.keys(SAYS), sets = [];
  for (const c of X.COMBOS) for (const id of [c.whole, ...c.parts.flat()]) assert.ok(all.includes(id) && SAYS[id], id);
  all.forEach((a, i) => { sets.push([a]); for (let j = i + 1; j < all.length; j++) sets.push([a, all[j]]); });
  mine.forEach((a, i) => mine.slice(i + 1).forEach((b, j) => mine.slice(i + j + 2).forEach(c => sets.push([a, b, c]))));
  for (const s of sets) {
    const got = X.derive(s), said = new Set(s.flatMap(says));
    for (const id of got.keys()) { assert.ok(says(id).every(w => said.has(w)), `${s} must not give ${id}`); assert.ok(got.get(id).via.length && got.get(id).via.every(v => s.includes(v))); }
    for (const c of X.COMBOS) {
      if (says(c.whole).every(w => said.has(w))) assert.ok(s.includes(c.whole) || got.has(c.whole), `${s} should give ${c.whole}`);
      if (c.splits && s.includes(c.whole)) for (const p of c.parts) assert.ok(p.some(x => s.includes(x) || got.has(x)), `${s} should give ${p}`);
    }
  }
});

test("combinations: marks are the same whichever way round, never doubled, never for one part alone", () => {
  const item = (accept, partial = []) => ({ accept: [].concat(accept), partial });
  const run = (key, entered, ok = []) => { const g = X.grade(key, ok, entered); return g.items.map(i => i.st).join() + g.extras.filter(x => !x.ok).map(x => " " + x.id).join(""); };
  for (const c of X.COMBOS) {
    const forms = c.parts.reduce((s, p) => s.flatMap(a => p.map(b => [...a, b])), [[]]);
    for (const parts of forms) {
      assert.equal(run([item(c.whole)], parts), "ok", `${parts} earns ${c.whole}`);                       // nothing left over as an over-call
      assert.equal(run([item(c.whole)], [...parts, c.whole]), "ok");
      for (const p of parts) assert.equal(run([item(c.whole)], [p]), "miss " + p, `${p} alone doesn't earn ${c.whole}`);
      assert.equal(run(parts.map(p => item(p)), [...parts, c.whole]), parts.map(() => "ok").join());      // naming the whole as well isn't an over-call
      if (c.splits && parts.every((p, i) => p === c.parts[i][0])) {
        assert.equal(run(parts.map(p => item(p)), [c.whole]), parts.map(() => "ok").join(), `${c.whole} earns ${parts}`);
        parts.forEach((p, i) => { const other = parts[1 - i];
          assert.equal(run([item(p)], [c.whole]), "ok " + other);                                         // the half that isn't on the ECG still counts against you
          assert.equal(run([item(p)], [c.whole]), run([item(p)], parts)); });
      }
    }
  }
  assert.equal(run([item("M106"), item(["M101", "M102"])], ["X16"]), "miss,miss");                        // bifascicular block doesn't say which fascicle
  assert.equal(run([item(["M106", "X16"]), item(["M102", "X16"])], ["M106", "M101"]), "ok,miss M101");    // the wrong fascicle isn't rescued by adding up to X16
  assert.equal(run([item("X16")], ["M105", "M101"]), "miss M105 M101");                                   // incomplete RBBB doesn't count
  assert.equal(run([item("X08")], ["X01", "M163"]), "miss X01 M163");                                     // an acute and an old infarct don't join
  assert.equal(run([item("X04", ["X09"])], ["X09"]), "part");                                            // the answer's own half credit stands
  assert.equal(run([item("X05"), item("X04")], ["X08"]), "ok,miss X01");
  assert.equal(run([item("X09", ["X05"])], ["X05"]), "part");
  assert.equal(run([item("X10")], ["X09", "X06"]), "ok X05");
  assert.equal(run([item("M144")], ["M503", "M143"]), "ok M153");
  const g = X.grade([item("X16")], [], ["M106", "M102"]).items[0]; assert.deepEqual([g.how, g.via], ["join", ["M106", "M102"]]);
});

test("matcher: suggestions appear after two letters and are capped at six", () => {
  assert.ok(M.suggest(IDX, "st").length > 0);
  assert.ok(M.suggest(IDX, "st").length <= 6);
  assert.equal(M.suggest(IDX, "s").length, 0);
});


const BK = require("../backup.js");
test("backup: history and packs round-trip; without packs only the list of packs is kept", () => {
  const pack = read(makePack()).pack;
  const state = { cards: { "test-pack/ta1": { box: 1, due: 2, hist: [{ verdict: "pass" }] } }, sessions: [{ wk: 1, results: [] }], mix: "free" };
  const withP = BK.read(BK.make(state, { [pack.id]: pack }, true, fflate, P, "test"), fflate, P, FINDINGS);
  assert.ok(withP.ok, (withP.errors || []).join("; "));
  assert.deepEqual(withP.state, state);
  assert.equal(withP.included.length, 1);
  assert.equal(withP.included[0].cases.length, 10);
  const noP = BK.read(BK.make(state, { [pack.id]: pack }, false, fflate, P), fflate, P, FINDINGS);
  assert.equal(noP.included.length, 0);
  assert.deepEqual(noP.packs.map(x => [x.id, x.version]), [["test-pack", 1]]);
});

test("backup: replaced pictures and personal notes round-trip", () => {
  const pic = { key: "test-pack/ta1|ecg", mime: "image/jpeg", bytes: new Uint8Array([255, 216, 255, 1, 2, 3]) };
  const state = { cards: {}, sessions: [], pnotes: { "test-pack/ta1": "Watch the axis." }, overrides: {} };
  const r = BK.read(BK.make(state, {}, false, fflate, P, "test", [pic]), fflate, P, FINDINGS);
  assert.ok(r.ok);
  assert.equal(r.state.pnotes["test-pack/ta1"], "Watch the axis.");
  assert.equal(r.media.length, 1); assert.equal(r.media[0].key, pic.key); assert.deepEqual([...r.media[0].bytes], [...pic.bytes]);
});

test("backup: other files are refused with a reason", () => {
  assert.match(BK.read(Buffer.from("junk"), fflate, P, FINDINGS).errors[0], /couldn't be opened/);
  assert.match(BK.read(makePack(), fflate, P, FINDINGS).errors[0], /no backup.json/);
  const bad = fflate.zipSync({ "backup.json": new TextEncoder().encode(JSON.stringify({ kind: "ecgainz-backup", version: 1, state: {} })) });
  assert.match(BK.read(bad, fflate, P, FINDINGS).errors[0], /missing or damaged/);
});
