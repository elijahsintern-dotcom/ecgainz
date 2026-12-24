// Loads the app's findings list, matcher and pack reader into Node, without a browser.
const path = require("path");
const ROOT = path.join(__dirname, "..");
const FINDINGS = require(path.join(ROOT, "findings.js"));
const M = require(path.join(ROOT, "matcher.js"));
const P = require(path.join(ROOT, "pack.js"));
const fflate = require(path.join(ROOT, "fflate.min.js"));
const R = require(path.join(ROOT, "results.js"));
const PR = require(path.join(ROOT, "practice.js"));
module.exports = { FINDINGS, M, P, R, PR, fflate, ROOT };
