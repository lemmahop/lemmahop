import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./page.mjs";
await load("words", "memory");
const DAY = Memory.DAY,
  noon = +new Date(2026, 8, 14, 12);

// [grade, days since the last review, stability, difficulty], produced by
// ts-fsrs 6.0.1 with its default weights and fuzz disabled.
const reference = [
  [1, 0, 0.212, 6.4133],
  [2, 400, 3.7926, 7.6042],
  [3, 45, 23.5028, 7.5918],
  [3, 120, 88.7503, 7.5795],
  [4, 120, 267.3674, 6.7559],
  [3, 9, 278.9511, 6.7443],
  [3, 5, 285.4087, 6.7328],
  [3, 5, 291.8603, 6.7213],
  [3, 45, 346.2322, 6.7098],
  [3, 20, 370.8649, 6.6983],
  [3, 120, 501.2011, 6.6869],
  [4, 400, 1157.4822, 5.565],
];
test("memory follows the published FSRS-6 model", () => {
  let m = null;
  for (const [grade, days, s, d] of reference) {
    m = Memory.next(m, grade, days);
    assert.ok(Math.abs(m.s - s) / s < 1e-3, `stability ${m.s} ≈ ${s}`);
    assert.ok(Math.abs(m.d - d) < 1e-3, `difficulty ${m.d} ≈ ${d}`);
  }
});
test("recall is 90 % when an idea falls due and intervals grow", () => {
  assert.ok(Math.abs(Memory.curve(8.2956, 8.2956) - 0.9) < 1e-9);
  let c = { memory: {} },
    at = noon,
    gaps = [];
  for (let i = 0; i < 6; i++) {
    c = Memory.rate(c, "a", Memory.GOOD, at);
    gaps.push(Math.round((c.memory.a.due - at) / DAY));
    at = c.memory.a.due + 6 * 3600000;
  }
  assert.deepEqual(
    gaps,
    [...gaps].sort((a, b) => a - b),
  );
  assert.ok(gaps[0] <= 3 && gaps.at(-1) > 60, String(gaps));
});
test("one miss on a well known idea costs days, not the whole history", () => {
  // The earlier scheduler answered 1, 1, 1, 1, 1, 3, 8 after a single miss.
  let c = {
    memory: {
      a: {
        s: 30,
        d: 5,
        last: noon - 30 * DAY,
        due: noon,
        reps: 5,
        lapses: 0,
        top: 3,
      },
    },
  };
  c = Memory.rate(c, "a", Memory.AGAIN, noon);
  assert.equal(c.memory.a.lapses, 1);
  assert.equal(new Date(c.memory.a.due).getDate(), 15);
  const gaps = [];
  let at = c.memory.a.due + 5 * 3600000;
  for (let i = 0; i < 4; i++) {
    c = Memory.rate(c, "a", Memory.GOOD, at);
    gaps.push(Math.round((c.memory.a.due - at) / DAY));
    at = c.memory.a.due + 5 * 3600000;
  }
  // ts-fsrs 6.0.1 gives the same gaps when every review happens on its day.
  assert.deepEqual(gaps, [4, 8, 17, 32]);
  assert.ok(Memory.stage(c.memory.a) >= 3);
});
test("a night of sleep counts as a day, however few hours it had", () => {
  const evening = +new Date(2026, 8, 14, 22, 30),
    breakfast = +new Date(2026, 8, 15, 7, 0),
    late = +new Date(2026, 8, 15, 1, 0);
  const learned = Memory.advance(null, Memory.GOOD, evening);
  const next = Memory.advance(learned, Memory.GOOD, breakfast),
    same = Memory.advance(learned, Memory.GOOD, late);
  assert.ok(next.s > same.s * 1.3, `${next.s} after a night, ${same.s} before`);
  assert.equal(same.s, Memory.advance(learned, Memory.GOOD, evening + 60000).s);
});
test("who learns after midnight is asked on the same day as the evening before", () => {
  const evening = +new Date(2026, 4, 13, 23, 30),
    night = +new Date(2026, 4, 14, 0, 30);
  for (const grade of [Memory.AGAIN, Memory.HARD, Memory.GOOD, Memory.EASY])
    assert.equal(
      Memory.advance(null, grade, night).due,
      Memory.advance(null, grade, evening).due,
    );
  // The day also starts at four when the clocks change that night.
  for (const [month, day] of [
    [2, 29],
    [9, 25],
  ]) {
    const four = +new Date(2026, month, day, 4);
    assert.equal(Memory.morning(four, 0), four);
    assert.equal(
      Memory.morning(four - 1, 0),
      +new Date(2026, month, day - 1, 4),
    );
  }
});

