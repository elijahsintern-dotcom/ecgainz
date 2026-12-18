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
module.exports = { png, pdf };
