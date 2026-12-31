// What a lesson is. A lesson is a list of steps, and every step is plain data.
// Lessons written by earlier versions have no steps. They are translated here,
// so the player, the reviews and the tests only know one format.
//
//   text      one idea in at most a few sentences
//   figure    flow | bars | table | cases | code | scene | tool
//   try       plot | bars | cases | neighbors | tool, something to change and watch
//   example   a worked example that is uncovered line by line
//   check     choice | number | order | sort | gap | code | tool | spot | label | explain
//   do        something to try in the app itself, only in the course about it
import { Formula } from "./formula.ts";
import { Languages } from "./languages.ts";
import { Scenes } from "./scenes.ts";
import { Shapes } from "./shapes.ts";
import { Words, fold, tr } from "./words.ts";
import type {
  Bar,
  Check,
  ChoiceCheck,
  CodeTest,
  ExampleLine,
  ExplainCheck,
  LessonData,
  PlotStep,
  Slider,
  SortCheck,
  Step,
  TextStep,
  TryBarsStep,
} from "./types.ts";

const text = (v: unknown, max = 900) =>
  typeof v === "string" && v.trim().length > 0 && v.length <= max;
const list = (
  v: unknown,
  min: number,
  max: number,
  test: (x: any) => unknown,
) => Array.isArray(v) && v.length >= min && v.length <= max && v.every(test);
const number = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const plain = (s: unknown) =>
  fold(String(s).normalize("NFKC"))
    .replace(/[^\p{L}\p{N}.,%/+-]+/gu, " ")
    .trim();
// Keeps what tells formulas and symbols apart: a < b, −1, Bb and BB.
const exact = (s: unknown) =>
  String(s)
    .normalize("NFKC")
    .replace(/−/g, "-")
    .replace(/[\s$*`"“”„’'.,;:!?]+/g, "");
// Without the signs that only say how it is shown.
const bare = (s: unknown) =>
  String(s)
    .normalize("NFKC")
    .trim()
    .replace(/^(`+|\*\*|\$)(.+)\1$/s, "$2")
    .trim();
// In code every sign counts, and so does one that is the whole answer. In other
// words signs are only punctuation.
const signs = /[&*<>=|^~@#\\[\]{}_]|^[^\p{L}\p{N}]+$/u;
const asCode = (s: unknown) =>
  bare(s)
    .replace(/[“”„]/g, '"')
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, " ")
    .replace(/ ?([^\p{L}\p{N}_ ]) ?/gu, "$1");
const positional =
  /\b(?:all|none|both) of the above|\b(?:first|second|third|last|middle) (?:choice|option|answer)\b|\b(?:choice|option|answer) [ABCD]\b/i;

// --- rules --------------------------------------------------------------
// Returns every problem as a sentence. The writer sends these back to the
// tutor for a repair, and the tests run them over all bundled lessons.
type Choice = ChoiceCheck["options"][number];
type Rules = Record<string, (s: any) => string | boolean>;
const guided = (s: any) =>
  !s.tour ||
  list(
    s.tour,
    1,
    8,
    (x) => text(x?.text, 700) && list(x.show, 0, 6, (n) => text(n, 60)),
  );
const figures: Rules = {
  flow: (s) =>
    list(s.items, 2, 6, (x) => text(x, 90)) || "needs 2–6 short items",
  bars: (s) =>
    (list(
      s.bars,
      2,
      10,
      (b) => text(b?.label, 60) && number(b.value) && b.value >= 0,
    ) &&
      s.bars.some((b: Bar) => b.value > 0)) ||
    "needs 2–10 bars with a label and a value of at least 0",
  table: (s) =>
    (list(s.head, 2, 6, (x) => typeof x === "string" && x.length <= 60) &&
      list(s.rows, 1, 10, (r) =>
        list(
          r,
          s.head.length,
          s.head.length,
          (x) => typeof x === "string" && x.length <= 90,
        ),
      )) ||
    "needs a header and rows of the same width",
  cases: (s) => cases(s),
  code: (s) => text(s.code, 1400) || "needs code of up to 1,400 characters",
  original: (s) =>
    (text(s.shows, 1500) && list(s.from?.box, 4, 4, number) && guided(s)) ||
    "needs the number of a figure from the material and what it shows",
  picture: (s) =>
    (text(s.picture, 80) && text(s.shows, 1500) && guided(s)) ||
    "needs a picture from the library of the course",
  scene: (s) => !Scenes || Scenes.valid(s.scene) || "has an invalid drawing",
  tool: practice,
};
// The data for a practice tool. Whether it works there is tried out in tools.ts.
const LARGEST = 30000;
const data = (x: unknown) =>
  !!x &&
  typeof x === "object" &&
  !Array.isArray(x) &&
  JSON.stringify(x).length <= LARGEST;
