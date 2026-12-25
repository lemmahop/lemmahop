import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./page.mjs";
globalThis.state = {};
globalThis.persist = () => {};
globalThis.App = { redraw() {} };
await load(
  "words",
  "merge",
  "journey",
  "memory",
  "formula",
  "lesson",
  "courses",
  "placement",
);

// 1 ← 2 ← 3 ← 4 and 1 ← 5 ← 6
const needs = [[], [1], [2], [3], [1], [5]],
  list = needs.map((n, i) => ({
    n: i + 1,
    id: "t" + (i + 1),
    name: "Idea " + (i + 1),
    needs: n,
  })),
  q = (lesson, ...uses) => ({ lesson, uses }),
  ids = (state) => Placement.skippable(state).map((t) => t.n);
const course = () => ({
  id: "c",
  name: "C",
  pages: [],
  done: [],
  areas: [],
  plan: {
    device: "d",
    paths: [
      {
        id: "p",
        name: "P",
        lessons: list.map((t) => ({
          id: t.id,
          name: t.name,
          can: "x",
          needs: t.needs.map((n) => "Idea " + n),
        })),
      },
    ],
  },
});

test("one hard question decides about everything below it", () => {
  const hard = q(4),
    state = Placement.answer(Placement.begin(list), hard, true);
  assert.deepEqual(ids(state), [1, 2, 3, 4]);
  assert.equal(Placement.verdict(state).get(4), "shown");
  assert.equal(Placement.verdict(state).get(1), "likely");
  assert.deepEqual(
    ids(Placement.answer(Placement.begin(list), hard, false)),
    [],
  );
});
test("it starts hard, and after a miss it gets clearly easier", () => {
  const chain = Array.from({ length: 16 }, (_, i) => ({
      n: i + 1,
      id: "c" + i,
      needs: i ? [i] : [],
    })),
    all = [16, 15, 14, 8, 4, 2, 1].map((n) => q(n));
  let state = Placement.begin(chain);
  assert.equal(Placement.pick(state, all).lesson, 16);
  assert.equal(Placement.pick(state, all.slice(3), true), undefined);
  assert.equal(Placement.pick(state, all.slice(3), false).lesson, 8);
  state = Placement.answer(state, all[0], false);
  assert.equal(Placement.pick(state, all).lesson, 8);
  // Better wait for an easier one than ask another hard one.
  const early = all.slice(0, 3);
  assert.equal(Placement.pick(state, early, true), undefined);
  assert.equal(Placement.pick(state, early, false).lesson, 15);
  // Somebody who knows the first half is found quickly.
  state = Placement.answer(state, all[3], true);
  assert.equal(ids(state).length, 8);
});
test("a direct miss beats a conclusion", () => {
  let state = Placement.begin(list);
  state = Placement.answer(state, q(2), false);
  state = Placement.answer(state, q(6), true);
  assert.deepEqual(ids(state), [1, 5, 6]);
});
test("a lucky hit does not skip half a course", () => {
  const all = [q(4), q(2), q(1), q(3)];
  let state = Placement.answer(Placement.begin(list), all[0], true);
  // Four lessons on one answer are too many. The middle has to confirm it.
  assert.equal(Placement.pick(state, all).lesson, 2);
  assert.deepEqual(ids(Placement.answer(state, all[1], true)), [1, 2, 3, 4]);
  state = Placement.answer(state, all[1], false);
  assert.deepEqual(ids(state), []);
  // The basics still count when they are shown.
  assert.equal(Placement.pick(state, all).lesson, 1);
  assert.ok(ids(Placement.answer(state, all[2], true)).includes(1));
});
test("somebody who knows nothing is not asked for long", () => {
  const long = Array.from({ length: 28 }, (_, i) => ({
      n: i + 1,
      id: "c" + i,
      needs: i ? [i] : [],
    })),
    all = Placement.targets(long).map((n) => q(n));
  assert.ok(all.length <= 9 && all[0].lesson === 28 && all[1].lesson === 14);
  let state = Placement.begin(long),
    next;
  while ((next = Placement.pick(state, all)))
    state = Placement.answer(state, next, false);
  assert.ok(state.asked.length <= 4);
  assert.deepEqual(ids(state), []);
});
test("somebody who names lessons is asked about these and skips nothing else", () => {
  const all = [q(2), q(4), q(6)],
    begin = () => Placement.begin(list, ["t2", "t4"]);
  let state = begin();
  assert.equal(Placement.pick(state, all).lesson, 4);
  // The harder one needs the other, so one answer is enough.
  state = Placement.answer(state, q(4), true);
  assert.equal(Placement.pick(state, all), undefined);
  assert.deepEqual(ids(state), [2, 4]);
  state = Placement.answer(begin(), q(4), false);
  assert.equal(Placement.pick(state, all).lesson, 2);
  state = Placement.answer(state, q(2), true);
  assert.deepEqual(ids(state), [2]);
});
test("a skipped idea is recalled later and its lesson can return", () => {
  const c = course(),
    now = Date.now(),
    rows = Placement.rows(c);
  assert.deepEqual(
    rows.map((t) => t.needs),
    needs,
  );
  const state = Placement.answer(Placement.begin(rows), q(4), true);
  let next = Placement.apply(c, state, ["t1", "t4"], now);
  assert.deepEqual(next.done, [], "nothing to recall yet");
  assert.ok(Placement.rows(next)[0].done);
  const brief = (id) => ({
    id,
    name: id,
    brief: true,
    requires: [],
    steps: [],
  });
  next.areas = [{ source: "p", lessons: [brief("t1"), brief("t4")] }];
  next = Placement.settle(Placement.settle(next, "t1"), "t4");
  assert.deepEqual(next.done, ["t1", "t4"]);
  // Weaker evidence is checked sooner.
  assert.ok(next.memory.t1.due < next.memory.t4.due);
  const back = Placement.restore(next, "t1");
  assert.deepEqual(back.done, ["t4"]);
  assert.ok(!back.memory.t1 && !back.skipped.t1 && !back.owls.cards.t1);
  assert.deepEqual(
    back.areas[0].lessons.map((t) => t.id),
    ["t4"],
  );
  const kept = Placement.confirm(next, "t4");
  assert.ok(!kept.skipped.t4 && kept.done.includes("t4"));
  // The other device learned something else in the meantime.
  const other = { ...next, done: [...next.done, "t5"] },
    merged = mergeProgress(
      { courses: [next] },
      { courses: [back] },
      { courses: [other] },
    );
  assert.deepEqual(merged.courses[0].done, ["t4", "t5"]);
});
