import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { load, script } from "./page.mjs";
globalThis.codeEditor = globalThis.pythonKernel = () => {};
globalThis.localStorage = { getItem: () => "", setItem() {} };
await load(
  "words",
  "formula",
  "journey",
  "cloud",
  "languages",
  "plugins",
  "task",
  "shapes",
  "lesson",
);
const f = (text, values = {}) =>
  Formula.compile(text, Object.keys(values))(values);

test("formulas follow the usual order of operations", () => {
  assert.equal(f("-2^2"), -4);
  assert.equal(f("2^3^2"), 512);
  assert.equal(f("8/2/2"), 2);
  assert.equal(f("2x + 3(x - 1)", { x: 2 }), 7);
  assert.equal(f("choose(5, 2)"), 10);
  assert.equal(f("if(x > 1, 5, 7)", { x: 0 }), 7);
  assert.ok(
    Math.abs(f("exp(-x^2/(2*s^2))/(s*sqrt(2*pi))", { x: 0, s: 1 }) - 0.39894) <
      1e-4,
  );
});
test("formulas cannot reach anything but arithmetic", () => {
  for (const bad of [
    "alert(1)",
    "x.y",
    "constructor",
    "constructor(1)",
    "toString()",
    "2+",
    "(2",
    "a",
    "1;2",
    "[1]",
    "`x`",
    "",
  ])
    assert.throws(() => Formula.compile(bad), bad);
  assert.throws(() => Formula.compile("1+".repeat(200) + "1"));
});
test("numbers can be typed the way learners write them", () => {
  const same = [
    ["3/8", 0.375],
    ["37.5%", 0.375],
    ["0,375", 0.375],
    [".375", 0.375],
    ["1,200", 1200],
    ["1.200,5", 1200.5],
    ["−4", -4],
    ["1 000", 1000],
  ];
  for (const [text, value] of same)
    assert.equal(Lesson.parseNumber(text), value, text);
  assert.ok(Number.isNaN(Lesson.parseNumber("two")));
  const q = {
    kind: "number",
    answer: 37.5,
    unit: "%",
    tolerance: 0.1,
    why: "yes",
    traps: [{ value: 62.5, why: "That is the other part." }],
  };
  for (const text of ["37.5", "3/8", "0.375", "37,5 %"])
    assert.equal(Lesson.grade(q, text).right, true, text);
  assert.equal(Lesson.grade(q, "62.5").why, "That is the other part.");
  assert.equal(Lesson.grade(q, "abc").invalid, true);
  const euro = { kind: "number", answer: 1.2, why: "" };
  assert.equal(Lesson.grade(euro, "1,200").right, true);
  assert.equal(
    Lesson.grade({ kind: "number", answer: 1200, why: "" }, "1,200").right,
    true,
  );
});
test("each kind of check is graded", () => {
  const order = { kind: "order", items: ["a", "b", "c"], why: "w" };
  assert.equal(Lesson.grade(order, [0, 1, 2]).right, true);
  assert.deepEqual(Lesson.grade(order, [1, 0, 2]).wrong, [0, 1]);
  const sort = {
    kind: "sort",
    bins: ["x", "y"],
    items: [
      { text: "1", bin: 0 },
      { text: "2", bin: 1, why: "because" },
      { text: "3", bin: 0 },
    ],
    why: "w",
  };
  assert.equal(Lesson.grade(sort, [0, 1, 0]).right, true);
  assert.deepEqual(Lesson.grade(sort, [0, 0, 0]), {
    right: false,
    wrong: [1],
    why: "because",
  });
  const gap = {
    kind: "gap",
    prompt: "A ___ is a proven step.",
    accept: ["lemma", "helping theorem"],
    why: "w",
  };
  assert.equal(Lesson.grade(gap, " Lemma ").right, true);
  assert.equal(Lesson.grade(gap, "helping theoren").right, true);
  assert.equal(Lesson.grade(gap, "lemmas are").right, false);
  // Turkish has an İ and an ı, and not everybody types them.
  const turkish = { ...gap, accept: ["İstatistik", "sınıf"] };
  for (const said of ["istatistik", "İSTATİSTİK", "sinif", "SINIF"])
    assert.equal(Lesson.grade(turkish, said).right, true, said);
  assert.equal(
    Lesson.grade({ kind: "explain", answer: "model" }, "text").right,
    null,
  );
});
const bundled = (file) =>
  JSON.parse(
    fs.readFileSync(new URL(`../examples/${file}.json`, import.meta.url)),
  ).lessons;