function practice(s: any) {
  if (!text(s.tool, 80)) return "needs the id of a practice tool";
  if (s.setup !== undefined && !data(s.setup))
    return "needs its setup as an object, as the guide of the tool says";
  return (
    s.state === undefined ||
    data(s.state) ||
    "needs its state as an object, as the guide of the tool says"
  );
}
function cases(s: any) {
  const n = [s.both, s.onlyA, s.onlyB, s.neither];
  if (!n.every((v) => Number.isInteger(v) && v >= 0))
    return "needs whole numbers for both, onlyA, onlyB and neither";
  const total = n.reduce((a, b) => a + b, 0);
  if (total < 5 || total > 400) return "needs 5–400 cases in total";
  return (text(s.a, 40) && text(s.b, 40)) || "needs short names for a and b";
}
function sliders(s: any) {
  if (
    !list(
      s.sliders,
      1,
      3,
      (v) => /^[a-z][a-z0-9_]{0,9}$/i.test(v?.id || "") && text(v.label, 60),
    )
  )
    return "needs 1–3 sliders with an id and a label";
  for (const v of s.sliders) {
    if (
      ![v.min, v.max, v.step, v.value].every(number) ||
      v.min >= v.max ||
      v.step <= 0
    )
      return "slider " + v.id + " needs min < max, a step and a start value";
    if (v.value < v.min || v.value > v.max)
      return "slider " + v.id + " starts outside its range";
    if ((v.max - v.min) / v.step > 400)
      return "slider " + v.id + " has too many steps";
    if (
      v.stops &&
      !list(v.stops, 1, 7, (x) => number(x) && x >= v.min && x <= v.max)
    )
      return "slider " + v.id + " has stops outside its range";
  }
  if (
    new Set(s.sliders.map((v: Slider) => v.id.toLowerCase())).size !==
      s.sliders.length ||
    s.sliders.some((v: Slider) => /^x$/i.test(v.id))
  )
    return "slider ids must be unique and not x";
  return true;
}
// Compile every formula and sample it, so a typo is found before a lesson is
// shown and not while someone is moving the slider.
function formulas(s: any, rows: string[][], names: string[]) {
  const start = Object.fromEntries(
    s.sliders.map((v: Slider) => [v.id, v.value]),
  );
  for (const [label, source] of rows)
    try {
      const f = Formula.compile(source, names);
      const xs = names.includes("x")
        ? [0.13, 0.37, 0.5, 0.81].map((k) => s.x[0] + k * (s.x[1] - s.x[0]))
        : [0];
      if (!xs.some((x) => Number.isFinite(f({ ...start, x }))))
        return label + " has no finite value";
    } catch (error) {
      return label + " · " + (error as Error).message;
    }
  return true;
}
const tries: Rules = {
  plot(s) {
    const ok = sliders(s);
    if (ok !== true) return ok;
    for (const k of ["x", "y"])
      if (!list(s[k], 2, 2, number) || s[k][0] >= s[k][1])
        return "needs " + k + " as [low, high]";
    if (!list(s.curves, 1, 4, (c) => typeof c?.y === "string"))
      return "needs 1–4 curves";
    if (
      s.readouts &&
      !list(
        s.readouts,
        0,
        4,
        (r) => text(r?.label, 60) && typeof r.value === "string",
      )
    )
      return "readouts need a label and a formula";
    const names = s.sliders.map((v: Slider) => v.id);
    const a = formulas(
      s,
      s.curves.map((c: { y: string }, i: number) => ["curve " + (i + 1), c.y]),
      [...names, "x"],
    );
    return a === true
      ? formulas(
          s,
          (s.readouts || []).map((r: Bar<string>) => [r.label, r.value]),
          names,
        )
      : a;
  },
  bars(s) {
    const ok = sliders(s);
    if (ok !== true) return ok;
    if (
      !list(
        s.bars,
        2,
        8,
        (b) => text(b?.label, 40) && typeof b.value === "string",
      )
    )
      return "needs 2–8 bars with a label and a formula";
    return formulas(
      s,
      s.bars.map((b: Bar<string>) => [b.label, b.value]),
      s.sliders.map((v: Slider) => v.id),
    );
  },
  cases,
  neighbors: () => true,
  tool: practice,
};
const checks: Rules = {
  choice(s) {
    if (!list(s.options, 2, 5, (o) => text(o?.text, 220)))
      return "needs 2–5 options with text";
    if (!Number.isInteger(s.correct) || !s.options[s.correct])
      return "needs the index of the correct option";
    if (
      new Set(s.options.map((o: Choice) => exact(o.text))).size !==
      s.options.length
    )
      return "has two identical options";
    if (
      positional.test(
        [
          s.prompt,
          s.why,
          s.hint,
          ...s.options.map((o: Choice) => o.text + " " + (o.why || "")),
        ].join(" "),
      )
    )
      return "refers to the position of an option, but options are shuffled";
    if (
      !s.guess &&
      s.options.some(
        (o: Choice, i: number) => i !== s.correct && !text(o.why, 320),
      )
    )
      return "needs an explanation for each wrong option";
    return true;
  },
  number(s) {
    if (!number(s.answer)) return "needs a numeric answer";
    if (s.tolerance !== undefined && (!number(s.tolerance) || s.tolerance < 0))
      return "has an invalid tolerance";
    if (
      s.traps &&
      !list(s.traps, 0, 4, (t) => number(t?.value) && text(t.why, 320))
    )
      return "has an invalid trap";
    if (
      s.traps?.some((t: { value: number }) =>
        near(t.value, s.answer, s.tolerance),
      )
    )
      return "has a trap that equals the answer";
    return true;
  },
  order: (s) =>
    (list(s.items, 3, 7, (x) => text(x, 160)) &&
      new Set(s.items.map(plain)).size === s.items.length) ||
    "needs 3–7 different items in the correct order",
  sort(s) {
    if (!list(s.bins, 2, 3, (x) => text(x, 60))) return "needs 2–3 groups";
    if (
      !list(
        s.items,
        3,
        8,
        (x) => text(x?.text, 140) && Number.isInteger(x.bin) && s.bins[x.bin],
      )
    )
      return "needs 3–8 items, each with the index of its group";
    return (
      s.bins.every((_: string, i: number) =>
        s.items.some((x: { bin: number }) => x.bin === i),
      ) || "has an empty group"
    );
  },
  gap(s) {
    if (s.code !== undefined && !text(s.code, 600))
      return "needs a line of code";
    if (String(s.code ?? s.prompt).split("___").length !== 2)
      return s.code
        ? "needs exactly one ___ in its code"
        : "needs exactly one ___ in the sentence";
    if (s.code && s.prompt.includes("___"))
      return "needs its gap only in the code, not in the question";
    if (!list(s.accept, 1, 12, (x) => text(x, 60)))
      return "needs the accepted words";
    const rest = " " + plain(asked(s, " ")) + " ";
    return (
      !s.accept.some(
        (x: string) =>
          plain(x).length > 3 && rest.includes(" " + plain(x) + " "),
      ) || "gives the missing word away in the sentence"
    );
  },
  code(s) {
    if (!text(s.starter, 2000)) return "needs starter code";
    if (!text(s.solution, 4000)) return "needs a solution";
    const language = Languages.of(s);
    if (!language)
      return "has a language that cannot run here: " + String(s.lang);
    if (
      !list(
        s.tests,
        1,
        14,
        (t) =>
          text(t?.call, 300) &&
          text(t.want, 300) &&
          (!t.why || text(t.why, 320)),
      )
    )
      return "needs 1–14 tests, each with a call and the wanted value";
    // A test that calls the function on both sides proves nothing.
    for (const [, ...found] of s.solution.matchAll(language.functions)) {
      const name = found.find(Boolean);
      if (
        s.tests.some((t: CodeTest) =>
          new RegExp("\\b" + name + "\\(").test(t.want),
        )
      )
        return "has a test that calls " + name + " in the wanted value";
    }
    if (language.run && s.uses?.length)
      return "cannot use packages in " + language.name;
    return (
      !s.uses ||
      list(s.uses, 0, 5, (u) => /^[a-z][\w.]{0,40}$/i.test(u)) ||
      "has an invalid package name"
    );
  },
  tool(s) {
    const ok = practice(s);
    if (ok !== true) return ok;
    if (!data(s.goal))
      return "needs a goal as an object, as the guide of the tool says";
    return data(s.solved) || "needs “solved”, a state that reaches the goal";
  },
  spot: (s) =>
    (text(s.target, 60) && found(s, [s.target])) ||
    "needs a picture and the name of something in it as “target”",
  label: (s) =>
    (list(s.parts, 3, 8, (x) => text(x, 60)) &&
      new Set(names(s)).size === names(s).length &&
      found(s, s.parts)) ||
    "needs a picture and 3–8 different names of things in it as “parts”",
  explain: (s) =>
    (text(s.answer, 900) && list(s.points, 1, 5, (x) => text(x, 220))) ||
    "needs a model answer and 1–5 key points",
};
// Has the picture of this question everything that it asks for?
const found = (s: any, wanted: string[]) =>
  ["original", "picture"].includes(s.figure?.kind) &&
  wanted.every((name) =>
    s.marks?.some((m: any) => m?.name === name && Shapes.valid(m)),
  );
