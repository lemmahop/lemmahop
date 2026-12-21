import test from "node:test";
import assert from "node:assert/strict";
globalThis.window = globalThis;
await import("../ui/journey.js");
await import("../ui/merge.js");

test("concepts carry evidence and prerequisites across courses", () => {
  const a = Journey.record({ id: "one", done: [] }, "x", false, "quiz", 1);
  const b = { id: "two", done: [] };
  const graph = Journey.index([a, b], (c) => [
    {
      id: c === a ? "x" : "y",
      name: c.id,
      concept: c === a ? "Bayes Rule" : "  BAYES  rule ",
      requires: ["Probability"],
    },
  ]);
  const topic = graph.get(Journey.key("Bayes rule"));
  assert.equal(topic.links.length, 2);
  assert.equal(topic.level, "review");
  assert.deepEqual([...topic.needs], [Journey.key("Probability")]);
  assert.deepEqual(Journey.context(b, graph).needsReview, ["one"]);
});
test("daily XP resists repeat clicks and recalls adapt to recent misses", () => {
  let c = {
    done: ["x"],
    owls: { cards: { x: { interval: 10, due: Date.now() + 3600000 } } },
  };
  for (const type of ["quiz", "quiz", "recall", "recall"])
    c = Journey.record(c, "x", true, type);
  const info = Journey.stats(c, [{ id: "x", recall: "Explain" }]);
  assert.equal(info.xp, 15);
  assert.equal(info.streak, 1);
  assert.equal(info.ready, 1);
  assert.equal(Journey.interval(c, "x", true), 25);
  c = Journey.record(c, "x", false, "recall");
  assert.equal(Journey.interval(c, "x", true), 14);
  assert.equal(Journey.interval(c, "x", false), 1);
  assert.equal(Journey.stats(c, [{ id: "x" }]).ready, 0);
});
test("concurrent completions combine while overlapping text and deletion conflicts require a choice", () => {
  const course = { id: "x", done: [], name: "Course" };
  const base = { courses: [course] };
  const left = {
    courses: [Journey.record({ ...course, done: ["a"] }, "a", true, "quiz")],
  };
  const right = {
    courses: [Journey.record({ ...course, done: ["b"] }, "b", true, "quiz")],
  };
  const result = mergeProgress(base, left, right);
  assert.deepEqual(result.courses[0].done, ["a", "b"]);
  assert.equal(Journey.stats(result.courses[0], []).xp, 20);
  assert.equal(mergeProgress(base, left, { courses: [] }), null);
  assert.equal(
    mergeProgress({ note: "a" }, { note: "b" }, { note: "c" }),
    null,
  );
});
