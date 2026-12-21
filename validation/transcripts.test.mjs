import test from "node:test";
import assert from "node:assert/strict";
globalThis.window = globalThis;
await import("../ui/transcripts.js");
await import("../ui/author.js");
const file = (name, text) => ({
  name,
  size: text.length,
  text: async () => text,
});
const vtt = `WEBVTT

00:00:02.100 --> 00:00:06.000 align:start
Two<00:00:02.500><c> coins</c> land on the table

00:00:06.000 --> 00:00:07.000
Two coins land on the table
The first coin shows a head

00:01:07.000 --> 00:01:12.000
The first coin shows a head
The second coin shows a tail`;
const plain =
  "Two coins land on the table The first coin shows a head The second coin shows a tail";
const timed = Transcripts.captions(vtt);
test("semester batch, rolling cues, matching copies and numeric order", async () => {
  const batch = Array.from({ length: 28 }, (_, i) => 28 - i).flatMap((n) => [
    file(n + ".en.txt", plain),
    file(n + ".en.vtt", vtt),
  ]);
  const rows = await Transcripts.prepare(batch);
  assert.equal(rows.length, 28);
  assert.equal(rows[1].name, "2.en.vtt");
  assert.equal(rows.at(-1).paired, "28.en.txt");
  assert.equal(
    timed,
    "[00:00:02] Two coins land on the table The first coin shows a head\n[00:01:07] The second coin shows a tail",
  );
  const different = await Transcripts.prepare([
    file("1.txt", "My own notes"),
    file("1.vtt", vtt),
  ]);
  assert.equal(different.length, 2);
  assert.throws(() => Transcripts.captions("WEBVTT\n"), /No timed/);
  assert.equal(
    Transcripts.captions("1\r\n00:00:00,500 --> 00:00:01,100\r\nHello"),
    "[00:00:00] Hello",
  );
});
const sample = {
  version: 1,
  name: "Flips",
  intro: "What can we infer from two coins?",
  lessons: [
    {
      name: "Observation",
      intro: "Count the tails.",
      explanation: "We record a single outcome for each coin.",
      example: "One head and one tail give two observations.",
      question: "How many tails?",
      choices: ["One", "Two", "Zero"],
      correct: 0,
      hint: "Check the second coin.",
      why: "Only the second coin shows a tail.",
      recall: "What did the second coin show?",
      answer: "A tail.",
      passage: 2,
      evidence: "The second coin shows a tail",
      diagram: ["Flip", "Observe", "Count"],
      refresher: { term: "Outcome", meaning: "What happened in a trial." },
    },
  ],
};
test("use numbered evidence, reject a mismatched attribution and invalid visual", async () => {
  const run = (data) =>
    planPaths(
      timed,
      [],
      async (prompt) => {
        const input = JSON.parse(prompt.split("\n").at(-1));
        assert.deepEqual(input.material[1], [
          2,
          "The second coin shows a tail",
        ]);
        if (input.paths) return JSON.stringify({ findings: [] });
        return JSON.stringify(
          input.path
            ? data
            : {
                paths: [
                  {
                    name: data.name,
                    concepts: data.lessons.map((t) => t.name),
                  },
                ],
              },
        );
      },
      () => {},
    );
  const [area] = await (await run(sample)).generate();
  assert.equal(area.lessons[0].reference, "00:01:07");
  assert.equal(area.lessons[0].diagram[2], "Count");
  assert.equal(area.lessons[0].evidence, undefined);
  const wrong = structuredClone(sample);
  wrong.lessons[0].passage = 1;
  await assert.rejects((await run(wrong)).generate(), /verify/);
  wrong.lessons[0].passage = 2;
  wrong.lessons[0].diagram = [{}];
  await assert.rejects((await run(wrong)).generate(), /diagram/);
});
test("long lecture reaches both ends in one request, with no summary", async () => {
  const transcript = "first " + "observations ".repeat(6600) + "last";
  let calls = 0;
  const stop = new Error("test complete");
  await assert.rejects(
    planPaths(
      transcript,
      Array(80).fill("a previous topic"),
      async (prompt) => {
        calls++;
        assert.ok(Buffer.byteLength(prompt) <= 99000);
        const input = JSON.parse(prompt.split("\n").at(-1));
        assert.equal(input.material.map((x) => x[1]).join(" "), transcript);
        throw stop;
      },
      () => {},
    ),
    (e) => e === stop,
  );
  assert.equal(calls, 1);
});