// Statements to judge instead of an answer in own words. Only if there are enough of
// them and not all have the same answer.
function judged(s: ExplainCheck): SortCheck | null {
  const { claims } = s;
  if (
    !list(
      claims,
      3,
      8,
      (x) =>
        text(x?.text, 260) &&
        typeof x.true === "boolean" &&
        (!x.why || text(x.why, 320)),
    ) ||
    new Set(claims!.map((x) => x.true)).size < 2
  )
    return null;
  return {
    type: "check",
    kind: "sort",
    prompt: s.prompt,
    ...(s.figure ? { figure: s.figure } : {}),
    ...(s.point ? { point: s.point, marks: s.marks } : {}),
    ...(s.code ? { code: s.code, lang: s.lang } : {}),
    bins: [tr("True"), tr("Not true")],
    items: claims!.map((x) => ({
      text: x.text,
      bin: x.true ? 0 : 1,
      ...(x.why ? { why: x.why } : {}),
    })),
    why: s.answer,
    ...(s.hint ? { hint: s.hint } : {}),
  };
}
// Whether a kept answer is one to these statements and no text.
function judging(s: SortCheck, kept?: string | null) {
  if (!kept?.startsWith("[")) return false;
  try {
    const all = JSON.parse(kept);
    return (
      Array.isArray(all) &&
      all.length === s.items.length &&
      all.every((x) => x === null || x === 0 || x === 1)
    );
  } catch {
    return false;
  }
}
// All names to choose from. They keep this order, because an answer counts by it.
const names = (s: { parts: string[]; extra?: string[] }) => [
  ...s.parts,
  ...(s.extra || []),
];
// What the page can notice by itself.
const deeds = ["pip", "word", "leave", "mind"];
function problem(s: any): string {
  if (!s || typeof s !== "object") return "is not a step";
  const said = (r: string | boolean) =>
    r === true ? "" : r || "is incomplete";
  if (s.type === "text")
    return text(s.text, 1400) ? "" : "needs text of up to 1,400 characters";
  if (s.type === "figure")
    return figures[s.kind]
      ? said(figures[s.kind](s))
      : "has an unknown figure kind";
  if (s.type === "try")
    return tries[s.kind]
      ? said(tries[s.kind](s))
      : "has an unknown experiment kind";
  if (s.type === "example")
    return list(
      s.steps,
      2,
      12,
      (x) =>
        (x?.code ? text(x.code, 700) : text(x?.text, 700)) &&
        (!x.text || text(x.text, 700)) &&
        (!x.ask || text(x.ask, 260)),
    )
      ? ""
      : "needs 2–12 lines with text or code";
  if (s.type === "do")
    return deeds.includes(s.kind) && text(s.text, 500) && text(s.done, 500)
      ? ""
      : "needs something to do that the app notices, and what it was good for";
  if (s.type === "check") {
    if (!text(s.prompt, 900)) return "needs a question";
    if (program(s) !== undefined && !text(s.code, 1500))
      return "needs its program as text of up to 1,500 characters";
    if (s.point?.length && !found(s, s.point))
      return "needs a picture in which “point” can be found";
    const r = checks[s.kind] ? said(checks[s.kind](s)) : "has an unknown kind";
    return (
      r ||
      (s.kind === "explain" || s.guess || text(s.why, 900) ? "" : "needs a why")
    );
  }
  return "has an unknown type";
}
// The program that a question is about. In a gap it is the place to write.
const program = (s: Check): string | undefined =>
  ["gap", "code"].includes(s.kind) ? undefined : (s.code ?? undefined);
