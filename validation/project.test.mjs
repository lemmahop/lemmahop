import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.state = {};
globalThis.persist = () => {};
globalThis.$ = () => ({});
globalThis.App = { redraw() {}, register() {} };
globalThis.LocalPython = {
  packages: () => [],
  looked: Promise.resolve(),
  kernel: () => fake(),
};
globalThis.fetch = async () => ({ ok: true, json: async () => ["numpy.whl"] });
globalThis.codeEditor = () => {};
let opened = [];
// Stands for Python: a cell prints itself, and "boom" stops with an error.
function fake(science) {
  let stop;
  const gone = new Promise(
    (_, no) => (stop = () => no(Error("Python stopped."))),
  );
  gone.catch(() => {});
  const k = {
    science,
    ran: [],
    stopped: 0,
    execute(code) {
      if (code === "None") return Promise.resolve({ text: "" });
      k.ran.push(code);
      if (code === "forever") return gone;
      if (code === "boom")
        return Promise.reject(
          Error(
            'Traceback\n  File "/lib/python3.13/site-packages/_pyodide/_base.py", line 1\n  File "<exec>", line 1\nNameError: boom',
          ),
        );
      return Promise.resolve({ text: code, png: code === "plot" ? "AA" : "" });
    },
    stop() {
      k.stopped++;
      stop();
    },
  };
  opened.push(k);
  return k;
}
globalThis.pythonKernel = fake;
for (const name of [
  "merge",
  "journey",
  "memory",
  "formula",
  "lesson",
  "languages",
  "courses",
  "task",
  "project",
])
  vm.runInThisContext(
    fs.readFileSync(new URL(`../ui/${name}.js`, import.meta.url), "utf8"),
  );
await CodeTask.looked;

const idea = {
    title: "Where my money goes",
    task: "Write a report.",
    kind: "code",
    steps: ["One", "Two", "Three"],
    starter: "x = 1",
  },
  start = () => Project.begin(Project.read(idea), []);

test("an idea is only taken when it is complete", () => {
  assert.equal(Project.problem(idea), "");
  for (const x of [
    null,
    { ...idea, title: " " },
    { ...idea, kind: "video" },
    { ...idea, steps: ["One"] },
    { ...idea, steps: ["One", 2, "Three"] },
    { ...idea, steps: "One" },
  ])
    assert.notEqual(Project.problem(x), "");
  assert.equal(Project.read({ ...idea, kind: "text" }).starter, undefined);
});
test("milestones that are met stay met, and the last one finishes the project", () => {
  const lessons = [{ id: "a", name: "Add up a list" }];
  let p = Project.judge(
    start(),
    {
      seen: "One works.",
      next: "Try two.",
      steps: [
        { step: 1, met: "yes", note: "ignored" },
        {
          step: 2,
          met: "partly",
          note: "Line 3 resets the total.",
          look_again: "add up a list",
        },
        {
          step: 3,
          met: "no",
          note: "Not there.",
          look_again: "An invented lesson",
        },
      ],
    },
    lessons,
  );
  assert.deepEqual(
    p.steps.map((s) => s.done),
    [true, false, false],
  );
  assert.deepEqual(
    p.steps.map((s) => s.lesson),
    [undefined, "a", undefined],
  );
  assert.equal(p.steps[0].note, undefined);
  assert.equal(p.finished, undefined);
  p = Project.judge(p, {
    seen: "x",
    next: "",
    steps: [1, 2, 3].map((step) => ({ step, met: step === 1 ? "no" : "yes" })),
  });
  assert.ok(p.steps.every((s) => s.done && !s.note) && p.finished);
  // Taking one back opens it again.
  assert.equal(
    Project.settle({
      ...p,
      steps: p.steps.map((s, i) => ({ ...s, done: i > 0 })),
    }).finished,
    undefined,
  );
});
test("the notebook that is shown is the last one, or the starter", () => {
  const p = start();
  assert.equal(Project.cells({}, p)[1].source, "x = 1");
  assert.match(Project.cells({}, p)[0].source, /Write a report\.\n\n- One/);
  const mine = [{ cell_type: "code", source: "y" }];
  assert.equal(
    Project.cells(
      { notebooks: { ["project-" + p.id]: [{ cells: [] }, { cells: mine }] } },
      p,
    ),
    mine,
  );
});
test("a notebook runs from the top until the first error", async () => {
  opened = [];
  const out = await CodeTask.play(["a", "plot", "boom", "b"]);
  assert.deepEqual(out.slice(0, 2), [
    { printed: "a" },
    { printed: "plot", plot: "a plot was drawn" },
  ]);
  assert.equal(out.length, 3);
  assert.match(out[2].error, /NameError: boom/);
  assert.doesNotMatch(out[2].error, /_pyodide/);
  assert.deepEqual(
    [opened.length, opened[0].stopped > 0, opened[0].ran.length],
    [1, true, 3],
  );
  assert.ok((await CodeTask.play(["x".repeat(9000)]))[0].printed.length < 3000);
});
test("an endless notebook ends, and stopping works", async () => {
  const [out] = await CodeTask.play(["forever"], { seconds: 0.05 });
  assert.equal(out.error, "Stopped after 0.05 seconds.");
  const control = new AbortController();
  setTimeout(() => control.abort(), 20);
  assert.match(
    (await CodeTask.play(["forever"], { signal: control.signal }))[0].error,
    /stopped/,
  );
});
test("imports decide where a notebook runs", () => {
  for (const [code, want] of [
    ["print(1)", "plain"],
    ["import math, json", "plain"],
    ["import numpy as np", "science"],
    ["import json, pandas as pd", "science"],
    ["def f():\n    from sklearn.svm import SVC", "science"],
    ["# import numpy", "plain"],
    ["text = 'numpy'", "plain"],
    // Not here at all. The run shows Python's own message.
    ["import torch", "plain"],
  ])
    assert.equal(CodeTask.needs(code), want, code);
});
test("two devices keep what each of them reached", () => {
  const p = start(),
    course = (project) => ({
      courses: [
        { id: "c", name: "C", pages: [], done: [], areas: [], project },
      ],
    }),
    done = (i, more) => ({
      ...p,
      ...more,
      steps: p.steps.map((s, j) => (i.includes(j) ? { ...s, done: true } : s)),
    }),
    both = (l, r, b = p) =>
      mergeProgress(course(b), course(l), course(r))?.courses[0].project;
  assert.deepEqual(
    both(done([0]), done([1])).steps.map((s) => s.done),
    [true, true, false],
  );
  const seen = (time) => ({ look: { time, seen: "s" + time, next: "" } });
  assert.equal(both(done([0], seen(1)), done([1], seen(2))).look.seen, "s2");
  assert.equal(
    both(done([0, 1, 2], { finished: 5 }), done([0, 1, 2], { finished: 3 }))
      .finished,
    3,
  );
  // Two different projects do not mix.
  const other = { ...start(), title: "Other", time: p.time + 1 };
  assert.deepEqual(both(p, other, undefined), other);
  assert.deepEqual(both(other, p, undefined), other);
});
