// Compares the lesson writer of this checkout with the one of an older checkout.
//   node validation/tutor-trials.mjs <old checkout> <output folder> [goal …]
// Both write the same idea with the same model through your Claude login. The
// older writer picks the idea, so the choice cannot favour the new one. Two
// models then judge the pair without knowing which is which, in both orders.
// This costs about ten requests per goal and is not part of `pnpm test`.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { load } from "./page.mjs";
globalThis.window = globalThis;
globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent ??= () => {};
globalThis.Travel = {
  local: () => false,
  transient: () => false,
  limit: () => 2,
  limited: (f) => f(),
};
const [old, out, ...given] = process.argv.slice(2);
if (!out) {
  console.error(
    "Usage: node validation/tutor-trials.mjs <old checkout> <output folder> [goal …]",
  );
  process.exit(2);
}
const goals = given.length
  ? given
  : [
      "Understand what a derivative is and use it",
      "How does TCP make a connection reliable when the network loses packets?",
      "Know when to use ser and when to use estar in Spanish",
      "Understand why inflation got out of hand in Germany in 1923",
    ];
// The older checkout still has plain scripts that put their parts on the window.
for (const file of ["scenes.js", "author.js"])
  await import(pathToFileURL(resolve(old, "ui", file)));
await load(
  "words",
  "formula",
  "languages",
  "plugins",
  "lesson",
  "tutor",
  "prompts",
);
mkdirSync(out, { recursive: true });