const label = (s: any, i: number) =>
  "Step " + (i + 1) + " (" + [s?.type, s?.kind].filter(Boolean).join(" ") + ")";
function issues(steps: any): string[] {
  if (!Array.isArray(steps) || !steps.length)
    return ["The lesson has no steps."];
  const found: string[] = [];
  steps.forEach((s, i) => {
    const p = problem(s);
    if (p) found.push(label(s, i) + " " + p + ".");
  });
  const tests = steps.filter((s) => s?.type === "check" && !s.guess);
  if (steps[0]?.type !== "text")
    found.push("Start with a text step. Never open with a question.");
  if (tests.length < 2) found.push("Add at least two checks.");
  if (tests.at(-1)?.kind !== "explain" || steps.at(-1) !== tests.at(-1))
    found.push("End with an explain check, answered without looking back.");
  if (steps.length > 22) found.push("Use at most 22 steps.");
  return found;
}

// Models like to spell out the right option. Then its length gives it away.
// Worth a repair, but no reason to throw a lesson away.
function leaks(steps: Step[]): string[] {
  return steps.flatMap((s, i) => {
    if (s?.type !== "check" || s.kind !== "choice" || problem(s)) return [];
    const size = s.options.map((o) => plain(o.text).length),
      right = size[s.correct],
      next = Math.max(...size.filter((_, k) => k !== s.correct));
    return right > next * 1.35 && right - next > 14
      ? [
          "Step " +
            (i + 1) +
            ": The right option is clearly the longest, which gives it away. Shorten it or make the others as specific.",
        ]
      : [];
  });
}

