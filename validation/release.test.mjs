// What GitHub publishes is what the installed app looks for.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { changes, release } from "../.github/manifest.mjs";
import { verify } from "../.github/verify.mjs";
import { LANGUAGES, page, sayings, wanted } from "../site/page.mjs";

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
test("the first address speaks the language of the visitor", () => {
  const base = "https://a.github.io/lemmahop/",
    ask = (browser, more) =>
      wanted({
        languages: LANGUAGES,
        saved: null,
        from: "",
        base,
        browser,
        ...more,
      });
  assert.equal(ask(["de-AT", "en"]), "de");
  assert.equal(ask(["en-GB", "de"]), "en");
  assert.equal(ask(["pl", "DE"]), "de");
  assert.equal(ask(["pl"]), "en");
  assert.equal(ask(["fr-CA", "de"]), "fr");
  assert.equal(ask(["tr"]), "tr");
  assert.equal(ask([]), "en");
  // A choice counts more than the browser, and a link to the other language is one.
  assert.equal(ask(["de"], { saved: "en" }), "en");
  assert.equal(ask(["en"], { saved: "de" }), "de");
  assert.equal(ask(["de"], { saved: "pl" }), "de");
  assert.equal(ask(["de"], { saved: "de", from: base + "de/" }), "en");
  // Inside the page nothing changes by itself. The short address is not part of it.
  assert.equal(ask(["de"], { from: base + "imprint/" }), "en");
  assert.equal(ask(["de"], { from: "https://a.github.io/" }), "de");
});
test("the landing page says everything in every language", () => {
  const lists = LANGUAGES.slice(1).map((language) => [
      language,
      sayings[language],
    ]),
    code = fs.readFileSync(new URL("../site/site.ts", import.meta.url), "utf8"),
    values = (text) => (text.match(/\{\d?\}|<[^>]+>/g) || []).sort().join(" ");
  assert.ok(lists.length > 3);
  for (const [language, list] of lists) {
    const used = new Set();
    page({
      language,
      repo: "a/b",
      site: "https://a.github.io/b/",
      root: "../",
      operator: {},
      say: (text) => (used.add(text), text),
    });
    assert.deepEqual([...used].sort(), Object.keys(list.page).sort(), language);
    for (const text of Object.keys(list.play))
      assert.ok(code.includes(JSON.stringify(text)), text);
    for (const part of ["page", "play"])
      for (const [text, other] of Object.entries(list[part]))
        assert.equal(values(other), values(text), text);
    assert.deepEqual(Object.keys(list.play), Object.keys(lists[0][1].play));
  }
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
test("a file only counts as signed with the key the app knows", () => {
  const text = (...bytes) =>
      Buffer.from(
        `untrusted comment: x\n${Buffer.concat(bytes).toString("base64")}\n`,
      ).toString("base64"),
    make = (number) => {
      const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519"),
        id = Buffer.alloc(8, number);
      return {
        known: text(
          Buffer.from("Ed"),
          id,
          Buffer.from(publicKey.export({ format: "jwk" }).x, "base64url"),
        ),
        sign: (data) =>
          text(
            Buffer.from("ED"),
            id,
            crypto.sign(
              null,
              crypto.createHash("blake2b512").update(data).digest(),
              privateKey,
            ),
          ),
      };
    },
    ours = make(1),
    // Another key can claim the number of ours.
    other = make(2),
    posing = make(1),
    app = Buffer.from("app");
  assert.ok(verify(app, ours.sign(app), ours.known));
  assert.ok(!verify(Buffer.from("changed"), ours.sign(app), ours.known));
  assert.ok(!verify(app, other.sign(app), ours.known));
  assert.ok(!verify(app, posing.sign(app), ours.known));
});
test("only the job that signs can reach the key", () => {
  const folder = new URL("../.github/workflows/", import.meta.url);
  for (const name of fs.readdirSync(folder)) {
    const text = fs.readFileSync(new URL(name, folder), "utf8"),
      // Jobs start with two spaces and a name.
      jobs = text.split(/^(?=  [a-z-]+:$)/m),
      reach = jobs.filter((job) => /\bsecrets\b/.test(job));
    // These run a pull request from outside with the rights of the project.
    assert.doesNotMatch(text, /pull_request_target|workflow_run/, name);
    if (name !== "release.yml") assert.deepEqual(reach, [], name);
    else {
      assert.equal(reach.length, 1);
      assert.match(reach[0], /^  publish:\n/);
      assert.match(reach[0], /^    environment: release$/m);
      assert.doesNotMatch(reach[0], /pnpm|cargo|npm (ci|install)/);
    }
  }
});
test("changes carry the number of their commit and only say what people notice", () => {
  const log = [
    "feat(lesson): add a calculator",
    "ci: build faster",
    "fix: keep both answers",
    "refactor(sync)!: store courses in one file",
    "docs(site): explain the plan",
    "feat(site): open in the visitor's language",
    "Note: a title without a type",
    "",
  ].join("\n");
  assert.deepEqual(changes(log, 312), [
    [312, "Add a calculator"],
    [310, "Keep both answers"],
    [309, "Store courses in one file"],
    [306, "Note: a title without a type"],
  ]);
});