// Every language the app has, except English.
const others = fs
  .readdirSync(new URL("../app/words/", import.meta.url))
  .map((f) => f.replace(".ts", ""));
const courses = [
  "lemmahop/steps",
  "lemmahop/own",
  "learning/learning",
  "chance/clues",
  "chance/examples",
];
test("every bundled lesson plays and starts with teaching", () => {
  for (const file of courses)
    for (const name of [file, ...others.map((l) => `${file}.${l}`)])
      for (const l of bundled(name)) {
        const steps = Lesson.steps(l);
        assert.deepEqual(Lesson.issues(steps), [], l.name);
        assert.equal(steps[0].type, "text");
        assert.equal(steps.at(-1).kind, "explain");
        assert.ok(Lesson.cards(l).length >= 2);
      }
});
test("the bundled courses are the same in every language", () => {
  // What decides about progress and answers, without the words.
  const shape = (l) => ({
    id: l.id,
    needs: l.requires.length,
    steps: [...l.steps, ...l.cards].map((s) => [
      s.type,
      s.kind,
      typeof s.answer === "number" ? s.answer : undefined,
      s.correct,
      s.tolerance,
      s.solution,
      s.tests?.map((t) => [t.call, t.want]),
      s.items?.map((i) => i.bin),
      s.curves?.map((c) => c.y),
    ]),
  });
  for (const language of others)
    for (const file of courses) {
      const lessons = bundled(`${file}.${language}`),
        // A lesson can also need one from another path of its course.
        names = new Set(
          courses
            .filter((f) => f.split("/")[0] === file.split("/")[0])
            .flatMap((f) => bundled(`${f}.${language}`).map((l) => l.name)),
        );
      assert.deepEqual(lessons.map(shape), bundled(file).map(shape));
      for (const l of lessons)
        for (const need of l.requires) assert.ok(names.has(need), need);
    }
});
test("the course about the app calls every button by its name", async () => {
  // Bold words that are no buttons.
  const ideas = [
    "wrong",
    "forgetting curve",
    "What",
    "What for",
    "What do you know",
    "Enter",
    "A",
    "⋯",
  ];
  const bold = (value) =>
    [...JSON.stringify(value).matchAll(/\*\*(.+?)\*\*/g)].map((m) => m[1]);
  for (const language of others) {
    let words,
      found = 0;
    vm.runInNewContext(await script(["words/" + language]), {
      Words: { add: (_, list) => (words = list) },
    });
    for (const file of ["lemmahop/steps", "lemmahop/own"]) {
      const other = bold(bundled(`${file}.${language}`));
      bold(bundled(file)).forEach((name, i) => {
        if (ideas.includes(name)) return;
        for (const [k, part] of name.split(" → ").entries()) {
          if (part === "⚙") continue;
          assert.ok(Object.hasOwn(words, part), "No button says " + part);
          assert.equal(other[i].split(" → ")[k], words[part], language);
          found++;
        }
      });
    }
    assert.ok(found > 15);
  }
});
test("sentences are never cut inside a formula", () => {
  assert.deepEqual(
    Lesson.sentences("The chance was $P(A). B$ today! Is it 3.5 cm? Yes."),
    ["The chance was $P(A). B$ today!", "Is it 3.5 cm?", "Yes."],
  );
});
test("problems are reported in words a tutor can repair", () => {
  const found = Lesson.issues([
    {
      type: "check",
      kind: "choice",
      prompt: "Q",
      options: [{ text: "a" }, { text: "b" }],
      correct: 0,
      why: "w",
    },
    {
      type: "try",
      kind: "plot",
      x: [0, 1],
      y: [0, 1],
      sliders: [{ id: "a", label: "A", min: 0, max: 1, step: 0.1, value: 0.5 }],
      curves: [{ y: "q*x" }],
    },
    { type: "check", kind: "gap", prompt: "no gap", accept: ["x"], why: "w" },
  ]);
  assert.ok(found.some((x) => x.includes("Never open with a question")));
  assert.ok(found.some((x) => x.includes("explanation for each wrong option")));
  assert.ok(found.some((x) => x.includes("Unknown name")));
  assert.ok(found.some((x) => x.includes("exactly one ___")));
  assert.ok(found.some((x) => x.includes("End with an explain check")));
});
test("a right option that stands out by length is reported", () => {
  const check = (...texts) => ({
    type: "check",
    kind: "choice",
    prompt: "Why?",
    options: texts.map((text) => ({ text, why: "Because." })),
    correct: 0,
    why: "Because.",
  });
  const long =
    "Because the antibody only touches this one patch, which has not changed";
  assert.equal(
    Lesson.leaks([check(long, "It is bigger", "By luck")]).length,
    1,
  );
  assert.equal(Lesson.leaks([check("It is red", long, "By luck")]).length, 0);
});
test("a typo is forgiven, a different term is not", () => {
  const right = (word, said) =>
    Lesson.grade({ kind: "gap", accept: [word], why: "w" }, said).right;
  for (const said of ["photosynthesis", "photosyntesis", "photosynhtesis"])
    assert.ok(right("photosynthesis", said), said);
  for (const [a, b] of [
    ["unsupervised", "supervised"],
    ["covariance", "variance"],
    ["independent", "dependent"],
    ["hypertension", "hypotension"],
    ["exothermic", "endothermic"],
    ["absorption", "adsorption"],
  ]) {
    assert.ok(!right(a, b), a + " / " + b);
    assert.ok(!right(b, a), b + " / " + a);
  }
});
test("in code every sign of an answer counts", () => {
  const right = (accept, said, more) =>
    Lesson.grade(
      { kind: "gap", prompt: "a ___ b", accept, why: "w", ...more },
      said,
    ).right;
  for (const [word, said] of [
    ["&", " & "],
    ["`&`", "&"],
    ["&mut", "&mut"],
    ["=>", "=>"],
    ["::", "::"],
    ["**", "**"],
    ["well-known", "well known"],
    ["don't", "don’t"],
    ["**lemma**", "lemma"],
  ])
    assert.equal(right([word], said), true, word);
  for (const [word, said] of [
    ["&", "*"],
    ["&", ""],
    ["&", "::"],
    ["&mut", "mut"],
    ["<=", "<"],
    ["?", "!"],
  ])
    assert.equal(right([word], said), false, word + " / " + said);
  // Another accepted answer can be a word.
  assert.equal(right(["&", "ampersand"], "Ampersand"), true);
  const code = { prompt: "What is missing?", code: "let ___ n = 0;" };
  assert.equal(right(["mut"], "mut", code), true);
  assert.equal(right(["mut"], "Mut", code), false);
  assert.equal(right(["unwrap_or"], "unwrap or", code), false);
  assert.equal(right(["a + b"], "a+b", code), true);
  assert.equal(right(['"a"'], "“a”", code), true);
  const problem = (more) =>
    Lesson.problem({
      type: "check",
      kind: "gap",
      prompt: "What is missing?",
      code: "let ___ n = 0;",
      accept: ["mut"],
      why: "w",
      ...more,
    });
  assert.equal(problem({}), "");
  assert.match(problem({ code: "let n = 0;" }), /exactly one ___ in its code/);
  assert.match(problem({ prompt: "Fill ___ in." }), /only in the code/);
  assert.match(
    Lesson.asked({ kind: "gap", prompt: "What?", code: "f(___x)" }),
    /^What\?\n\n```\nf\(…x\)\n```$/,
  );
});
test("a line of an example has a text or a piece of code", () => {
  const problem = (...steps) => Lesson.problem({ type: "example", steps });
  assert.equal(problem({ code: "x = 1", text: "One." }, { code: "x" }), "");
  assert.equal(problem({ text: "One." }, { text: "Two.", ask: "Why?" }), "");
  assert.match(problem({ code: "x = 1" }, { ask: "Why?" }), /text or code/);
});
test("options may differ in a single symbol or in case", () => {
  const problem = (...options) =>
    Lesson.problem({
      type: "check",
      kind: "choice",
      prompt: "Which one is right?",
      why: "w",
      correct: 0,
      options: options.map((text) => ({ text, why: "x" })),
    });
  for (const pair of [
    ["$a < b$", "$a > b$"],
    ["$x = −1$", "$x = 1$"],
    ["Bb", "BB"],
  ])
    assert.doesNotMatch(String(problem(...pair) || ""), /identical/);
  assert.match(problem("The same.", "The  same"), /identical/);
});

