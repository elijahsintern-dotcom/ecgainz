// ECGainz results: one list of every case attempt, the numbers Review shows, and the CSV export.
// Works only on data passed in (no page, no storage), so the tests can check it against hand-worked cases.
// Runs in the browser (window.ECGResults) and in Node (require).
(function (root) {
  const WINDOW = 10;       // "now" is at most this many tries, compared with the same number before them
  const MIN_COMPARE = 10;  // fewer tries than this: no comparison (it would be under 5 against 5)
  const MIN_SCORE = 5;     // fewer tries than this: no score, and never named as a weak area
  const WEAK_BELOW = 0.8;  // the same 80% that makes a case clean

  const packOf = uid => { const i = uid.indexOf("/"); return i < 0 ? null : uid.slice(0, i); };

  // Every attempt, oldest first. The workouts give the order; each case's own history (cards[uid].hist) gives the detail.
  // Returns [{ uid, packId, day, at, exact, wk, n, verdict, pct, secs, entered, answers, h }]. exact: `at` is that case's own
  // time, not just its workout's last save. h is the history entry, or null if none matches.
  function attempts(state) {
    const left = new Map(Object.entries(state.cards || {}).map(([uid, cd]) => [uid, [...(cd.hist || [])]])), out = [];
    const same = (h, x) => h.verdict === x.verdict && h.pct === x.pct && h.secs === x.secs && JSON.stringify(h.entered || []) === JSON.stringify(x.entered || []);
    const row = (uid, x, h, ss, k) => ({ uid, packId: packOf(uid), day: h ? h.day : ss.day, at: (h && h.at) || (ss && ss.at) || null, exact: !!(h && h.at),
      wk: ss ? ss.wk : null, n: ss ? k + 1 : null, verdict: x.verdict, pct: x.pct, secs: x.secs, entered: x.entered || null, answers: x.answers || {}, h });
    for (const ss of state.sessions || []) (ss.results || []).forEach((x, k) => {
      const q = left.get(x.uid) || [], i = q.findIndex(h => same(h, x));
      out.push(row(x.uid, x, i < 0 ? null : q.splice(i, 1)[0], ss, k));
    });
    // History with no workout still counts; it goes at the start of its day.
    const orphans = []; for (const [uid, q] of left) for (const h of q) orphans.push(row(uid, h, h, null, 0));
    return [...orphans, ...out].map((a, i) => ({ a, i })).sort((x, y) => x.a.day - y.a.day || x.i - y.i).map(x => x.a);
  }

  // What the export needs to know about one attempt, saved with it, so later edits or a removed pack can't change it.
  // c: the case as answered. sc: its score. entered: finding ids typed. topic: the case's main topic. stmt(id): a finding's name.
  function detail(c, sc, entered, topic, stmt) {
    const f = i => ({ s: stmt(i.id), tier: i.tier }), scored = sc.items.filter(i => i.tier !== "M");
    return { title: c.title, pack: c.pack.title, topic, edited: !!c.edited,
      missed: scored.filter(i => i.st === "miss").map(f), part: scored.filter(i => i.st === "part").map(i => ({ ...f(i), by: stmt(i.by) })),
      over: sc.overs.map(x => stmt(x.id)), entered: entered.map(stmt),
      next: sc.dec.map(d => ({ q: d.q, choice: d.options[d.chosen] ?? null, answer: d.options[d.answer], res: d.right ? "Correct" : d.unsafeChoice ? "Unsafe" : "Wrong" })) };
  }

  /* ---------- numbers for Review ---------- */
  // tries: [[points got, points possible], ...], oldest first. A clean/not clean count uses [1 or 0, 1].
  // Returns { n, now, nowN, nowGot, before, beforeN, beforeGot, trend }. trend: "up", "down", "same" (no clear change) or null (too few tries).
  // A change is clear when it is at least 10 points and well outside the scatter of the tries themselves
  // (over 2.3 standard errors, about 95% confidence for groups this small).
  function compare(tries) {
    const n = tries.length, k = n < MIN_COMPARE ? n : Math.min(WINDOW, Math.floor(n / 2));
    const stat = xs => {
      const g = xs.reduce((s, x) => s + x[0], 0), m = xs.reduce((s, x) => s + x[1], 0), p = m ? g / m : null;
      return { g, p, v: xs.length > 1 && m ? xs.length / (xs.length - 1) * xs.reduce((s, x) => s + (x[0] - p * x[1]) ** 2, 0) / (m * m) : 0 };
    };
    const now = stat(tries.slice(n - k)), r = { n, now: now.p, nowN: k, nowGot: now.g, before: null, beforeN: 0, beforeGot: 0, trend: null };
    if (n < MIN_COMPARE) return r;
    const old = stat(tries.slice(n - 2 * k, n - k)), d = now.p - old.p, clear = Math.abs(d) >= 0.1 - 1e-9 && Math.abs(d) > 2.3 * Math.sqrt(now.v + old.v);
    return Object.assign(r, { before: old.p, beforeN: k, beforeGot: old.g, trend: !clear ? "same" : d > 0 ? "up" : "down" });
  }
  const clean = a => [a.verdict === "pass" ? 1 : 0, 1];

  // An attempt's main topic: as saved with it, else the case's now, else the only topic it scored on.
  function mainTopic(a, topicOf) { const T = Object.keys((a.h && a.h.topics) || {}); return (a.h && a.h.rec && a.h.rec.topic) || topicOf(a.uid) || (T.length === 1 ? T[0] : null); }
  // Points per topic for one attempt: { topic: [got, possible] }. The saved points don't include over-calls, so they come off
  // the case's main topic here: 5 for a critical finding, 4 for an important one, all of them if the over-call failed the case.
  function topicPoints(a, main, tierOf) {
    const h = a.h, T = {}; if (!h || !h.topics) return T;
    for (const [t, [g, m]] of Object.entries(h.topics)) if (m > 0) T[t] = [g, m];
    if (T[main] && (h.over || []).length) {
      const failed = (h.fails || []).some(s => s.startsWith("Over-called: "));
      const pen = failed ? Infinity : h.over.reduce((s, id) => s + (tierOf(id) === "C" ? 5 : tierOf(id) === "I" ? 4 : 0), 0);
      T[main] = [Math.max(0, T[main][0] - pen), T[main][1]];
    }
    return T;
  }
  const latest = list => new Map(list.map(a => [a.uid, a])); // later attempts replace earlier ones
  const failedNow = list => [...latest(list).values()].filter(a => a.verdict === "fail").length;

  // Per topic, weakest first; topics with too few tries for a score come last.
  // topicOf(uid): the case's main topic, or null if it's no longer here. tierOf(finding id): C, I or M.
  // Returns [{ topic, cases (different ones tried), failed (cases mainly about this topic whose latest try was a critical miss), ...compare() }].
  function byTopic(list, topicOf, tierOf) {
    const T = new Map();
    for (const a of list) {
      const main = mainTopic(a, topicOf);
      for (const [t, p] of Object.entries(topicPoints(a, main, tierOf))) { if (!T.has(t)) T.set(t, []); T.get(t).push([a, p, t === main]); }
    }
    return [...T].map(([topic, xs]) => ({ topic, cases: new Set(xs.map(x => x[0].uid)).size, failed: failedNow(xs.filter(x => x[2]).map(x => x[0])), ...compare(xs.map(x => x[1])) }))
      .sort((a, b) => (a.n < MIN_SCORE) - (b.n < MIN_SCORE) || a.now - b.now || b.n - a.n || a.topic.localeCompare(b.topic));
  }
  // The topics worth working on: enough tries to judge, and under 80%. rows from byTopic().
  const weakest = (rows, k = 2) => rows.filter(r => r.n >= MIN_SCORE && r.now < WEAK_BELOW).slice(0, k);

  // Per pack: { packId, title (as saved with the attempts, or null), cases, cleanNow, failed, ...compare() on clean cases }.
  function byPack(list) {
    const P = new Map(); for (const a of list) { if (a.packId == null) continue; if (!P.has(a.packId)) P.set(a.packId, []); P.get(a.packId).push(a); }
    return new Map([...P].map(([packId, xs]) => [packId, { packId, title: xs.reduce((t, a) => (a.h && a.h.rec && a.h.rec.pack) || t, null), cases: latest(xs).size,
      cleanNow: [...latest(xs).values()].filter(a => a.verdict === "pass").length, failed: failedNow(xs), ...compare(xs.map(clean)) }]));
  }
  // Clean cases over all tries, and over first tries only: a case you've met before is easier, so first tries are the fairer test.
  function overall(list) {
    const seen = new Set(), first = list.filter(a => !seen.has(a.uid) && seen.add(a.uid));
    return { all: compare(list.map(clean)), first: compare(first.map(clean)) };
  }

  /* ---------- the results file ---------- */
  const COLS = ["Date", "Time", "Workout", "Case in workout", "Pack", "Pack version", "Case ID", "Case title", "Main topic", "Result", "Score (%)", "Missed findings", "Partly right findings",
    "Over-called findings", "Findings entered", "Next-step question", "Next-step choice", "Next-step result", "Correct next step", "Time taken (seconds)", "Record"];
  const RESULT = { pass: "Clean", part: "Partial", fail: "Critical miss" }, TIER = { C: "critical", I: "important" };
  const two = n => String(n).padStart(2, "0");
  const ymd = t => { const d = new Date(t); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
  const UNKNOWN = "Not recorded";

  // One row (list of cells) per attempt, in COLS order. Numbers stay numbers; everything else is text.
  // look.rebuild(a): detail() worked out again for an attempt saved without it, or null if that can't be done faithfully.
  // look.label(uid): { title, pack, topic } from the packs here now, or null. look.stmt(id): a finding's name.
  function rows(list, look) {
    const join = (xs, f = x => x) => xs.length ? xs.map(f).join("; ") : "None", many = (xs, f) => xs.length > 1 ? xs.map((x, i) => `${i + 1}) ${f(x)}`).join("; ") : xs.length ? f(xs[0]) : "";
    return list.map(a => {
      const h = a.h || {}, saved = h.rec, d = saved || look.rebuild(a), lab = d || look.label(a.uid) || {}, t = a.exact ? new Date(a.at) : null;
      const head = [a.at ? ymd(a.at) : "", t ? `${two(t.getHours())}:${two(t.getMinutes())}` : "", a.wk ?? "", a.n ?? "", lab.pack || "", h.packVersion ?? "", a.uid, lab.title || "", lab.topic || "", RESULT[a.verdict] || "", a.pct ?? ""];
      const f = x => `${x.s} (${TIER[x.tier]})`, secs = a.secs ?? "";
      if (d) return [...head, join(d.missed, f), join(d.part, x => `${f(x)}, entered: ${x.by}`), join(d.over), join(d.entered),
        many(d.next, x => x.q), many(d.next, x => x.choice ?? UNKNOWN), many(d.next, x => x.res), many(d.next, x => x.answer), secs, saved ? (d.edited ? "Full (your edited case)" : "Full") : "Full (worked out from the pack)"];
      // An older attempt whose case has changed or gone: only what was saved at the time.
      const crit = (h.fails || []).filter(s => s.startsWith("Missed: ")).map(s => s.slice(8) + " (critical)"), asked = Object.keys(a.answers).length;
      return [...head, crit.length ? crit.join("; ") + "; others not recorded" : UNKNOWN, UNKNOWN, h.over ? join(h.over, look.stmt) : UNKNOWN, a.entered ? join(a.entered, look.stmt) : UNKNOWN,
        ...Array(4).fill(asked ? UNKNOWN : ""), secs, "Partial (older attempt; the case has since changed or gone)"];
    });
  }

  // One CSV cell. Text can come from a pack someone else made, so text a spreadsheet would run as a formula, or turn into a date
  // or a rounded number, gets a leading apostrophe. The app's own dates and times (raw) are left for the spreadsheet to read.
  function cell(v, raw) {
    if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
    let s = String(v ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").trim();
    if (!raw && (/^[\s\ufeff\u200b-\u200f"']*[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(s) || /^\d[\d\s.,:\/\-]*(e[+-]?\d+)?%?$/i.test(s))) s = "'" + s;
    return /[",;]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }
  // UTF-8 with a byte-order mark (so Excel reads ½ and accents correctly) and Windows line ends.
  const csv = rs => "\ufeff" + [COLS, ...rs].map(r => r.map((v, i) => cell(v, i < 2)).join(",")).join("\r\n") + "\r\n";

  const api = { packOf, WINDOW, MIN_COMPARE, MIN_SCORE, COLS, attempts, detail, compare, mainTopic, topicPoints, byTopic, weakest, byPack, overall, rows, cell, csv, ymd };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.ECGResults = api;
})(this);
