// The plan of a day, and the weekly rhythm.
import assert from "node:assert/strict";
import test from "node:test";
globalThis.window = globalThis;
globalThis.state = { step: 0 };
globalThis.persist = () => {};
globalThis.App = { redraw() {}, go() {} };
window.bundledCourses = [];
for (const name of [
  "words",
  "formula",
  "lesson",
  "journey",
  "memory",
  "courses",
  "session",
])
  await import(`../ui/${name}.js`);

const DAY = 86400000;
const lesson = (id, more) => ({
  id,
  name: "Lesson " + id,
  body: ["One idea.", "It works like this.", "For example so."],
  question: "Which?",
  choices: ["a", "b", "c"],
  correct: 0,
  why: "Because.",
  hint: "Look.",
  recall: "What?",
  answer: "That.",
  ...more,
});
const course = (id, n, more = {}) => ({
  id,
  name: "Course " + id,
  pages: [],
  done: [],
  areas: [
    {
      source: id + "-path",
      name: "Path",
      lessons: Array.from({ length: n }, (_, i) => lesson(id + i)),
    },
  ],
  ...more,
});
const noon = +new Date(2026, 4, 13, 12); // a Wednesday
const learned = (c, id, days, now = noon) => ({
  ...Memory.rate(c, id, Memory.GOOD, now - days * DAY),
  done: [...c.done, id],
});

test("a new learner gets one lesson and nothing else", () => {
  const p = Session.plan([course("a", 3)], noon);
  assert.equal(p.recalls.length, 0);
  assert.deepEqual(p.lesson, { course: "a", lesson: "a0" });
  assert.equal(p.finished, false);
  assert.equal(p.items.length, 1);
});

test("fading ideas come before the new lesson and are mixed across courses", () => {
  let a = course("a", 4),
    b = course("b", 4);
  for (const i of [0, 1, 2]) a = learned(a, "a" + i, 4);
  for (const i of [0, 1]) b = learned(b, "b" + i, 4);
  const p = Session.plan([a, b], noon, 10);
  assert.equal(p.recalls.length, 5);
  assert.deepEqual(
    p.recalls.map((x) => x.course),
    ["a", "b", "a", "b", "a"],
  );
  assert.equal(p.items.at(-1).kind, "lesson");
});

test("after a break a day stays short and keeps what is still there", () => {
  let c = course("a", 40);
  for (let i = 0; i < 30; i++) c = learned(c, "a" + i, i < 15 ? 3 : 60);
  const p = Session.plan([c], noon, 10);
  assert.equal(p.recalls.length, 9);
  assert.equal(p.waiting, 21);
  const recent = new Set(Array.from({ length: 15 }, (_, i) => "a" + i));
  assert.ok(p.recalls.every((x) => recent.has(x.lesson)));
});

test("done work counts, and the day ends when nothing is left", () => {
  let c = course("a", 2);
  c = Journey.record({ ...c, done: ["a0"] }, "a0", true, "quiz");
  c = Memory.rate(c, "a0", Memory.GOOD);
  const p = Session.plan([c]);
  assert.equal(p.done.lessons, 1);
  assert.equal(p.finished, true);
  assert.deepEqual(p.more, { course: "a", lesson: "a1" });
  assert.equal(Session.upcoming([c]).days, 2);
});

test("a week counts at the goal, and a rest day breaks nothing", () => {
  const on = (...days) =>
    Object.fromEntries(
      days.map((d) => [
        Journey.day(new Date(2026, 4, d, 12)),
        { xp: 10, items: ["learn:x"] },
      ]),
    );
  // Weeks start on Monday 27 April, 4 May and 11 May 2026.
  const c = course("a", 1, {
    activity: {
      ...on(4, 5, 7, 10),
      ...on(11, 12),
    },
  });
  const r = Session.rhythm([c], 4, noon);
  assert.equal(r.days, 2);
  assert.equal(r.weeks, 1);
  assert.deepEqual(
    r.week.map((d) => d.on),
    [true, true, false, false, false, false, false],
  );
  assert.equal(
    r.week.findIndex((d) => d.now),
    2,
  );
  const full = course("a", 1, {
    activity: { ...on(4, 5, 7, 10), ...on(11, 12, 13) },
  });
  assert.equal(Session.rhythm([full], 3, noon).weeks, 2);
});

test("studying after midnight still belongs to the evening before", () => {
  const late = +new Date(2026, 4, 14, 1, 30);
  let c = course("a", 2);
  c = {
    ...c,
    done: ["a0"],
    evidence: {
      a0: [{ time: +new Date(2026, 4, 13, 22), result: true, type: "quiz" }],
    },
  };
  assert.equal(Session.done([c], late).lessons, 1);
  assert.equal(Session.done([c], +new Date(2026, 4, 14, 9)).lessons, 0);
});
