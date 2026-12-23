// Bundle the installed package notices alongside the generated frontend.
const fs = require("node:fs");
const path = require("node:path");
const notices = [
  "Any v0.7.3 (Linux and macOS)\n" +
    fs.readFileSync("core/ANY-LICENSE", "utf8"),
];
// Use the last node_modules segment so pnpm peer variants and scoped
// packages resolve to their own manifest, including transitive dependencies.
const { inputs } = require("./node_modules/.board-meta.json");
const packages = new Map();
for (const input of Object.keys(inputs)) {
  const match = input.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//);
  if (!match) continue;
  const dir = match[1];
  const pkg = JSON.parse(
    fs.readFileSync(path.join(dir, "package.json"), "utf8"),
  );
  packages.set(pkg.name + "@" + pkg.version, { dir, pkg });
}
for (const name of [...packages.keys()].sort()) {
  const { dir, pkg } = packages.get(name);
  const files = fs
    .readdirSync(dir)
    .filter((name) => /^(license|licence|notice|copying)(\.|$)/i.test(name));
  notices.push(
    [
      name + " " + (pkg.license || ""),
      ...files.map((name) => fs.readFileSync(path.join(dir, name), "utf8")),
    ].join("\n"),
  );
}
fs.writeFileSync("ui/build/THIRD_PARTY.txt", notices.join("\n\n"));

// Lazy-load the pinned browser kernel locally, including in offline Tauri builds.
const runtime = path.join("node_modules", "pyodide");
const target = path.join("ui", "build", "python");
fs.mkdirSync(target, { recursive: true });
for (const name of [
  "pyodide.js",
  "pyodide.asm.js",
  "pyodide.asm.wasm",
  "python_stdlib.zip",
  "pyodide-lock.json",
]) {
  fs.copyFileSync(path.join(runtime, name), path.join(target, name));
}
// The list of optional packages always exists. It is empty until python:science ran.
const science = path.join(target, "science.json");
if (!fs.existsSync(science)) fs.writeFileSync(science, "[]");
const version = JSON.parse(
  fs.readFileSync(path.join(runtime, "package.json")),
).version;
fs.appendFileSync(
  "ui/build/THIRD_PARTY.txt",
  [
    "",
    "Pyodide " +
      version +
      " (unmodified runtime) · Source https://github.com/pyodide/pyodide/tree/" +
      version,
    fs.readFileSync("licenses/Pyodide.txt", "utf8"),
    "CPython · https://github.com/python/cpython",
    fs.readFileSync("licenses/Python.txt", "utf8"),
  ].join("\n\n"),
);

// Keep PDF rendering and its worker local, including when the app is offline.
const pdf = "node_modules/pdfjs-dist";
for (const name of ["pdf.min.mjs", "pdf.worker.min.mjs"]) {
  fs.copyFileSync(pdf + "/legacy/build/" + name, "ui/build/" + name);
}
for (const name of ["standard_fonts", "cmaps", "wasm"]) {
  fs.cpSync(pdf + "/" + name, "ui/build/" + name, { recursive: true });
}
fs.appendFileSync(
  "ui/build/THIRD_PARTY.txt",
  "\nPDF.js\n" + fs.readFileSync(pdf + "/LICENSE", "utf8"),
);
