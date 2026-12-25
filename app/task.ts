// Coding tasks. Runs what somebody wrote against the examples of the task and says
// in plain words which one fails. The same check proves that a generated task has a
// solution, so nobody has to trust the model on that.
import { codeEditor } from "./code.ts";
import { Languages } from "./languages.ts";
import type { TestResult, Trouble } from "./languages.ts";
import { Plugins } from "./plugins.ts";
import type { Kernel } from "./plugins.ts";
import { pythonKernel } from "./python.ts";
import { tr } from "./words.ts";
import type { CodeCheck, CodeTest, Step } from "./types.ts";

// What of a task says where it can run.
type Coded = Pick<CodeCheck, "lang" | "uses">;
// Where code runs, "" for nowhere.
export type Place = "" | "page" | "cloud" | "plain" | "science" | "local";
// What running a task gave.
export interface Result {
  passed: boolean;
  results: TestResult[];
  error?: Trouble | null;
  printed?: string;
  stopped?: boolean;
  // Nothing could run it now. "sorry" says why to the learner.
  unavailable?: boolean;
  sorry?: string;
  why?: unknown;
}
// One cell of a notebook after it has run.
export interface CellResult {
  printed?: string;
  plot?: string;
  error?: string;
}

const LIMIT = 12000;
// Comes with the optional build step `pnpm python:science`.
const SCIENCE = [
  "numpy",
  "scipy",
  "pandas",
  "matplotlib",
  "sklearn",
  "scikit_learn",
];
const NAMES: Record<string, string> = { scikit_learn: "sklearn" };
// How long a notebook may work. Training takes its time.
const SECONDS: Record<string, number> = { plain: 30, science: 90, local: 1800 };
const plain = (name: string) =>
  String(name).toLowerCase().replace(/-/g, "_").split(".")[0];
let science: boolean | null = null,
  kernel: Kernel | null = null,
  place: Place = "", // where the open kernel runs: "plain", "science" or "local"
  lane: Promise<unknown> = Promise.resolve(),
  waiting = 0,
  leave = true;
const looked = fetch("build/python/science.json")
  .then((r) => (r.ok ? r.json() : []))
  .catch(() => [])
  .then((files) => (science = files.length > 0))
  .then(() => Plugins.looked());

// "plain" and "science" run in the page, "local" is the Python of an add-on on this
// computer. "" when nothing here can run this task.
function where(step: Coded): Place {
  const language = Languages.of(step);
  if (!language || !codeEditor) return "";
  if (language.run)
    return !language.plugin || Plugins.on(language.plugin)
      ? language.where!
      : "";
  const uses = (step.uses || []).map(plain);
  if (!pythonKernel) return "";
  if (!uses.length) return "plain";
  if (science && uses.every((u) => SCIENCE.includes(u))) return "science";
  const local = extra();
  if (uses.every((u) => local.includes(NAMES[u] || u))) return "local";
  return "";
}
const extra = () => Plugins.python()?.packages() || [];
// A figure can show code as well, and has the same kind.
const is = (step: Step): step is CodeCheck =>
  step?.type === "check" && step.kind === "code";
const possible = (step: Step) => !is(step) || !!where(step);
// It could run here if the learner said yes to a question.
function asks(step: Coded) {
  const plugin = Plugins.needed(step);
  return !!plugin?.ask && Plugins.off(plugin) && !Plugins.declined(plugin);
}
// What a new lesson may use for its tasks.
const languages = () =>
  Object.keys(Languages.all).filter((lang) => where({ lang }));

// The first test is the example of the task. The others stay hidden, so code has
// to be right in general and not only for what somebody saw.
const open = (step: CodeCheck) =>
  step.tests.filter((t, i) => i === 0 || t.show === true);
