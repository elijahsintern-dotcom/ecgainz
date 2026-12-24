// Findings that equal other findings put together, e.g. RBBB + LPFB = bifascicular block.
// One table, used whenever a case is scored, so it doesn't matter which way a finding was entered or a pack's answer was written.
//   parts   one entry per part; where a part has several forms, any one of them will do
//   splits  true if the whole also says each of its parts (anterolateral MI says anterior and lateral);
//           false if it leaves one open (bifascicular block doesn't say which fascicle)
// Acute and old infarcts are separate findings and are never mixed.
(function (root) {
  const ACUTE_MI = ["X07", "X01", "X02", "X03", "X04", "X05", "X06", "X08", "X09", "X10"];
  const COMBOS = [
    { whole: "X16", parts: [["M106"], ["M101", "M102"]], splits: false },                 // bifascicular block = RBBB + LAFB or LPFB
    { whole: "X08", parts: [["X01"], ["X05"]], splits: true },                            // acute anterolateral = anterior + lateral
    { whole: "X09", parts: [["X04"], ["X05"]], splits: true },                            // acute inferolateral = inferior + lateral
    { whole: "X10", parts: [["X04"], ["X06"]], splits: true },                            // acute inferoposterior = inferior + posterior
    { whole: "M173", parts: [["M104"], ACUTE_MI], splits: true },                         // MI in LBBB = LBBB + any acute MI
    { whole: "M144", parts: [["M142"], ["M143"]], splits: true },                         // biventricular hypertrophy = LVH + RVH
    { whole: "M503", parts: [["M142"], ["M153"]], splits: true },                         // LVH with ST-T changes = LVH + ST-T change due to hypertrophy
    { whole: "M146", parts: [["M145", "M501", "M502"], ["M147"]], splits: false },        // ST deviation with T-wave change = ST deviation, elevation or depression + T-wave abnormality
    { whole: "M184", parts: [["M180"], ["M181"]], splits: true },                         // AV dual-paced = atrial-paced + ventricular-paced
  ];
  const OF = new Map(COMBOS.map(c => [c.whole, c]));

  // Everything that follows from what was entered: id -> { how: "join" | "split", whole, fill, via: the entered findings it came from }.
  function derive(entered) {
    const got = new Map(), has = id => entered.includes(id) || got.has(id), via = id => entered.includes(id) ? [id] : got.get(id).via;
    for (let more = true; more;) {
      more = false;
      for (const c of COMBOS) {
        const fill = c.parts.map(p => p.find(has));
        if (!has(c.whole) && fill.every(Boolean)) { got.set(c.whole, { how: "join", whole: c.whole, fill, via: [...new Set(fill.flatMap(via))] }); more = true; }
        else if (c.splits && has(c.whole)) c.parts.forEach((p, i) => { if (!fill[i]) { got.set(p[0], { how: "split", whole: c.whole, fill: [], via: via(c.whole) }); more = true; } });
      }
    }
    return got;
  }
  // The form of each part used must be the one the answer names, where it names one: LAFB can't stand in for LPFB.
  const fits = (whole, fill, accept) => OF.get(whole).parts.every((p, i) => !p.some(x => accept.includes(x)) || accept.includes(fill[i]));

  // Matches what was entered against an answer's findings. Each finding on the answer is earned once:
  // in full by a finding it accepts, entered or following from what was entered; otherwise half by one entered that it half-accepts.
  // An answer that gives a whole only half credit keeps it at half: its parts don't lift it.
  function grade(key, extrasOk, entered) {
    const got = derive(entered);
    const allowed = (it, id) => { if (entered.includes(id)) return true; const d = got.get(id);
      return d.how === "split" ? !it.partial.includes(d.whole) && allowed(it, d.whole) : fits(id, d.fill, it.accept) && d.fill.every(f => allowed(it, f)); };
    const items = key.map(it => {
      const full = entered.find(e => it.accept.includes(e));
      if (full) return { st: "ok", by: full, via: [full], how: null };
      const id = [...got.keys()].filter(e => it.accept.includes(e) && allowed(it, e)).sort((a, b) => got.get(a).via.length - got.get(b).via.length)[0];
      if (id) return { st: "ok", by: id, via: got.get(id).via, how: got.get(id).how };
      const half = entered.find(e => it.partial.includes(e));
      return half ? { st: "part", by: half, via: [half], how: null } : { st: "miss", by: null, via: [], how: null };
    });
    const accept = [...new Set(key.flatMap(k => k.accept))], fair = new Set([...accept, ...key.flatMap(k => k.partial), ...extrasOk]);
    const used = new Set(items.flatMap(i => i.via));
    // A part of a whole that the answer accepts is right, and so is a whole whose parts are all on the answer.
    const right = e => fair.has(e) || (OF.has(e) && OF.get(e).parts.every(p => p.some(x => accept.includes(x))))
      || COMBOS.some(c => (accept.includes(c.whole) || extrasOk.includes(c.whole)) && (entered.includes(c.whole) || got.has(c.whole))
        && c.parts.some(p => p.includes(e) && (!p.some(x => accept.includes(x)) || accept.includes(e))));
    const extras = entered.filter(e => !used.has(e)).map(id => ({ id, ok: right(id), from: null }));
    // A whole that earned one part still claims the others: judge those as if they had been entered by themselves.
    for (const e of used) if (!right(e) && OF.get(e)?.splits) for (const p of OF.get(e).parts)
      if (!p.some(x => fair.has(x) || entered.includes(x) || extras.some(y => y.id === x))) extras.push({ id: p[0], ok: right(p[0]), from: e });
    return { items, extras };
  }

  const api = { COMBOS, derive, grade };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.ECGCombos = api;
})(typeof window !== "undefined" ? window : globalThis);
