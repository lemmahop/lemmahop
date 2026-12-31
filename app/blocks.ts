// Draws every step of a lesson that is not a check. Each function takes plain
// data and returns an element, so the player, the reference page and the
// preview of a new course look the same.
import { paintCode, programOf } from "./code.ts";
import { h, icon, math } from "./dom.ts";
import { Library } from "./library.ts";
import { Figures } from "./figures.ts";
import { Formula } from "./formula.ts";
import { readMarkdown } from "./markdown.ts";
import { Marks } from "./marks.ts";
import { Scenes } from "./scenes.ts";
import { Tools } from "./tools.ts";
import { Words, tr } from "./words.ts";
import type {
  Bar,
  Cases,
  ExampleStep,
  FigureStep,
  NeighborsStep,
  PlotStep,
  Slider,
  Step,
  TextStep,
  TryBarsStep,
  TryCasesStep,
  TryStep,
} from "./types.ts";

const NS = "http://www.w3.org/2000/svg";
const svg = (
  tag: string,
  attributes: Record<string, string | number> = {},
  ...children: (Node | string)[]
) => {
  const el = document.createElementNS(NS, tag) as SVGElement;
  for (const [k, v] of Object.entries(attributes || {}))
    el.setAttribute(k, String(v));
  el.append(...children);
  return el;
};
const format = (n: number, digits?: number) => {
  if (!Number.isFinite(n)) return "–";
  const d = digits ?? (Math.abs(n) >= 100 ? 0 : Math.abs(n) >= 10 ? 1 : 2);
  return Words.number(Number(n.toFixed(d)), {
    maximumFractionDigits: d,
  }).replace(/^-/, "−");
};
const prose = (text: string) => {
  const box = h("div");
  readMarkdown(box, text);
  return box;
};

// --- figures ---------------------------------------------------------------
function flow(s: Extract<FigureStep, { kind: "flow" }>) {
  return h(
    "ol.flowFigure",
    s.items.map((x) => math("li", x)),
  );
}
function bars(rows: Bar[], unit: string = "", max?: number) {
  const top = max ?? Math.max(...rows.map((r) => r.value));
  return h(
    "div.barsFigure",
    rows.map((r) =>
      h(
        "div",
        h(
          "span",
          math("span", r.label),
          h("b", format(r.value, r.digits) + (unit ? " " + unit : "")),
        ),
        h("i", {
          style:
            "width:" +
            Math.max(0, Math.min(100, (r.value / (top || 1)) * 100)) +
            "%",
        }),
      ),
    ),
  );
}
function table(s: Extract<FigureStep, { kind: "table" }>) {
  return h(
    "div.tableFigure",
    h(
      "table",
      h(
        "thead",
        h(
          "tr",
          s.head.map((x) => math("th", x)),
        ),
      ),
      h(
        "tbody",
        s.rows.map((r) =>
          h(
            "tr",
            r.map((x) => math("td", x)),
          ),
        ),
      ),
    ),
  );
}
// One dot per case. Filled means the first property, a ring the second.
function caseGrid(s: Cases) {
  const total = s.both + s.onlyA + s.onlyB + s.neither,
    grid = h("div.caseGrid" + (total > 120 ? ".large" : ""), {
      role: "img",
      "aria-label": tr`${total} cases. ${s.both} with ${s.a} and ${s.b}, ${s.onlyA} with only ${s.a}, ${s.onlyB} with only ${s.b}, ${s.neither} with neither.`,
    });
  for (const [n, a, b] of [
    [s.both, 1, 1],
    [s.onlyA, 1, 0],
    [s.onlyB, 0, 1],
    [s.neither, 0, 0],
  ])
    for (let i = 0; i < n; i++)
      grid.append(h("i" + (a ? ".a" : "") + (b ? ".b" : "")));
  return grid;
}
const legend = (s: Cases) =>
  h("div.legend", h("span", h("i.a"), s.a), h("span", h("i.b"), s.b));
