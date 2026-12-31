// Which question brings an idea back.
import assert from "node:assert/strict";
import test from "node:test";
import { load } from "./page.mjs";
globalThis.state = { step: 0 };
globalThis.persist = () => {};
globalThis.App = { redraw() {}, go() {} };
globalThis.bundledCourses = [];
globalThis.CodeTask = { possible: (s) => s.kind !== "code" };
globalThis.Languages = { of: () => ({}), id: (x) => x };
await load(
  "words",
  "formula",
  "lesson",
  "journey",
  "memory",
  "courses",
  "shapes",
  "ways",
  "recall",
);

const DAY = 86400000,
  noon = +new Date(2026, 4, 13, 12);
const number = (prompt) => ({
    type: "check",
    kind: "number",
    prompt,
    answer: 2,
    why: "Two.",
  }),
  explain = (prompt) => ({
    type: "check",
    kind: "explain",
    prompt,
    answer: "So.",
    points: ["so"],
  }),
  gap = (prompt) => ({
    type: "check",
    kind: "gap",
    prompt: prompt + " ___",
    accept: ["two"],
    why: "Two.",
  });
const lesson = (id, more) => ({
  id,
  name: "Idea " + id,
  steps: [
    { type: "text", text: "One and one is two." },
    gap("In the lesson"),
    number("How much, in the lesson?"),
    explain("Why, in the lesson?"),
  ],
  cards: [explain("Why later?"), number("How many?"), gap("Later")],
  ...more,
});
const course = (t = lesson("a"), more = {}) => ({
  id: "c",
  name: "C",
  pages: [],
  done: [t.id],
  areas: [{ source: "p", name: "P", lessons: [t] }],
  ...more,
});
// The learner answers whatever comes, on the day it comes.
function answer(c, t, grade, time) {
  const pick = Recall.next(c, t);
  const now = Date.now;
  Date.now = () => time;
  try {
    c = Journey.record(
      Memory.rate(c, t.id, grade, time),
      t.id,
      grade > 1,
      "recall",
      undefined,
      undefined,
      { g: grade, q: pick.card },
    );
  } finally {
    Date.now = now;
  }
  return [c, pick];
}

test("a recall does not start with the question that ended the lesson", () => {
  const t = lesson("a"),
    pick = Recall.next(course(t), t);
  assert.equal(pick.step.prompt, "How many?");
  assert.equal(pick.unseen, true);
});
test("new questions come first, in changing forms, and nothing comes twice before all were asked", () => {
  const t = lesson("a");
  let c = course(t),
    pick;
  const prompts = [],
    kinds = [];
  for (let i = 0; i < 6; i++) {
    [c, pick] = answer(c, t, 3, noon + i * DAY);
    prompts.push(pick.step.prompt);
    kinds.push(pick.step.kind);
    assert.equal(pick.unseen, i < 3);
  }
  assert.equal(new Set(prompts).size, 6);
  assert.deepEqual(
    new Set(prompts.slice(0, 3)),
    new Set(t.cards.map((s) => s.prompt)),
  );
  for (let i = 1; i < 3; i++) assert.notEqual(kinds[i], kinds[i - 1]);
  // Then the one asked longest ago.
  assert.equal(Recall.next(c, t).step.prompt, prompts[0]);
});
test("neighbours in one round have different forms where they can", () => {
  const t = lesson("a");
  assert.equal(Recall.next(course(t), t, number("Before?")).step.kind, "gap");
  assert.equal(Recall.next(course(t), t, gap("Before")).step.kind, "number");
});
test("a skipped idea is first asked with a question that has a clear answer", () => {
  const t = lesson("a", { brief: true, cards: [explain("Why later?")] });
  assert.notEqual(Recall.next(course(t), t).step.kind, "explain");
});
test("a program that cannot run here is not asked", () => {
  const code = {
      type: "check",
      kind: "code",
      prompt: "Write `f`.",
      starter: "def f():\n    ...",
      solution: "def f():\n    return 1",
      tests: [{ call: "f()", want: "1" }],
      why: "So.",
    },
    t = lesson("a", { cards: [code] });
  assert.notEqual(Recall.next(course(t), t).step.kind, "code");
});
test("a missed idea is asked from another side in the same round", () => {
  const t = lesson("a"),
    missed = number("How many?"),
    second = Recall.again(course(t), t, missed);
  assert.equal(second.prompt, "In the lesson ___");
  // With nothing else to ask it is the same question.
  const bare = lesson("b", { steps: [t.steps[0], t.steps[3]] });
  assert.equal(Recall.again(course(bare), bare, missed), missed);
});
test("Pip is asked for a question when the last new one is gone, the day before", () => {
  const t = lesson("a");
  let c = course(t);
  for (let i = 0; i < 3; i++) {
    const { due } = Memory.get(c, "a");
    if (i) assert.deepEqual(Recall.wanted(c, due), [], "round " + i);
    [c] = answer(c, t, 3, noon + i * 20 * DAY);
  }
  const { due } = Memory.get(c, "a");
  assert.deepEqual(Recall.wanted(c, due - 3 * DAY), []);
  assert.deepEqual(Recall.wanted(c, due - DAY / 2), [t]);
  // The new one is next, once.
  c = Recall.keep(c, "a", number("From Pip?"), due - DAY / 2);
  assert.deepEqual(Recall.wanted(c, due), []);
  let pick;
  [c, pick] = answer(c, t, 3, due + 1);
  assert.equal(pick.step.prompt, "From Pip?");
  assert.notEqual(Recall.next(c, t).step.prompt, "From Pip?");
  assert.equal(Recall.lastKind(c, t), "number");
  assert.ok(Recall.asked(c, t).includes("From Pip?"));
  c = Recall.keep(c, "a", gap("Another"), due + DAY);
  assert.ok(Recall.asked(c, t).includes("From Pip?"));
  assert.equal(Recall.next(c, t).step.prompt, "Another ___");
});
test("after a miss there is a new question even if others are left", () => {
  const t = lesson("a");
  const [c] = answer(course(t), t, 1, noon);
  assert.deepEqual(Recall.wanted(c, noon + 60000), [t]);
});
test("a long break orders questions for one day only", () => {
  const many = Array.from({ length: 40 }, (_, i) =>
    lesson("t" + i, { cards: [] }),
  );
  let c = {
    ...course(),
    done: many.map((t) => t.id),
    areas: [{ source: "p", name: "P", lessons: many }],
  };
  for (const t of many) [c] = answer(c, t, 3, noon);
  assert.equal(Recall.wanted(c, noon + 200 * DAY).length, 12);
});
test("where nobody can speak, a question to tap comes before one to explain", () => {
  const t = {
      id: "h",
      name: "H",
      steps: [{ type: "text", text: "A." }, explain("Why?")],
      cards: [explain("Tell me."), number("How many?"), number("And now?")],
    },
    c = {
      id: "hush",
      areas: [{ source: "p", lessons: [t] }],
      evidence: { h: [{ type: "recall", q: 2, time: 1, result: true }] },
    };
  const before = Recall.next(c, t).step.kind;
  globalThis.matchMedia = () => ({ matches: true });
  globalThis.localStorage = {
    getItem: (k) =>
      k === "lemmahop-ways-quiet" ? String(Date.now() + 60000) : null,
  };
  assert.equal(before, "explain");
  assert.equal(Recall.next(c, t).step.kind, "number");
  delete globalThis.matchMedia;
});