// --- lessons from earlier versions --------------------------------------
// Cut between sentences, but never inside a formula.
function sentences(value: string) {
  const parts = [];
  let part = "",
    math = false;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c === "$" && value[i - 1] !== "\\") math = !math;
    part += c;
    if (
      !math &&
      /[.!?]/.test(c) &&
      /\s/.test(value[i + 1] || " ") &&
      /[\s\p{Lu}\d$“"]/u.test(value.slice(i + 1).trimStart()[0] || " ")
    ) {
      if (part.trim()) parts.push(part.trim());
      part = "";
    }
  }
  if (part.trim()) parts.push(part.trim());
  return parts;
}
function group(value: string, size: number) {
  const out: string[] = [];
  for (const s of sentences(value)) {
    if (out.length && out.at(-1)!.length + s.length < size)
      out[out.length - 1] += " " + s;
    else out.push(s);
  }
  return out;
}
const tryOf: Record<
  string,
  Omit<PlotStep, "type"> | Omit<TryBarsStep, "type">
> = {
  line: {
    kind: "plot",
    x: [-4, 4],
    y: [-6, 6],
    sliders: [
      {
        id: "a",
        label: "Slope",
        min: -2,
        max: 2,
        step: 0.1,
        value: 1,
        stops: [-1, 0, 1],
      },
    ],
    curves: [{ y: "a*x" }],
    readouts: [{ label: "Rise per step", value: "a" }],
  },
  quadratic: {
    kind: "plot",
    x: [-4, 4],
    y: [-6, 6],
    sliders: [
      {
        id: "a",
        label: "Coefficient",
        min: -2,
        max: 2,
        step: 0.1,
        value: 1,
        stops: [-1, 0, 1],
      },
    ],
    curves: [{ y: "a*x^2" }],
    readouts: [{ label: "Value at x = 1", value: "a" }],
  },
  gaussian: {
    kind: "plot",
    x: [-5, 5],
    y: [0, 1],
    sliders: [
      {
        id: "s",
        label: "Standard deviation σ",
        min: 0.4,
        max: 3,
        step: 0.1,
        value: 1,
        stops: [1, 2],
      },
    ],
    curves: [{ y: "exp(-x^2/(2*s^2))/(s*sqrt(2*pi))", fill: true }],
    readouts: [{ label: "Height of the peak", value: "1/(s*sqrt(2*pi))" }],
  },
  conditional: {
    kind: "bars",
    sliders: [
      {
        id: "n",
        label: "Cases that match both events",
        min: 0,
        max: 60,
        step: 1,
        value: 30,
        stops: [0, 30, 60],
      },
    ],
    bars: [
      { label: "P(both), out of all 100", value: "n/100" },
      { label: "P(Y given X), out of the 60 with X", value: "n/60" },
    ],
    max: 1,
  },
};
function explain(prompt: string, answer: string, hint?: string): ExplainCheck {
  const points = sentences(answer).slice(0, 4);
  return {
    type: "check",
    kind: "explain",
    prompt,
    answer,
    points: points.map((p) => p.slice(0, 220)),
    ...(hint ? { hint } : {}),
  };
}
function translate(t: LessonData): Step[] {
  const [intro = "", explanation = "", example = "", ...more] = t.body || [],
    steps: Step[] = [];
  const say = (value: string) =>
    group(value, 420).forEach((p) => steps.push({ type: "text", text: p }));
  say(intro);
  say(explanation);
  if (t.refresher) (steps.at(-1) as TextStep).remind = t.refresher;
  if (t.diagram) steps.push({ type: "figure", kind: "flow", items: t.diagram });
  const { chart } = t;
  if (chart)
    steps.push({
      type: "figure",
      kind: "bars",
      title: chart.title,
      unit: chart.unit,
      bars: chart.labels.map((l, i) => ({
        label: l,
        value: chart.values[i],
      })),
    });
  if (t.experiment && tryOf[t.experiment.kind])
    steps.push({
      type: "try",
      title: t.experiment.title,
      ...tryOf[t.experiment.kind],
    });
  if (t.question && example) {
    const lines = group(example, 150);
    steps.push(
      lines.length > 1
        ? { type: "example", steps: lines.map((l) => ({ text: l })) }
        : { type: "text", text: example, title: "Worked example" },
    );
  } else if (example) say(example);
  more.forEach(say);
  if (t.choices) steps.push(choice(t));
  else if (t.question)
    steps.push({
      type: "check",
      kind: "explain",
      prompt: t.question,
      answer: t.answer || t.body?.[1] || "",
      points: sentences(t.answer || t.body?.[1] || "")
        .slice(0, 3)
        .map((p) => p.slice(0, 220)),
    });
  if (t.recall && t.answer) steps.push(explain(t.recall, t.answer));
  return steps;
}
function choice(t: LessonData): ChoiceCheck {
  return {
    type: "check",
    kind: "choice",
    prompt: t.question!,
    options: t.choices!.map((c, i) => ({
      text: c,
      ...(i === t.correct
        ? {}
        : { why: t.errors?.[i] || t.hint || "Look at the example again." }),
    })),
    correct: t.correct!,
    why: t.why || t.answer || "",
    ...(t.hint ? { hint: t.hint } : {}),
    ...(positional.test([t.question, ...t.choices!, t.hint, t.why].join(" "))
      ? { fixed: true }
      : {}),
  };
}
const steps = (t: LessonData): Step[] =>
  Array.isArray(t.steps) && t.steps.length
    ? t.steps.filter((s) => !problem(s))
    : translate(t);

