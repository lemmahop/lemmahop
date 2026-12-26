// Practice tools: what they are built from, how their code is prepared, and what comes
// back from the one who writes them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { load } from "./page.mjs";

globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent ??= () => {};
globalThis.Theme = { onChange() {} };
globalThis.Words = { language: "en" };
globalThis.tr = (parts, ...values) =>
  typeof parts === "string" ? parts : String.raw({ raw: parts }, ...values);
await load(
  "kit/parts",
  "kit/ui",
  "kit/examples",
  "tools",
  "toolsmith",
  "lesson",
  "merge",
);

test("numbers are written with their unit", () => {
  assert.equal(format(0.0153, "A"), "15.3 mA");
  assert.equal(format(4700, "Ω"), "4.7 kΩ");
  assert.equal(format(0, "V"), "0 V");
  assert.equal(format(-6, "V"), "−6 V");
  assert.equal(format(2.2e-7, "F"), "220 nF");
  assert.equal(number(1 / 0), "–");
});

test("equations have one solution or none", () => {
  const [x, y] = solve(
    [
      [2, 1],
      [1, -1],
    ],
    [5, 1],
  );
  assert.ok(Math.abs(x - 2) < 1e-9 && Math.abs(y - 1) < 1e-9);
  assert.equal(
    solve(
      [
        [1, 1],
        [2, 2],
      ],
      [1, 2],
    ),
    null,
  );
  // The first number may be zero.
  assert.deepEqual(
    solve(
      [
        [0, 1],
        [1, 0],
      ],
      [3, 4],
    ),
    [4, 3],
  );
});

test("everything that wires connect has one name", () => {
  const net = nets([
    { from: "A.0", to: "B.0" },
    { from: "C.0", to: "B.0" },
  ]);
  assert.equal(net("A.0"), net("C.0"));
  assert.notEqual(net("A.0"), net("A.1"));
});

test("a tile goes from one tray to another, and only where there is room", () => {
  const trays = [
      { id: "store", supply: true },
      { id: "line" },
      { id: "one", most: 1 },
      { id: "two", most: 2 },
    ],
    lists = { store: ["a", "b"], line: ["a", "b", "c"], one: ["x"], two: [] },
    go = (from, to) => moved(lists, trays, from, to);
  // Out of a supply comes one more, and what goes back is gone.
  assert.deepEqual(go(["store", 1], ["line", 0]), {
    ...lists,
    line: ["b", "a", "b", "c"],
  });
  assert.deepEqual(go(["line", 1], ["store", 0]), {
    ...lists,
    line: ["a", "c"],
  });
  assert.equal(go(["store", 0], ["store", 1]), null);
  // The place counts from before the tile was taken out.
  assert.deepEqual(go(["line", 0], ["line", 3]).line, ["b", "c", "a"]);
  assert.deepEqual(go(["line", 2], ["line", 0]).line, ["c", "a", "b"]);
  assert.equal(go(["line", 1], ["line", 2]), null);
  // Where only one fits, they change places.
  assert.deepEqual(go(["line", 1], ["one", 0]), {
    ...lists,
    line: ["a", "x", "c"],
    one: ["b"],
  });
  assert.deepEqual(go(["store", 0], ["one", 0]).one, ["a"]);
  assert.equal(
    moved({ ...lists, two: ["y", "z"] }, trays, ["line", 0], ["two", 0]),
    null,
  );
  assert.equal(go(["line", 9], ["two", 0]), null);
  assert.deepEqual(lists.line, ["a", "b", "c"]);
});

test("numbers are understood the way people type them", () => {
  for (const [text, n] of [
    ["1.5", 1.5],
    ["1,5", 1.5],
    ["−3", -3],
    ["1,234.5", 1234.5],
    ["1.234,5", 1234.5],
    ["1 000", 1000],
    ["1,000", 1000],
    ["1,000,000", 1000000],
    ["0,125", 0.125],
  ])
    assert.equal(typed(text), n, text);
  for (const text of ["", "-", ".", "five"])
    assert.ok(Number.isNaN(typed(text)));
});

test("a loop without an end is stopped, whatever it looks like", () => {
  const endless = [
    "for (;;) {}",
    "for (;;);",
    "while (true) x++",
    "do x++; while (true)",
    "for (const a of [1]) while (1) if (x) x = 2; else x = 3;",
    "const f = () => { return f() }; f()",
    "const o = { go() { return o.go() } }; o.go()",
  ];
  for (const code of endless) {
    let n = 0;
    assert.throws(
      () =>
        new Function("__tick", "let x = 1;" + guard(code))(() => {
          if (++n > 500) throw Error("stop");
        }),
      /stop/,
      code,
    );
  }
});

test("the guard changes nothing else", () => {
  const code = `let out = [], s = "for (;;) {}";
    for (let i = 0; i < 3; i++) if (i % 2) out.push(i); else { out.push(-i) }
    a: for (const x in { p: 1 }) { for (;;) { break a } }
    let k = 0; do k++; while (k < 4)
    const f = (x) => x * 2, g = (x) => ({ x }), h = function (x) { "use strict"; return x };
    class A { get v() { return 7 } static w() { return 8 } }
    return [out, s, k, f(2), g(3), h(4), new A().v, A.w()]`;
  const plain = new Function(code)(),
    guarded = new Function("__tick", guard(code))(() => {});
  assert.deepEqual(guarded, plain);
});