function ask(model, prompt, system) {
  return new Promise((done, fail) => {
    const p = spawn(
      "claude",
      [
        "-p",
        ...["--model", model, "--tools", "", "--no-session-persistence"],
        ...["--setting-sources", "", "--disable-slash-commands"],
        ...["--disallowedTools", "mcp__*", "--output-format", "text"],
        ...["--system-prompt", system || "You are a helpful tutor."],
      ],
      { cwd: tmpdir(), stdio: ["pipe", "pipe", "pipe"] },
    );
    let text = "",
      problem = "";
    p.stdout.on("data", (d) => (text += d));
    p.stderr.on("data", (d) => (problem += d));
    p.on("close", (code) => (code ? fail(Error(problem || text)) : done(text)));
    p.stdin.end(prompt);
  });
}
// The same plain layout for both, so that the format gives nothing away.
const letters = "abcdefgh";
function plain(steps, after) {
  const lines = [];
  for (const s of steps) {
    if (s.type === "check") {
      lines.push(
        (s.guess ? "GUESS BEFORE READING ON" : "QUESTION") + "\n" + s.prompt,
      );
      if (s.kind === "choice")
        s.options.forEach((o, i) =>
          lines.push(
            `  ${letters[i]}) ${o.text}${i === s.correct ? "  [correct]" : ""}${o.why ? "\n     shown when chosen: " + o.why : ""}`,
          ),
        );
      else {
        const { type, kind, prompt, why, hint, guess, ...rest } = s;
        lines.push("  " + JSON.stringify(rest));
      }
      if (s.hint) lines.push("  hint: " + s.hint);
      if (s.why) lines.push("  explanation afterwards: " + s.why);
    } else if (s.type === "text")
      lines.push((s.title ? s.title + "\n" : "") + s.text);
    else {
      const { type, ...rest } = s;
      lines.push(
        { try: "INTERACTIVE", figure: "FIGURE", example: "WORKED EXAMPLE" }[
          type
        ] +
          "\n" +
          JSON.stringify(rest),
      );
    }
  }
  lines.push("ASKED AGAIN DAYS LATER");
  for (const s of after)
    lines.push("  " + s.prompt + (s.answer ? "\n  answer: " + s.answer : ""));
  return lines.join("\n\n");
}
const oldSteps = (t) => [
  { type: "text", text: t.intro },
  { type: "text", text: t.explanation },
  ...(t.diagram ? [{ type: "figure", kind: "flow", items: t.diagram }] : []),
  ...(t.chart ? [{ type: "figure", ...t.chart }] : []),
  ...(t.experiment ? [{ type: "try", ...t.experiment }] : []),
  { type: "text", title: "Example", text: t.example },
  {
    type: "check",
    kind: "choice",
    prompt: t.question,
    options: t.choices.map((text, i) => ({ text, why: t.errors?.[i] })),
    correct: t.correct,
    hint: t.hint,
    why: t.why,
  },
];
function measure(steps) {
  const checks = steps.filter((s) => s.type === "check" && !s.guess),
    choices = checks.filter((s) => s.kind === "choice"),
    first = steps.findIndex((s) => s.type === "check"),
    words = (list) =>
      list
        .filter((s) => s.type === "text")
        .map((s) => s.text)
        .join(" ")
        .split(/\s+/).length;
  return {
    words: words(steps),
    wordsBeforeFirstQuestion: words(steps.slice(0, first)),
    questions: checks.length,
    kinds: new Set(checks.map((s) => s.kind)).size,
    longestIsCorrect:
      choices.filter((s) => {
        const n = s.options.map((o) => o.text.length);
        return n[s.correct] === Math.max(...n);
      }).length +
      " of " +
      choices.length,
  };
}
const judge = `You compare two lessons on the same idea for one adult who is new to the topic and learns alone with an app. Answer choices are shuffled in the app, and answers are hidden until the learner has replied. Judge how much a newcomer would understand and still be able to use next week. More text is no advantage by itself, and neither are more questions.
Check first whether every statement and every answer key is correct. Then compare: does the learner see why it is true, do the questions need thinking in new situations, does the feedback address the actual mistake, is anything used before it is explained, is the length bearable.
Return only JSON {"errors_a":["factual error or wrong key"],"errors_b":[],"understanding":"a|b|same","questions":"a|b|same","clarity":"a|b|same","better":"a|b|same","reason":"two sentences"}`;
async function trial(goal, i) {
  const stop = Symbol("stop");
  let path, first;
  const plan = await planPaths(
    goal,
    [],
    async (prompt) => {
      const text = await ask("opus", prompt);
      const data = (() => {
        try {
          return Tutor.parse(text);
        } catch {}
      })();
      if (data?.lessons?.[0]?.choices) {
        path = data;
        throw stop;
      }
      return text;
    },
    () => {},
    false,
    undefined,
    { goal: true },
  );
  await plan.generate().catch((e) => {
    if (!path) throw e;
  });
  first = path.lessons[0];
  const request = Prompts.lesson({
    course: goal,
    goal,
    path: path.name,
    name: first.name,
    can: undefined,
    before: [],
    after: path.lessons.slice(1).map((t) => t.name),
  });
  const raw = await ask(
    "opus",
    request.prompt +
      "\n\nReturn only one JSON object that follows this schema:\n" +
      JSON.stringify(request.schema),
    request.system,
  );
  writeFileSync(resolve(out, i + "-new-raw.txt"), raw);
  writeFileSync(resolve(out, i + "-old-raw.json"), JSON.stringify(path));
  const reply = Tutor.parse(raw);
  const a = {
      steps: oldSteps(first),
      after: [{ prompt: first.recall, answer: first.answer }],
    },
    b = { steps: reply.steps, after: reply.cards };
  const pair = [plain(a.steps, a.after), plain(b.steps, b.after)];
  writeFileSync(resolve(out, i + "-old.txt"), pair[0]);
  writeFileSync(resolve(out, i + "-new.txt"), pair[1]);
  const votes = await Promise.all(
    ["opus", "sonnet"].flatMap((model) =>
      [false, true].map(async (swap) => {
        const [x, y] = swap ? [pair[1], pair[0]] : pair;
        const v = Tutor.parse(
          await ask(
            model,
            `Goal: ${goal}\nIdea: ${first.name}\n\n<lesson_a>\n${x}\n</lesson_a>\n\n<lesson_b>\n${y}\n</lesson_b>`,
            judge,
          ),
        );
        const name = (k) =>
          k === "same" ? k : (k === "a") === swap ? "new" : "old";
        return {
          model,
          newFirst: swap,
          better: name(v.better),
          understanding: name(v.understanding),
          questions: name(v.questions),
          clarity: name(v.clarity),
          errorsOld: swap ? v.errors_b : v.errors_a,
          errorsNew: swap ? v.errors_a : v.errors_b,
          reason: v.reason,
        };
      }),
    ),
  );
  return {
    goal,
    idea: first.name,
    old: measure(a.steps),
    new: { ...measure(b.steps), issues: Lesson.issues(b.steps) },
    votes,
  };
}
const rows = await Promise.all(
  goals.map((goal, i) =>
    trial(goal, i + 1).catch((e) => ({ goal, error: String(e) })),
  ),
);
writeFileSync(resolve(out, "results.json"), JSON.stringify(rows, null, 1));
console.log(JSON.stringify(rows, null, 1));
