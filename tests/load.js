// Loads the app's data, matcher and sign-in hash function into Node, without a browser.
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");

function loadData() {
  const ctx = { window: {} }; vm.createContext(ctx);
  vm.runInContext(read("data.js"), ctx);
  return ctx.window.ECGAINZ;
}
const M = require(path.join(ROOT, "matcher.js"));

// Pull the sha256 function and PIN table out of index.html, so the test checks the shipped code.
function loadSignin() {
  const html = read("index.html");
  const fn = html.match(/function sha256\(str\) \{[\s\S]*?\n\}\n/);
  const pinh = html.match(/const PINH = (\{[^\n]*\});/);
  if (!fn || !pinh) throw new Error("Could not find sha256 or PINH in index.html");
  const ctx = { TextEncoder }; vm.createContext(ctx);
  vm.runInContext(fn[0] + "\nthis.sha256 = sha256;", ctx);
  return { sha256: ctx.sha256, PINH: JSON.parse(pinh[1]) };
}
module.exports = { loadData, M, loadSignin, read };
