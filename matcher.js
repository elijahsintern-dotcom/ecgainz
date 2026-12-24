/* ECGainz finding matcher v2.1
 * Entry: the learner types a finding. After 2 letters, suggest() offers up to 6 standard
 * terms whose words start with what was typed (v2 change, at the learner's request).
 * Enter without picking a suggestion runs match(), which returns ACCEPT (with the
 * canonical finding), AMBIGUOUS or REJECT. AMBIGUOUS and REJECT may carry a hint for the learner.
 *
 * Pipeline (each stage runs only if the previous one found nothing):
 *  1. normalise  lower-case, strip accents and punctuation, UK->US spelling, 2:1 -> 2to1,
 *                roman numerals and ordinal words -> digits, de-pluralise, drop filler words,
 *                write abbreviations out in full (rbbb -> right bundle branch block)
 *  2. exact      normalised input equals a normalised alias or statement
 *  3. compact    same, ignoring spaces ("l bbb" = "lbbb")
 *  4. tokenset   same words in any order ("block left bundle branch")
 *  5. fuzzy      same number of words; each word within a typo allowance:
 *                  abbreviations (single-word aliases of <= 5 letters, or words without vowels),
 *                  words of <= 3 letters and anything with a digit: exact only
 *                  other words of 4-8 letters: 1 edit; 9+ letters: 2 edits; total edits <= 3
 *                "Protected" words (left/right, anterior/inferior, atrial/ventricular,
 *                I/II, hyper/hypo, acute/old ...) allow 1 edit only if the result is not
 *                closer than 2 edits to another word in the same group.
 *                A word that is itself a known term is never treated as a typo of another
 *                (trifascicular is not bifascicular), nor is one that is closer to a different term, nor hyper/hypo when it could be either.
 *     If two different findings tie for the best fuzzy score -> AMBIGUOUS.
 *  Stages 4 and 5 don't rearrange a term that pairs opposites: "diffuse ST depression with ST elevation in aVR"
 *  is not "diffuse ST elevation with ST depression in aVR".
 *  A finding typed as absent ("no ST elevation") never matches: "no" is not a filler word.
 */
