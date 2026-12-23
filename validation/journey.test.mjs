import test from "node:test";
import assert from "node:assert/strict";
globalThis.window = globalThis;
await import("../ui/words.js");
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
test("points of a day resist repeat clicks", () => {
  let c = { done: ["x"] };
  for (const type of ["quiz", "quiz", "recall", "recall"])
    c = Journey.record(c, "x", true, type);
  const [today] = Object.values(c.activity);
  assert.equal(today.xp, 15);
  assert.equal(c.evidence.x.length, 4);
});
const merge = (base, left, right) => {
  const wrap = (c) => ({ courses: [{ id: "x", name: "Course", ...c }] });
  return mergeProgress(wrap(base), wrap(left), wrap(right))?.courses[0];
};
test("lessons finished on two devices combine, conflicting text needs a choice", () => {
  const course = { id: "x", done: [], name: "Course" };
  const c = merge(
    course,
    Journey.record({ ...course, done: ["a"] }, "a", true, "quiz"),
    Journey.record({ ...course, done: ["b"] }, "b", true, "quiz"),
  );
  assert.deepEqual(c.done, ["a", "b"]);
  assert.equal(Object.values(c.activity)[0].xp, 20);
  assert.equal(
    mergeProgress(
      { courses: [course] },
      { courses: [{ ...course, done: ["a"] }] },
      { courses: [] },
    ),
    null,
  );
  assert.equal(
    mergeProgress({ note: "a" }, { note: "b" }, { note: "c" }),
    null,
  );
});
test("answers to the same idea on two devices are all kept", () => {
  const old = { time: 1, type: "quiz", result: true };
  const c = merge(
    { evidence: { a: [old] }, memory: { a: { s: 1, last: 1 } } },
    {
      evidence: { a: [old, { time: 30, type: "recall", result: true }] },
      memory: { a: { s: 4, last: 30 } },
      owls: { cards: { a: { due: 90 } } },
    },
    {
      evidence: { a: [old, { time: 20, type: "recall", result: false }] },
      memory: { a: { s: 2, last: 20 } },
      owls: { cards: { a: { due: 50 } } },
    },
  );
  assert.deepEqual(
    c.evidence.a.map((e) => e.time),
    [1, 20, 30],
  );
  assert.equal(c.memory.a.last, 30);
  assert.equal(c.owls.cards.a.due, 90);
});
test("lessons written on two devices for the same plan are both kept", () => {
  const plan = (...lessons) => ({
    areas: [{ source: "p", lessons: lessons.map((id) => ({ id, name: id })) }],
  });
  const c = merge(plan("a"), plan("a", "b"), plan("a", "c"));
  assert.deepEqual(c.areas[0].lessons.map((t) => t.id).sort(), ["a", "b", "c"]);
});
test("two devices can study on the same day", () => {
  const base = {
    courses: [{ id: "a", done: [], activity: {}, owls: { cards: {} } }],
  };
  const study = (...ids) => {
    let c = structuredClone(base.courses[0]);
    for (const id of ids) {
      c = Journey.record(c, id, true, "quiz");
      c.done = [...c.done, id];
    }
    return { courses: [c] };
  };
  const both = mergeProgress(base, study("x", "z"), study("y"));
  assert.deepEqual([...both.courses[0].done].sort(), ["x", "y", "z"]);
  const [day] = Object.values(both.courses[0].activity);
  assert.equal(day.xp, day.items.length * 10);
});

test("two devices keep the latest conversation with Lemma", () => {
  const talk = (time, text) => ({
      courses: [
        { id: "c", talks: { p: { time, turns: [{ learner: text }] } } },
      ],
    }),
    base = talk(1, "first");
  for (const [a, b] of [
    [talk(3, "late"), talk(2, "early")],
    [talk(2, "early"), talk(3, "late")],
  ])
    assert.equal(
      mergeProgress(base, a, b).courses[0].talks.p.turns[0].learner,
      "late",
    );
});

test("two devices keep the certificate with more skills, and its seal", () => {
  const base = {
      courses: [{ id: "a", certificate: { ideas: ["x"], time: 1 } }],
    },
    of = (certificate) => ({ courses: [{ id: "a", certificate }] }),
    merged = (l, r) => mergeProgress(base, of(l), of(r)).courses[0].certificate;
  const sealed = { ideas: ["x"], time: 1, seal: 5 },
    named = { ideas: ["x"], time: 1, name: "Kim" },
    longer = { ideas: ["x", "y"], time: 3 };
  assert.deepEqual(merged(named, sealed), { ...sealed, name: "Kim" });
  assert.deepEqual(merged(sealed, named), { ...sealed, name: "Kim" });
  assert.deepEqual(merged(sealed, longer).ideas, ["x", "y"]);
});
