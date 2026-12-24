// Made-up "scans" for the pack-making tests: a PNG and a one-page PDF, each a grid with a wavy line.
// Nothing here comes from a real ECG.
const zlib = require("zlib");

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = b => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const t = Buffer.from(type), len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}
// A pink grid with a dark trace, w x h pixels.
function png(w = 600, h = 400) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const trace = Math.abs(y - (h / 2 + 40 * Math.sin(x / 15))) < 2, grid = x % 20 === 0 || y % 20 === 0;
      const [r, g, b] = trace ? [30, 30, 30] : grid ? [240, 150, 160] : [255, 240, 240];
      raw.set([r, g, b], y * (w * 3 + 1) + 1 + x * 3);
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
// A one-page PDF (A4 landscape) with a grid and a zigzag line.
function pdf() {
  let s = "0.95 0.6 0.65 RG 0.5 w\n";
  for (let x = 40; x <= 800; x += 20) s += `${x} 40 m ${x} 555 l S\n`;
  for (let y = 40; y <= 555; y += 20) s += `40 ${y} m 800 ${y} l S\n`;
  s += "0 0 0 RG 1.5 w\n40 300 m"; for (let x = 60; x <= 800; x += 20) s += ` ${x} ${x % 40 ? 340 : 280} l`; s += " S\n";
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Contents 4 0 R /Resources << >> >>", `<< /Length ${s.length} >>\nstream\n${s}endstream`];
  let out = "%PDF-1.4\n"; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
// A seeded random number generator, so a failing scan can be made again.
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// A made-up ECG scan as RGBA pixels, closer to a real one than png(): heavy and light grid lines, a trace with beats,
// tilt, blur, noise, uneven light, JPEG blocks, page margins with lines of "text". The grid's true size is known: o.sq.
//   sq: pixels per large square; small: "solid" | "dots" | "none"; dark: [small, large] line darkness 0-1; lw: [small, large]
//   line widths in pixels; ink: grid colour; paper; tilt in degrees; blur in pixels; noise; light; jpeg: step size; margin.
function ecgScan(o) {
  const { w, h, sq } = o, r = rng(o.seed || 1), v = new Float32Array(w * h * 3), a = (o.tilt || 0) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), s5 = sq / (o.per || 5);
  const ox = o.ox ?? r() * sq, oy = o.oy ?? r() * sq, ink = o.ink || [240, 150, 160], paper = o.paper || [255, 248, 246], [d1, d5] = o.dark || [.5, 1], [l1, l5] = o.lw || [1, 1.6], mg = o.margin || 0;
  const near = (u, p) => { const m = ((u % p) + p) % p; return Math.min(m, p - m); }, cov = (d, l) => Math.max(0, Math.min(1, l / 2 + .5 - d)) * Math.min(1, l);
  for (let y = 0, k = 0; y < h; y++) for (let x = 0; x < w; x++, k += 3) {
    let g = 0;
    if (o.grid !== false && x >= mg && y >= mg && x < w - mg && y < h - mg) {
      const u = x * ca + y * sa + ox, t = y * ca - x * sa + oy;
      if (o.small === "dots") g = d1 * cov(near(u, s5), l1 * 1.4) * cov(near(t, s5), l1 * 1.4);
      else if (o.small !== "none") g = d1 * Math.max(cov(near(u, s5), l1), cov(near(t, s5), l1));
      g = Math.max(g, d5 * (o.every25 ? .6 : 1) * Math.max(cov(near(u, sq), l5), cov(near(t, sq), l5)));
      if (o.every25) g = Math.max(g, cov(near(u, sq * 5), l5 * 1.4), cov(near(t, sq * 5), l5 * 1.4));
    }
    for (let c = 0; c < 3; c++) v[k + c] = paper[c] + (ink[c] - paper[c]) * g;
  }
  const dot = (x, y, c) => { if (x >= 0 && y >= 0 && x < w && y < h) { const k = (Math.round(y) * w + Math.round(x)) * 3; if (k < v.length) v[k] = v[k + 1] = v[k + 2] = c; } };
  if (o.trace !== false) {
    const rows = o.rows || 4, beat = sq * (3 + r() * 2), tw = Math.max(1, sq * (o.tw || .05));
    for (let q = 0; q < rows; q++) {
      const amp = sq * (.8 + r() * 2.2) * (r() < .3 ? -1 : 1), ph = r() * beat, y0 = mg + (h - 2 * mg) * (q + .5) / rows; let py = null;
      for (let x = mg; x < w - mg; x += .5) {
        const t = ((x + ph) % beat) / beat, G = (c, s, m) => m * Math.exp(-((t - c) ** 2) / (2 * s * s));
        const y = y0 - x * sa - amp * (G(.2, .025, .15) + G(.345, .008, -.15) + G(.36, .009, 1) + G(.378, .008, -.25) + G(.6, .05, .3)) + (r() - .5) * .6;
        const lo = Math.min(py ?? y, y) - tw / 2, hi = Math.max(py ?? y, y) + tw / 2; for (let z = lo; z <= hi; z += .7) for (let e = 0; e < tw; e++) dot(x + e, z, 35);
        py = y;
      }
    }
  }
  if (o.text) for (let ty = 6; ty < h - 8; ty += o.text) { if (ty > mg - 10 && ty < h - mg) continue; for (let x = 10; x < w - 10; x++) if (r() < .45) for (let z = 0; z < o.text * .5; z++) if (r() < .5) dot(x, ty + z, 40); }
  if (o.blur) { // a few passes of a small box blur
    const t = new Float32Array(v.length), pass = (S, D, st, n, m, sm) => { const f = o.blur / 2; for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { const k = j * sm + i * st + c, p = i ? k - st : k, q = i < n - 1 ? k + st : k; D[k] = (S[k] + f * (S[p] + S[q])) / (1 + 2 * f); } };
    for (let z = 0; z < 2; z++) { pass(v, t, 3, w, h, w * 3); pass(t, v, w * 3, h, w, 3); }
  }
  const out = new Uint8ClampedArray(w * h * 4), lx = r() - .5, ly = r() - .5;
  for (let y = 0, k = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, k += 3, i += 4) {
    const L = 1 - (o.light || 0) * (.5 + lx * (x / w - .5) * 2 + ly * (y / h - .5) * 2), nz = (o.noise || 0) * (r() + r() + r() - 1.5) * 1.6;
    for (let c = 0; c < 3; c++) out[i + c] = v[k + c] * L + nz; out[i + 3] = 255;
    if (o.grey) out[i] = out[i + 1] = out[i + 2] = .3 * out[i] + .59 * out[i + 1] + .11 * out[i + 2];
  }
  if (o.jpeg) jpegish(out, w, h, o.jpeg);
  return { data: out, width: w, height: h };
}
// What saving as JPEG does to a picture: each 8 x 8 block loses its fine detail, more so for higher frequencies.
function jpegish(px, w, h, q) {
  const C = [...Array(8)].map((_, u) => [...Array(8)].map((_, x) => (u ? .5 : Math.SQRT1_2 / 2) * Math.cos((2 * x + 1) * u * Math.PI / 16))), b = new Float32Array(64), t = new Float32Array(64);
  for (let y = 0; y + 8 <= h; y += 8) for (let x = 0; x + 8 <= w; x += 8) for (let c = 0; c < 3; c++) {
    const at = (i, j) => ((y + j) * w + x + i) * 4 + c;
    for (let j = 0; j < 8; j++) for (let u = 0; u < 8; u++) { let s = 0; for (let i = 0; i < 8; i++) s += px[at(i, j)] * C[u][i]; t[j * 8 + u] = s; }
    for (let u = 0; u < 8; u++) for (let n = 0; n < 8; n++) { let s = 0; for (let j = 0; j < 8; j++) s += t[j * 8 + u] * C[n][j]; const st = q * (1 + (u + n) * .7); b[n * 8 + u] = Math.round(s / st) * st; }
    for (let n = 0; n < 8; n++) for (let i = 0; i < 8; i++) { let s = 0; for (let u = 0; u < 8; u++) s += b[n * 8 + u] * C[u][i]; t[n * 8 + i] = s; }
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { let s = 0; for (let n = 0; n < 8; n++) s += t[n * 8 + i] * C[n][j]; px[at(i, j)] = s; }
  }
}
// Any RGBA picture as a PNG file, for importing in the browser tests.
function toPng({ data, width: w, height: h }) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = data[i]; raw[o + 1] = data[i + 1]; raw[o + 2] = data[i + 2]; }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