(function (root) {
  const STOP = new Set(["the", "a", "an", "of", "with", "in", "on", "is", "are", "ecg", "present", "noted", "seen",
    "possible", "probable", "likely", "suggestive", "consistent", "features", "evidence", "there"]);
  const ORD = { i: "1", ii: "2", iii: "3", first: "1st", second: "2nd", third: "3rd", one: "1", two: "2", three: "3" };
  const GROUPS = [
    ["left", "right"],
    ["anterior", "posterior", "inferior", "lateral", "septal", "anteroseptal", "anterolateral", "inferolateral", "inferoposterior", "extensive", "high"],
    ["atrial", "ventricular", "junctional", "sinu", "supraventricular", "sinoatrial", "nodal"],
    ["short", "long", "prolonged"],
    ["elevation", "depression", "elevated", "raised"],
    ["tachycardia", "bradycardia", "tachy", "brady"],
    ["flutter", "fibrillation", "fib"],
    ["acute", "old", "previou", "prior"],
    ["complete", "incomplete", "partial"],
    ["capture", "inhibit", "pace", "paced", "pacing", "sensed"],
    ["inverted", "prominent", "peaked"],
    ["unifocal", "multifocal", "polymorphic", "monomorphic", "polymorphou"],
    ["sustained", "nonsustained", "unsustained"],
    ["premature", "escape"],
    ["undersensing", "oversensing"],
    ["1", "2", "3", "1st", "2nd", "3rd"]
  ];
  // A term that uses both words of a pair is only matched in its own word order.
  const ORDERED = [["elevation", "depression"], ["atrial", "ventricular"], ["sensed", "paced"]];
  // Real terms that aren't on the findings list, so they can't pass as a typo of one that is.
  const OTHER_TERMS = ["trifascicular", "unifascicular", "discordant", "hyperthermia", "hyperthyroidism", "irregular", "interventricular", "infection"];
  // Abbreviations and short forms, written out so every combination works ("fast AF", "RBBB with LAFB").
  const LONG = Object.fromEntries(Object.entries({
    af: "atrial fibrillation", afib: "atrial fibrillation", vf: "ventricular fibrillation", vfib: "ventricular fibrillation",
    vt: "ventricular tachycardia", vtach: "ventricular tachycardia", svt: "supraventricular tachycardia", rvr: "rapid ventricular response",
    lvh: "left ventricular hypertrophy", rvh: "right ventricular hypertrophy", lv: "left ventricular", rv: "right ventricular", ventricle: "ventricular", vent: "ventricular",
    lbbb: "left bundle branch block", rbbb: "right bundle branch block", irbbb: "incomplete right bundle branch block", bbb: "bundle branch block",
    lafb: "left anterior fascicular block", lpfb: "left posterior fascicular block", avb: "av block", hb: "heart block", blk: "block", atrioventricular: "av",
    stemi: "st elevation mi", ste: "st elevation", std: "st depression", twi: "t wave inversion", qtc: "qt",
    tach: "tachycardia", tachy: "tachycardia", brady: "bradycardia", infarct: "mi", infarction: "mi", rhythym: "rhythm", rythm: "rhythm", rythym: "rhythm", rhytm: "rhythm",
    rt: "right", lt: "left", lft: "left", ant: "anterior", inf: "inferior", lat: "lateral", anterolat: "anterolateral", inferolat: "inferolateral",
    anteriorly: "anterior", inferiorly: "inferior", laterally: "lateral", posteriorly: "posterior",
  }).map(([k, v]) => [k, v.split(" ")]));
  // Long words written out or dropped by normalise(), so their typos have to be caught there.
  const SPELL = ["infarct", "infarction", "atrioventricular", "tachy", "brady", "segment"];
  const GROUP_OF = new Map();
  GROUPS.forEach((g, i) => g.forEach(w => GROUP_OF.set(w, i)));

  function depl(t) { return (t.length >= 4 && t.endsWith("s") && !t.endsWith("ss")) ? t.slice(0, -1) : t; }

  // The words as typed, tidied but with abbreviations left alone.
  function words(s) {
    let x = String(s || "").toLowerCase().replace(/([123])\s*(?:st|nd|rd)?\s*(?:[°º]|deg(?:ree)?\b)/g, (m, n) => ["1st", "2nd", "3rd"][n - 1] + " degree ")
      .replace(/\b(first|second|third) deg\b/g, "$1 degree").normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    x = x.replace(/['\u2018\u2019]/g, "").replace(/\b(?:[a-z]\.){2,}(?:[a-z]\b)?/g, m => m.replace(/\./g, "") + " "); // wellen's, a.f.
    x = x.replace(/\((e?s)\)/g, "");                       // complex(es), lead(s)
    x = x.replace(/\bw\/o\b/g, "without").replace(/\bw\//g, "with ");
    x = x.replace(/(\d)\s*(?::|to|-)\s*(\d)/g, "$1to$2");   // 2:1, 2 to 1, 2-1
    x = x.replace(/\ba-paced\b|\ba paced\b(?! rhythm)/g, "atrial paced").replace(/\ba[- ](fib|flutter|tachy?|pacing|sensed)\b/g, "atrial $1")
         .replace(/\bv[- ](fib|tachy?|paced|pacing|sensed)\b/g, "ventricular $1").replace(/\b(atrial|ventricular) fib\b/g, "$1 fibrillation");
    x = x.replace(/[^a-z0-9]+/g, " ");
    x = x.replace(/aem/g, "em").replace(/isation/g, "ization").replace(/artefact/g, "artifact")
         .replace(/oesoph/g, "esoph").replace(/arrythmia/g, "arrhythmia").replace(/\bekg\b/g, "ecg");
    x = x.replace(/\b(antero|infero|postero) (lateral|septal|posterior)\b/g, "$1$2").replace(/\bbi atrial\b/g, "biatrial").replace(/\b([lr]) bbb\b/g, "$1bbb")
         .replace(/\bin leads? /g, "").replace(/\b((?:infero|antero)?(?:anterior|inferior|lateral|septal)) leads?\b/g, "$1");
    return x.split(" ").filter(Boolean).map(t => ORD[t] || t).map(depl).filter(t => !STOP.has(t));
  }
  function normalise(s) {
    const out = [];
    for (const t of words(s)) {
      const fix = Object.hasOwn(LONG, t) ? t : t.length > 3 && SPELL.find(w => dl(t, w) < 2);
      if ((fix || t) === "segment" && out[out.length - 1] === "st") continue;                     // ST segment elevation
      const w = fix && Object.hasOwn(LONG, fix) ? LONG[fix] : [t];
      if (w[0] === "mi" && out.length && dl(out[out.length - 1], "myocardial") < 3) out.pop();   // myocardial infarction
      out.push(...w);
    }
    return out;
  }

  // Damerau-Levenshtein (optimal string alignment)
  function dl(a, b) {
    const m = a.length, n = b.length;
    if (Math.abs(m - n) > 3) return 9;
    const d = Array.from({ length: m + 1 }, (_, i) => { const r = new Array(n + 1).fill(0); r[0] = i; return r; });
    for (let j = 0; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[m][n];
  }

  // Short words that are abbreviations (LAFB, PVC, WPW...) must match exactly; ordinary short words allow 1 edit.
  let ABBR = new Set(), VOCAB = new Set(), NEAR = new Map();
  function allowance(a) {
    const len = a.length;
    if (len <= 3 || ABBR.has(a) || !/[aeiou]/.test(a) || /\d/.test(a)) return 0;
    return len <= 8 ? 1 : 2;
  }

  // Is typo t closer to some other term than it is to a? Then it can't be read as a. (Forms of one word don't count.)
  function closeToAnother(t, a, c) {
    if (!NEAR.has(t)) NEAR.set(t, [...VOCAB].map(b => [b, dl(t, b)]).filter(x => x[1] < 3));
    return NEAR.get(t).some(([b, d]) => b !== a && (d < c || (d === c && /^hyp/.test(a))) && b.slice(0, 4) !== a.slice(0, 4));
  }

  // Cost of matching input token t to alias token a, or Infinity if not allowed
  function tokCost(t, a) {
    if (t === a) return 0;
    for (const p of ["hyper", "hypo"]) if (a.startsWith(p) !== t.startsWith(p)) return Infinity;
    const g = GROUP_OF.get(a);
    if (g !== undefined) {
      if (a.length < 5) return Infinity;
      const c = dl(t, a);
      if (c > 1) return Infinity;
      for (const b of GROUPS[g]) if (b !== a && dl(t, b) < 2) return Infinity;
      return c;
    }
    if (GROUP_OF.has(t) || VOCAB.has(t)) return Infinity; // the input is a term of its own, not a typo of this one
    const c = dl(t, a);
    return c <= allowance(a) && !closeToAnother(t, a, c) ? c : Infinity;
  }

  // Total typo cost of reading inp as ali, words in any order; 0 = same words.
  function fuzzyCost(inp, ali) {
    if (inp.length !== ali.length) return Infinity;
    const used = new Array(inp.length).fill(false), at = [];
    let total = 0;
    for (const a of ali) {
      let best = Infinity, bi = -1;
      for (let i = 0; i < inp.length; i++) if (!used[i]) { const c = tokCost(inp[i], a); if (c < best) { best = c; bi = i; } }
      if (bi < 0 || best === Infinity) return Infinity;
      used[bi] = true; total += best; at.push(bi);
    }
    // A term that pairs opposites means something else when its words are rearranged.
    if (ORDERED.some(g => g.every(w => ali.includes(w))) && at.some((x, k) => k && x < at[k - 1])) return Infinity;
    return total <= 3 ? total : Infinity;
  }

  // Terms that are spelled right but don't say enough, and what to add.
  const VAGUE = [
    [["heart block", "av block", "block", "complete block"], "Say which kind of block."],
    [["2nd degree av block", "2nd degree heart block", "2nd degree block", "mobitz", "mobitz block"], "Say which type: Mobitz I, Mobitz II or 2:1."],
    [["bbb", "bundle branch block", "complete bbb", "incomplete bbb", "bundle block"], "Say left or right."],
    [["fascicular block", "hemiblock", "left fascicular block", "left hemiblock"], "Say which fascicle."],
    [["tachycardia", "bradycardia", "tachyarrhythmia", "bradyarrhythmia", "arrhythmia", "irregular rhythm", "irregular", "irregularly irregular", "irregularly irregular rhythm"], "Name the rhythm."],
    [["fib", "fibrillation"], "Say atrial or ventricular."],
    [["ectopic", "ectopic beat", "extrasystole", "premature beat", "premature complex", "premature contraction", "bundle ectopic"], "Say atrial, junctional or ventricular."],
    [["mi", "old mi", "previous mi", "prior mi"], "Say which territory, and whether it is acute or old."],
    [["axis deviation", "abnormal axis", "axis"], "Say which way the axis points."],
    [["hypertrophy", "ventricular hypertrophy", "atrial enlargement", "strain", "ventricular strain", "strain pattern"], "Say left or right."],
    [["escape rhythm", "escape beat", "escape"], "Say junctional or ventricular."],
    [["pacemaker"], "Say which chamber is paced."],
    [["nstemi", "non stemi", "acs", "acute coronary syndrome", "unstable angina"], "Enter the ST or T-wave changes you see instead."],
  ];
  const NEGATED = new Set(["no", "not", "nil", "without", "absent", "absence", "never", "denie", "exclude", "excluded", "out"]);
  const TERRITORY = new Set(["anterior", "inferior", "lateral", "septal", "posterior", "anteroseptal", "anterolateral", "inferolateral", "inferoposterior", "avr", "avl", "avf"]);
  // A pointer for input that didn't match. It never says what is on the ECG.
  function hintFor(idx, input, toks) {
    if (toks.some(t => NEGATED.has(t))) return "Name what the ECG shows. Findings that are absent can't be entered.";
    const rest = toks.filter(t => !TERRITORY.has(t) && !/^(to|and|v?\d|\dto\d|v\dto\d|v\dv?\d?|lead)$/.test(t));
    if (rest.length < toks.length && rest.length) {
      const m = idx.exact.get(rest.join(" "));
      if (m && m.has("M501")) return "Name the territory of the infarct, or enter ST elevation on its own.";
      if (m && ["M502", "M147", "X15"].some(id => m.has(id))) return "Leads and territory aren't recorded for this finding. Enter it on its own.";
    }
    return null;
  }

  function build(findings) {
    const idx = { exact: new Map(), compact: new Map(), entries: [], byId: new Map(), vague: new Map() };
    const add = (map, key, id) => { if (!map.has(key)) map.set(key, new Set()); map.get(key).add(id); };
    for (const f of findings) {
      idx.byId.set(f.id, f);
      const stmt = f.statement.replace(/\(([^)]*)\)/g, (m, inner) => /^e?s$/.test(inner) ? m : " ");
      const forms = [stmt, f.statement, ...(f.aliases || []), ...(f.typed || [])];
      for (const s of forms) {
        const toks = normalise(s);
        if (!toks.length) continue;
        add(idx.exact, toks.join(" "), f.id);
        add(idx.compact, toks.join(""), f.id);
        add(idx.compact, words(s).join(""), f.id);
        idx.entries.push({ id: f.id, toks, src: s });
      }
    }
    // abbreviation words: single-word aliases of <= 5 letters (e.g. lafb, lpfb, pvc, wpw)
    ABBR = new Set(idx.entries.filter(e => e.toks.length === 1 && e.toks[0].length <= 5).map(e => e.toks[0]));
    idx.abbr = ABBR; NEAR = new Map();
    VOCAB = new Set([...idx.entries.flatMap(e => e.toks), ...OTHER_TERMS].filter(t => t.length > 3));
    for (const [terms, hint] of VAGUE) for (const t of terms) idx.vague.set(normalise(t).join(" "), hint);
    return idx;
  }

  function decide(set, stage, idx, input) {
    if (set.size === 1) { const id = [...set][0]; return { status: "ACCEPT", id, statement: idx.byId.get(id).statement, stage, input }; }
    return { status: "AMBIGUOUS", ids: [...set], stage, input };
  }

  function match(idx, input) {
    const toks = normalise(input);
    if (!toks.length) return { status: "REJECT", stage: "empty", input };
    const k = toks.join(" ");
    if (idx.exact.has(k)) return decide(idx.exact.get(k), "exact", idx, input);
    if (idx.vague.has(k)) return { status: "AMBIGUOUS", ids: [], stage: "vague", hint: idx.vague.get(k), input };
    for (const c of [toks.join(""), words(input).join("")]) if (idx.compact.has(c)) return decide(idx.compact.get(c), "compact", idx, input);
    let best = Infinity, ids = new Set();
    for (const e of idx.entries) {
      const cost = fuzzyCost(toks, e.toks);
      if (cost < best) { best = cost; ids = new Set([e.id]); }
      else if (cost === best && cost !== Infinity) ids.add(e.id);
    }
    if (best === Infinity) return { status: "REJECT", stage: "none", hint: hintFor(idx, input, toks), input };
    const r = decide(ids, best ? "fuzzy" : "tokenset", idx, input); r.cost = best; return r;
  }

  // One word that names two or three findings: "old anterolateral MI" is an old anterior and an old lateral MI.
  // Only used when the text isn't a finding by itself, and only if every reading of it is one.
  const JOINED = { anterolateral: ["anterior", "lateral"], inferolateral: ["inferior", "lateral"], inferoposterior: ["inferior", "posterior"], posterolateral: ["posterior", "lateral"],
    inferoposterolateral: ["inferior", "posterior", "lateral"], anteroinferior: ["anterior", "inferior"], biatrial: ["left atrial", "right atrial"] };
  function readOne(idx, text) {
    const m = match(idx, text);
    if (m.status === "ACCEPT") return { ids: [m.id] };
    const toks = normalise(text), names = Object.keys(JOINED);
    for (const [i, t] of toks.entries()) {
      const near = names.includes(t) ? [t] : t.length > 7 ? names.filter(n => dl(t, n) < 2) : [], name = near[0];
      if (near.length !== 1) continue; // not one of these, or a typo that could be two of them
      const ms = JOINED[name].map(w => match(idx, [...toks.slice(0, i), w, ...toks.slice(i + 1)].join(" ")));
      if (ms.every(x => x.status === "ACCEPT")) return { ids: ms.map(x => x.id) };
    }
    return { hint: m.hint };
  }
  // "Old anterior and lateral MI": the first is an old one too, and both are infarcts. A part that is only a territory
  // takes the infarct from the part it leads up to, and "old" or "acute" carries on until another is given.
  const AGE = new Set(["acute", "old", "previou", "prior"]), PLACE = new Set([...TERRITORY, ...Object.keys(JOINED), "extensive"].filter(w => !w.startsWith("av")));
  function shareWords(parts) {
    const toks = parts.map(normalise), out = [...parts], bare = p => p.some(t => PLACE.has(t)) && p.every(t => PLACE.has(t) || AGE.has(t));
    for (let i = 0; i < parts.length; i++) {
      let end = i; while (end < parts.length && bare(toks[end])) end++;
      if (end === i || end === parts.length) continue;
      const tail = toks[end].filter(t => !PLACE.has(t) && !AGE.has(t));
      if (!["mi", "omi", "st elevation mi"].includes(tail.join(" ")) || !toks[end].some(t => PLACE.has(t))) { i = end; continue; }
      let age = [];
      for (let k = i; k <= end; k++) { const own = toks[k].filter(t => AGE.has(t)); if (own.length) age = own; out[k] = [...age, ...toks[k].filter(t => PLACE.has(t)), ...tail].join(" "); }
      i = end;
    }
    return out;
  }

  // Several findings in one line: "RBBB, LAFB and first degree AV block". Returns { ids } or { hint }, or null if it is one finding or none.
  // Every part must be a finding by itself, so nothing is guessed and nothing is dropped. One finding that fills the whole
  // line wins ("flutter with 2:1 block" is flutter), except that "RBBB with LAFB" is entered as its two halves, which say more
  // than bifascicular block does. Scoring puts the halves together again (combos.js).
  function matchList(idx, input) {
    const whole = match(idx, input), one = whole.status === "ACCEPT" ? whole.id : null;
    if ((one && one !== "X16" && one !== "M20") || words(input).some(t => NEGATED.has(t))) return null;
    if (one === "X16") { const side = normalise(input).find(t => t === "anterior" || t === "posterior"); return side ? { ids: ["M106", side === "anterior" ? "M101" : "M102"] } : null; }
    const parts = String(input).split(/[,;+&\n]|\s\/\s|\b(?:and|with|plus)\b/i).map(s => s.trim()).filter(Boolean);
    if (parts.length < 2) { const r = one ? { ids: [] } : readOne(idx, input); return r.ids && r.ids.length > 1 ? r : null; }
    const rs = shareWords(parts).map(s => readOne(idx, s)), bad = rs.findIndex(r => !r.ids), ids = [...new Set(rs.flatMap(r => r.ids || []))];
    if (one) return bad < 0 && ids.includes("M1") ? { ids } : null;
    if (bad < 0) return { ids };
    return ids.length ? { hint: `Nothing added: "${parts[bad]}" wasn't recognised. ${rs[bad].hint || "Check the spelling, or enter the findings one at a time."}` } : null;
  }

  // Suggestions: word-prefix search over statements and aliases. Score -1 = exact term, 0 = statement starts with
  // the text, 1 = an alias starts with it, 2 = a later word of the statement, 3 = a later word of an alias.
  function flat(s) { return String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9:]+/g, " ").trim(); }
  function suggest(idx, input, n = 6) {
    const q = flat(input);
    if (q.replace(/ /g, "").length < 2) return [];
    if (!idx.sugg) idx.sugg = [...idx.byId.values()].map(f => ({ id: f.id, statement: f.statement, len: f.statement.length,
      st: " " + flat(f.statement), al: (f.aliases || []).map(a => " " + flat(a)) }));
    const qs = " " + q, best = [];
    for (const e of idx.sugg) {
      let sc = 9;
      if (e.st === qs || e.al.includes(qs)) sc = -1;
      else if (e.st.startsWith(qs)) sc = 0;
      else if (e.al.some(a => a.startsWith(qs))) sc = 1;
      else if (e.st.includes(qs)) sc = 2;
      else if (e.al.some(a => a.includes(qs))) sc = 3;
      if (sc < 9) best.push({ id: e.id, statement: e.statement, sc, len: e.len });
    }
    return best.sort((a, b) => a.sc - b.sc || a.len - b.len).slice(0, n);
  }

  const api = { normalise, build, match, matchList, suggest, dl, version: "2.1" };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.ECGMatcher = api;
})(typeof window !== "undefined" ? window : globalThis);