function view(step: CodeCheck, r: Result) {
  const shown = open(step),
    rows = step.tests.map((test, i) => ({ test, result: r.results[i] })),
    hidden = rows.filter((x) => !shown.includes(x.test));
  return {
    examples: rows.filter((x) => shown.includes(x.test)),
    hidden: hidden.length,
    right: hidden.filter((x) => x.result?.right).length,
    // Later ones did not run when the program ended early.
    first: rows.find((x) => x.result && !x.result.right),
  };
}
// The question with the calls of its functions as code, if the writer has not
// marked them.
function marked(step: CodeCheck) {
  const text = step.prompt;
  if (text.includes("`")) return text;
  const names = [
    ...step.solution.matchAll(Languages.of(step)?.functions || /$^/g),
  ].flatMap((m) => m.slice(1).filter(Boolean));
  let out = "",
    at = 0;
  for (const m of text.matchAll(/[\p{L}_][\p{L}\p{N}_]*/gu)) {
    if (m.index < at || !names.includes(m[0])) continue;
    let end = m.index + m[0].length;
    if (text[end] === "(") {
      let depth = 0,
        i = end;
      do
        depth += "([{".includes(text[i]) ? 1 : ")]}".includes(text[i]) ? -1 : 0;
      while (depth && ++i < text.length);
      if (!depth) end = i + 1;
      end +=
        /^ ?-> ?[\w&<>[\]:]*[\w>\]]/.exec(text.slice(end))?.[0].length || 0;
    }
    out += text.slice(at, m.index) + "`" + text.slice(m.index, end) + "`";
    at = end;
  }
  return out + text.slice(at);
}
// The same for Pip, who should not know more about the last run than the learner.
function brief(step: CodeCheck, r: Result) {
  if (r.error) return { stopped: r.error, printed: r.printed || undefined };
  const v = view(step, r),
    row = ({ test, result }: { test: CodeTest; result?: TestResult }) => ({
      call: test.call,
      ...result,
    });
  return {
    examples: v.examples.filter((x) => x.result).map(row),
    ...(v.hidden
      ? { hidden_tests: v.right + " of " + v.hidden + " pass" }
      : {}),
    ...(v.first ? { first_that_fails: row(v.first) } : {}),
    printed: r.printed || undefined,
  };
}
const runs = () =>
  [
    "small JavaScript programs without a page or packages",
    "small Python programs with the standard library" +
      (packages().length ? " and " + packages().join(", ") : ""),
    ...Plugins.runs(),
  ].join("; ") +
  ", a few seconds each, no network, no other packages, files only if the program writes them itself first";
const packages = () => [
  ...new Set([...extra(), ...(science ? SCIENCE.slice(0, 5) : [])]),
];