test("the guard leaves code alone that its parser does not know", () => {
  const code = `const a = [3, 1, 2];
    for (let i = 0; i < 2; i++) if (a[i] > a[i + 1]) { [a[i], a[i + 1]] = [a[i + 1], a[i]]; }
    const o = { l: 1, r: 2 }; [o.l, o.r] = [o.r, o.l];
    return [a, o]`;
  assert.deepEqual(
    new Function("__tick", guard(code))(() => {}),
    [[1, 2, 3], { l: 2, r: 1 }],
  );
});

test("a mistake in the code is named with its line", () => {
  assert.equal(unreadable("const a = 1;\nconst b = 2;"), "");
  assert.match(unreadable("const a = 1;\nconst b = = 2;"), /line 2: const b/);
});

test("the examples in the instructions can be read", () => {
  for (const text of [BEAM, WEB]) {
    const { code, guide, samples } = Toolsmith.read(text);
    assert.equal(unreadable(code), "");
    assert.ok(guide.length > 200 && samples.length === 2);
  }
});

const old = {
  code: "const a = 1;\nconst b = 2;\nconst c = 1;",
  guide: "G",
  samples: [{ setup: {}, goal: {}, solved: {}, wrong: [{}] }],
};
const edit = (before, after) =>
  `~~~edit\n<<<<<<< before\n${before}\n=======\n${after}\n>>>>>>> after\n~~~`;

test("a repair changes one place", () => {
  assert.equal(
    Toolsmith.read(edit("const b = 2;", "const b = 3;\nlet d;"), old).code,
    "const a = 1;\nconst b = 3;\nlet d;\nconst c = 1;",
  );
  // Several at once, one that only removes, and spaces that do not matter.
  assert.equal(
    Toolsmith.read(
      edit("const a = 1;  ", "const a = 5;") + "\n" + edit("const b = 2;", ""),
      old,
    ).code,
    "const a = 5;\n\nconst c = 1;",
  );
  // $& and the like are only letters.
  assert.match(
    Toolsmith.read(edit("const b = 2;", "x.replace(/a/, '$&$1')"), old).code,
    /'\$&\$1'/,
  );
  assert.throws(() => Toolsmith.read(edit("const x", "y"), old), /not in/);
  assert.throws(() => Toolsmith.read(edit("= 1;", "y"), old), /more than once/);
  assert.throws(() => Toolsmith.read("I changed it.", old), /blocks/);
  assert.equal(Toolsmith.read("~~~guide\nNew\n~~~", old).guide, "New");
});

test("a reply without a part, or with broken samples, goes back", () => {
  const js = "~~~js\ntool({})\n~~~\n",
    guide = "~~~guide\nG\n~~~\n",
    samples = (x) => `~~~samples\n${JSON.stringify(x)}\n~~~`,
    good = old.samples[0];
  assert.throws(() => Toolsmith.read(js), /guide/);
  assert.throws(() => Toolsmith.read(js + guide), /samples/);
  assert.throws(
    () => Toolsmith.read(js + guide + samples([good])),
    /at least two/,
  );
  assert.throws(
    () => Toolsmith.read(js + guide + samples([good, { ...good, wrong: [] }])),
    /Sample 2 .*wrong/,
  );
  assert.throws(
    () => Toolsmith.read(js + guide + "~~~samples\n[{]\n~~~"),
    /no valid JSON/,
  );
  const named = Toolsmith.read(
    "~~~name\nMy bench\nBuild a circuit.\n~~~\n" +
      js +
      guide +
      samples([good, good]),
  );
  assert.deepEqual([named.name, named.about], ["My bench", "Build a circuit."]);
});

test("a step in a tool has what the tool needs", () => {
  const task = {
    type: "check",
    kind: "tool",
    tool: "beam",
    prompt: "Bring it into balance.",
    setup: {},
    goal: {},
    solved: { at: [1] },
    why: "Both sides pull equally.",
  };
  assert.equal(Lesson.problem(task), "");
  assert.match(Lesson.problem({ ...task, goal: undefined }), /goal/);
  assert.match(Lesson.problem({ ...task, solved: "x" }), /solved/);
  assert.match(Lesson.problem({ ...task, tool: "" }), /id of a practice tool/);
  assert.match(
    Lesson.problem({ type: "figure", kind: "tool", tool: "beam", setup: [] }),
    /setup/,
  );
});

test("a lesson can only order something real", () => {
  const { wanted } = Toolsmith;
  assert.ok(wanted({ build: { name: "Bench", about: "", must: "Parts." } }));
  assert.ok(wanted({ build: { change: "bench-1", must: "A switch." } }));
  assert.ok(!wanted({ build: { name: "Bench" } }));
  assert.ok(!wanted({ build: "Bench" }) && !wanted({ steps: [] }));
});

for (const part of ["tools", "library"])
  test(`the ${part} of two devices come together`, () => {
    const one = (id, time) => ({ id, time, name: "v" + time }),
      course = (...all) => ({ courses: [{ id: "c", [part]: all }] }),
      merged = (b, l, r) =>
        mergeProgress(course(...b), course(...l), course(...r))
          .courses[0][part].map((t) => t.id + t.time)
          .sort();
    const [a, b, c] = [one("a", 1), one("b", 1), one("c", 1)];
    assert.deepEqual(merged([a], [a, b], [a, c]), ["a1", "b1", "c1"]);
    // Changed on both, the newer one counts. Changed and removed, it stays.
    assert.deepEqual(merged([a], [one("a", 5)], [one("a", 4)]), ["a5"]);
    assert.deepEqual(merged([a, b], [one("a", 5)], [b]), ["a5"]);
    assert.deepEqual(merged([a, b], [a], [a, b]), ["a1"]);
  });
