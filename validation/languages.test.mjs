import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
globalThis.window = globalThis;
globalThis.codeEditor = globalThis.pythonKernel = () => {};
globalThis.fetch = async () => ({ ok: false });
// The learner's answer about the cloud, as the app stores it.
globalThis.localStorage = { getItem: () => "", setItem() {} };
for (const name of [
  "words",
  "formula",
  "journey",
  "cloud",
  "languages",
  "plugins",
  "plugins/rust",
  "task",
  "lesson",
])
  vm.runInThisContext(
    fs.readFileSync(new URL(`../ui/${name}.js`, import.meta.url), "utf8"),
  );

const code = "fn double(x: i32) -> i32 {\n    x * 2\n}\n",
  tests = [
    { call: "double(2)", want: "4" },
    { call: "double(0)", want: "0", why: "Zero stays zero." },
    { call: "double(-3)", want: "-6" },
  ],
  hex = (s) => Buffer.from(s).toString("hex"),
  reply = (out, more) => ({
    built: true,
    compiler: "",
    out,
    trouble: "",
    late: false,
    ...more,
  }),
  read = (r) => RustTasks.read(r, "ab", tests, 3);

test("the learner's code comes first, so line numbers stay right", () => {
  const source = RustTasks.harness(code, tests, "ab");
  assert.ok(source.startsWith(code.trimEnd()));
  assert.match(source, /; 3\] = \[/);
  for (const t of tests)
    assert.ok(source.includes(t.call) && source.includes(t.want));
});
test("results, prints and a program that stops in the middle", () => {
  const out = `running 1 test\ntest lemmahop_ab::check ... \n@ab begin\nhello\n\n@ab true ${hex("4")} ${hex("4")}\n\n@ab begin\n\n@ab panic 2 ${hex("attempt to multiply with overflow")}\n`;
  let r = read(
    reply(
      out +
        `\n@ab begin\n\n@ab false ${hex("6")} ${hex("-6")}\nok\n\ntest result: ok.`,
    ),
  );
  assert.deepEqual(
    r.results.map((x) => x.right),
    [true, false, false],
  );
  assert.deepEqual(r.results[1].error, {
    kind: "panic",
    text: "attempt to multiply with overflow",
    line: 2,
  });
  assert.deepEqual(
    [r.results[2].got, r.results[2].want, r.printed],
    ["6", "-6", "hello"],
  );
  // The stack was full in the third test, so it never reported.
  r = read(
    reply(`@ab begin\n@ab true 34 34\n@ab begin\n@ab true 34 34\n@ab begin\n`, {
      trouble: "thread 'x' has overflowed its stack",
    }),
  );
  assert.equal(r.results[2].error.kind, "RecursionError");
  // The code cannot pretend to be a result, because it does not know the mark.
  assert.equal(
    read(reply("@xy begin\n@xy true 34 34\n")).results[0].error.kind,
    "Crash",
  );
  r = read(reply(`@ab begin\n@ab panic 2 ${hex("not yet implemented")}\n`));
  assert.equal(r.results[0].none, true);
});
test("the compiler's first message, with its line", () => {
  const say = (line, id = "[E0382]") =>
    read({
      ...reply(""),
      built: false,
      compiler: `error${id}: use of moved value: \`v\`\n --> line:${line}:35\n  |\n2 | code\n\nerror: another one\n`,
    }).error;
  assert.deepEqual(
    [say(2).code, say(2).line, say(2).text],
    ["E0382", 2, "use of moved value: `v`"],
  );
  assert.ok(
    say(2).full.includes("--> line 2:35") && !say(2).full.includes("another"),
  );
  assert.match(CodeTask.explain(say(2), { lang: "rust" }), /moved before/);
  // Behind the learner's code are the hidden tests. Their lines are not shown.
  assert.deepEqual(
    [say(9).outside, say(9).line, say(9).full],
    [true, 0, undefined],
  );
  assert.match(CodeTask.explain(say(9), { lang: "rust" }), /Keep the name/);
  assert.equal(say(9, "").outside, undefined);
  assert.ok(CodeTask.own(say(2)), "A typing error is no attempt");
  assert.throws(
    () => read({ ...reply(""), built: false }),
    (e) => /no result/.test(e.plain),
  );
});
test("printed values are equal when only rounding differs", () => {
  for (const [a, b, want] of [
    ["0.15000000000000002", "0.15", true],
    ["[1.0, 2.5]", "[1.0, 2.5000000001]", true],
    ["Some(3)", "Some(3)", true],
    ["3.0", "3", true],
    ["1000000", "1000001", false],
    ["Some(3)", "None", false],
    ["[1, 2]", "[1, 2, 3]", false],
    ['"0.1500000000001"', '"0.15"', false],
    ["NaN", "0.0", false],
  ])
    assert.equal(RustTasks.near(a, b), want, a + " " + b);
});
test("one example is open, the others are hidden", () => {
  const step = { type: "check", kind: "code", tests },
    view = (...rights) =>
      CodeTask.view(step, { results: rights.map((right) => ({ right })) });
  assert.deepEqual(
    CodeTask.open(step).map((t) => t.call),
    ["double(2)"],
  );
  assert.equal(
    CodeTask.open({ tests: [tests[0], { ...tests[1], show: true }, tests[2]] })
      .length,
    2,
  );
  let v = view(true, false, true);
  assert.deepEqual([v.hidden, v.right, v.first.test.call], [2, 1, "double(0)"]);
  v = view(true, true, true);
  assert.deepEqual([v.right, v.first], [2, undefined]);
  // Pip knows as much about a run as the learner does.
  const said = JSON.stringify(
    CodeTask.brief(step, {
      results: [
        { right: true, got: "4" },
        { right: false, got: "1" },
        { right: false, got: "7" },
      ],
    }),
  );
  assert.ok(
    said.includes("double(0)") &&
      said.includes("0 of 2 pass") &&
      !said.includes("double(-3)"),
    said,
  );
});
test("a language runs where it can, and only with permission", () => {
  const step = (lang, more) => ({ type: "check", kind: "code", lang, ...more });
  assert.equal(CodeTask.where(step("javascript")), "page");
  assert.equal(CodeTask.where(step("js")), "page");
  assert.equal(CodeTask.where(step("cobol")), "");
  assert.deepEqual(
    [CodeTask.where(step("rust")), CodeTask.asks(step("rust"))],
    ["", true],
  );
  assert.deepEqual(
    [CodeTask.runs().includes("Rust"), Plugins.catalog(), Plugins.rules()],
    [
      false,
      [
        {
          id: "rust",
          if: "they learn to program in Rust",
          adds: "small Rust programs with the standard library",
        },
      ],
      [],
    ],
  );
  CloudRun.allow(false);
  assert.deepEqual(Plugins.catalog(), [], "Somebody who said no is not asked");
  assert.deepEqual(
    [CodeTask.where(step("rust")), CodeTask.asks(step("rust"))],
    ["", false],
  );
  CloudRun.allow(true);
  assert.match(CodeTask.runs(), /Rust programs/);
  assert.match(Plugins.rules()[0], /edition 2021/);
  assert.equal(CodeTask.where(step("rust")), "cloud");
  assert.ok(
    CodeTask.languages().includes("rust") &&
      CodeTask.languages().includes("javascript"),
  );
});
test("a generated task has a language and tests that prove something", () => {
  const task = (more) => ({
    type: "check",
    kind: "code",
    lang: "rust",
    prompt: "Double it.",
    starter: "fn double(x: i32) -> i32 {\n    todo!()\n}",
    solution: code,
    tests,
    why: "Twice.",
    ...more,
  });
  assert.equal(Lesson.problem(task()), "");
  assert.match(
    Lesson.problem(task({ lang: "cobol" })),
    /cannot run here: cobol/,
  );
  assert.match(Lesson.problem(task({ uses: ["serde"] })), /packages in Rust/);
  assert.match(
    Lesson.problem(task({ tests: [{ call: "double(2)", want: "double(2)" }] })),
    /calls double/,
  );
  assert.match(
    Lesson.problem(
      task({
        lang: "javascript",
        solution: "const double = (x) => x * 2;",
        tests: [{ call: "1", want: "double(1)" }],
      }),
    ),
    /calls double/,
  );
  assert.match(
    Lesson.problem(task({ tests: Array(15).fill(tests[0]) })),
    /1–14 tests/,
  );
  assert.match(Lesson.solution(task()), /^```rust\n/);
});
test("an add-on is one call, and only its own subject hears of it", async () => {
  let state = "none";
  Plugins.add({
    id: "chemistry",
    name: "Chemistry",
    about: "Build molecules.",
    when: "they learn chemistry",
    rules: "  With rdkit name every molecule.",
    looked: Promise.resolve(),
    state: () => state,
    open() {},
    python: { brings: ["rdkit"], packages: () => ["rdkit"], kernel: () => {} },
    languages: {
      smiles: {
        name: "SMILES",
        short: "smi",
        where: "page",
        run: async () => ({ error: null, results: [{ right: true }] }),
      },
    },
  });
  const task = { type: "check", kind: "code", uses: ["rdkit.Chem"] },
    word = { ...task, uses: [], lang: "smi", tests: [tests[0]] };
  await Plugins.looked();
  // Not possible on this device: nobody is told about it.
  assert.ok(!Plugins.catalog().some((x) => x.id === "chemistry"));
  assert.equal(Plugins.needed(task).id, "chemistry");
  state = "off";
  assert.ok(Plugins.catalog().some((x) => x.id === "chemistry"));
  assert.deepEqual([CodeTask.where(task), CodeTask.where(word)], ["", ""]);
  assert.equal(CodeTask.asks(task), false, "It has a setup, not a question");
  state = "on";
  assert.deepEqual(
    [CodeTask.where(task), CodeTask.where(word)],
    ["local", "page"],
  );
  assert.ok(CodeTask.packages().includes("rdkit"));
  assert.ok(Plugins.rules().some((x) => x.includes("rdkit")));
  assert.equal((await CodeTask.run(word, "C")).passed, true);
  // An add-on that this version of the app does not know is left out.
  assert.deepEqual(
    Plugins.known(["rust", "music", "rust", "chemistry"]).map((p) => p.id),
    ["rust", "chemistry"],
  );
});