// Runs inside Python. Numbers may differ by rounding, a tuple may be a list.
const CHECK = `
def _lemmahop_check(data):
    import contextlib, io, json, math, sys, traceback
    out = io.StringIO()
    def same(a, b, near=1e-6):
        # Tensors count with fewer digits than Python.
        if hasattr(a, "tolist") or hasattr(b, "tolist"):
            near = 1e-4
        a, b = (x.tolist() if hasattr(x, "tolist") else x for x in (a, b))
        if isinstance(a, (int, float)) and isinstance(b, (int, float)):
            return a == b or math.isclose(a, b, rel_tol=near, abs_tol=near / 1000)
        if isinstance(a, (list, tuple)) and isinstance(b, (list, tuple)):
            return len(a) == len(b) and all(same(x, y, near) for x, y in zip(a, b))
        if isinstance(a, dict) and isinstance(b, dict):
            return a.keys() == b.keys() and all(same(a[k], b[k], near) for k in a)
        return bool(a == b)
    def short(x):
        x = x.tolist() if hasattr(x, "tolist") else x
        s = repr(x)
        return s if len(s) <= 160 else s[:150] + " …"
    def trouble(e):
        if isinstance(e, SyntaxError) and e.filename == "<exec>":
            line = e.lineno or 0
        else:
            rows = [f.lineno for f in traceback.extract_tb(e.__traceback__) if f.filename == "<exec>"]
            line = rows[-1] if rows else 0
        return {"kind": type(e).__name__, "text": str(getattr(e, "msg", None) or e)[:300], "line": line}
    space, reply = {"__name__": "__main__"}, {"error": None, "results": []}
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
        try:
            exec(compile(data["code"], "<exec>", "exec"), space)
        except BaseException as e:
            reply["error"] = trouble(e)
        else:
            for t in data["tests"]:
                row = {"right": False}
                try:
                    want = eval(t["want"], dict(space))
                    row["want"] = short(want)
                except BaseException as e:
                    row["broken"] = trouble(e)
                try:
                    got = eval(t["call"], space)
                    row["got"] = short(got)
                    row["none"] = got is None
                    row["right"] = "broken" not in row and same(got, want)
                except BaseException as e:
                    row["error"] = trouble(e)
                reply["results"].append(row)
    reply["printed"] = out.getvalue()[-2000:]
    return json.dumps(reply, ensure_ascii=False)
`;
function stop() {
  kernel?.stop();
  kernel = null;
}
// Python takes a lot of memory, so it goes when the lesson is closed. A task that
// is being checked for the next lesson finishes first.
function release() {
  leave = true;
  if (!waiting) stop();
}
// Starting Python takes a moment, so it begins before the first task is reached.
function warm(steps: Step[]) {
  leave = false;
  const kinds = steps.filter(is).map(where);
  const first = (["science", "local", "plain"] as Place[]).find((k) =>
    kinds.includes(k),
  );
  if (first) start(first);
}
function start(kind: Place) {
  // The larger ones can do what the plain one can.
  if (kernel && (place === kind || kind === "plain")) return kernel;
  stop();
  place = kind;
  return (kernel =
    kind === "local"
      ? Plugins.python()!.kernel()
      : pythonKernel(kind === "science"));
}
// One run after the other. Python has a single worker.
function run(
  step: CodeCheck,
  code: string,
  limit: number = LIMIT,
): Promise<Result> {
  waiting++;
  const mine = lane
    .then(() => once(step, code, limit))
    .finally(() => {
      if (!--waiting && leave) stop();
    });
  lane = mine.catch(() => {});
  return mine;
}
async function once(
  step: CodeCheck,
  code: string,
  limit: number,
): Promise<Result> {
  await looked;
  const kind = where(step);
  if (!kind) return { unavailable: true, passed: false, results: [] };
  const language = Languages.of(step);
  if (language.run)
    try {
      const r = await language.run(code, step.tests, {
        limit: Math.min(limit, language.limit || limit),
      });
      return {
        ...r,
        passed:
          !r.error &&
          r.results.length === step.tests.length &&
          r.results.every((x) => x.right),
      };
    } catch (e) {
      return {
        unavailable: true,
        passed: false,
        results: [],
        sorry: (e as { plain?: string }).plain || "",
      };
    }
  const data = {
    code,
    tests: step.tests.map(({ call, want }) => ({ call, want })),
  };
  const k = start(kind);
  let late = false,
    timer: number | undefined;
  try {
    // The time to start and to load packages does not count.
    await k.execute(
      (step.uses || [])
        .map((u) => "import " + (NAMES[plain(u)] || u) + "\n")
        .join("") + "None",
    );
    timer = setTimeout(() => {
      late = true;
      if (kernel === k) stop();
    }, limit);
    const { text } = await k.execute(
      CHECK +
        "\nimport json as _json\nprint(_lemmahop_check(_json.loads(" +
        JSON.stringify(JSON.stringify(data)) +
        ")))\ndel _lemmahop_check, _json",
    );
    const reply = JSON.parse(text.trim().split("\n").at(-1)!);
    return {
      ...reply,
      passed: !reply.error && reply.results.every((r: TestResult) => r.right),
    };
  } catch (error) {
    if (late)
      return {
        passed: false,
        results: [],
        error: { kind: "Timeout", text: "", line: 0 },
      };
    if (kernel === k) stop();
    return { unavailable: true, passed: false, results: [], why: error };
  } finally {
    clearTimeout(timer);
  }
}
// The frames of the Python runtime above the learner's code say nothing to anybody.
const trace = (message: string) =>
  String(message).replace(
    /  File "\/lib\/python[^"]*\/_pyodide\/[\s\S]*?(?=  File "<exec>")/,
    "",
  );