test("the checker replays tutor output and flags missing evidence and lectures", async () => {
  const fs = await import("node:fs"),
    os = await import("node:os"),
    path = await import("node:path"),
    { spawnSync } = await import("node:child_process");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lemmahop-check-"));
  const transcript = path.join(root, "01.vtt"),
    reply = path.join(root, "01-1.json"),
    plan = path.join(root, "01-plan.json"),
    review = path.join(root, "01-review.json");
  try {
    fs.writeFileSync(transcript, vtt);
    fs.writeFileSync(review, JSON.stringify({ findings: [] }));
    const data = structuredClone(sample);
    data.lessons.push({
      ...data.lessons[0],
      name: "Another observation",
      passage: 1,
      evidence: "Two coins land on the table",
    });
    fs.writeFileSync(
      plan,
      JSON.stringify({
        paths: [{ name: data.name, concepts: data.lessons.map((t) => t.name) }],
      }),
    );
    fs.writeFileSync(reply, JSON.stringify(data));
    const run = (n, ...options) =>
      spawnSync(
        process.execPath,
        [
          "validation/check.mjs",
          root,
          "--replies",
          root,
          "--expect",
          String(n),
          ...options,
        ],
        { encoding: "utf8" },
      );
    const result = run(1);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.equal(JSON.parse(result.stdout).rows[0].citations, 2);
    const reading = run(1, "--reading");
    assert.equal(reading.status, 0, reading.stderr);
    const lesson = JSON.parse(reading.stdout)[0].paths[0].lessons[0];
    assert.deepEqual(Object.keys(lesson).sort(), [
      "body",
      "diagram",
      "name",
      "question",
      "recall",
      "refresher",
    ]);
    assert.equal(lesson.body[2], sample.lessons[0].example);
    assert.equal(lesson.recall, sample.lessons[0].recall);
    data.lessons[0].evidence = "These six words are not actually present";
    fs.writeFileSync(reply, JSON.stringify(data));
    const rejected = run(2);
    assert.equal(rejected.status, 1);
    assert.match(rejected.stdout, /Cannot verify/);
    assert.match(rejected.stdout, /Missing lecture 2/);
  } finally {
    fs.unlinkSync(transcript);
    fs.unlinkSync(reply);
    fs.unlinkSync(plan);
    fs.unlinkSync(review);
    fs.rmdirSync(root);
  }
});

test("review findings reach writers, missing concepts stop acceptance, retry resumes", async () => {
  const paths = [
    { name: "First", concepts: ["A", "B", "C", "D"] },
    { name: "Next", concepts: ["E", "F", "G"] },
  ];
  const findings = ["Teach what the second coin means."];
  const writes = [];
  const result = await planPaths(
    timed,
    [],
    async (prompt) => {
      const data = JSON.parse(prompt.split("\n").at(-1));
      if (data.paths) {
        assert.deepEqual(data.paths, paths);
        return JSON.stringify({ findings });
      }
      if (!data.path) return JSON.stringify({ paths });
      assert.deepEqual(data.findings, findings);
      const { name, concepts } = data.path;
      writes.push(name);
      if (name === "Next")
        assert.deepEqual(data.earlierTopics, paths[0].concepts);
      const lessons = concepts.map((topic) => ({
        ...sample.lessons[0],
        name: topic,
      }));
      if (writes.length === 2) lessons.pop();
      return JSON.stringify({ ...sample, name, lessons });
    },
    () => {},
  );
  assert.deepEqual(writes, []);
  await assert.rejects(result.generate(), /did not match/);
  const completed = await result.generate();
  assert.deepEqual(
    completed.flatMap((p) => p.lessons.map((t) => t.name)),
    ["A", "B", "C", "D", "E", "F", "G"],
  );
  assert.deepEqual(writes, ["First", "Next", "Next"]);
});