// --- in a picture ---------------------------------------------------------------------
const box = (name, x, y, w, h) => ({
    name,
    outline: [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ],
    at: [x + w / 2, y + h / 2],
  }),
  heart = [
    box("heart", 0.1, 0.1, 0.8, 0.8),
    box("left ventricle", 0.5, 0.4, 0.2, 0.3),
    box("aorta", 0.4, 0.15, 0.2, 0.1),
  ],
  photo = {
    type: "figure",
    kind: "picture",
    picture: "p1",
    shows: "A heart.",
  };
test("a tap belongs to the smallest thing under it, or to what is very near", () => {
  const at = (x, y) => Shapes.hit(heart, [x, y])?.name;
  assert.equal(at(0.6, 0.5), "left ventricle");
  assert.equal(at(0.2, 0.8), "heart");
  assert.equal(at(0.89, 0.5), "heart");
  // Just beside the edge, because a finger is not a pen.
  assert.equal(at(0.915, 0.5), "heart");
  assert.equal(at(0.95, 0.5), undefined);
  // A shape with a hole at its side does not hold what lies in the gap.
  const u = {
    name: "u",
    at: [0.1, 0.5],
    outline: [
      [0, 0],
      [0.2, 0],
      [0.2, 0.8],
      [0.8, 0.8],
      [0.8, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
  };
  assert.equal(Shapes.holds(u.outline, [0.5, 0.4]), false);
  assert.equal(Shapes.holds(u.outline, [0.9, 0.4]), true);
});
test("tapping on something says what was hit instead", () => {
  const s = {
    type: "check",
    kind: "spot",
    prompt: "Tap on the part with the thickest wall.",
    figure: photo,
    target: "left ventricle",
    others: ["aorta"],
    marks: heart,
    why: "It pumps through the whole body.",
    hint: "It is on the right.",
  };
  assert.equal(Lesson.problem(s), "");
  assert.equal(Lesson.grade(s, [0.6, 0.5]).right, true);
  const wrong = Lesson.grade(s, [0.5, 0.2]);
  assert.equal(wrong.right, false);
  assert.match(wrong.why, /aorta.*on the right/);
  assert.equal(Lesson.grade(s, []).right, false);
  assert.equal(Lesson.said(s, [0.5, 0.2]), "aorta");
  assert.equal(Lesson.solution(s), "left ventricle");
  // Nobody can answer it if the place was never found.
  assert.ok(Lesson.problem({ ...s, marks: [heart[2]] }));
  assert.ok(Lesson.problem({ ...s, figure: undefined }));
});
test("marked places get their names", () => {
  const s = {
    type: "check",
    kind: "label",
    prompt: "Name the marked parts.",
    figure: photo,
    parts: ["heart", "left ventricle", "aorta"],
    extra: ["lung"],
    marks: heart,
    why: "…",
    hint: "Start with the largest.",
  };
  assert.equal(Lesson.problem(s), "");
  assert.equal(Lesson.grade(s, [0, 1, 2]).right, true);
  assert.deepEqual(Lesson.grade(s, [0, 3, 1]).wrong, [1, 2]);
  assert.deepEqual(Lesson.said(s, [0, 3, null]), [
    "heart: heart",
    "left ventricle: lung",
    "aorta: ?",
  ]);
  assert.ok(Lesson.problem({ ...s, extra: ["aorta"] }));
  assert.ok(Lesson.problem({ ...s, marks: heart.slice(1) }));
});
test("a guided look needs texts, and an outlined thing has to be found", () => {
  const tour = [{ text: "This is it.", show: ["aorta"] }];
  assert.equal(Lesson.problem({ ...photo, tour }), "");
  assert.ok(Lesson.problem({ ...photo, tour: [{ show: ["aorta"] }] }));
  const s = {
    type: "check",
    kind: "gap",
    prompt: "The ___ is outlined.",
    accept: ["aorta"],
    why: "…",
    hint: "…",
    figure: photo,
    point: ["aorta"],
  };
  assert.ok(Lesson.problem(s));
  assert.equal(Lesson.problem({ ...s, marks: heart }), "");
});
