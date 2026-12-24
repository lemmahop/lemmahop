// What GitHub publishes is what the installed app looks for.
import assert from "node:assert/strict";
import test from "node:test";
import { changes, release } from "../.github/manifest.mjs";
import { LANGUAGES, page } from "../site/page.mjs";

const built = (v) => [
    `builds/Lemmahop for Windows/nsis/Lemmahop_${v}_x64-setup.exe`,
    `builds/Lemmahop for macOS/dmg/Lemmahop_${v}_universal.dmg`,
    "builds/Lemmahop for macOS/macos/Lemmahop.app.tar.gz",
    ...["Linux", "Linux ARM"].flatMap((name, arm) => [
      `builds/Lemmahop for ${name}/appimage/Lemmahop_${v}_${arm ? "aarch64" : "amd64"}.AppImage`,
      `builds/Lemmahop for ${name}/deb/Lemmahop_${v}_${arm ? "arm64" : "amd64"}.deb`,
      `builds/Lemmahop for ${name}/rpm/Lemmahop-${v}-1.${arm ? "aarch64" : "x86_64"}.rpm`,
    ]),
  ],
  make = (version, files, more) =>
    release({
      files,
      read: (f) =>
        files.includes(f.replace(/\.sig$/, "")) && "signed " + f.length,
      version,
      build: 312,
      base: "https://example.org/v",
      changes: [],
      date: "2027-01-01T00:00:00.000Z",
      ...more,
    });
test("every installed app finds its own file in a release", () => {
  const { copies, latest } = make("0.2.0", built("0.2.0"));
  assert.equal(copies.length, 9);
  assert.equal(new Set(copies.map((x) => x[1])).size, 9);
  // The landing page links to these names, so they stay.
  for (const language of LANGUAGES) {
    const text = page({
        language,
        repo: "a/b",
        site: "https://c/",
        root: "./",
      }),
      links = [...text.matchAll(/releases\/latest\/download\/([^"]+)/g)];
    assert.equal(new Set(links.map((x) => x[1])).size, 8);
    for (const [, name] of links)
      assert.ok(
        copies.some((x) => x[1] === name),
        name,
      );
  }
  // Names of the plugin: system, processor and how the app was installed.
  assert.deepEqual(Object.keys(latest.platforms).sort(), [
    "darwin-aarch64-app",
    "darwin-x86_64-app",
    "linux-aarch64-appimage",
    "linux-aarch64-deb",
    "linux-aarch64-rpm",
    "linux-x86_64-appimage",
    "linux-x86_64-deb",
    "linux-x86_64-rpm",
    "windows-x86_64-nsis",
  ]);
  assert.equal(
    latest.platforms["linux-aarch64-deb"].url,
    "https://example.org/v/Lemmahop-Linux-arm64.deb",
  );
});
test("a preview has new names every time", () => {
  const version = "0.2.1-preview.312",
    { copies } = make(version, built(version));
  assert.ok(copies.every((x) => x[1].startsWith("Lemmahop-312-")));
});
test("nothing is published if a file or a signature is missing", () => {
  const all = built("0.2.0");
  assert.throws(() => make("0.2.0", all.slice(1)), /one file for Windows/);
  assert.throws(() => make("0.2.0", [...all, all[0]]), /got 2/);
  assert.throws(() => make("0.2.0", all, { read: () => "" }), /not signed/);
});
test("changes carry the number of their commit and only say what people notice", () => {
  const log = [
    "feat(lesson): add a calculator",
    "ci: build faster",
    "fix: keep both answers",
    "refactor(sync)!: store courses in one file",
    "docs(site): explain the plan",
    "Note: a title without a type",
    "",
  ].join("\n");
  assert.deepEqual(changes(log, 312), [
    [312, "Add a calculator"],
    [310, "Keep both answers"],
    [309, "Store courses in one file"],
    [307, "Note: a title without a type"],
  ]);
});