// Questions for later reviews. Free recall comes first because producing an
// answer keeps it longer than recognising one. Checks from the lesson follow.
function cards(t: LessonData): Check[] {
  const own = (t.cards || [])
    .filter((s) => s && !problem({ type: "check", ...s }))
    .map((s): Check => ({ type: "check", ...s }));
  const inside = steps(t).filter(
    (s): s is Check => s.type === "check" && !s.guess,
  );
  const recall = inside.filter((s) => s.kind === "explain"),
    rest = inside.filter((s) => s.kind !== "explain");
  const all = [...recall.slice(-1), ...own, ...rest, ...recall.slice(0, -1)];
  const seen = new Set<string>();
  return all.filter(
    (s) => !seen.has(plain(s.prompt)) && seen.add(plain(s.prompt)),
  );
}
// Reading at a calm pace plus time to think at every check.
function minutes(t: LessonData) {
  let words = 0,
    seconds = 0;
  for (const s of steps(t)) {
    if (s.type === "text") words += s.text.split(/\s+/).length;
    if (s.type === "example") {
      words += s.steps.reduce((n, x) => n + line(x).split(/\s+/).length, 0);
      seconds += s.steps.length * 4;
    }
    if (s.type === "figure") seconds += 10;
    if (s.type === "try") seconds += s.kind === "tool" ? 60 : 45;
    if (s.type === "do") seconds += 25;
    if (s.type === "check") {
      words += s.prompt.split(/\s+/).length;
      seconds += { explain: 50, code: 150, tool: 90 }[s.kind as string] || 25;
    }
  }
  return Math.max(2, Math.round(((words / 170) * 60 + seconds) / 60));
}

