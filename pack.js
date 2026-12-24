// ECGainz pack files (.ecgpack): read, write and check them.
// A pack file is a zip archive holding pack.json plus one file per case's ECG media:
//   pack.json            the manifest: pack details, any pack findings, and the cases
//   signals/<id>.json    a signal case's waveform: { fs, seg: { I, II, ... V6 }, strip }
//   images/<file>        an image case's scan or photo (jpg, png or webp), and any case's answerImage
//                        (optional: a picture of the source's answer, e.g. a book's answer page)
// See CONTEXT.md for the words used here, and docs/adr/0001 and 0003 for why packs work this way.
// Runs in the browser (window.ECGPack) and in Node (require), with fflate doing the zip work.
(function (root) {
  const FORMAT = "ecgpack", FORMAT_VERSION = 1;
  const LEADS = ["I", "II", "III", "AVR", "AVL", "AVF", "V1", "V2", "V3", "V4", "V5", "V6"];
  const KINDS = ["normal", "borderline", "abnormal"], TIERS = ["C", "I", "M"], WEIGHTS = ["critical", "high", "moderate"];
  const STATES = ["draft", "approved"];
  const IMAGE_TYPES = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
  const ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

  // Every problem with a manifest, as plain sentences. An empty list means the pack is fine.
  // coreFindings is the app's core findings list; a pack may add findings but never reuse a core id.
  function validate(m, coreFindings, files) {
    const errs = [], E = s => errs.push(s);
    if (!m || typeof m !== "object") return ["pack.json is missing or isn't valid JSON."];
    if (m.format !== FORMAT) E(`format must be "${FORMAT}".`);
    if (m.formatVersion !== FORMAT_VERSION) E(`formatVersion ${m.formatVersion} isn't supported (this app reads version ${FORMAT_VERSION}).`);
    if (typeof m.id !== "string" || !ID_RE.test(m.id)) E("id must be 1-64 letters, digits, dots, dashes or underscores.");
    if (!Number.isInteger(m.version) || m.version < 1) E("version must be a whole number, 1 or more.");
    for (const k of ["title", "author", "licence", "attribution"]) if (typeof m[k] !== "string" || !m[k].trim()) E(`${k} is missing.`);
    if (m.basedOn != null && (typeof m.basedOn !== "object" || !m.basedOn.id)) E("basedOn must name the pack this one was made from.");

    const core = new Map((coreFindings || []).map(f => [f.id, f]));
    const own = Array.isArray(m.findings) ? m.findings : (m.findings == null ? [] : (E("findings must be a list."), []));
    const fby = new Map(core);
    for (const f of own) {
      if (!f || typeof f.id !== "string" || !f.id) { E("a pack finding has no id."); continue; }
      if (core.has(f.id)) { E(`pack finding ${f.id} reuses a core finding id; packs may add findings but not redefine core ones.`); continue; }
      if (fby.has(f.id)) { E(`pack finding ${f.id} is listed twice.`); continue; }
      if (!TIERS.includes(f.tier)) E(`pack finding ${f.id}: tier must be C, I or M.`);
      if (typeof f.statement !== "string" || !f.statement.trim()) E(`pack finding ${f.id}: no statement.`);
      if (typeof f.topic !== "string" || !f.topic.trim()) E(`pack finding ${f.id}: no topic.`);
      fby.set(f.id, f);
    }

    if (!Array.isArray(m.cases) || !m.cases.length) { E("cases must be a list with at least one case."); return errs; }
    const ids = new Set();
    for (const c of m.cases) {
      const w = `case ${c && c.id}`;
      if (!c || typeof c.id !== "string" || !ID_RE.test(c.id)) { E("a case has a missing or invalid id."); continue; }
      if (ids.has(c.id)) E(`${w}: id used twice.`); ids.add(c.id);
      if (!KINDS.includes(c.kind)) E(`${w}: kind must be normal, borderline or abnormal.`);
      if (typeof c.title !== "string" || !c.title.trim()) E(`${w}: no title.`);
      if (typeof c.stem !== "string" || !c.stem.trim()) E(`${w}: no clinical stem.`);
      const md = c.media;
      if (!md || !["signal", "image"].includes(md.type) || typeof md.file !== "string") E(`${w}: media must be a signal or image with a file.`);
      else {
        if (md.type === "signal" && !/^signals\/[^/]+\.json$/.test(md.file)) E(`${w}: signal file must be signals/<name>.json.`);
        if (md.type === "image" && !(/^images\/[^/]+$/.test(md.file) && IMAGE_TYPES[ext(md.file)])) E(`${w}: image file must be images/<name>.jpg, .png or .webp.`);
        if (files && !files.has(md.file)) E(`${w}: ${md.file} is missing from the pack file.`);
      }
      if (c.answerImage != null) {
        if (typeof c.answerImage !== "string" || !(/^images\/[^/]+$/.test(c.answerImage) && IMAGE_TYPES[ext(c.answerImage)])) E(`${w}: answerImage must be images/<name>.jpg, .png or .webp.`);
        else if (files && !files.has(c.answerImage)) E(`${w}: ${c.answerImage} is missing from the pack file.`);
      }
      if (!Array.isArray(c.key) || !c.key.length) E(`${w}: add at least one finding.`);
      else {
        const seen = new Set();
        for (const it of c.key) {
          if (!fby.has(it.id)) E(`${w}: key finding ${it.id} isn't in the findings list.`);
          if (!TIERS.includes(it.tier)) E(`${w}: ${it.id} tier must be C, I or M.`);
          if (seen.has(it.id)) E(`${w}: ${it.id} is in the key twice.`); seen.add(it.id);
          if (!Array.isArray(it.accept) || !it.accept.includes(it.id)) E(`${w}: ${it.id} must accept itself.`);
          if (!Array.isArray(it.partial)) E(`${w}: ${it.id} partial must be a list.`);
          for (const x of [...(it.accept || []), ...(it.partial || [])]) if (!fby.has(x)) E(`${w}: ${it.id} accepts unknown finding ${x}.`);
          const both = (it.accept || []).filter(x => (it.partial || []).includes(x));
          if (both.length) E(`${w}: ${it.id} lists ${both.join(", ")} as both full and half credit.`);
        }
        if (c.kind === "abnormal" && !c.key.some(k => k.tier !== "M")) E(`${w}: an abnormal case needs at least one critical or important finding.`);
      }
      if (!Array.isArray(c.extras_ok)) E(`${w}: extras_ok must be a list.`);
      else for (const x of c.extras_ok) if (!fby.has(x)) E(`${w}: extras_ok has unknown finding ${x}.`);
      if (!Array.isArray(c.decisions)) E(`${w}: decisions must be a list.`);
      else c.decisions.forEach((d, i) => {
        const q = `${w} question ${i + 1}`;
        if (!d || typeof d.q !== "string" || !Array.isArray(d.options) || d.options.length < 2) { E(`${q}: needs a question and 2 or more options.`); return; }
        if (!Number.isInteger(d.answer) || d.answer < 0 || d.answer >= d.options.length) E(`${q}: answer out of range.`);
        if (!WEIGHTS.includes(d.weight)) E(`${q}: weight must be critical, high or moderate.`);
        if (typeof d.explain !== "string" || !d.explain.trim()) E(`${q}: no explanation.`);
        if (d.unsafe !== undefined) {
          if (!Array.isArray(d.unsafe)) E(`${q}: unsafe must be a list.`);
          else for (const u of d.unsafe) {
            if (!Number.isInteger(u) || u < 0 || u >= d.options.length) E(`${q}: unsafe option ${u} out of range.`);
            if (u === d.answer) E(`${q}: the right answer is marked unsafe.`);
          }
        }
      });
      if (!Array.isArray(c.notes)) E(`${w}: notes must be a list.`);
      const st = c.status;
      if (!st || !STATES.includes(st.state) || typeof st.draftedBy !== "string") E(`${w}: status needs state (draft or approved) and draftedBy.`);
      else if (st.state === "approved" && (!st.approvedBy || !st.approvedAt)) E(`${w}: an approved key needs approvedBy and approvedAt.`);
    }
    return errs;
  }

  function validateSignal(s, where) {
    const errs = [];
    if (!s || !(s.fs > 0)) errs.push(`${where}: no sample rate.`);
    for (const ld of LEADS) if (!s || !Array.isArray(s.seg && s.seg[ld]) || !s.seg[ld].length || !s.seg[ld].every(Number.isFinite)) errs.push(`${where}: lead ${ld} missing or not numbers.`);
    if (!s || !Array.isArray(s.strip) || !s.strip.length || !s.strip.every(Number.isFinite)) errs.push(`${where}: rhythm strip missing or not numbers.`);
    return errs;
  }

  const ext = f => (String(f).split(".").pop() || "").toLowerCase();
  const enc = s => new TextEncoder().encode(s), dec = b => new TextDecoder().decode(b);

  // Reads a pack file. Returns { ok: true, pack } with every case's media loaded
  // (signal: { fs, seg, strip }; image: { bytes, mime }; an answerImage also becomes { bytes, mime }), or { ok: false, errors }.
  function read(bytes, fflate, coreFindings) {
    let files;
    try { files = fflate.unzipSync(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)); }
    catch (e) { return { ok: false, errors: ["This isn't an ECGainz pack file (it couldn't be opened as one)."] }; }
    if (!files["pack.json"]) return { ok: false, errors: ["This isn't an ECGainz pack file (there's no pack.json inside)."] };
    let m; try { m = JSON.parse(dec(files["pack.json"])); } catch (e) { return { ok: false, errors: ["pack.json inside this file isn't valid JSON."] }; }
    const errs = validate(m, coreFindings, new Set(Object.keys(files)));
    if (errs.length) return { ok: false, errors: errs };
    const cases = [];
    for (const c of m.cases) {
      let media;
      if (c.media.type === "signal") {
        let s; try { s = JSON.parse(dec(files[c.media.file])); } catch (e) { s = null; }
        const se = validateSignal(s, `case ${c.id}`); if (se.length) { errs.push(...se); continue; }
        media = { type: "signal", fs: s.fs, seg: s.seg, strip: s.strip };
      } else media = { type: "image", bytes: files[c.media.file], mime: IMAGE_TYPES[ext(c.media.file)] };
      const x = { ...c, media };
      if (c.answerImage) x.answerImage = { bytes: files[c.answerImage], mime: IMAGE_TYPES[ext(c.answerImage)] };
      cases.push(x);
    }
    if (errs.length) return { ok: false, errors: errs };
    return { ok: true, pack: { ...m, cases } };
  }

  // Writes a pack file. pack is a manifest whose cases carry their media loaded, as read() returns.
  function write(pack, fflate) {
    const files = {}, cases = pack.cases.map(c0 => {
      let c = c0;
      if (c.answerImage) {
        const ae = Object.keys(IMAGE_TYPES).find(k => IMAGE_TYPES[k] === c.answerImage.mime) || "jpg", af = `images/${c.id}-answer.${ae}`;
        files[af] = [c.answerImage.bytes, { level: 0 }]; c = { ...c, answerImage: af };
      }
      const md = c.media;
      if (md.type === "signal") {
        const file = `signals/${c.id}.json`;
        files[file] = enc(JSON.stringify({ fs: md.fs, seg: md.seg, strip: md.strip }));
        return { ...c, media: { type: "signal", file } };
      }
      const e = Object.keys(IMAGE_TYPES).find(k => IMAGE_TYPES[k] === md.mime) || "jpg";
      const file = `images/${c.id}.${e}`;
      files[file] = [md.bytes, { level: 0 }];
      return { ...c, media: { type: "image", file } };
    });
    const manifest = { ...pack, format: FORMAT, formatVersion: FORMAT_VERSION, cases };
    files["pack.json"] = enc(JSON.stringify(manifest, null, 1));
    return fflate.zipSync(files, { level: 6 });
  }

  // What importing this pack would do, given the packs already on the device (by id).
  // Same id and a later version is an update; anything else with the same id is refused.
  function importPlan(incoming, existing) {
    const old = existing && existing[incoming.id];
    if (!old) return { action: "add" };
    if (incoming.version > old.version) {
      const oldBy = new Map(old.cases.map(c => [c.id, c])), newIds = new Set(incoming.cases.map(c => c.id));
      const crit = c => c.key.filter(k => k.tier === "C").map(k => k.id).sort().join(",");
      const keyOf = c => JSON.stringify([c.key, c.decisions, c.extras_ok]);
      const kept = incoming.cases.filter(c => oldBy.has(c.id));
      return {
        action: "update", from: old.version,
        added: incoming.cases.filter(c => !oldBy.has(c.id)).map(c => c.id),
        retired: old.cases.filter(c => !newIds.has(c.id)).map(c => c.id),
        changed: kept.filter(c => keyOf(c) !== keyOf(oldBy.get(c.id))).map(c => c.id),
        criticalChanged: kept.filter(c => crit(c) !== crit(oldBy.get(c.id))).map(c => c.id),
      };
    }
    if (incoming.version === old.version) return { action: "same" };
    return { action: "older", have: old.version };
  }

  const api = { FORMAT, FORMAT_VERSION, LEADS, validate, validateSignal, read, write, importPlan };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.ECGPack = api;
})(this);