function scene(s: Extract<FigureStep, { kind: "scene" }>) {
  const canvas = h("canvas", {
    width: 440,
    height: 300,
    style: "display:block;margin:auto;width:220px;max-width:100%",
    role: "img",
    "aria-label": s.scene.cue,
  });
  const g = canvas.getContext("2d")!;
  g.scale(4.4, 3);
  Scenes.paint?.(g, s.scene);
  return canvas;
}
function figure(s: FigureStep) {
  const inner = () => {
    switch (s.kind) {
      case "flow":
        return flow(s);
      case "bars":
        return bars(s.bars, s.unit);
      case "table":
        return table(s);
      case "cases":
        return h("div.casesFigure", caseGrid(s), legend(s));
      case "code":
        return h("pre.codeFigure", paintCode(h("code"), s.code, s.lang));
      case "scene":
        return scene(s);
      case "original":
        return Marks.guided(s) ? Marks.tour(s) : Figures.show(s);
      case "tool":
        return Tools.figure(s);
      case "picture":
        return Marks.guided(s) ? Marks.tour(s) : Library.show(s);
    }
  };
  return h(
    "figure.figure",
    s.title && math("div.figTitle", s.title),
    inner(),
    s.caption && math("figcaption", s.caption),
  );
}

// --- experiments -----------------------------------------------------------
// A slider with notches at the values worth stopping at. The pointer settles
// into a notch when it comes close. The keyboard always moves exactly one step.
function slider(v: Omit<Slider, "id">, change: (value: number) => void) {
  const digits = Math.max(0, (String(v.step).split(".")[1] || "").length),
    out = h("output", format(v.value, digits) + (v.unit ? " " + v.unit : "")),
    id = "s" + Math.random().toString(36).slice(2),
    input = h("input", {
      type: "range",
      id,
      min: v.min,
      max: v.max,
      step: v.step,
      value: v.value,
    }),
    rail = h("div.rail");
  let pointer = false;
  // A handler that returns false would cancel the key.
  input.addEventListener("pointerdown", () => (pointer = true));
  input.addEventListener("keydown", () => (pointer = false));
  input.oninput = () => {
    let value = Number(input.value);
    if (pointer)
      for (const stop of v.stops || [])
        if (Math.abs(stop - value) < (v.max - v.min) * 0.025) value = stop;
    input.value = String(value);
    out.textContent = tr(format(value, digits) + (v.unit ? " " + v.unit : ""));
    input.setAttribute("aria-valuetext", out.textContent);
    change(value);
  };
  for (const stop of v.stops || []) {
    // The thumb is 30 px wide, so its centre travels 15 px less on each side.
    const at = (stop - v.min) / (v.max - v.min);
    rail.append(
      h("span.notch", { style: `left:calc(15px + (100% - 30px) * ${at})` }),
    );
  }
  rail.append(input);
  return h(
    "div.slider",
    h("label", { htmlFor: id }, math("span", v.label), out),
    rail,
  );
}
function ticks(low: number, high: number, count = 5) {
  const raw = (high - low) / count,
    power = Math.pow(10, Math.floor(Math.log10(raw))),
    step = [1, 2, 2.5, 5, 10]
      .map((k) => k * power)
      .find((k) => k >= raw * 0.999)!,
    list: number[] = [];
  for (
    let t = Math.ceil(low / step - 1e-9) * step;
    t <= high + step * 1e-6;
    t += step
  )
    list.push(Math.abs(t) < step * 1e-6 ? 0 : t);
  return list;
}
const strokes = ["var(--violet)", "var(--amber)", "var(--sky)", "var(--moss)"];
function axes(
  s: Pick<PlotStep, "x" | "y" | "xLabel" | "yLabel">,
  W: number,
  H: number,
  m: { l: number; r: number; t: number; b: number },
) {
  const X = (x: number) =>
      m.l + ((x - s.x[0]) / (s.x[1] - s.x[0])) * (W - m.l - m.r),
    Y = (y: number) =>
      H - m.b - ((y - s.y[0]) / (s.y[1] - s.y[0])) * (H - m.t - m.b),
    g = svg("g");
  for (const t of ticks(...s.y, 4)) {
    g.append(
      svg("path", {
        d: `M${m.l} ${Y(t)}H${W - m.r}`,
        stroke: "var(--line)",
        "stroke-width": t === 0 ? 2 : 1,
      }),
    );
    const label = svg("text", {
      x: m.l - 8,
      y: Y(t) + 4,
      "text-anchor": "end",
    });
    label.textContent = format(t);
    g.append(label);
  }
  for (const t of ticks(...s.x, 6)) {
    const label = svg("text", {
      x: X(t),
      y: H - m.b + 18,
      "text-anchor": "middle",
    });
    label.textContent = format(t);
    g.append(label);
  }
  if (s.x[0] < 0 && s.x[1] > 0)
    g.append(
      svg("path", {
        d: `M${X(0)} ${m.t}V${H - m.b}`,
        stroke: "var(--line)",
        "stroke-width": 2,
      }),
    );
  if (s.xLabel) {
    const label = svg("text", { x: W - m.r, y: H - 4, "text-anchor": "end" });
    label.textContent = tr(s.xLabel);
    g.append(label);
  }
  if (s.yLabel) {
    const label = svg("text", { x: m.l, y: 12 });
    label.textContent = tr(s.yLabel);
    g.append(label);
  }
  return { g, X, Y };
}
function plot(s: PlotStep) {
  const W = 640,
    H = 300,
    m = { l: 50, r: 14, t: s.yLabel ? 24 : 12, b: s.xLabel ? 44 : 28 },
    names = s.sliders.map((v) => v.id),
    values = Object.fromEntries(s.sliders.map((v) => [v.id, v.value])),
    curves = s.curves.map((c) => ({
      ...c,
      f: Formula.compile(c.y, [...names, "x"]),
    })),
    outs = (s.readouts || []).map((r) => ({
      ...r,
      f: Formula.compile(r.value, names),
    }));
  const { g, X, Y } = axes(s, W, H, m),
    clip = "c" + Math.random().toString(36).slice(2),
    lines = svg("g", { "clip-path": `url(#${clip})` }),
    picture = svg(
      "svg",
      { viewBox: `0 0 ${W} ${H}`, role: "img" },
      svg(
        "clipPath",
        { id: clip },
        svg("rect", {
          x: m.l,
          y: m.t,
          width: W - m.l - m.r,
          height: H - m.t - m.b,
        }),
      ),
      g,
      lines,
    ),
    readouts = h("div.readouts");
  const key = s.curves.filter((c) => c.label).length
    ? h(
        "div.legend",
        s.curves.map(
          (c, i) =>
            c.label &&
            h(
              "span",
              h("i", {
                style: `border:0;height:4px;width:18px;border-radius:4px;vertical-align:4px;background:${strokes[i % 4]}`,
              }),
              math("span", c.label),
            ),
        ),
      )
    : null;
  function draw() {
    lines.replaceChildren();
    const parts: string[] = [];
    curves.forEach((c, i) => {
      let d = "",
        pen = false;
      for (let k = 0; k <= 200; k++) {
        const x = s.x[0] + ((s.x[1] - s.x[0]) * k) / 200,
          y = c.f({ ...values, x });
        if (!Number.isFinite(y)) {
          pen = false;
          continue;
        }
        const limit = (s.y[1] - s.y[0]) * 3,
          yy = Math.max(s.y[0] - limit, Math.min(s.y[1] + limit, y));
        d += (pen ? "L" : "M") + X(x).toFixed(1) + " " + Y(yy).toFixed(1);
        pen = true;
      }
      if (c.fill && d)
        lines.append(
          svg("path", {
            d:
              d +
              `L${X(s.x[1])} ${Y(Math.max(0, s.y[0]))}L${X(s.x[0])} ${Y(Math.max(0, s.y[0]))}Z`,
            fill: strokes[i % 4],
            opacity: 0.18,
          }),
        );
      lines.append(
        svg("path", {
          d,
          fill: "none",
          stroke: strokes[i % 4],
          "stroke-width": 3.5,
          "stroke-linejoin": "round",
        }),
      );
    });
    for (const [x, y] of s.points || [])
      lines.append(
        svg("circle", {
          cx: X(x),
          cy: Y(y),
          r: 5.5,
          fill: "var(--text)",
          stroke: "var(--panel)",
          "stroke-width": 2,
        }),
      );
    readouts.replaceChildren(
      ...outs.map((r) => {
        const text =
          format(r.f(values), r.digits) + (r.unit ? " " + r.unit : "");
        parts.push(r.label + " " + text);
        return h("div", h("b", text), math("span", r.label));
      }),
    );
    picture.setAttribute(
      "aria-label",
      tr(
        (s.title || "Graph") +
          ". " +
          names.map((n) => n + " = " + format(values[n])).join(", ") +
          ". " +
          parts.join(", "),
      ),
    );
  }
  draw();
  return h(
    "div.plotFigure",
    picture,
    key,
    s.sliders.map((v) =>
      slider(v, (value) => {
        values[v.id] = value;
        draw();
      }),
    ),
    outs.length > 0 && readouts,
  );
}
function tryBars(s: TryBarsStep) {
  const names = s.sliders.map((v) => v.id),
    values = Object.fromEntries(s.sliders.map((v) => [v.id, v.value])),
    rows = s.bars.map((b) => ({ ...b, f: Formula.compile(b.value, names) })),
    host = h("div");
  const compute = () =>
    rows.map((r) => ({
      label: r.label,
      digits: r.digits,
      value: r.f(values),
    }));
  // Keep one scale while the slider moves, or the bars would lie.
  let max = s.max;
  if (!max) {
    max = 0;
    for (const v of s.sliders)
      for (const end of [v.min, v.max, v.value])
        for (const r of rows) {
          const y = r.f({ ...values, [v.id]: end });
          if (Number.isFinite(y)) max = Math.max(max, y);
        }
  }
  const draw = () => host.replaceChildren(bars(compute(), s.unit, max));
  draw();
  return h(
    "div",
    host,
    s.sliders.map((v) =>
      slider(v, (value) => {
        values[v.id] = value;
        draw();
      }),
    ),
  );
}
function tryCases(s: TryCasesStep) {
  const n: Cases = { ...s },
    grid = h("div"),
    readouts = h("div.readouts"),
    labels: Record<"both" | "onlyA" | "onlyB" | "neither", string> = {
      both: tr`${s.a} and ${s.b}`,
      onlyA: tr`only ${s.a}`,
      onlyB: tr`only ${s.b}`,
      neither: "neither",
    };
  const share = (part: number, whole: number) =>
    whole
      ? tr`${part} of ${whole} = ${Words.percent(part / whole)}`
      : "no such case";
  const steppers = h("div.steppers");
  function draw() {
    grid.replaceChildren(caseGrid(n));
    readouts.replaceChildren(
      h(
        "div",
        h("b", share(n.both, n.both + n.onlyB)),
        h("span", tr`${s.a}, among all with ${s.b}`),
      ),
      h(
        "div",
        h("b", share(n.both, n.both + n.onlyA)),
        h("span", tr`${s.b}, among all with ${s.a}`),
      ),
    );
  }
  for (const key of Object.keys(labels) as (keyof typeof labels)[]) {
    const label = labels[key];
    const count = h("b", String(n[key]));
    const move = (d: number) => () => {
      const total = n.both + n.onlyA + n.onlyB + n.neither;
      n[key] = Math.max(0, total + d > 200 ? n[key] : n[key] + d);
      count.textContent = String(n[key]);
      draw();
    };
    steppers.append(
      h(
        "div.stepper",
        h("span", label),
        h(
          "button",
          { onclick: move(-1), "aria-label": tr`Fewer · ${label}` },
          icon("minus"),
        ),
        count,
        h(
          "button",
          { onclick: move(1), "aria-label": tr`More · ${label}` },
          icon("plus"),
        ),
      ),
    );
  }
  draw();
  return h("div.casesFigure", grid, legend(s), steppers, readouts);
}
// Flowers by petal size. Drag the star and change k.
const flowers = [
  [1.4, 0.2, 0],
  [1.7, 0.4, 0],
  [1.3, 0.3, 0],
  [1.5, 0.1, 0],
  [1.9, 0.5, 0],
  [4.7, 1.4, 1],
  [4.4, 1.2, 1],
  [5.0, 1.7, 1],
  [3.9, 1.1, 1],
  [4.1, 1.5, 1],
  [6.0, 2.5, 2],
  [5.6, 1.8, 2],
  [5.1, 1.9, 2],
  [6.3, 2.1, 2],
  [5.8, 2.2, 2],
];
const species = ["setosa", "versicolor", "virginica"],
  tones = ["var(--moss)", "var(--sky)", "var(--amber)"];
