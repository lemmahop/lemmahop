// Gives the installers names for people and writes latest.json, which the app reads to
// find a newer version. See docs/releases.md.
//   node .github/manifest.mjs <folder with the builds> <folder for the release>
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

// What the build calls a file, what people see, and which installed app takes it.
const FILES = [
  [/_x64-setup\.exe$/, "Windows.exe", ["windows-x86_64-nsis"]],
  [/_universal\.dmg$/, "macOS.dmg", []],
  [
    /\.app\.tar\.gz$/,
    "macOS.app.tar.gz",
    ["darwin-aarch64-app", "darwin-x86_64-app"],
  ],
  ...[
    ["x86_64", "amd64", "x86_64"],
    ["arm64", "aarch64", "aarch64"],
  ].flatMap(([name, appimage, arch]) => [
    [
      new RegExp(`_${appimage}\\.AppImage$`),
      `Linux-${name}.AppImage`,
      [`linux-${arch}-appimage`],
    ],
    [
      new RegExp(`_${name === "arm64" ? name : appimage}\\.deb$`),
      `Linux-${name}.deb`,
      [`linux-${arch}-deb`],
    ],
    [
      new RegExp(`\\.${arch}\\.rpm$`),
      `Linux-${name}.rpm`,
      [`linux-${arch}-rpm`],
    ],
  ]),
];

export function release({ files, read, version, build, base, changes, date }) {
  const platforms = {},
    copies = [];
  for (const [pattern, name, targets] of FILES) {
    const found = files.filter((f) => pattern.test(f));
    if (found.length !== 1)
      throw Error(`Expected one file for ${name}, got ${found.length}`);
    // Every preview has names of its own. A file that changes under its name would
    // not fit the signature somebody has just read.
    const [, number] = version.split("-preview."),
      published = `Lemmahop-${number ? `${number}-` : ""}${name}`;
    copies.push([found[0], published]);
    for (const target of targets) {
      const signature = read(found[0] + ".sig");
      if (!signature) throw Error(`${name} is not signed`);
      platforms[target] = { url: `${base}/${published}`, signature };
    }
  }
  return {
    copies,
    latest: { version, build, pub_date: date, changes, platforms },
  };
}

// What people notice, with the number of its commit, newest first. Titles follow
// Conventional Commits: "feat(lesson): add a calculator" becomes "Add a calculator",
// and work behind the scenes such as "ci: …" is left out, like the landing page.
export function changes(log, build) {
  return log
    .split("\n")
    .filter(Boolean)
    .flatMap((line, i) => {
      const [, type, scope, breaking, text] =
        line.match(/^([a-z]+)(?:\(([^)]*)\))?(!?): (.+)$/) || [];
      if (!type) return [[build - i, line]];
      if (scope === "site") return [];
      if (!breaking && !["feat", "fix", "perf"].includes(type)) return [];
      return [[build - i, text[0].toUpperCase() + text.slice(1)]];
    });
}

function main([from, to]) {
  const { VERSION, BUILD, TAG, GITHUB_REPOSITORY } = process.env,
    git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim(),
    tag = (at) => {
      try {
        return git(
          "describe",
          "--tags",
          "--abbrev=0",
          "--match",
          "v[0-9]*",
          at,
        );
      } catch {
        return "";
      }
    };
  // A release lists everything since the one before, a preview also what came
  // before the last release, because it can be installed over any older preview.
  const before = tag("HEAD^"),
    first = !before && !VERSION.includes("-"),
    log = git(
      "log",
      "--first-parent",
      "--format=%s",
      "--max-count=60",
      ...(before && !VERSION.includes("-") ? [`${before}..HEAD`] : ["HEAD"]),
    );
  const files = fs
      .readdirSync(from, { recursive: true, withFileTypes: true })
      .filter((x) => x.isFile())
      .map((x) => path.join(x.parentPath, x.name)),
    list = changes(log, Number(BUILD)),
    { copies, latest } = release({
      files,
      read: (f) => fs.existsSync(f) && fs.readFileSync(f, "utf8").trim(),
      version: VERSION,
      build: Number(BUILD),
      base: `https://github.com/${GITHUB_REPOSITORY}/releases/download/${TAG}`,
      changes: list,
      date: new Date().toISOString(),
    });
  fs.mkdirSync(to, { recursive: true });
  for (const [file, name] of copies)
    fs.copyFileSync(file, path.join(to, name), fs.constants.COPYFILE_EXCL);
  fs.writeFileSync(path.join(to, "latest.json"), JSON.stringify(latest));
  fs.writeFileSync(
    path.join(to, "..", "notes.md"),
    [
      VERSION.includes("-")
        ? "The newest state of the code, built after every change. It can have bugs that a release does not have."
        : first
          ? "The first release of Lemmahop. Say what you want to learn: an AI tutor turns it into five-minute lessons that make you think, and brings every idea back just before you forget it.\n\nDownload the file for your computer below. From now on the app finds new versions by itself."
          : "Download the file for your computer below. An installed app finds this version by itself.",
      "",
      // Nobody has anything older than the first release to compare it with.
      ...(list.length && !first
        ? [
            "## What is new",
            "",
            ...list.slice(0, 40).map(([, text]) => "- " + text),
          ]
        : []),
      "",
    ].join("\n"),
  );
}
if (import.meta.url === pathToFileURL(process.argv[1] || "").href)
  main(process.argv.slice(2));
