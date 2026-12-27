import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./page.mjs";
const DAY = 86400000,
  now = Date.now();
let all = [];
globalThis.Courses = {
  get: (id) => all.find((c) => c.id === id),
  all: () => all,
};
await load("words", "memory", "sure");

const recall = (days, result = true, more = {}) => ({
    time: now - days * DAY,
    type: "recall",
    result,
    g: result ? 3 : 1,
    ...more,
  }),
  course = (evidence, last = 9) => ({
    id: "x",
    done: ["a"],
    evidence: { a: evidence },
    memory: {
      a: {
        s: 9,
        d: 5,
        last: now - last * DAY,
        due: now,
        reps: 2,
        lapses: 0,
        top: 2,
      },
    },
  });

test("being sure and right lets an idea rest longer", () => {
  const c = course([recall(9)]),
    { good, easy } = Sure.stake(c, "a", now);
  assert.ok(easy > good);
  assert.equal(Sure.grade(c, "a", true), Memory.EASY);
  assert.equal(Sure.grade(c, "a", false), Memory.GOOD);
});
test("being sure and wrong costs one recall more, once", () => {
  const c = course([recall(9), recall(1, false, { u: 1 })], 1);
  assert.equal(Sure.stake(c, "a", now), null);
  assert.equal(Sure.grade(c, "a", false), Memory.HARD);
  c.evidence.a.push(recall(0, true, { g: 2 }));
  assert.equal(Sure.grade(c, "a", false), Memory.GOOD);
  // Wrong without a bet costs nothing more.
  assert.equal(Sure.grade(course([recall(1, false)]), "a", false), Memory.GOOD);
});
test("there is no bet twice on one day", () => {
  assert.equal(Sure.stake(course([recall(0)], 0), "a", now), null);
});
test("the record counts bets, right ones only without help", () => {
  const c = course([
    recall(200, true, { u: 1, g: 4 }),
    recall(20, true, { u: 1, g: 4 }),
    recall(10, true, { u: 1, g: 2 }),
    recall(5, false, { u: 1 }),
    recall(1),
  ]);
  assert.deepEqual(Sure.record([c], now), { n: 3, right: 1 });
});
test("the longest time is only told when it is longer than before", () => {
  const round = [{ course: "x", lesson: { id: "a" } }],
    since = now - 1000;
  all = [course([recall(60), recall(40), recall(0)])];
  assert.equal(Sure.longest(all, since), 20);
  assert.equal(Sure.best(round, since).days, 40);
  all = [course([recall(100), recall(40), recall(0)])];
  assert.equal(Sure.best(round, since), null);
  // Two weeks is where it begins to be worth a word, and a miss is none.
  all = [course([recall(10), recall(0)])];
  assert.equal(Sure.best(round, since), null);
  all = [course([recall(40), recall(0, false)])];
  assert.equal(Sure.best(round, since), null);
});