function neighbors(s: NeighborsStep) {
  const W = 640,
    H = 340,
    m = { l: 50, r: 14, t: 24, b: 44 },
    box: Pick<PlotStep, "x" | "y" | "xLabel" | "yLabel"> = {
      x: [0.6, 7],
      y: [0, 2.8],
      xLabel: "petal length in cm",
      yLabel: "petal width in cm",
    },
    { g, X, Y } = axes(box, W, H, m),
    top = svg("g"),
    picture = svg(
      "svg",
      {
        viewBox: `0 0 ${W} ${H}`,
        role: "img",
        style: "touch-action:none;cursor:pointer",
      },
      g,
      top,
    ),
    verdict = h("div.readouts");
  let star = [...(s.star || [4.9, 1.75])],
    k = s.k || 1;
  function draw() {
    const near = flowers
      .map((f, i) => ({
        f,
        i,
        d: Math.hypot(f[0] - star[0], f[1] - star[1]),
      }))
      .sort((a, b) => a.d - b.d);
    const chosen = near.slice(0, k),
      votes = [0, 1, 2].map((c) => chosen.filter((n) => n.f[2] === c).length),
      best = Math.max(...votes),
      tie = votes.filter((v) => v === best).length > 1,
      winner = tie
        ? chosen.find((n) => votes[n.f[2]] === best)!.f[2]
        : votes.indexOf(best);
    top.replaceChildren();
    for (const { f } of chosen)
      top.append(
        svg("path", {
          d: `M${X(star[0])} ${Y(star[1])}L${X(f[0])} ${Y(f[1])}`,
          stroke: "var(--violet)",
          "stroke-width": 2.5,
          "stroke-dasharray": "2 6",
          "stroke-linecap": "round",
        }),
      );
    flowers.forEach((f, i) => {
      const x = X(f[0]),
        y = Y(f[1]),
        r = 8;
      if (chosen.some((n) => n.i === i))
        top.append(
          svg("circle", {
            cx: x,
            cy: y,
            r: 14,
            fill: "none",
            stroke: "var(--violet)",
            "stroke-width": 2.5,
          }),
        );
      top.append(
        f[2] === 0
          ? svg("circle", { cx: x, cy: y, r: r - 1, fill: tones[0] })
          : f[2] === 1
            ? svg("rect", {
                x: x - r + 1.5,
                y: y - r + 1.5,
                width: 2 * r - 3,
                height: 2 * r - 3,
                rx: 2,
                fill: tones[1],
              })
            : svg("path", {
                d: `M${x} ${y - r}L${x + r} ${y + r - 2}H${x - r}Z`,
                fill: tones[2],
              }),
      );
    });
    const [sx, sy] = [X(star[0]), Y(star[1])];
    let d = "";
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 6 : 14,
        a = (i * Math.PI) / 5 - Math.PI / 2;
      d +=
        (i ? "L" : "M") + (sx + r * Math.cos(a)) + " " + (sy + r * Math.sin(a));
    }
    top.append(
      svg("path", {
        d: d + "Z",
        fill: "var(--violet)",
        stroke: "var(--ground)",
        "stroke-width": 2,
        "stroke-linejoin": "round",
      }),
    );
    const text = votes
      .map((v, c) => (v ? v + " " + species[c] : ""))
      .filter(Boolean)
      .join(", ");
    verdict.replaceChildren(
      h("div", h("b", species[winner]), h("span", "predicted species")),
      h(
        "div",
        h("b", text),
        h(
          "span",
          k === 1
            ? "the nearest flower"
            : tr`votes${tie ? ", a tie, so the closer one decides" : ""}`,
        ),
      ),
    );
    picture.setAttribute(
      "aria-label",
      tr`Flowers by petal size. The star is at ${format(star[0])} by ${format(star[1])} cm. Its ${k} nearest neighbors are ${text}. Prediction ${species[winner]}.`,
    );
  }
  function drag(e: PointerEvent) {
    const r = picture.getBoundingClientRect(),
      px = ((e.clientX - r.left) / r.width) * W,
      py = ((e.clientY - r.top) / r.height) * H;
    star = [
      Math.min(
        6.9,
        Math.max(
          0.7,
          box.x[0] + ((px - m.l) / (W - m.l - m.r)) * (box.x[1] - box.x[0]),
        ),
      ),
      Math.min(
        2.7,
        Math.max(
          0.05,
          box.y[0] + ((H - m.b - py) / (H - m.t - m.b)) * (box.y[1] - box.y[0]),
        ),
      ),
    ];
    draw();
  }
  picture.onpointerdown = (e) => {
    picture.setPointerCapture(e.pointerId);
    drag(e);
  };
  picture.onpointermove = (e) =>
    picture.hasPointerCapture(e.pointerId) && drag(e);
  draw();
  return h(
    "div.plotFigure",
    picture,
    h(
      "div.legend",
      species.map((n, i) =>
        h(
          "span",
          h("i", {
            style: `border:0;background:${tones[i]};border-radius:${i === 0 ? "50%" : "3px"}`,
          }),
          n,
        ),
      ),
      h("span", "★ your flower, drag it"),
    ),
    slider(
      {
        label: tr("Neighbors that vote, k"),
        min: 1,
        max: 5,
        step: 2,
        value: k,
        stops: [1, 3, 5],
      },
      (v) => {
        k = v;
        draw();
      },
    ),
    verdict,
  );
}
function experiment(s: TryStep) {
  const inner =
    s.kind === "plot"
      ? plot(s)
      : s.kind === "bars"
        ? tryBars(s)
        : s.kind === "cases"
          ? tryCases(s)
          : s.kind === "tool"
            ? Tools.figure(s)
            : neighbors(s);
  return h(
    "figure.figure",
    s.title && math("div.figTitle", s.title),
    s.task && math("p.task", s.task),
    inner,
    s.caption && math("figcaption", s.caption),
  );
}

