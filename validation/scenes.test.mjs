import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
globalThis.window = globalThis;
await import("../ui/scenes.js");
await import("../ui/author.js");
test("both lecture paths compile with a different visual cue for each stop", () => {
  const cues = new Set();
  for (const path of ["introduction", "bayes"]) {
    const data = JSON.parse(readFileSync("examples/sample/" + path + ".json"));
    for (const t of ForestPlan.compile(data, [], String).lessons) {
      assert.ok(Scenes.valid(t.scene), t.name);
      cues.add(t.scene.cue);
      assert.equal(Scenes.resolve({ scenery: { [t.id]: "bridge" } }, t), null);
    }
    data.lessons[0].scene.layers.push(["script", "ink", 1, 2, 3]);
    assert.equal(
      ForestPlan.compile(data, [], String).lessons[0].scene,
      undefined,
    );
  }
  assert.equal(cues.size, 12);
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