// Where a notebook has to run, from what it imports.
function needs(code: string) {
  const known = [...SCIENCE, ...extra().map(plain)],
    uses = [...code.matchAll(/^[ \t]*(?:import|from)[ \t]+([^#\n]+)/gm)]
      .flatMap(([line, rest]) =>
        /^\s*from/.test(line) ? rest.split(/\s/)[0] : rest.split(","),
      )
      .map((name) => plain(name.trim().split(/\s/)[0]))
      .filter((name) => known.includes(name));
  return where({ uses }) || "plain";
}
// Every cell of a notebook from the top, in a Python of its own. Ends with the
// first error, as "Run all" does in Jupyter.
async function play(
  cells: string[],
  { signal, seconds }: { signal?: AbortSignal; seconds?: number } = {},
) {
  await looked;
  const kind = needs(cells.join("\n")),
    most = seconds || SECONDS[kind],
    k =
      kind === "local"
        ? Plugins.python()!.kernel()
        : pythonKernel(kind === "science"),
    stop = () => k.stop(),
    results: CellResult[] = [];
  let late = false,
    timer: number | undefined;
  signal?.addEventListener("abort", stop);
  try {
    await k.execute("None");
    timer = setTimeout(() => {
      late = true;
      stop();
    }, most * 1000);
    for (const code of cells)
      try {
        const { text, png } = await k.execute(code);
        results.push({
          printed: text.length > 3000 ? text.slice(0, 2900) + "\n[…]" : text,
          ...(png ? { plot: "a plot was drawn" } : {}),
        });
      } catch (e) {
        results.push({
          error: late
            ? `Stopped after ${most} seconds.`
            : trace((e as Error).message).slice(-1500),
        });
        break;
      }
    return results;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
    stop();
  }
}
// The usual messages in words that help somebody who sees them for the first time.
const words: Record<string, string> = {
  Timeout:
    "Your code took too long and was stopped. Is there a loop that never ends, or does it repeat the same work very often?",
  SyntaxError:
    "Python cannot read this line, or the one before it. Look for a missing colon, bracket or quote.",
  IndentationError:
    "The indentation of this line is not right. Lines that belong together start at the same place.",
  TabError: "This line mixes tabs and spaces.",
  NameError:
    "Python does not know this name here. Check the spelling, and whether it is defined before this line.",
  UnboundLocalError:
    "This name is used inside the function before it gets a value there.",
  TypeError: "This works with a different type of value.",
  ValueError: "The type is right, but the value is not possible here.",
  IndexError:
    "The list is shorter than this position. The first one has the number 0.",
  KeyError: "The dictionary has no such key.",
  AttributeError: "This kind of value has no such method or attribute.",
  ZeroDivisionError: "Here something is divided by zero.",
  RecursionError: "The function calls itself and never stops.",
  ModuleNotFoundError: "This package is not available here.",
  EOFError:
    "There is no keyboard input here. Use the values the function gets.",
  OSError: "Files and the keyboard are not available here.",
};
function explain(error: Trouble, step: Coded) {
  const language = Languages.of(step) || Languages.all.python;
  return (
    (language.run && Languages.explain(error, language)) ||
    (error.kind === "Timeout" || !language.run ? words[error.kind] : "") ||
    tr`${language.name} stopped here.`
  );
}
const own = (error?: Trouble | null) =>
  ["SyntaxError", "IndentationError", "TabError", "Compiler"].includes(
    error?.kind!,
  );

// Problems of a generated task, found by running it. An empty list is good.
async function verify(step: CodeCheck): Promise<string[]> {
  const solved = await run(step, step.solution);
  if (solved.unavailable) return [];
  const say = (e: Trouble) =>
    e.kind + ": " + e.text + (e.outside ? " (in a test)" : "");
  if (solved.error) return ["The solution stops with " + say(solved.error)];
  const found = solved.results.flatMap((r, i) => {
    const { call, want } = step.tests[i];
    return r.none && r.error
      ? [`The solution does not implement what ${call} needs`]
      : r.broken
        ? [`The expected value “${want}” stops with ${say(r.broken)}`]
        : r.right
          ? []
          : [
              `The solution gives ${r.error ? say(r.error) : r.got} for ${call}, but the test wants ${r.want}`,
            ];
  });
  if (found.length) return found;
  if (!solved.passed)
    return ["The program ends before all tests of the solution have run"];
  const start = await run(step, step.starter);
  return start.passed
    ? ["The starter code already passes every test, so there is nothing to do"]
    : own(start.error)
      ? [
          "The starter code cannot be read by " +
            Languages.of(step).name +
            ": " +
            say(start.error!),
        ]
      : [];
}
export const CodeTask = {
  run,
  play,
  needs,
  trace,
  SECONDS,
  verify,
  warm,
  release,
  stop,
  science: () => !!science,
  is,
  where,
  possible,
  asks,
  languages,
  open,
  view,
  brief,
  marked,
  packages,
  runs,
  explain,
  own,
  looked,
};
