import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
globalThis.window = globalThis;
await import("../ui/scenes.js");
test("every bundled lesson has its own valid drawing", () => {
  const cues = new Set();
  for (const file of ["sample/introduction", "sample/bayes", "learning/learning"]) {
    const data = JSON.parse(readFileSync("examples/" + file + ".json"));
    for (const t of data.lessons) {
      assert.ok(Scenes.valid(t.scene), t.name);
      cues.add(t.scene.cue);
      assert.equal(Scenes.resolve({ scenery: { [t.id]: "bridge" } }, t), null);
    }
  }
  assert.equal(cues.size, 17);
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
test("old lessons without a drawing get a subject diagram or a plain book", () => {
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