// Random scans of the kinds people have, for measuring how often the grid is read right.
const INKS = [[240, 150, 160], [232, 120, 120], [245, 190, 195], [150, 200, 160], [150, 175, 215], [170, 170, 170], [120, 120, 120], [250, 205, 190]];
const KINDS = {
  clean: r => ({}),
  faint: r => ({ dark: [.12 + r() * .15, .35 + r() * .2], noise: 4 + r() * 6 }),
  grey: r => ({ grey: true, ink: INKS[5 + (r() * 2 | 0)], paper: [250, 250, 250], noise: 5, blur: .5 + r() * .6 }),
  tilted: r => ({ tilt: (1 + r() * 3) * (r() < .5 ? -1 : 1), noise: 4 }),
  lowres: r => ({ sq: 14 + r() * 8, blur: .3 + r() * .4, lw: [.6, 1], noise: 3 }),
  jpeg: r => ({ jpeg: 5 + r() * 9, blur: .4, noise: 3 }),
  photo: r => ({ light: .25 + r() * .25, tilt: (r() - .5) * 4, blur: .5 + r() * .5, noise: 8, jpeg: 5 }),
  dots: r => ({ small: "dots", dark: [.8, 1], noise: 3 }),
  similar: r => ({ dark: [.8, 1], lw: [1.2, 1.7], noise: 3 }),         // large lines barely heavier than small ones
  page: r => ({ margin: 60 + r() * 60, text: 14 + r() * 14 | 0, noise: 3 }),
  largeonly: r => ({ small: "none", noise: 4 }),                         // small lines lost in printing
  seconds: r => ({ every25: true, noise: 3 }),                           // a still heavier line every second (25 mm)
  // Nothing should ever be called "sure" for these.
  smallonly: r => ({ dark: [1, 1], lw: [1.2, 1.2], noise: 3, trap: true }), // every line the same: small and large can't be told apart
  gridless: r => ({ grid: false, jpeg: r() < .5 ? 8 : 0, noise: 3, text: r() < .5 ? 20 : 0, margin: 60, trap: true }),
  secondsonly: r => ({ every25: true, small: "none", noise: 3, unsure: true }), // 5 mm and 25 mm lines but no 1 mm ones: looks like 1 and 5
  fours: r => ({ per: 4, noise: 3, trap: true }),                        // graph paper, not ECG paper
};
function randomScan(kind, seed) {
  const r = rng(seed * 7919 + kind.length * 104729 + kind.charCodeAt(0)), sq = 22 + r() * 34, across = 28 + r() * 27;
  const o = { seed, sq, ink: INKS[r() * INKS.length | 0], dark: [.35 + r() * .35, .85 + r() * .15], lw: [.7 + r() * .6, 1.4 + r() * 1.2], ...KINDS[kind](r) };
  o.w = Math.round(o.sq * across); o.h = Math.round(o.sq * (12 + r() * 20)); return o;
}
module.exports = { png, pdf, ecgScan, toPng, randomScan, KINDS };