test("keep the first occurrence across lectures and review only clean paths", async () => {
  const topic =
    "Relating positive definiteness of symmetric matrices to positive eigenvalues";
  const draft = { answers: [] };
  const paths = [
    { name: "First", concepts: ["Two coins"] },
    { name: "First (2)", concepts: ["A second idea"] },
  ];
  let calls = 0;
  const run = () =>
    planPaths(
      timed,
      [topic],
      async (prompt) => {
        calls++;
        if (calls === 1)
          return JSON.stringify({
            paths: [
              { name: "Recap", concepts: [topic] },
              { name: "First", concepts: ["Two coins", " two COINS "] },
              { name: "First", concepts: [topic, "A second idea"] },
            ],
          });
        assert.deepEqual(JSON.parse(prompt.split("\n").at(-1)).paths, paths);
        return '{"findings":[]}';
      },
      () => {},
      false,
      undefined,
      { draft, save: async () => {} },
    );
  assert.deepEqual((await run()).paths, paths);
  assert.deepEqual(draft.outline.paths, paths);
  assert.deepEqual((await run()).paths, paths);
  assert.equal(calls, 2);
});
test("a recap source can be skipped and resumed without another tutor call", async () => {
  const draft = { answers: [] };
  let calls = 0;
  for (let i = 0; i < 2; i++) {
    const plan = await planPaths(
      timed,
      ["Two coins"],
      async () => {
        calls++;
        return JSON.stringify({
          paths: [{ name: "Recap", concepts: ["two COINS"] }],
        });
      },
      () => {},
      false,
      undefined,
      { draft, save: async () => {} },
    );
    assert.deepEqual(await plan.generate(), []);
  }
  assert.equal(calls, 1);
});

test("a second outline can recover an empty first reply", async () => {
  const paths = [{ name: "Coins", concepts: ["Heads"] }];
  const replies = [{ paths: [] }, { paths }, { findings: [] }];
  const plan = await planPaths(timed, [], async () => JSON.stringify(replies.shift()), () => {});
  assert.deepEqual(plan.paths, paths);
  assert.equal(replies.length, 0);
});

test("a missing paths field or an empty goal cannot silently skip a source", async () => {
  for (const goal of [false, true]) {
    let calls = 0;
    await assert.rejects(
      planPaths(timed, [], async () => {
        calls++;
        return goal ? '{"paths":[]}' : '{}';
      }, () => {}, false, undefined, { goal }),
      goal ? /no path for this goal/ : /invalid outline/,
    );
    assert.equal(calls, 2);
  }
});

test("uses a concept for a missing title and keeps named concepts across a split", async () => {
  const concepts = Array.from({length: 7}, (_, i) => ({name: "Idea " + i}));
  const replies = [{paths: [{concepts}]}, {findings: []}];
  const plan = await planPaths(timed, [], async () => JSON.stringify(replies.shift()), () => {});
  assert.deepEqual(plan.paths.map(p => p.name), ["Idea 0", "Idea 6"]);
  assert.deepEqual(plan.paths.flatMap(p => p.concepts), concepts.map(c => c.name));
});

test("persistent invalid names leave usable concepts with a warning on resume", async () => {
  const draft = { answers: [] };
  const broken = {paths: [{name:"Coins", concepts:["Heads", null, "x".repeat(91)]}]};
  const replies = [broken, broken, {findings: []}];
  for (let i = 0; i < 2; i++) {
    const plan = await planPaths(timed, [], async () => JSON.stringify(replies.shift()), () => {}, false, undefined, { draft, save: async () => {} });
    assert.deepEqual(plan.paths[0].concepts, ["Heads"]);
    assert.match(plan.findings[0], /Partial outline/);
  }
  assert.equal(replies.length, 0);
});
