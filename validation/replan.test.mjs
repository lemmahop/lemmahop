import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./page.mjs";
globalThis.addEventListener = () => {};
globalThis.dispatchEvent = () => {};
globalThis.state = {};
globalThis.persist = () => {};
globalThis.App = { redraw() {} };
globalThis.Writer = {
  mine: (c) => c.plan.device === "d",
  missing: (c) =>
    c.plan.paths.flatMap((path) =>
      path.lessons
        .filter((t) => !Courses.find(c, t.id) && !c.skipped?.[t.id])
        .map((row) => ({ path, row })),
    ),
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
  "replan",
);

// Two paths. Lessons 1 to 3 are written, 4 to 7 are only planned.
const row = (n, ...needs) => ({
    id: "t" + n,
    name: "Idea " + n,
    can: "use idea " + n,
    needs: needs.map((x) => "Idea " + x),
  }),
  quiz = (time, more) => ({
    time,
    type: "quiz",
    result: true,
    n: 4,
    k: 3,
    ...more,
  });
const course = (more = {}) => ({
  id: "c",
  name: "C",
  pages: [],
  done: ["t1", "t2"],
  evidence: { t1: [quiz(1)], t2: [quiz(2)] },
  areas: [
    { source: "p", name: "P", lessons: [row(1), row(2, 1)] },
    { source: "q", name: "Q", lessons: [row(3, 2)] },
  ],
  plan: {
    device: "d",
    paths: [
      { id: "p", name: "P", lessons: [row(1), row(2, 1)] },
      {
        id: "q",
        name: "Q",
        lessons: [row(3, 2), row(4, 3), row(5, 4), row(6, 5), row(7, 6)],
      },
    ],
  },
  ...more,
});
const names = (c) => c.plan.paths.map((p) => p.lessons.map((t) => t.name)),
  needs = (c, name) =>
    c.plan.paths.flatMap((p) => p.lessons).find((t) => t.name === name).needs,
  change = (c, ...changes) => Replan.apply(c, Replan.read({ changes }, c));