// --- grading ------------------------------------------------------------
function near(a: number, b: number, tolerance = 0) {
  return Math.abs(a - b) <= Math.max(tolerance, Math.abs(b) * 1e-6, 1e-9);
}
// 3/8, 37.5 %, 0,375 and .375 are the same number to a learner.
function parseNumber(value: unknown) {
  let s = String(value)
    .trim()
    .replace(/\s|_|’|'/g, "")
    .replace(/−/g, "-");
  if (!s) return NaN;
  const percent = s.endsWith("%");
  if (percent) s = s.slice(0, -1);
  if (/^-?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  else if (/^-?[1-9]\d{0,2}(\.\d{3})+,\d+$/.test(s))
    s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(",", ".");
  const fraction = s.match(/^(-?\d*\.?\d+)\/(\d*\.?\d+)$/);
  const n = fraction
    ? Number(fraction[1]) / Number(fraction[2])
    : /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)
      ? Number(s)
      : NaN;
  return percent ? n / 100 : n;
}
// One slip in a longer word is forgiven. Two would turn "unsupervised" into
// "supervised", and a different beginning is often a different term.
function typo(a: string, b: string) {
  if (b.length <= 5 || a.slice(0, 2) !== b.slice(0, 2)) return false;
  if (distance(a, b) <= 1) return true;
  const i = [...a].findIndex((x, n) => x !== b[n]);
  return (
    a.length === b.length &&
    a.slice(0, i) + a[i + 1] + a[i] + a.slice(i + 2) === b
  );
}
function distance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let last = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        last + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      last = keep;
    }
  }
  return row[b.length];
}
export interface Grading {
  // Null when a person or tutor must judge.
  right: boolean | null;
  why?: string;
  // The answer could not be read, so it does not count.
  invalid?: boolean;
  // The word is not right, but near.
  close?: boolean;
  // Which items are out of place.
  wrong?: number[];
}
function grade(s: Check, answer: any): Grading {
  if (s.kind === "choice")
    return answer === s.correct
      ? { right: true, why: s.why }
      : { right: false, why: s.options[answer]?.why || s.hint };
  if (s.kind === "number") {
    const raw = typeof answer === "number" ? answer : parseNumber(answer);
    if (!Number.isFinite(raw))
      return {
        right: false,
        invalid: true,
        why: "Enter a number, a fraction like 3/8 or a percentage.",
      };
    // Accept 37.5 for an answer in percent and 0.375 for 37.5 %.
    const forms = /%/.test((s.unit || "") + answer) ? [raw, raw * 100] : [raw];
    // 1,200 is 1.2 in half of Europe and 1200 elsewhere. Accept both.
    if (/^\s*-?[1-9]\d{0,2},\d{3}\s*$/.test(String(answer)))
      forms.push(Number(String(answer).replace(",", ".")));
    if (forms.some((n) => near(n, s.answer, s.tolerance)))
      return { right: true, why: s.why };
    const trap = s.traps?.find((t) =>
      forms.some((n) => near(n, t.value, s.tolerance)),
    );
    return {
      right: false,
      why:
        trap?.why ||
        s.hint ||
        "Not quite. Check each step of your calculation.",
    };
  }
  if (s.kind === "order") {
    const right = answer.every((v: number, i: number) => v === i);
    return {
      right,
      wrong: answer
        .map((v: number, i: number) => (v === i ? -1 : i))
        .filter((i: number) => i >= 0),
      why: right ? s.why : s.hint || "Some steps are out of place.",
    };
  }
  if (s.kind === "sort") {
    const wrong = s.items
      .map((x, i) => (answer[i] === x.bin ? -1 : i))
      .filter((i) => i >= 0);
    return {
      right: !wrong.length,
      wrong,
      why: wrong.length
        ? s.items[wrong[0]].why || s.hint || "Check the marked items again."
        : s.why,
    };
  }
  if (s.kind === "spot") {
    const other = Shapes.hit(s.marks || [], answer),
      target = s.marks?.find((m) => m.name === s.target),
      right =
        !!target && (other === target || Shapes.holds(target.outline, answer));
    return {
      right,
      why: right
        ? s.why
        : [
            other && tr`This is “${other.name}”.`,
            s.hint || (!other && tr("There is something else here.")),
          ]
            .filter(Boolean)
            .join(" "),
    };
  }
  if (s.kind === "label") {
    const wrong = s.parts
      .map((_, i) => (answer[i] === i ? -1 : i))
      .filter((i) => i >= 0);
    return {
      right: !wrong.length,
      wrong,
      why: wrong.length ? s.hint || "Check the marked names again." : s.why,
    };
  }
  if (s.kind === "gap") {
    const said = plain(bare(answer)),
      words = s.accept.map((x) => plain(bare(x))),
      right = s.accept.some((x, i) =>
        !bare(answer)
          ? false
          : s.code
            ? asCode(answer) === asCode(x)
            : signs.test(bare(x))
              ? asCode(answer).toLowerCase() === asCode(x).toLowerCase()
              : said === words[i] || typo(said, words[i]),
      );
    return {
      right,
      close:
        !right &&
        words.some(
          (x) => said.length > 2 && (x.includes(said) || said.includes(x)),
        ),
      why: right ? s.why : s.hint || "Think about the idea, not the wording.",
    };
  }
  return { right: null, why: s.kind === "explain" ? s.answer : undefined };
}
// A number the way the learner would type it.
const written = (n: number) =>
  Words.number(n, { useGrouping: false, maximumFractionDigits: 12 });
