// Bundle the installed package notices alongside the generated frontend.
const fs = require("node:fs");
const path = require("node:path");
const notices = [
  "Any v0.7.3 (Linux, macOS and Windows)\n" +
    fs.readFileSync("core/ANY-LICENSE", "utf8"),
];
// Use the last node_modules segment so pnpm peer variants and scoped
// packages resolve to their own manifest, including transitive dependencies.
const { inputs } = require("../node_modules/.app-meta.json");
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

// Cargo runs this before it builds the app. Then the Rust packages inside belong to the
// list as well. Many share the same text, which is printed once with all their names.
if (process.env.CARGO && process.env.TARGET) {
  const { packages } = JSON.parse(
    require("node:child_process").execFileSync(
      process.env.CARGO,
      [
        ...["metadata", "--format-version", "1", "--locked"],
        ...["--filter-platform", process.env.TARGET],
        ...["--manifest-path", "src-tauri/Cargo.toml"],
      ],
      { encoding: "utf8", maxBuffer: 1e9, stdio: ["ignore", "pipe", "ignore"] },
    ),
  );
  const texts = new Map();
  for (const {
    name,
    version,
    license,
    repository,
    source,
    manifest_path,
  } of packages) {
    if (!source) continue;
    const dir = path.dirname(manifest_path),
      line = `${name} ${version} · ${license} · ${repository || "https://crates.io/crates/" + name}`,
      files = fs
        .readdirSync(dir)
        .filter((file) => /^(un)?licen[cs]e|^copying|^notice/i.test(file))
        .map((file) => path.join(dir, file))
        .filter((file) => fs.statSync(file).isFile())
        .map((file) => fs.readFileSync(file, "utf8").trim());
    // Where somebody offers a choice, the shorter text says enough.
    const own = files.sort((a, b) => a.length - b.length);
    for (const text of / OR |\//.test(license)
      ? own.slice(0, 1)
      : own.length
        ? own
        : [""])
      texts.set(text, [...(texts.get(text) || []), line]);
    if (!own.length && !texts.get("")?.includes(line))
      texts.set("", [...(texts.get("") || []), line]);
  }
  fs.appendFileSync(
    "ui/build/THIRD_PARTY.txt",
    "\n\nRust packages\n\n" +
      [...texts]
        .map(([text, lines]) => lines.join("\n") + "\n\n" + text)
        .join("\n\n"),
  );
}
