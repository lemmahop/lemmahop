// Every list in ui/words/ belongs to the texts that are really in the code.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import * as babel from "prettier/plugins/babel";

const ui = new URL("../ui/", import.meta.url),
  read = (name) => fs.readFileSync(new URL(name, ui), "utf8"),
  flat = (text) => text.replace(/\s+/g, " ").replace(/&amp;/g, "&").trim(),
  said = new Set(), // every text in the code
  marked = new Map(); // tr`…` and tr("…"), which are certainly shown
const html = (text) => {
  for (const [, t] of text.matchAll(/>([^<>]+)</g)) said.add(flat(t));
  for (const [, t] of text.matchAll(
    /(?:title|placeholder|aria-label|alt)="([^"]+)"/g,
  ))
    said.add(flat(t));
};
function walk(x, file) {
  if (!x || typeof x !== "object") return;
  if (Array.isArray(x)) return x.forEach((y) => walk(y, file));
  if (x.type === "StringLiteral") {
    said.add(x.value.trim());
    if (x.value.includes("<")) html(x.value);
  }
  if (x.type === "TemplateLiteral" && x.quasis[0].value.cooked.includes("<"))
    html(x.quasis.map((q) => q.value.cooked).join(""));
  if (x.type === "TaggedTemplateExpression" && x.tag.name === "tr") {
    const text = x.quasi.quasis.map((q) => q.value.cooked).join("{}");
    marked.set(text.trim(), file);
  }
  if (
    x.type === "CallExpression" &&
    x.callee.name === "tr" &&
    x.arguments[0]?.type === "StringLiteral"
  )
    marked.set(x.arguments[0].value.trim(), file);
  for (const key in x)
    if (!["loc", "range", "tokens", "comments", "extra"].includes(key))
      walk(x[key], file);
}
html(read("index.html"));
for (const file of fs.readdirSync(ui, { recursive: true }).map(String))
  if (file.endsWith(".js") && !/^(build|vendor|words)[/\\]/.test(file))
    walk(babel.parsers.babel.parse(read(file), {}).program, file);
// Messages of the desktop app.
for (const dir of ["../core/src/", "../src-tauri/src/"])
  for (const file of fs.readdirSync(new URL(dir, ui)))
    if (file.endsWith(".rs"))
      for (const [, text] of read(dir + file).matchAll(/"((?:[^"\\]|\\.)+)"/g))
        said.add(text);

const values = (text) => (text.match(/\{\d?\}/g) || []).length;
for (const file of fs.readdirSync(new URL("words/", ui))) {
  const language = file.replace(".js", "");
  let words;
  vm.runInNewContext(read("words/" + file), {
    Words: { add: (name, list) => (words = name === language && list) },
  });
  test(`${file} has the same values in every line`, () => {
    for (const [text, other] of Object.entries(words)) {
      assert.equal(values(other), values(text), text);
      assert.ok(other.trim(), text);
    }
  });
  test(`${file} has no line that the app no longer says`, () => {
    const old = Object.keys(words).filter(
      (t) => !said.has(t) && !marked.has(t) && !said.has(t.replace(/s$/, "")),
    );
    assert.deepEqual(old, []);
  });
  test(`${file} has every text the code marks`, () => {
    const missing = [...marked].filter(
      ([t]) => /[A-Za-z]{2}/.test(t) && !Object.hasOwn(words, t),
    );
    assert.deepEqual(missing, []);
  });
}

test("a text without a line stays English, and values keep their place", () => {
  const page = (language) => {
    const window = {
      Intl,
      localStorage: { getItem: () => language, setItem() {}, length: 1 },
    };
    window.window = window;
    vm.createContext(window);
    vm.runInContext(read("words.js"), window);
    vm.runInContext(
      `Words.add("de", { "Read {} of {}": "{2} hat {1}", "Go on": "Weiter" })`,
      window,
    );
    return (code) => vm.runInContext(code, window);
  };
  const de = page("de"),
    en = page("");
  assert.equal(de("tr`Read ${1} of ${2}`"), "2 hat 1");
  assert.equal(de("tr(' Go on ')"), " Weiter ");
  assert.equal(de("tr`Only ${'Go on'} here`"), "Only Weiter here");
  assert.equal(de("tr('Nobody wrote this')"), "Nobody wrote this");
  assert.match(de("Words.wish"), /German/);
  assert.equal(en("tr`Read ${1} of ${2}`"), "Read 1 of 2");
  assert.equal(en("Words.wish"), "");
  assert.equal(en("Words.language"), "en");
});
