// Builds the PTB-XL pack file from the v0.5 case data (the old data.js), outside the repo.
//   node tools/build-ptbxl-pack.js <path to old data.js> <output .ecgpack> [version]
// The pack file never goes into git or onto GitHub Pages (docs/adr/0001). Keep it in your local packs folder.
const fs = require("fs"), path = require("path"), vm = require("vm");
const fflate = require("../fflate.min.js"), P = require("../pack.js"), CORE = require("../findings.js");

const [src, out, ver] = process.argv.slice(2);
if (!src || !out) { console.error("Usage: node tools/build-ptbxl-pack.js <old data.js> <output .ecgpack> [version]"); process.exit(2); }
const ctx = { window: {} }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(src, "utf8"), ctx);
const D = ctx.window.ECGAINZ;

// The old data.js carried the findings list too; it must match the app's core list exactly.
const coreIds = new Set(CORE.map(f => f.id));
const missing = D.findings.filter(f => !coreIds.has(f.id)).map(f => f.id);
if (missing.length) { console.error("These findings in data.js aren't in the core list:", missing.join(", ")); process.exit(1); }

const status = s => /^Approved by (.+?), (.+)$/.test(s)
  ? { state: "approved", draftedBy: "Claude", approvedBy: RegExp.$1, approvedAt: RegExp.$2 }
  : { state: "draft", draftedBy: "Claude", approvedBy: null, approvedAt: null, note: "Pending cardiologist review" };

const pack = {
  id: "ptbxl-ecgainz",
  version: Number(ver) || 1,
  title: "PTB-XL starter pack",
  description: "30 real 12-lead ECGs from PTB-XL (20 abnormal, 4 normal, 6 borderline) with teaching stems, tiered answer keys and next-step questions.",
  author: "ECGainz",
  licence: "CC BY 4.0 (ECG data). Stems and keys: ECGainz.",
  attribution: "ECGs: PTB-XL v1.0.3 (Wagner et al., Sci Data 2020;7:154), CC BY 4.0, from PhysioNet. Machine measurements: PTB-XL+ (Strodthoff et al., Sci Data 2023;10:279), CC BY 4.0. Clinical stems are teaching scenarios written for ECGainz.",
  made: new Date().toISOString().slice(0, 10),
  findings: [],
  cases: D.cases.map(c => ({
    id: String(c.ptb),
    title: c.title, stem: c.stem, kind: c.kind, topic: c.topic || null,
    age: c.age, sex: c.sex,
    media: { type: "signal", fs: c.fs, seg: c.seg, strip: c.strip },
    key: c.key, extras_ok: c.extras_ok, decisions: c.decisions, notes: c.notes,
    meas: c.meas || null, measSource: "GE 12SL, PTB-XL+",
    source: { label: `PTB-XL record ${c.ptb}`, report: c.report, report_en: c.report_en, stmts: c.stmts },
    status: status(c.status),
  })),
};

const bytes = P.write(pack, fflate);
const check = P.read(bytes, fflate, CORE);
if (!check.ok) { console.error("The pack failed its own checks:\n- " + check.errors.join("\n- ")); process.exit(1); }
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, bytes);
console.log(`Wrote ${out}: ${pack.cases.length} cases, version ${pack.version}, ${(bytes.length / 1024).toFixed(0)} KB.`);
