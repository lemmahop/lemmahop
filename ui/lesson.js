// What a lesson is. A lesson is a list of steps, and every step is plain data.
// Lessons written by earlier versions have no steps. They are translated here,
// so the player, the reviews and the tests only know one format.
//
//   text      one idea in at most a few sentences
//   figure    flow | bars | table | cases | code | scene
//   try       plot | bars | cases | neighbors, something to change and watch
//   example   a worked example that is uncovered line by line
//   check     choice | number | order | sort | gap | explain
//   do        something to try in the app itself, only in the course about it
window.Lesson = (() => {
  const text = (v, max = 900) =>
    typeof v === "string" && v.trim().length > 0 && v.length <= max;
  const list = (v, min, max, test) =>
    Array.isArray(v) && v.length >= min && v.length <= max && v.every(test);
  const number = (v) => typeof v === "number" && Number.isFinite(v);
  const plain = (s) =>
    String(s)
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}.,%/+-]+/gu, " ")
      .trim();
  // Keeps what tells formulas and symbols apart: a < b, −1, Bb and BB.
  const exact = (s) =>
    String(s)
      .normalize("NFKC")
      .replace(/−/g, "-")
      .replace(/[\s$*"“”„’'.,;:!?]+/g, "");
  const positional =
    /\b(?:all|none|both) of the above|\b(?:first|second|third|last|middle) (?:choice|option|answer)\b|\b(?:choice|option|answer) [ABCD]\b/i;

  // --- rules --------------------------------------------------------------
  // Returns every problem as a sentence. The writer sends these back to the
  // tutor for a repair, and the tests run them over all bundled lessons.
  const figures = {
    flow: (s) =>
      list(s.items, 2, 6, (x) => text(x, 90)) || "needs 2–6 short items",
    bars: (s) =>
      (list(
        s.bars,
        2,
        10,
        (b) => text(b?.label, 60) && number(b.value) && b.value >= 0,
      ) &&
        s.bars.some((b) => b.value > 0)) ||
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
    scene: (s) =>
      !window.Scenes ||
      window.Scenes.valid(s.scene) ||
      "has an invalid drawing",
  };
  function cases(s) {
    const n = [s.both, s.onlyA, s.onlyB, s.neither];
    if (!n.every((v) => Number.isInteger(v) && v >= 0))
      return "needs whole numbers for both, onlyA, onlyB and neither";
    const total = n.reduce((a, b) => a + b, 0);
    if (total < 5 || total > 400) return "needs 5–400 cases in total";
    return (text(s.a, 40) && text(s.b, 40)) || "needs short names for a and b";
  }
  function sliders(s) {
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
      new Set(s.sliders.map((v) => v.id.toLowerCase())).size !==
        s.sliders.length ||
      s.sliders.some((v) => /^x$/i.test(v.id))
    )
      return "slider ids must be unique and not x";
    return true;
  }
  // Compile every formula and sample it, so a typo is found before a lesson is
  // shown and not while someone is moving the slider.
  function formulas(s, rows, names) {
    const start = Object.fromEntries(s.sliders.map((v) => [v.id, v.value]));
    for (const [label, source] of rows)
      try {
        const f = window.Formula.compile(source, names);
        const xs = names.includes("x")
          ? [0.13, 0.37, 0.5, 0.81].map((k) => s.x[0] + k * (s.x[1] - s.x[0]))
          : [0];
        if (!xs.some((x) => Number.isFinite(f({ ...start, x }))))
          return label + " has no finite value";
      } catch (error) {
        return label + " · " + error.message;
      }
    return true;
  }
  const tries = {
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
      const names = s.sliders.map((v) => v.id);
      const a = formulas(
        s,
        s.curves.map((c, i) => ["curve " + (i + 1), c.y]),
        [...names, "x"],
      );
      return a === true
        ? formulas(
            s,
            (s.readouts || []).map((r) => [r.label, r.value]),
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
        s.bars.map((b) => [b.label, b.value]),
        s.sliders.map((v) => v.id),
      );
    },
    cases,
    neighbors: () => true,
  };
  const checks = {
    choice(s) {
      if (!list(s.options, 2, 5, (o) => text(o?.text, 220)))
        return "needs 2–5 options with text";
      if (!Number.isInteger(s.correct) || !s.options[s.correct])
        return "needs the index of the correct option";
      if (
        new Set(s.options.map((o) => exact(o.text))).size !== s.options.length
      )
        return "has two identical options";
      if (
        positional.test(
          [
            s.prompt,
            s.why,
            s.hint,
            ...s.options.map((o) => o.text + " " + (o.why || "")),
          ].join(" "),
        )
      )
        return "refers to the position of an option, but options are shuffled";
      if (
        !s.guess &&
        s.options.some((o, i) => i !== s.correct && !text(o.why, 320))
      )
        return "needs an explanation for each wrong option";
      return true;
    },
    number(s) {
      if (!number(s.answer)) return "needs a numeric answer";
      if (
        s.tolerance !== undefined &&
        (!number(s.tolerance) || s.tolerance < 0)
      )
        return "has an invalid tolerance";
      if (
        s.traps &&
        !list(s.traps, 0, 4, (t) => number(t?.value) && text(t.why, 320))
      )
        return "has an invalid trap";
      if (s.traps?.some((t) => near(t.value, s.answer, s.tolerance)))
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
        s.bins.every((_, i) => s.items.some((x) => x.bin === i)) ||
        "has an empty group"
      );
    },
    gap(s) {
      if (String(s.prompt).split("___").length !== 2)
        return "needs exactly one ___ in the sentence";
      if (!list(s.accept, 1, 12, (x) => text(x, 60)))
        return "needs the accepted words";
      const rest = " " + plain(s.prompt.replace("___", " ")) + " ";
      return (
        !s.accept.some(
          (x) => plain(x).length > 3 && rest.includes(" " + plain(x) + " "),
        ) || "gives the missing word away in the sentence"
      );
    },
    code(s) {
      if (!text(s.starter, 2000)) return "needs starter code";
      if (!text(s.solution, 4000)) return "needs a solution";
      const language = window.Languages.of(s);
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
        if (s.tests.some((t) => new RegExp("\\b" + name + "\\(").test(t.want)))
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
    explain: (s) =>
      (text(s.answer, 900) && list(s.points, 1, 5, (x) => text(x, 220))) ||
      "needs a model answer and 1–5 key points",
  };
  // What the page can notice by itself.
  const deeds = ["pip", "word", "leave", "mind"];
  function problem(s) {
    if (!s || typeof s !== "object") return "is not a step";
    const said = (r) => (r === true ? "" : r || "is incomplete");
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
        9,
        (x) => text(x?.text, 700) && (!x.ask || text(x.ask, 260)),
      )
        ? ""
        : "needs 2–9 lines with text";
    if (s.type === "do")
      return deeds.includes(s.kind) && text(s.text, 500) && text(s.done, 500)
        ? ""
        : "needs something to do that the app notices, and what it was good for";
    if (s.type === "check") {
      if (!text(s.prompt, 900)) return "needs a question";
      const r = checks[s.kind]
        ? said(checks[s.kind](s))
        : "has an unknown kind";
      return (
        r ||
        (s.kind === "explain" || s.guess || text(s.why, 900)
          ? ""
          : "needs a why")
      );
    }
    return "has an unknown type";
  }
  const label = (s, i) =>
    "Step " +
    (i + 1) +
    " (" +
    [s?.type, s?.kind].filter(Boolean).join(" ") +
    ")";
  function issues(steps) {
    if (!Array.isArray(steps) || !steps.length)
      return ["The lesson has no steps."];
    const found = [];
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
  function leaks(steps) {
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
  function sentences(value) {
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
  function group(value, size) {
    const out = [];
    for (const s of sentences(value)) {
      if (out.length && out.at(-1).length + s.length < size)
        out[out.length - 1] += " " + s;
      else out.push(s);
    }
    return out;
  }
  const tryOf = {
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
  function explain(prompt, answer, hint) {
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
  function translate(t) {
    const [intro = "", explanation = "", example = "", ...more] = t.body || [],
      steps = [];
    const say = (value) =>
      group(value, 420).forEach((p) => steps.push({ type: "text", text: p }));
    say(intro);
    say(explanation);
    if (t.refresher) steps.at(-1).remind = t.refresher;
    if (t.diagram)
      steps.push({ type: "figure", kind: "flow", items: t.diagram });
    if (t.chart)
      steps.push({
        type: "figure",
        kind: "bars",
        title: t.chart.title,
        unit: t.chart.unit,
        bars: t.chart.labels.map((l, i) => ({
          label: l,
          value: t.chart.values[i],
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
  function choice(t) {
    return {
      type: "check",
      kind: "choice",
      prompt: t.question,
      options: t.choices.map((c, i) => ({
        text: c,
        ...(i === t.correct
          ? {}
          : { why: t.errors?.[i] || t.hint || "Look at the example again." }),
      })),
      correct: t.correct,
      why: t.why || t.answer || "",
      ...(t.hint ? { hint: t.hint } : {}),
      ...(positional.test([t.question, ...t.choices, t.hint, t.why].join(" "))
        ? { fixed: true }
        : {}),
    };
  }
  const steps = (t) =>
    Array.isArray(t.steps) && t.steps.length
      ? t.steps.filter((s) => !problem(s))
      : translate(t);

  // Questions for later reviews. Free recall comes first because producing an
  // answer keeps it longer than recognising one. Checks from the lesson follow.
  function cards(t) {
    const own = (t.cards || [])
      .filter((s) => s && !problem({ type: "check", ...s }))
      .map((s) => ({ type: "check", ...s }));
    const inside = steps(t).filter((s) => s.type === "check" && !s.guess);
    const recall = inside.filter((s) => s.kind === "explain"),
      rest = inside.filter((s) => s.kind !== "explain");
    const all = [...recall.slice(-1), ...own, ...rest, ...recall.slice(0, -1)];
    const seen = new Set();
    return all.filter(
      (s) => !seen.has(plain(s.prompt)) && seen.add(plain(s.prompt)),
    );
  }
  // Reading at a calm pace plus time to think at every check.
  function minutes(t) {
    let words = 0,
      seconds = 0;
    for (const s of steps(t)) {
      if (s.type === "text") words += s.text.split(/\s+/).length;
      if (s.type === "example") {
        words += s.steps.reduce((n, x) => n + x.text.split(/\s+/).length, 0);
        seconds += s.steps.length * 4;
      }
      if (s.type === "figure") seconds += 10;
      if (s.type === "try") seconds += 45;
      if (s.type === "do") seconds += 25;
      if (s.type === "check") {
        words += s.prompt.split(/\s+/).length;
        seconds += { explain: 50, code: 150 }[s.kind] || 25;
      }
    }
    return Math.max(2, Math.round(((words / 170) * 60 + seconds) / 60));
  }

  // --- grading ------------------------------------------------------------
  function near(a, b, tolerance = 0) {
    return Math.abs(a - b) <= Math.max(tolerance, Math.abs(b) * 1e-6, 1e-9);
  }
  // 3/8, 37.5 %, 0,375 and .375 are the same number to a learner.
  function parseNumber(value) {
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
  function typo(a, b) {
    if (b.length <= 5 || a.slice(0, 2) !== b.slice(0, 2)) return false;
    if (distance(a, b) <= 1) return true;
    const i = [...a].findIndex((x, n) => x !== b[n]);
    return (
      a.length === b.length &&
      a.slice(0, i) + a[i + 1] + a[i] + a.slice(i + 2) === b
    );
  }
  function distance(a, b) {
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
  // Returns { right, why }. `right` is null when a person or tutor must judge.
  function grade(s, answer) {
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
      const forms = /%/.test((s.unit || "") + answer)
        ? [raw, raw * 100]
        : [raw];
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
      const right = answer.every((v, i) => v === i);
      return {
        right,
        wrong: answer.map((v, i) => (v === i ? -1 : i)).filter((i) => i >= 0),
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
    if (s.kind === "gap") {
      const said = plain(answer),
        words = s.accept.map(plain);
      const right = words.some((x) => said === x || typo(said, x));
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
    return { right: null, why: s.answer };
  }
  // A number the way the learner would type it.
  const written = (n) =>
    Words.number(n, { useGrouping: false, maximumFractionDigits: 12 });
  const solution = (s) =>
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
              ? s.accept[0]
              : s.kind === "code"
                ? "```" +
                  window.Languages.id(s.lang) +
                  "\n" +
                  s.solution +
                  "\n```"
                : s.answer;
  // The older fields for the version that has no steps.
  function classic(steps) {
    const texts = steps.filter((s) => s.type === "text").map((s) => s.text),
      example = steps.find((s) => s.type === "example"),
      quiz = steps.find(
        (s) =>
          s.type === "check" &&
          s.kind === "choice" &&
          s.options.length >= 3 &&
          !s.guess,
      ),
      last = steps.at(-1);
    const out = {
      body: [
        texts[0] || "",
        texts.slice(1).join("\n\n") || texts[0] || "",
        example
          ? example.steps.map((x) => x.text).join("\n\n")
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
  return {
    steps,
    cards,
    minutes,
    issues,
    leaks,
    problem,
    grade,
    solution,
    written,
    classic,
    sentences,
    group,
    parseNumber,
    exact,
    plain,
  };
})();
