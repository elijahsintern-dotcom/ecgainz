// Finds the size of one large square (5 mm) in a picture of an ECG, for the calipers.
// The costly mistake is a wrong factor: taking a small square, or two large ones, for a large square makes
// every measurement wrong. So detect() looks for the pattern ECG paper has, five small squares to a large one, and
// says "sure" only when it sees it in both directions. Evenly spaced lines with no such pattern are "check" (a
// likely size, to be looked at with care) or "none" (nothing worth suggesting: the user marks a square instead).
// How often it is right, on made-up scans, is measured in tests/grid.test.js.
// Runs in the browser (window.ECGGrid) and in Node (require). Pixels are RGBA, as canvas getImageData gives them.
(function (root) {
  const STRIP = 10;       // rows averaged into one profile; short, so a tilted scan doesn't blur its own lines
  const MAX_STRIPS = 60;
  const AROUND = 12;      // darkness is judged against this many pixels to each side

  // How dark each pixel is: the darkest colour channel, so pink, green and grey lines all show.
  function inkOf(img) {
    const { data, width: w, height: h } = img, v = new Uint8Array(w * h);
    for (let i = 0, j = 0; j < v.length; i += 4, j++) v[j] = 255 - Math.min(data[i], data[i + 1], data[i + 2]);
    return { v, w, h };
  }

  // One profile per strip: darkness along the strip above its surroundings. The trace and any text are capped at the
  // darkness of a grid line, so they can't outweigh the grid. along = "x" finds vertical lines, "y" horizontal ones.
  function profiles(ink, along) {
    const { v, w, h } = ink, n = along === "x" ? w : h, m = along === "x" ? h : w;
    const di = along === "x" ? 1 : w, dj = along === "x" ? w : 1;
    const total = Math.floor(m / STRIP), step = Math.max(1, total / MAX_STRIPS), out = [], R = AROUND;
    const line = new Float32Array(n), high = new Float32Array(n), run = new Float64Array(n + 1), hist = new Uint32Array(256);
    const strips = []; for (let s = 0; s < total; s += step) strips.push(Math.floor(s) * STRIP);
    const each = fn => { for (const s of strips) for (let k = 0; k < STRIP; k += 1) {
      const o = (s + k) * dj; run[0] = 0;
      for (let i = 0; i < n; i++) { line[i] = v[o + i * di]; run[i + 1] = run[i] + line[i]; }
      for (let i = 0; i < n; i++) { const a = Math.max(0, i - R), b = Math.min(n, i + R + 1); high[i] = line[i] - (run[b] - run[a]) / (b - a); }
      fn(k); } };
    each(() => { for (let i = 0; i < n; i += 2) if (high[i] > 0) hist[Math.min(255, high[i] | 0)]++; });
    let cnt = 0; for (const c of hist) cnt += c;
    let cap = 0, acc = 0; while (cap < 255 && acc + hist[cap] < cnt * .8) acc += hist[cap++];
    cap = Math.max(3, cap);
    let p = null;
    each(k => { if (!k) out.push(p = new Float32Array(n)); for (let i = 0; i < n; i++) p[i] += Math.max(-cap, Math.min(cap, high[i])) / STRIP; });
    return { out, n };
  }

  // In-place FFT; re and im have a power-of-two length.
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let len = 2; len <= n; len <<= 1) {
      const h = len >> 1, c = new Float32Array(h), s = new Float32Array(h); for (let k = 0; k < h; k++) { c[k] = Math.cos(2 * Math.PI * k / len); s[k] = -Math.sin(2 * Math.PI * k / len); }
      for (let i = 0; i < n; i += len) for (let k = 0; k < h; k++) { const a = i + k, b = a + h, x = re[b] * c[k] - im[b] * s[k], y = re[b] * s[k] + im[b] * c[k]; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; }
    }
  }
  // How strongly each spacing repeats along the strips (a power spectrum; index / N = repeats per pixel).
  // Each frequency takes the median strip: grid lines cross nearly every strip, the trace and text only some.
  // Phase is ignored, so tilt and page curl between strips do no harm.
  function spectrum(pr) {
    let N = 1024; while (N < pr.n * 4) N <<= 1;
    const half = N >> 1, m = pr.out.length, all = new Float32Array(half * m), S = new Float32Array(half), col = new Float32Array(m);
    pr.out.forEach((p, z) => {
      const re = new Float32Array(N), im = new Float32Array(N);
      for (let i = 0; i < pr.n; i++) re[i] = p[i] * (.5 - .5 * Math.cos(2 * Math.PI * (i + .5) / pr.n));
      fft(re, im); for (let i = 0; i < half; i++) all[i * m + z] = re[i] * re[i] + im[i] * im[i];
    });
    for (let i = 1; i < half; i++) {
      for (let z = 0; z < m; z++) col[z] = all[i * m + z]; col.sort();
      const a = Math.PI * i / N * (2 * AROUND + 1), g = 1 - Math.sin(a) / a; S[i] = col[m >> 1] / Math.max(.05, g * g); // undo what taking away the surroundings did to wide spacings
    }
    return { S, N, n: pr.n };
  }
  const FMAX = .37; // finer than this, lines a pixel or two wide leave little to see
  // The strongest point within r of position x, to a fraction of a step.
  function top(S, x, r) {
    let b = Math.max(1, Math.round(x - r)); const e = Math.min(S.length - 2, Math.round(x + r)); for (let i = b; i <= e; i++) if (S[i] > S[b]) b = i;
    const l = S[b - 1], c = S[b], u = S[b + 1], d = l - 2 * c + u; return { x: b + (d < 0 ? Math.max(-.5, Math.min(.5, .5 * (l - u) / d)) : 0), v: c };
  }

  // One direction's spectrum, ready to be asked about a spacing.
  function direction(sp) {
    const { S, N, n } = sp, bin = N / n, end = FMAX * N, lo = Math.floor(7 * bin); // bin: the width of a sharp peak
    const step = Math.max(8, Math.round(bin * 4)), base = []; let most = 0;
    for (let i = lo; i < end; i++) most = Math.max(most, S[i]);
    for (let i = 0; i < S.length; i += step) base.push(S.slice(Math.max(0, i - 5 * step), i + 5 * step).sort());
    // The background around each frequency; at least a sliver of the tallest peak, whose foot is no peak of its own.
    const floor = x => { const q = base[Math.min(base.length - 1, Math.round(x / step))]; return Math.max(q[q.length * .4 | 0], most * 1.5e-4) + 1e-9; };
    const peaks = []; for (let i = Math.max(3, lo); i < end; i++) if (S[i] >= S[i - 1] && S[i] > S[i + 1] && S[i] > 7 * floor(i)) { const t = top(S, i, 1); peaks.push({ x: t.x, v: t.v, r: t.v / floor(i) }); }
    let last = 0; for (const p of peaks) if (p.r > 20) last = p.x; // blur can leave no fine detail to look for
    const reach = f => Math.min(f * .12, Math.max(1.5, bin * .9));
    // The peaks at 1, 2, 3... times a frequency f (in repeats per pixel); each one fixes f more exactly than the last.
    const comb = f0 => { const f = f0 * N, H = [0]; let g = f; for (let k = 1; k * g < end && k <= 60; k++) { const t = top(S, k * g, reach(f)), r = t.v / floor(k * g); H.push({ v: t.v, r, x: t.x }); if (r > 8) g += (t.x / k - g) * .7; } return { H, g, f: g / N }; };
    // For a spacing: how many of its peaks are there (hit of due), and how much of the pattern it accounts for
    // (own of all). Peaks wider than the spacing are left out: they come from the trace, not the paper.
    const fit = f0 => { const { H, g, f } = comb(f0); let hit = 0, due = 0, own = 0, all = 0;
      for (let k = 1; k < H.length && H[k].x <= last + 1; k++) { due++; if (H[k].r > 7) hit++; }
      for (const p of peaks) if (p.r > 12 && p.x > g * .8) { const e = p.v, k = Math.round(p.x / g); all += e; if (Math.abs(p.x - k * g) <= reach(g)) own += e; }
      return { f, hit, due, own, all }; };
    // Which peaks stand above their neighbours? Five small squares to a large one lifts the 5th and 10th.
    // (The 2nd is left out: its neighbour, the 1st, is often lost to uneven light.)
    const lifts = f0 => { const { H } = comb(f0), lift = {}, v = k => Math.max(H[k].v - floor(H[k].x), floor(H[k].x) * .5);
      for (let m = 3; m <= 10 && m + 1 < H.length; m++) lift[m] = v(m) / Math.sqrt(v(m - 1) * v(m + 1));
      return { five: lift[5] || 0, other: Math.max(0, ...Object.keys(lift).filter(m => m !== "5" && m !== "10").map(m => lift[m])), seen: [1, 2, 3, 4].filter(k => H[k] && H[k].r > 7).length }; };
    return { peaks, N, comb, fit, lifts, min: 7 / n };
  }

  // "five": the lines are heavier, with five small squares between them. "even": nothing to tell small from large.
  // "odd": some other pattern, such as four to one.
  const kindOf = l => l.five > 1.7 && l.five > l.other * 1.3 && l.seen >= 2 ? "five" : l.other > 3 && l.other > l.five * 1.3 ? "odd" : "even";
  // The two directions of one grid. They back each other up: one may be short, or crossed by the trace.
  function kindOfBoth(X, Y, f) {
    const x = X.lifts(f.x), y = Y.lifts(f.y), kx = kindOf(x), ky = kindOf(y);
    if (kx === "five" && ky === "five") return { kind: "five", both: true };
    const both = { five: Math.sqrt(x.five * y.five), other: Math.sqrt(x.other * y.other), seen: (x.seen + y.seen) / 2 };
    return { kind: kindOf(both), both: both.five > 2.5 && Math.min(x.five, y.five) > 1.2 };
  }

  // The spacing of the large squares, from both directions together: { w, h, kind, both } (both: each direction shows
  // the pattern). Returns null where there's no grid of squares.
  function read(X, Y) {
    const cand = []; let best = null;
    for (const D of [X, Y]) for (const p of [...D.peaks].sort((a, b) => b.r - a.r).slice(0, 25)) for (let d = 1; d <= 6; d++) cand.push(p.x / d / D.N);
    cand.sort((a, b) => a - b);
    let prev = 0;
    for (const c of cand) {
      if (c < Math.max(X.min, Y.min) || c < prev * 1.002) continue; prev = c;
      const x = X.fit(c), y = Y.fit(c); if (x.hit < 2 || y.hit < 2) continue;
      // Twice the right spacing has gaps between its peaks. Of the spacings with few gaps that account for nearly
      // all the peaks, the widest is the large square: a small square's peaks are only every fifth one.
      if ((x.hit + y.hit) / (x.due + y.due) < .75 || Math.min(x.hit / x.due, y.hit / y.due) < .35 || Math.min(x.own / x.all, y.own / y.all) < .5 || (x.own / x.all + y.own / y.all) / 2 < .8) continue;
      // Paper squares are square. A small difference is a picture slightly stretched by the scanner.
      if (Math.abs(x.f / y.f - 1) > .04) continue;
      best = { x: x.f, y: y.f }; break;
    }
    if (!best) return null;
    let k = kindOfBoth(X, Y, best);
    // Some paper has a still heavier line every five large squares; then the pattern shows twice, and the finer one is meant.
    if (k.kind === "five") { const f = { x: best.x * 5, y: best.y * 5 }, k2 = kindOfBoth(X, Y, f); if (k2.kind === "five") { best = f; k = k2; } }
    return { w: 1 / best.x, h: 1 / best.y, ...k };
  }

  // Picks one large square to show: where the lines are clear and the trace isn't in the way.
  function pickSquare(ink, w, h) {
    const { v, w: W, h: H } = ink, N = 9; let best = null;
    const edge = (cx, cy, P, Q, along) => { // where the heaviest evenly spaced lines fall near (cx, cy)
      const len = Math.round(3 * P), half = Math.round(Q * .75), a0 = Math.round((along ? cx : cy) - len / 2), b0 = Math.round((along ? cy : cx) - half), pr = new Float32Array(len);
      for (let i = 0; i < len; i++) for (let j = 0; j < 2 * half; j++) { const x = along ? a0 + i : b0 + j, y = along ? b0 + j : a0 + i; if (x >= 0 && y >= 0 && x < W && y < H) pr[i] += Math.min(cap, v[y * W + x]); }
      let bo = 0, bs = -1, sum = 0; for (const p of pr) sum += p;
      for (let o = 0; o < P; o++) { let s = 0, c = 0; for (let t = o; t < len - 1; t += P) { const i = Math.round(t); s += pr[i] + .5 * ((pr[i - 1] || 0) + (pr[i + 1] || 0)); c++; } s /= c; if (s > bs) { bs = s; bo = o; } }
      return { pos: a0 + bo + P * Math.floor(((along ? cx : cy) - a0 - bo) / P), s: bs / (2 * (sum / len) + 1) };
    };
    const hist = new Uint32Array(256); for (let i = 0; i < v.length; i += 7) hist[v[i]]++;
    let cap = 0, acc = 0; const tot = Math.ceil(v.length / 7); while (cap < 255 && acc + hist[cap] < tot * .93) acc += hist[cap++];
    for (let gy = 1; gy < N; gy++) for (let gx = 1; gx < N; gx++) {
      const cx = W * gx / N, cy = H * gy / N, ex = edge(cx, cy, w, h, true), ey = edge(cx, cy, h, w, false);
      const x = ex.pos, y = ey.pos; if (x < w || y < h || x + 2 * w > W || y + 2 * h > H) continue;
      let dark = 0, c = 0; for (let j = Math.round(y - h * .3); j < y + h * 1.3; j++) for (let i = Math.round(x - w * .3); i < x + w * 1.3; i++) { c++; if (v[j * W + i] > cap + 25) dark++; }
      const s = Math.min(ex.s, ey.s) - 6 * dark / c - .15 * Math.hypot(gx / N - .5, gy / N - .5);
      if (!best || s > best.s) best = { s, x, y };
    }
    return best && { x: best.x + .5, y: best.y + .5, w, h }; // the middle of the line, not the pixel's edge
  }

  const none = why => ({ status: "none", why });
  // Returns { status: "sure" | "check", w, h, box } in pixels, or { status: "none", why }.
  function detect(img) {
    const { width: W, height: H } = img; if (W < 60 || H < 60) return none("small");
    const ink = inkOf(img), X = direction(spectrum(profiles(ink, "x"))), Y = direction(spectrum(profiles(ink, "y")));
    if (X.peaks.length < 3 || Y.peaks.length < 3) return none("nogrid");
    const g = read(X, Y); if (!g || g.kind === "odd") return none("unclear");
    const { w, h } = g, across = Math.max(W / w, H / h), five = g.kind === "five";
    let status = "none";
    if (five && across >= 12) status = g.both ? "sure" : "check";
    // Even lines: large squares are likely only if they're a good size and an ordinary strip's worth fit across.
    else if (!five && w >= 12 && across >= 12 && across <= 62) status = "check";
    if (status === "none") return none("unclear");
    const box = pickSquare(ink, w, h);
    return box ? { status, w, h, box, small: five } : none("unclear");
  }

  // The user marked a square by hand, to within a pixel or two. If the lines around agree on a size within 8% of it,
  // return that size: it is averaged over many squares, so it is more exact. Otherwise null, and the mark stands.
  function refine(img, box) {
    const ink = inkOf(img), out = {};
    for (const [k, along, size] of [["w", "x", box.w], ["h", "y", box.h]]) {
      const D = direction(spectrum(profiles(ink, along))); let best = null;
      for (let r = .92; r <= 1.08; r += .0025) { const t = D.fit(1 / (size * r)); if (Math.abs(1 / t.f / size - 1) > .1) continue; if (!best || t.hit * t.own > best.hit * best.own) best = t; }
      if (!best || best.hit < 3 || best.hit / best.due < .6 || best.own / best.all < .5) return null;
      out[k] = 1 / best.f;
    }
    return Math.abs(out.w / out.h - 1) < .04 ? out : null;
  }

  const api = { detect, refine, _: { inkOf, profiles, spectrum, direction, read } };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.ECGGrid = api;
})(this);