// --- text and worked examples ---------------------------------------------
function paragraph(s: TextStep) {
  const box = prose(s.text);
  if (s.title) box.prepend(math("h3", s.title));
  if (s.remind)
    box.append(
      h(
        "details.remind",
        math("summary", tr`Reminder: ${s.remind.term}`),
        math("p", s.remind.meaning),
      ),
    );
  return box;
}
function example(s: ExampleStep, open = Infinity) {
  const program = programOf(s),
    rows = program || s.steps,
    list = h("ol"),
    box = h(
      "div.figure.example" + (program ? ".program" : ""),
      math("div.figTitle", s.title || "Worked example"),
      list,
    );
  if (program) {
    const wide = Math.max(
      ...program.flatMap((x) => x.code.split("\n").map((l) => l.length)),
    );
    // Short lines leave room for what they do next to them.
    box.classList.toggle("beside", wide <= 44);
    box.style.setProperty("--wide", String(wide));
  }
  let shown = 0,
    number = 0;
  const draw = (i: number) => {
    if (!program) return math("li", s.steps[i].text);
    const { code, text, lines } = program[i];
    return h(
      "li",
      lines.map((line, k) => [
        h("span.n", { "aria-hidden": "true" }, String(++number)),
        h(
          "code",
          { style: "--in:" + /^ */.exec(code.split("\n")[k])![0].length },
          line,
        ),
      ]),
      text &&
        math("span.does", text, {
          style: `--lines:${lines.length || 1};--in:${/^ */.exec(code)![0].length}`,
        }),
    );
  };
  // A closing bracket is nothing to wait for.
  const closes = (i: number) =>
    !!program?.[i]?.code &&
    !/[^\s)\]};,]/.test(program[i].code) &&
    !program[i].text &&
    !program[i].ask;
  // Returns false when the last line is already visible.
  const more = () => {
    if (shown >= rows.length) return false;
    do {
      const row = draw(shown),
        { ask } = rows[shown++];
      if (ask) row.append(math("div.why", ask));
      list.append(row);
    } while (closes(shown));
    return true;
  };
  while (shown < open && more());
  return Object.assign(box, { more, left: () => rows.length - shown });
}
const render = (s: Step) =>
  s.type === "text"
    ? paragraph(s)
    : s.type === "figure"
      ? figure(s)
      : s.type === "try"
        ? experiment(s)
        : s.type === "example"
          ? example(s)
          : // What was tried is worth reading again, the request is not.
            s.type === "do"
            ? prose(s.done)
            : null;
export const Blocks = {
  render,
  example,
  slider,
  bars,
  format,
  prose,
  caseGrid,
};
