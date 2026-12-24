// Writes the list of app files, with their hashes, into sw.js. Run "npm run offline" after changing any app file.
// "node tools/offline-list.js --check" only reports whether the list is right (tests/data.test.js does the same).
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const ROOT = path.join(__dirname, "..");

// Everything the app can load: files of these kinds in the main folder, vendor/ and icons/.
const KINDS = /\.(html|js|css|woff2|png|svg|webmanifest)$/, NOT_APP = /^sw\.js$|\.config\.js$/;
function appFiles(root = ROOT) {
  const out = [];
  for (const dir of ["", "vendor", "icons"]) {
    const full = path.join(root, dir); if (!fs.existsSync(full)) continue;
    for (const e of fs.readdirSync(full, { withFileTypes: true }))
      if (e.isFile() && KINDS.test(e.name) && !NOT_APP.test(e.name)) out.push(dir ? `${dir}/${e.name}` : e.name);
  }
  return out.sort();
}
const sha = file => "sha256-" + crypto.createHash("sha256").update(fs.readFileSync(file)).digest("base64");
const BLOCK = /const FILES = \{\n[\s\S]*?\};/;
function expected(root = ROOT) {
  return `const FILES = {\n${appFiles(root).map(f => `  ${JSON.stringify(f)}: ${JSON.stringify(sha(path.join(root, f)))},\n`).join("")}};`;
}
function current(root = ROOT) { return (fs.readFileSync(path.join(root, "sw.js"), "utf8").match(BLOCK) || [""])[0]; }
function write(root = ROOT) {
  const f = path.join(root, "sw.js"), s = fs.readFileSync(f, "utf8");
  if (!BLOCK.test(s)) throw new Error("sw.js has no FILES list to fill in");
  fs.writeFileSync(f, s.replace(BLOCK, () => expected(root)));
}
module.exports = { appFiles, expected, current, write };

if (require.main === module) {
  if (process.argv.includes("--check")) { if (current() !== expected()) { console.error('The offline list in sw.js is out of date. Run "npm run offline".'); process.exit(1); } }
  else { write(); console.log(`sw.js lists ${appFiles().length} app files.`); }
}
