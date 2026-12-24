// Optional prefetch. Only files in Pyodide's pinned package index can be installed.
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const root = "node_modules/pyodide";
const { packages } = require("../" + root + "/pyodide-lock.json");
const { version } = require("../" + root + "/package.json");
const target = "ui/build/python";
const seen = new Set(),
  files = [];
fs.mkdirSync(target, { recursive: true });
function install(name) {
  if (seen.has(name)) return;
  seen.add(name);
  const { file_name: file, sha256, depends } = packages[name];
  depends.forEach(install);
  if (!/^[a-zA-Z0-9._+-]+$/.test(file)) throw Error("Invalid package name");
  const path = target + "/" + file;
  const valid = () =>
    fs.existsSync(path) &&
    createHash("sha256").update(fs.readFileSync(path)).digest("hex") === sha256;
  if (!valid()) {
    console.log("Fetching", file);
    execFileSync("curl", [
      "-q",
      "--fail",
      "--silent",
      "--show-error",
      "--retry",
      "2",
      "--max-time",
      "150",
      "--output",
      path,
      "https://cdn.jsdelivr.net/pyodide/v" + version + "/full/" + file,
    ]);
    if (!valid()) throw Error("Integrity check failed for " + file);
  }
  files.push(file);
}
const selected = process.argv.slice(2);
(selected.length
  ? selected
  : ["numpy", "scipy", "pandas", "matplotlib", "scikit-learn"]
).forEach(install);
fs.writeFileSync(target + "/science.json", JSON.stringify(files));
console.log("Verified", files.length, "files for Pyodide", version);
