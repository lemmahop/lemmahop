import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "./page.mjs";
globalThis.Courses = { areas: () => [] };
await load("scenes");
test("every bundled lesson has its own valid drawing", () => {
  const cues = new Set();
  for (const file of [
    "lemmahop/steps",
    "lemmahop/own",
    "chance/clues",
    "chance/examples",
    "learning/learning",
  ]) {
    const data = JSON.parse(readFileSync("examples/" + file + ".json"));
    for (const t of data.lessons) {
      assert.ok(Scenes.valid(t.scene), t.name);
      cues.add(t.scene.cue);
      // A decoration chosen by name in an early version no longer hides it.
      assert.equal(
        Scenes.resolve({ scenery: { [t.id]: "bridge" } }, t),
        t.scene,
      );
    }
  }
  assert.equal(cues.size, 20);
});
test("reject malformed and oversized drawings", () => {
  for (const layer of [
    ["fox", "constructor", 1, 2, 3],
    ["line", "sky", 1, 2, 3],
    ["oval", "ink", 3, 3, Infinity, 4],
    ["book", "ink", 0, 0, 500],
    ["poly", "sun", 0, 1, 1, 2],
  ]) {
    assert.equal(Scenes.valid({ cue: "example", layers: [layer] }), false);
  }
  assert.equal(
    Scenes.valid({
      cue: "example",
      layers: Array(21).fill(["owl", "sun", 50, 50, 20]),
    }),
    false,
  );
});
test("lessons without a drawing get a picture that fits, and neighbours differ", () => {
  for (const m of Scenes.motifs)
    assert.ok(Scenes.valid({ cue: "x", layers: m.layers }), String(m.words));
  const names = [
      "Value-based pricing and customer willingness to pay",
      "Per-seat, usage-based and flat-rate pricing",
      "Free trials and freemium conversion",
      "Der Kundenwert",
      "Zellen und Gewebe",
      "Xylophone",
      "Quokka",
      "Zither",
    ],
    lessons = names.map((name, i) => ({ id: "t" + i, name })),
    own = { cue: "mine", layers: [["star", "sun", 50, 50, 40]] },
    c = { id: "c", scenery: { t2: own } };
  globalThis.Courses = { areas: () => [{ source: "p", lessons }] };
  const all = lessons.map((t) => Scenes.resolve(c, t)),
    look = (s) => JSON.stringify(s.layers);
  assert.ok(all.every(Scenes.valid));
  assert.equal(all[2], own);
  assert.equal(new Set(all.map(look)).size, names.length);
  assert.equal(all[0].layers[0][0], "coin");
  assert.equal(all[0].cue, names[0]);
  // The same course looks the same tomorrow.
  const again = lessons.map((t) => Scenes.resolve({ ...c }, t));
  assert.deepEqual(again.map(look), all.map(look));
  // More lessons on one path than there are pictures.
  const many = Array.from({ length: 60 }, (_, i) => ({
    id: "m" + i,
    name: "Quokka " + i,
  }));
  globalThis.Courses = { areas: () => [{ source: "p", lessons: many }] };
  assert.ok(many.every((t) => Scenes.valid(Scenes.resolve(many, t))));
  globalThis.Courses = { areas: () => [] };
});
test("known topics keep their diagram", () => {
  for (const name of [
    "Nearest neighbors",
    "Feature scaling",
    "Matrix",
    "Linear regression",
    "Growth",
  ]) {
    const drawing = Scenes.resolve({}, { id: "old", name, asset: "whale" });
    assert.ok(Scenes.valid(drawing), name);
    assert.equal(drawing.layers[0][0] === "book", name === "Growth");
  }
});
