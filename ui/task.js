// Coding tasks. Runs what somebody wrote against the examples of the task and says
// in plain words which one fails. The same check proves that a generated task has a
// solution, so nobody has to trust the model on that.
window.CodeTask = (() => {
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
  const NAMES = { scikit_learn: "sklearn" };
  // How long a notebook may work. Training takes its time.
  const SECONDS = { plain: 30, science: 90, local: 1800 };
  const plain = (name) =>
    String(name).toLowerCase().replace(/-/g, "_").split(".")[0];
  let science = null,
    kernel = null,
    place = "", // where the open kernel runs: "plain", "science" or "local"
    lane = Promise.resolve(),
    waiting = 0,
    leave = true;
  const looked = fetch("build/python/science.json")
    .then((r) => (r.ok ? r.json() : []))
    .catch(() => [])
    .then((files) => (science = files.length > 0))
    .then(() => LocalPython.looked);

  // "plain" and "science" run in the page, "local" is the Python with PyTorch on this
  // computer. "" when nothing here can run this task.
  function where(step) {
    const uses = (step.uses || []).map(plain);
    if (!window.pythonKernel || !window.codeEditor) return "";
    if (!uses.length) return "plain";
    if (science && uses.every((u) => SCIENCE.includes(u))) return "science";
    const local = LocalPython.packages();
    if (uses.every((u) => local.includes(NAMES[u] || u))) return "local";
    return "";
  }
  // A figure can show code as well, and has the same kind.
  const is = (step) => step?.type === "check" && step.kind === "code";
  const possible = (step) => !is(step) || !!where(step);
  const runs = () =>
    "small Python programs with the standard library" +
    (packages().length ? " and " + packages().join(", ") : "") +
    ", a few seconds each, no network, no other packages, files only if the program writes them itself first";
  const packages = () => [
    ...new Set([
      ...LocalPython.packages(),
      ...(science ? SCIENCE.slice(0, 5) : []),
    ]),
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
  function warm(steps) {
    leave = false;
    const kinds = steps.filter(is).map(where);
    const first = ["science", "local", "plain"].find((k) => kinds.includes(k));
    if (first) start(first);
  }
  function start(kind) {
    // The larger ones can do what the plain one can.
    if (kernel && (place === kind || kind === "plain")) return kernel;
    stop();
    place = kind;
    return (kernel =
      kind === "local"
        ? LocalPython.kernel()
        : pythonKernel(kind === "science"));
  }
  // One run after the other. Python has a single worker.
  function run(step, code, limit = LIMIT) {
    waiting++;
    const mine = lane
      .then(() => once(step, code, limit))
      .finally(() => {
        if (!--waiting && leave) stop();
      });
    lane = mine.catch(() => {});
    return mine;
  }
  async function once(step, code, limit) {
    await looked;
    const kind = where(step);
    if (!kind) return { unavailable: true, passed: false, results: [] };
    const data = {
      code,
      tests: step.tests.map(({ call, want }) => ({ call, want })),
    };
    const k = start(kind);
    let late = false,
      timer;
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
      const reply = JSON.parse(text.trim().split("\n").at(-1));
      return {
        ...reply,
        passed: !reply.error && reply.results.every((r) => r.right),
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
  const trace = (message) =>
    String(message).replace(
      /  File "\/lib\/python[^"]*\/_pyodide\/[\s\S]*?(?=  File "<exec>")/,
      "",
    );
  // Where a notebook has to run, from what it imports.
  function needs(code) {
    const known = [...SCIENCE, ...LocalPython.packages().map(plain)],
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
  async function play(cells, { signal, seconds } = {}) {
    await looked;
    const kind = needs(cells.join("\n")),
      most = seconds || SECONDS[kind],
      k =
        kind === "local"
          ? LocalPython.kernel()
          : pythonKernel(kind === "science"),
      stop = () => k.stop(),
      results = [];
    let late = false,
      timer;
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
              : trace(e.message).slice(-1500),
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
  const words = {
    Timeout:
      "Your code did not come to an end. Is there a loop that never stops?",
    SyntaxError:
      "Python cannot read this line, or the one before it. Look for a missing colon, bracket or quote.",
    IndentationError:
      "The spaces at the beginning of this line do not fit. Lines that belong together start at the same place.",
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
  const explain = (error) => words[error.kind] || "Python stopped here.";
  const own = (error) =>
    ["SyntaxError", "IndentationError", "TabError"].includes(error?.kind);

  // Problems of a generated task, found by running it. An empty list is good.
  async function verify(step) {
    const solved = await run(step, step.solution);
    if (solved.unavailable) return [];
    const say = (e) => e.kind + ": " + e.text;
    if (solved.error) return ["The solution stops with " + say(solved.error)];
    const found = solved.results.flatMap((r, i) => {
      const { call, want } = step.tests[i];
      return r.broken
        ? [`The expected value “${want}” stops with ${say(r.broken)}`]
        : r.right
          ? []
          : [
              `The solution gives ${r.error ? say(r.error) : r.got} for ${call}, but the test wants ${r.want}`,
            ];
    });
    if (found.length) return found;
    const start = await run(step, step.starter);
    return start.passed
      ? [
          "The starter code already passes every test, so there is nothing to do",
        ]
      : own(start.error)
        ? ["The starter code cannot be read by Python: " + say(start.error)]
        : [];
  }
  return {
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
    packages,
    runs,
    explain,
    own,
    looked,
  };
})();