test("courses from the earlier version keep their schedule", () => {
  const c = {
    done: ["a", "b"],
    owls: { cards: { a: { interval: 8, due: noon + 3 * DAY } } },
    evidence: { a: [{ time: noon - 5 * DAY, type: "recall", result: true }] },
  };
  const a = Memory.get(c, "a");
  assert.equal(a.due, noon + 3 * DAY);
  assert.equal(a.s, 8);
  // Learned but never scheduled: ask soon instead of never.
  assert.ok(Memory.due(Memory.get(c, "b"), noon));
  assert.equal(Memory.get(c, "missing"), null);
  // Both versions can continue from what this one writes.
  const next = Memory.rate(c, "a", Memory.GOOD, noon);
  assert.equal(next.owls.cards.a.due, next.memory.a.due);
  assert.ok(next.owls.cards.a.interval >= 8);
  assert.equal(c.memory, undefined, "the original course is not changed");
});
test("recalls recorded by the earlier version are replayed", () => {
  let c = Memory.rate({ evidence: {} }, "a", Memory.GOOD, noon);
  const before = Memory.get(c, "a");
  c = {
    ...c,
    evidence: { a: [{ time: noon + 4 * DAY, type: "recall", result: true }] },
  };
  const after = Memory.get(c, "a");
  assert.ok(after.s > before.s && after.due > before.due);
  // Events written by this version carry a grade and are already counted.
  c.evidence.a[0].g = 3;
  assert.deepEqual(Memory.get(c, "a"), before);
});
test("the forecast counts ideas that were never learned as unknown", () => {
  const c = Memory.rate({}, "a", Memory.EASY, noon);
  const f = Memory.forecast(c, [{ id: "a" }, { id: "b" }], noon);
  assert.equal(f.learned, 1);
  assert.ok(Math.abs(f.share - 0.5) < 0.01);
  assert.ok(Memory.forecast(c, [{ id: "a" }], noon + 60 * DAY).share < 0.85);
});

test("the first rating of a lesson starts from nothing", () => {
  const now = +new Date(2026, 4, 13, 12),
    done = {
      done: ["x"],
      evidence: { x: [{ time: now - 1000, type: "quiz", result: true }] },
    };
  const first = Memory.rate(done, "x", Memory.GOOD, now).memory.x;
  assert.deepEqual(first, Memory.advance(null, Memory.GOOD, now));
  // A lesson finished last week in an earlier version did have a first recall.
  done.evidence.x[0].time = now - 7 * Memory.DAY;
  assert.ok(Memory.rate(done, "x", Memory.GOOD, now).memory.x.s > first.s);
});
test("a lesson finished today in the earlier version waits until tomorrow", () => {
  const c = {
    done: ["a", "b"],
    evidence: { a: [{ time: Date.now(), type: "quiz", result: true }] },
  };
  assert.equal(Memory.due(Memory.get(c, "a")), false);
  assert.equal(
    Memory.due(Memory.get(c, "a"), Date.now() + 2 * Memory.DAY),
    true,
  );
  assert.equal(Memory.due(Memory.get(c, "b")), true);
});

test("a course decides how likely its recalls should succeed", () => {
  const rated = (retention, g = Memory.GOOD) =>
      Memory.rate({ retention }, "a", g, noon),
    gap = (c) => Math.round((Memory.get(c, "a").due - noon) / DAY);
  // The chance on the due day is the chosen one.
  for (const r of [0.85, 0.9, 0.95])
    assert.ok(Math.abs(Memory.curve(Memory.interval(100, r), 100) - r) < 0.002);
  assert.deepEqual(
    [0.95, 0.9, 0.85].map((r) => gap(rated(r, Memory.EASY))),
    [3, 8, 16],
  );
  assert.ok(Memory.firstYear(0.85) < Memory.firstYear(0.9));
  assert.ok(Memory.firstYear(0.9) < Memory.firstYear(0.95));
  // Unknown values count as the default.
  assert.equal(gap(rated(0.2)), gap(rated(undefined)));
});
test("changing the target moves dates at once, and back again", () => {
  const c = Memory.rate({}, "a", Memory.EASY, noon),
    before = Memory.get(c, "a"),
    fewer = { ...c, retention: 0.85 };
  assert.ok(Memory.get(fewer, "a").due > before.due + 6 * DAY);
  assert.equal(Memory.get(fewer, "a").s, before.s);
  assert.equal(Memory.get({ ...fewer, retention: 0.9 }, "a").due, before.due);
  // An idea rated under the other target follows as well.
  const rated = Memory.rate(fewer, "a", Memory.GOOD, noon + 8 * DAY),
    back = Memory.get({ ...rated, retention: 0.9 }, "a"),
    plain = Memory.get(Memory.rate(c, "a", Memory.GOOD, noon + 8 * DAY), "a");
  assert.equal(back.due, plain.due);
});
test("a missed idea comes back the next day whatever the target is", () => {
  for (const retention of [0.85, 0.9, 0.95]) {
    let c = Memory.rate({}, "a", Memory.EASY, noon);
    c = Memory.rate(c, "a", Memory.AGAIN, noon + 8 * DAY);
    const due = Memory.get({ ...c, retention }, "a").due;
    assert.equal(due, Memory.morning(noon + 8 * DAY, 1));
  }
  // Progress from an earlier version follows as well. A lesson that was only
  // finished there is still asked the next morning.
  const old = {
    retention: 0.85,
    done: ["a"],
    owls: { cards: { a: { interval: 8, due: noon + 3 * DAY } } },
  };
  assert.ok(Memory.get(old, "a").due > noon + 9 * DAY);
  const finished = {
    done: ["b"],
    evidence: { b: [{ time: noon, type: "quiz", result: true }] },
  };
  assert.equal(
    Memory.get({ ...finished, retention: 0.85 }, "b").due,
    Memory.get(finished, "b").due,
  );
});
