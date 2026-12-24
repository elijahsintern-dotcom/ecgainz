// ECGainz practice: which cases a chosen workout holds, and when a case comes back after an attempt.
// Works only on data passed in (no page, no storage), so the tests can check it.
// Runs in the browser (window.ECGPractice) and in Node (require).
(function (root) {
  const INTERVALS = [0, 1, 3, 7, 21, 60]; // days until a clean case comes back, by box

  const tried = cd => !!(cd && cd.hist && cd.hist.length);
  const failedLast = cd => tried(cd) && cd.hist[cd.hist.length - 1].verdict === "fail"; // the same "failed" as on the Packs and Review tabs
  const early = (cd, day) => tried(cd) && cd.due != null && cd.due > day;               // tried before, and not due yet

  // A case's box and due day after an attempt. cd: the case's schedule as it was before the attempt.
  // Clean before it's due: nothing moves. You may only be remembering the answer you just saw, so it can't earn a longer gap.
  // A miss counts whenever it happens, and only ever brings the case back sooner.
  function next(cd, verdict, day, wasTried) {
    if (verdict === "fail") return { box: 0, due: day };
    if (verdict === "part") return { box: 1, due: day + 1 };
    if (wasTried && cd.due != null && cd.due > day) return { box: cd.box, due: cd.due };
    const box = Math.min(INTERVALS.length - 1, cd.box + 1);
    return { box, due: day + INTERVALS[box] };
  }

  // The topics a case is scored on, matching the topic points in Review: its own topic if it has one, else its main topic
  // plus the topics of its critical and important findings.
  function topicsOf(c, mainTopic, findingTopic) {
    return c.topic ? [c.topic] : [...new Set([mainTopic, ...c.key.filter(k => k.tier !== "M").map(k => findingTopic(k.id) || "Other")])];
  }

  // What's in a list of cases: { n, fresh (never tried), due, early (tried, not due yet) }.
  function count(uids, cards, day) {
    const r = { n: uids.length, fresh: 0, due: 0, early: 0 };
    for (const u of uids) r[!tried(cards[u]) ? "fresh" : early(cards[u], day) ? "early" : "due"]++;
    return r;
  }

  // Up to n of the cases: due ones first (hardest, then longest overdue), then new ones in random order, then ones not due yet,
  // longest since last seen first. So a case whose answer you've just seen comes last. The result is shuffled.
  function pick(uids, cards, day, n, random) {
    const seenAt = u => { const h = cards[u].hist[cards[u].hist.length - 1]; return [h.day || 0, h.at || 0]; };
    const older = (a, b) => { const x = seenAt(a), y = seenAt(b); return x[0] - y[0] || x[1] - y[1]; };
    const shuffle = xs => { xs = [...xs]; for (let i = xs.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [xs[i], xs[j]] = [xs[j], xs[i]]; } return xs; };
    const all = shuffle([...new Set(uids)]), seen = all.filter(u => tried(cards[u]));
    const due = seen.filter(u => !early(cards[u], day)).sort((a, b) => cards[a].box - cards[b].box || (cards[a].due ?? day) - (cards[b].due ?? day) || older(a, b));
    return shuffle([...due, ...all.filter(u => !tried(cards[u])), ...seen.filter(u => early(cards[u], day)).sort(older)].slice(0, n));
  }

  const api = { INTERVALS, tried, failedLast, early, next, topicsOf, count, pick };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.ECGPractice = api;
})(this);
