import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./page.mjs";
globalThis.addEventListener = () => {};
globalThis.dispatchEvent = () => {};
globalThis.persist = () => {};
globalThis.App = { redraw() {} };
globalThis.CodeTask = { brief: (_, result) => result };
globalThis.Writer = {
  mine: (c) => c.plan.device === "d",
  drop() {},
};
await load(
  "words",
  "merge",
  "journey",
  "memory",
  "formula",
  "lesson",
  "courses",
  "placement",
  "gaps",
);

const DAY = 86400000,
  row = (n) => ({ id: "t" + n, name: "Idea " + n, can: "x", needs: [] }),
  gap = (more = {}) => ({
    time: Date.now(),
    seen: Date.now(),
    times: 1,
    lesson: "t1",
    idea: "Loops",
    wrong: "Expects pairs.",
    right: "It gives keys.",
    offer: { name: "Loops", can: "loop", why: "It gave keys." },
    ...more,
  }),
  course = (gaps, more = {}) => ({
    id: "c",
    name: "C",
    pages: [],
    done: ["t1"],
    evidence: {},
    areas: [{ source: "p", name: "P", lessons: [row(1), row(2)] }],
    plan: {
      device: "d",
      write: "ahead",
      paths: [
        { id: "p", name: "P", lessons: [row(1), row(2)] },
        { id: "q", name: "Q", lessons: [row(3)] },
      ],
    },
    gaps,
    ...more,
  }),
  names = () =>
    Courses.get("c").plan.paths.map((p) => p.lessons.map((t) => t.name)),
  keep = (c) => (globalThis.state = { courses: [c] });

test("only code that is new counts as a try, and the first thoughts are kept", () => {
  const step = { starter: "def f():\n    ..." };
  let tries = [];
  for (const code of [step.starter, "a", "a ", "b"])
    tries = Gaps.note(tries, step, code, { passed: false });
  assert.deepEqual(
    tries.map((t) => t.code),
    ["a", "b"],
  );
  for (let i = 0; i < 20; i++) tries = Gaps.note(tries, step, "c" + i, {});
  assert.equal(tries.length, 8);
  assert.deepEqual(
    tries.map((t) => t.code),
    ["a", "b", "c14", "c15", "c16", "c17", "c18", "c19"],
  );
});
test("a gap closes with its lesson, by hand, or when it has not shown for long", () => {
  const ids = (c) => Gaps.open(c).map((g) => g.id),
    old = Date.now() - 61 * DAY;
  assert.deepEqual(
    ids(
      course({
        a: gap({ seen: Date.now() - DAY }),
        b: gap(),
        cleared: gap({ clear: true }),
        learned: gap({ made: "t1" }),
        coming: gap({ made: "t2", seen: 5000 + old + DAY }),
        old: gap({ seen: old }),
      }),
    ),
    ["b", "a", "coming"],
  );
});
test("the writer hears about a gap for a few lessons, and not if it has its own", () => {
  const later = (n) => ({
      t1: Array.from({ length: n }, () => ({
        type: "quiz",
        result: true,
        time: Date.now() + 1000,
      })),
    }),
    fresh = (evidence) =>
      Gaps.fresh(
        course({ a: gap(), b: gap({ made: "t2" }) }, { evidence }),
      ).map((g) => g.id);
  assert.deepEqual(fresh({}), ["a"]);
  assert.deepEqual(fresh(later(3)), ["a"]);
  assert.deepEqual(fresh(later(4)), []);
});
test("its lesson comes before the next open one, and can go again", () => {
  keep(course({ a: gap() }));
  const id = Gaps.add("c", "a");
  assert.ok(id);
  assert.deepEqual(names(), [["Idea 1", "Loops", "Idea 2"], ["Idea 3"]]);
  // A second tap adds nothing.
  assert.equal(Courses.get("c").gaps.a.made, id);
  Gaps.undo("c", "a");
  assert.deepEqual(names(), [["Idea 1", "Idea 2"], ["Idea 3"]]);
  assert.equal(Courses.get("c").gaps.a.made, undefined);
  assert.ok(Courses.get("c").gaps.a.offer);
});
test("no lesson is added to given material, a paused plan or a finished course", () => {
  const plan = course().plan;
  for (const more of [
    { plan: { ...plan, paths: [{ ...plan.paths[0], strict: true }] } },
    { plan: { ...plan, write: "paused" } },
    { plan: { ...plan, device: "other" } },
    { done: ["t1", "t2", "t3"] },
  ]) {
    keep(course({ a: gap() }, more));
    const before = names();
    assert.equal(Gaps.add("c", "a"), "");
    assert.deepEqual(names(), before);
  }
});
test("two devices keep the latest word about a gap", () => {
  const with_ = (gaps) => ({ courses: [course(gaps)] }),
    merged = mergeProgress(
      with_({ a: gap({ time: 1 }) }),
      with_({ a: gap({ time: 3, clear: true }), b: gap({ time: 2 }) }),
      with_({ a: gap({ time: 2, times: 2 }), c: gap({ time: 2 }) }),
    );
  const { a, b, c } = merged.courses[0].gaps;
  assert.equal(a.clear, true);
  assert.ok(b && c);
});
test("two devices keep the newer line on the cheat sheet", () => {
  const with_ = (time, idea) => ({
      courses: [{ ...course({}), sheet: { t1: { time, idea } } }],
    }),
    merged = mergeProgress(
      with_(1, "old"),
      with_(3, "new"),
      with_(2, "middle"),
    );
  assert.equal(merged.courses[0].sheet.t1.idea, "new");
});