const solution = (s: Check) =>
  s.kind === "choice"
    ? s.options[s.correct].text
    : s.kind === "number"
      ? written(s.answer) + (s.unit ? " " + s.unit : "")
      : s.kind === "order"
        ? s.items.map((x, i) => i + 1 + ". " + x).join("\n")
        : s.kind === "sort"
          ? s.bins
              .map(
                (b, i) =>
                  b +
                  ": " +
                  s.items
                    .filter((x) => x.bin === i)
                    .map((x) => x.text)
                    .join(", "),
              )
              .join("\n")
          : s.kind === "gap"
            ? bare(s.accept[0])
            : s.kind === "code"
              ? "```" + Languages.id(s.lang) + "\n" + s.solution + "\n```"
              : s.kind === "tool"
                ? s.shows || ""
                : s.kind === "spot"
                  ? s.target
                  : s.kind === "label"
                    ? s.parts.join(", ")
                    : s.answer;
// A line of a worked example as text. What code does is a comment behind it.
const line = (x: ExampleLine, lang?: string) =>
  [x.code, x.text]
    .filter(Boolean)
    .join(Languages.id(lang) === "python" ? "  # " : "  // ");
// The question with its line of code, where it is only read.
const asked = (s: Check, gap = "…") =>
  s.kind !== "code" && s.code
    ? s.prompt + "\n\n```\n" + s.code.replace("___", gap) + "\n```"
    : s.prompt.replace("___", gap);
// An explanation that was given by judging statements.
const judgments = (s: ExplainCheck, answer: unknown[]) => {
  const all = judged(s);
  return all
    ? all.items.map(
        (x, i) => x.text + ": " + (all.bins[answer[i] as number] ?? "?"),
      )
    : undefined;
};
// What somebody answered, in words.
const said = (s: Check, answer: unknown) =>
  answer === undefined || answer === ""
    ? undefined
    : s.kind === "choice"
      ? s.options[answer as number]?.text
      : s.kind === "order"
        ? (answer as number[]).map((i) => s.items[i])
        : s.kind === "sort"
          ? s.items.map(
              (x, i) =>
                x.text + ": " + (s.bins[(answer as number[])[i]] ?? "?"),
            )
          : s.kind === "spot"
            ? Shapes.hit(s.marks || [], answer as [number, number])?.name ||
              tr("another place")
            : s.kind === "label"
              ? s.parts.map(
                  (part, i) =>
                    part + ": " + (names(s)[(answer as number[])[i]] ?? "?"),
                )
              : s.kind === "explain" && Array.isArray(answer)
                ? judgments(s, answer)
                : String(answer);
// The older fields for the version that has no steps.
function classic(steps: Step[]) {
  const texts = steps.filter((s) => s.type === "text").map((s) => s.text),
    example = steps.find((s) => s.type === "example"),
    quiz = steps.find(
      (s): s is ChoiceCheck =>
        s.type === "check" &&
        s.kind === "choice" &&
        s.options.length >= 3 &&
        !s.guess,
    ),
    // Every lesson ends with a question to explain.
    last = steps.at(-1) as ExplainCheck;
  const out = {
    body: [
      texts[0] || "",
      texts.slice(1).join("\n\n") || texts[0] || "",
      example
        ? example.steps.map((x) => line(x, example.lang)).join("\n\n")
        : texts.at(-1) || "",
    ],
    question: quiz?.prompt || last.prompt,
    recall: last.prompt,
    answer: last.answer,
  };
  if (quiz) {
    const keep = [quiz.correct, ...quiz.options.keys()]
      .filter((v, i, a) => a.indexOf(v) === i)
      .slice(0, 3)
      .sort((a, b) => a - b);
    Object.assign(out, {
      choices: keep.map((i) => quiz.options[i].text),
      correct: keep.indexOf(quiz.correct),
      errors: keep.map((i) =>
        i === quiz.correct ? "" : (quiz.options[i].why || "").slice(0, 140),
      ),
      why: quiz.why,
      hint: quiz.hint || "Look at the example again.",
    });
  }
  return out;
}
export const Lesson = {
  program,
  steps,
  cards,
  minutes,
  issues,
  leaks,
  problem,
  grade,
  solution,
  asked,
  said,
  line,
  bare,
  written,
  names,
  judged,
  judging,
  classic,
  sentences,
  group,
  parseNumber,
  exact,
  plain,
};
