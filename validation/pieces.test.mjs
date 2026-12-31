// A program in pieces for a finger, and other ways to answer without a keyboard.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./page.mjs";
globalThis.codeEditor = globalThis.pythonKernel = () => {};
const kept = {};
globalThis.localStorage = {
  getItem: (k) => kept[k] ?? null,
  setItem: (k, v) => (kept[k] = v),
  removeItem: (k) => delete kept[k],
};
globalThis.matchMedia = () => ({ matches: finger });
let finger = true;
await load(
  "words",
  "formula",
  "cloud",
  "languages",
  "plugins",
  "task",
  "shapes",
  "lesson",
  "pieces",
  "ways",
);
const cut = (lang, starter, solution) => Pieces.of({ lang, starter, solution });

test("the pieces make exactly the solution again", () => {
  for (const [lang, starter, solution] of [
    [
      "python",
      "def mean(values):\n    ...",
      "def mean(values):\n    return sum(values) / len(values)",
    ],
    [
      "python",
      "import math\n\ndef f(d):\n    ...",
      "import math\n\ndef f(d):\n    return {k: v * -1 for k, v in d.items() if v != 0}",
    ],
    ["python", "", 'xs = [3, 1]\nxs.sort()\nprint(f"{xs[-1]} is", xs[1:])'],
    [
      "javascript",
      "function f(a) {\n  // ...\n}",
      "function f(a) {\n  const { x, ...rest } = a[0];\n  return Object.keys(rest).filter((k) => /^a b/.test(k) && !x?.y).map((k) => `${k} b`);\n}",
    ],
    [
      "rust",
      "fn long<'a>(a: &'a str, b: &'a str) -> &'a str {\n    // ...\n}",
      "fn long<'a>(a: &'a str, b: &'a str) -> &'a str {\n    if a.len() >= b.len() { a } else { b }\n}",
    ],
    [
      "rust",
      "",
      "fn f(v: &mut Vec<i32>) {\n    v.push('a' as i32);\n    println!(\"{}\", v.len());\n}",
    ],
  ]) {
    const plan = cut(lang, starter, solution);
    assert.ok(plan, solution);
    assert.equal(Pieces.text(plan, plan.right), solution);
    // Closed and opened again, everything lies where it was.
    assert.deepEqual(
      Pieces.rows(plan, solution).map((r) => r.map((i) => plan.pieces[i])),
      plan.right.map((r) => r.map((i) => plan.pieces[i])),
    );
    assert.ok(plan.pieces.length >= 3 && plan.pieces.length <= 13, solution);
  }
});
test("a short task is cut finely, a long one into its lines", () => {
  const short = cut(
    "python",
    "def mean(values):\n    ...",
    "def mean(values):\n    return sum(values) / len(values)",
  );
  assert.deepEqual(short.pieces, [
    "return",
    "sum(",
    "values",
    ")",
    "/",
    "len(",
    "values",
    ")",
  ]);
  assert.equal(short.lines[0].fixed, "def mean(values):");
  const long = cut(
    "python",
    "def count(xs, limit):\n    ...",
    "def count(xs, limit):\n    n = 0  # so far\n    # one after the other\n    for x in xs:\n        if x < limit:\n            n += 1\n    return n",
  );
  assert.deepEqual(long.pieces.slice(0, 5), [
    "n = 0",
    "for x in xs:",
    "if x < limit:",
    "n += 1",
    "return n",
  ]);
  // The mistakes people make lie between them.
  assert.deepEqual(long.pieces.slice(5), ["if x <= limit:", "n -= 1"]);
  assert.equal(long.lines[3].indent, " ".repeat(8));
});
test("what cannot be cut is typed", () => {
  assert.equal(cut("python", "x = 1\n...", "x = 1\nx"), null);
  assert.equal(cut("python", "", 'def f():\n    """Two\n    lines"""'), null);
  assert.equal(cut("javascript", "", "const a = `one\ntwo`;\nf(a, 1);"), null);
  const plan = cut("python", "", "xs = [3, 1]\nxs.sort()");
  assert.equal(Pieces.rows(plan, "xs = sorted([3, 1])"), null);
  assert.deepEqual(Pieces.rows(plan, "\n"), [[], []]);
});
test("statements stand in for an explanation", () => {
  const explain = {
    type: "check",
    kind: "explain",
    prompt: "Why?",
    answer: "Because.",
    points: ["a"],
    claims: [
      { text: "It is.", true: true },
      { text: "It was.", true: false, why: "It still is." },
      { text: "It stays.", true: true },
    ],
  };
  assert.equal(Lesson.problem(explain), "");
  const judged = Lesson.judged(explain);
  assert.equal(Lesson.problem(judged), "");
  assert.equal(Lesson.grade(judged, [0, 1, 0]).right, true);
  assert.deepEqual(Lesson.grade(judged, [0, 0, 0]), {
    right: false,
    wrong: [1],
    why: "It still is.",
  });
  assert.ok(Lesson.judging(judged, "[0,1,null]"));
  for (const text of ["", null, "[0,1]", "[a] thing", "It is."])
    assert.ok(!Lesson.judging(judged, text), String(text));
  assert.deepEqual(Lesson.said(explain, [0, 1, 0]).slice(0, 2), [
    "It is.: True",
    "It was.: Not true",
  ]);
  assert.equal(Lesson.said(explain, "It is."), "It is.");
  // One answer to everything asks for nothing.
  const all = explain.claims.map((x) => ({ ...x, true: true }));
  assert.equal(Lesson.judged({ ...explain, claims: all }), null);
});
test("nobody has to speak for an hour, and what fits a device is kept there", () => {
  const now = 1e12;
  assert.equal(Ways.quiet(now), false);
  Ways.hush(true, now);
  assert.equal(Ways.quiet(now + 59 * 60000), true);
  assert.equal(Ways.quiet(now + 61 * 60000), false);
  // A clock that was wrong does not make it quiet for years.
  assert.equal(Ways.quiet(now - 9e9), false);
  Ways.hush(false, now);
  assert.equal(Ways.quiet(now), false);
  assert.equal(Ways.tapping(), true);
  Ways.tap(false);
  assert.equal(Ways.tapping(), false);
  Ways.tap(true);
  finger = false;
  assert.equal(Ways.tapping(), false);
  finger = true;
});
