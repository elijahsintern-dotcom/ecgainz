/* ECGainz finding matcher v2.0
 * Entry: the learner types a finding. After 2 letters, suggest() offers up to 6 standard
 * terms whose words start with what was typed (v2 change, at the learner's request).
 * Enter without picking a suggestion runs match(), which returns ACCEPT (with the
 * canonical finding), AMBIGUOUS or REJECT.
 *
 * Pipeline (each stage runs only if the previous one found nothing):
 *  1. normalise  lower-case, strip accents and punctuation, UK->US spelling, 2:1 -> 2to1,
 *                roman numerals and ordinal words -> digits, de-pluralise, drop filler words
 *  2. exact      normalised input equals a normalised alias or statement
 *  3. compact    same, ignoring spaces ("l bbb" = "lbbb")
 *  4. tokenset   same words in any order ("block left bundle branch")
 *  5. fuzzy      same number of words; each word within a typo allowance:
 *                  abbreviations (single-word aliases of <= 5 letters, or words without vowels)
 *                  and words of <= 3 letters: exact only (protects LAFB/LPFB, VT/VF, PAC/PVC)
 *                  other words of 4-8 letters: 1 edit; 9+ letters: 2 edits; total edits <= 3
 *                "Protected" words (left/right, anterior/inferior, atrial/ventricular,
 *                I/II, hyper/hypo, acute/old ...) allow 1 edit only if the result is not
 *                closer than 2 edits to another word in the same group.
 *     If two different findings tie for the best fuzzy score -> AMBIGUOUS.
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
  const GROUP_OF = new Map();
  GROUPS.forEach((g, i) => g.forEach(w => GROUP_OF.set(w, i)));

  function depl(t) { return (t.length >= 4 && t.endsWith("s") && !t.endsWith("ss")) ? t.slice(0, -1) : t; }

  function normalise(s) {
    let x = String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
    x = x.replace(/\((e?s)\)/g, "");                       // complex(es), lead(s)
    x = x.replace(/(\d)\s*(?::|to|-)\s*(\d)/g, "$1to$2");   // 2:1, 2 to 1, 2-1
    x = x.replace(/[^a-z0-9]+/g, " ");
    x = x.replace(/aem/g, "em").replace(/isation/g, "ization").replace(/artefact/g, "artifact")
         .replace(/oesoph/g, "esoph").replace(/arrythmia/g, "arrhythmia");
    const toks = x.split(" ").filter(Boolean).map(t => ORD[t] || t).map(depl).filter(t => !STOP.has(t));
    return toks;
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
  let ABBR = new Set();
  function allowance(a) {
    const len = a.length;
    if (len <= 3 || ABBR.has(a) || !/[aeiou]/.test(a)) return 0;
    return len <= 8 ? 1 : 2;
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
    if (GROUP_OF.has(t)) return Infinity;              // input is a protected word, alias word is not
    const c = dl(t, a);
    return c <= allowance(a) ? c : Infinity;
  }

  function fuzzyCost(inp, ali) {
    if (inp.length !== ali.length) return Infinity;
    const used = new Array(inp.length).fill(false);
    let total = 0;
    for (const a of ali) {
      let best = Infinity, bi = -1;
      for (let i = 0; i < inp.length; i++) if (!used[i]) { const c = tokCost(inp[i], a); if (c < best) { best = c; bi = i; } }
      if (bi < 0 || best === Infinity) return Infinity;
      used[bi] = true; total += best;
    }
    return total <= 3 ? total : Infinity;
  }

  function build(findings) {
    const idx = { exact: new Map(), compact: new Map(), tokset: new Map(), entries: [], byId: new Map() };
    const add = (map, key, id) => { if (!map.has(key)) map.set(key, new Set()); map.get(key).add(id); };
    for (const f of findings) {
      idx.byId.set(f.id, f);
      const stmt = f.statement.replace(/\(([^)]*)\)/g, (m, inner) => /^e?s$/.test(inner) ? m : " ");
      const forms = [stmt, f.statement, ...f.aliases];
      for (const s of forms) {
        const toks = normalise(s);
        if (!toks.length) continue;
        add(idx.exact, toks.join(" "), f.id);
        add(idx.compact, toks.join(""), f.id);
        add(idx.tokset, [...toks].sort().join(" "), f.id);
        idx.entries.push({ id: f.id, toks, src: s });
      }
    }
    // abbreviation words: single-word aliases of <= 5 letters (e.g. lafb, lpfb, pvc, wpw)
    ABBR = new Set(idx.entries.filter(e => e.toks.length === 1 && e.toks[0].length <= 5).map(e => e.toks[0]));
    idx.abbr = ABBR;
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
    const c = toks.join("");
    if (idx.compact.has(c)) return decide(idx.compact.get(c), "compact", idx, input);
    const ts = [...toks].sort().join(" ");
    if (idx.tokset.has(ts)) return decide(idx.tokset.get(ts), "tokenset", idx, input);
    let best = Infinity, ids = new Set();
    for (const e of idx.entries) {
      const cost = fuzzyCost(toks, e.toks);
      if (cost < best) { best = cost; ids = new Set([e.id]); }
      else if (cost === best && cost !== Infinity) ids.add(e.id);
    }
    if (best === Infinity) return { status: "REJECT", stage: "none", input };
    const r = decide(ids, "fuzzy", idx, input); r.cost = best; return r;
  }

  // Suggestions: word-prefix search over statements and aliases. Score -1 = exact term, 0 = statement starts with
  // the text, 1 = an alias starts with it, 2 = a later word of the statement, 3 = a later word of an alias.
  function flat(s) { return String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9:]+/g, " ").trim(); }
  function suggest(idx, input, n = 6) {
    const q = flat(input);
    if (q.replace(/ /g, "").length < 2) return [];
    if (!idx.sugg) idx.sugg = [...idx.byId.values()].map(f => ({ id: f.id, statement: f.statement, len: f.statement.length,
      st: " " + flat(f.statement), al: f.aliases.map(a => " " + flat(a)) }));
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

  const api = { normalise, build, match, suggest, dl, version: "2.0" };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.ECGMatcher = api;
})(typeof window !== "undefined" ? window : globalThis);