test("the end of a path is a reason, once", () => {
  const c = course();
  assert.equal(Replan.due(c), "p");
  assert.equal(
    Replan.due({ ...c, plan: { ...c.plan, checked: { p: 5 } } }),
    "",
  );
  assert.equal(Replan.due(course({ done: ["t1"] })), "", "Not in the middle");
  // Another device plans, writing is paused, or nothing is left to change.
  for (const plan of [
    { device: "x" },
    { write: "paused" },
    { proposal: { changes: [] } },
    {
      paths: c.plan.paths.map((p) => ({
        ...p,
        lessons: p.lessons.slice(0, 2),
      })),
    },
  ])
    assert.equal(Replan.due({ ...c, plan: { ...c.plan, ...plan } }), "");
  assert.equal(
    Replan.due({ id: "x", name: "X", done: [] }),
    "",
    "No plan at all",
  );
});
test("three lessons in a row at the wrong pace are a reason as well", () => {
  const paced = (...p) => {
    const c = course();
    c.plan = { ...c.plan, checked: { p: 1.5 } };
    c.evidence = Object.fromEntries(
      p.map((x, i) => ["t" + i, [quiz(i + 2, x && { p: x })]]),
    );
    return Replan.due(c);
  };
  assert.equal(paced(1, 1, 1), "pace");
  assert.equal(paced(-1, -1, -1), "pace");
  assert.equal(paced(1, 1, -1), "");
  assert.equal(paced(1, 1, 0), "");
  assert.equal(paced(1, 1), "");
});
test("lessons are added, left out, changed and merged, and the rest follows", () => {
  const c = course(),
    next = change(
      c,
      {
        do: "add",
        lesson: 5,
        name: "Idea 3 again",
        can: "see it",
        needs: ["Idea 3", "Unknown"],
        why: "Missed.",
      },
      {
        do: "merge",
        lesson: 5,
        with: 6,
        name: "Idea 5 and 6",
        can: "do both",
        why: "Easy.",
      },
      { do: "drop", lesson: 4, why: "Known." },
    );
  assert.deepEqual(names(next), [
    ["Idea 1", "Idea 2"],
    ["Idea 3", "Idea 3 again", "Idea 5 and 6", "Idea 7"],
  ]);
  assert.deepEqual(needs(next, "Idea 3 again"), ["Idea 3"]);
  // Nothing points to a lesson that is gone, and nothing to itself.
  assert.deepEqual(needs(next, "Idea 5 and 6"), []);
  assert.deepEqual(needs(next, "Idea 7"), ["Idea 5 and 6"]);
  assert.equal(next.plan.paths[1].lessons[2].id, "t5");
  assert.equal(next.plan.paths[1].lessons[2].why, "Easy.");
  assert.deepEqual(names(c)[1].length, 5, "The course itself is untouched");
  const renamed = change(c, {
    do: "change",
    lesson: 6,
    name: "Harder",
    can: "more",
    why: "Easy.",
  });
  assert.deepEqual(needs(renamed, "Idea 7"), ["Harder"]);
  assert.deepEqual(
    names(
      change(c, { do: "add", name: "Last", can: "end", why: "Goal." }),
    )[1].at(-1),
    "Last",
  );
});
test("written and learned lessons stay, whatever the model says", () => {
  const c = course(),
    all = names(c);
  for (const x of [
    { do: "drop", lesson: 1, why: "x" },
    { do: "drop", lesson: 3, why: "x" },
    { do: "drop", lesson: 99, why: "x" },
    { do: "drop", lesson: 5 },
    { do: "change", lesson: 5, name: "No aim", why: "x" },
    { do: "merge", lesson: 5, with: 5, name: "a", can: "b", why: "x" },
    { do: "merge", lesson: 5, with: 2, name: "a", can: "b", why: "x" },
    { do: "burn", lesson: 5, why: "x" },
    null,
  ])
    assert.deepEqual(names(change(c, x)), all);
  assert.equal(Replan.read({}, c).length, 0);
  const many = Array.from({ length: 9 }, (_, i) => ({
    do: "add",
    name: "N" + i,
    can: "x",
    why: "x",
  }));
  assert.equal(Replan.read({ changes: many }, c).length, 4);
  // One lesson cannot be left out and changed at the same time.
  assert.equal(
    Replan.read(
      {
        changes: [
          { do: "drop", lesson: 5, why: "x" },
          { do: "merge", lesson: 6, with: 5, name: "a", can: "b", why: "x" },
        ],
      },
      c,
    ).length,
    1,
  );
});
test("a course that follows given material gets no lessons beside it", () => {
  const c = course();
  c.plan.paths[1].strict = true;
  assert.equal(
    Replan.read(
      { changes: [{ do: "add", name: "New", can: "x", why: "x" }] },
      c,
    ).length,
    0,
  );
  assert.equal(
    Replan.read({ changes: [{ do: "drop", lesson: 5, why: "x" }] }, c).length,
    1,
  );
});
test("a suggestion loses what was written in the meantime", () => {
  const c = course(),
    changes = Replan.read(
      {
        changes: [
          { do: "drop", lesson: 4, why: "x" },
          { do: "drop", lesson: 6, why: "x" },
        ],
      },
      c,
    ),
    later = {
      ...c,
      plan: { ...c.plan, proposal: { time: 1, seen: "s", changes } },
    };
  assert.equal(Replan.proposal(later).changes.length, 2);
  later.areas = [
    c.areas[0],
    { ...c.areas[1], lessons: [row(3, 2), row(4, 3)] },
  ];
  assert.deepEqual(
    Replan.proposal(later).changes.map((x) => x.lesson),
    ["t6"],
  );
  assert.deepEqual(names(Replan.apply(later, changes))[1], [
    "Idea 3",
    "Idea 4",
    "Idea 5",
    "Idea 7",
  ]);
  later.areas = [
    c.areas[0],
    { ...c.areas[1], lessons: [3, 4, 5, 6].map((n) => row(n)) },
  ];
  assert.equal(Replan.proposal(later), null);
  assert.equal(Replan.proposal(c), null);
});
test("what the learner says can change lessons that nobody has opened", () => {
  const c = course({ started: [] }),
    reply = {
      changes: [
        { do: "drop", lesson: 1, why: "x" },
        { do: "change", lesson: 3, name: "Harder", can: "more", why: "x" },
      ],
    };
  // Without their words, a lesson that is written stays.
  assert.equal(Replan.read(reply, c).length, 0);
  const changes = Replan.read(reply, c, true);
  assert.deepEqual(
    changes.map((x) => x.lesson),
    ["t3"],
  );
  const next = Replan.apply(c, changes, []);
  assert.equal(names(next)[1][0], "Harder");
  assert.deepEqual(
    Courses.lessons(next).map((t) => t.id),
    ["t1", "t2"],
  );
  // Written again as it was planned. What is learned or begun is never touched.
  assert.deepEqual(
    Courses.lessons(Replan.apply(c, [], ["t2", "t3"])).map((t) => t.id),
    ["t1", "t2"],
  );
  const begun = { ...c, started: ["t3"] };
  assert.equal(Replan.read(reply, begun, true).length, 0);
  assert.equal(Courses.lessons(Replan.apply(begun, [], ["t3"])).length, 3);
});
test("two devices keep the newer suggestion", () => {
  const plan = (proposal) => ({
      courses: [{ ...course(), plan: { device: "d", paths: [], proposal } }],
    }),
    merged = mergeProgress(
      plan(undefined),
      plan({ time: 1, changes: [] }),
      plan({ time: 2, changes: [] }),
    );
  assert.equal(merged.courses[0].plan.proposal.time, 2);
});
