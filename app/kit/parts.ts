// What practice tools are built from: elements, controls, numbers and dragging. Runs
// inside the sealed frame of a tool, see frame.ts, and knows nothing about the app.

export type Child =
  Node | string | number | false | null | undefined | readonly Child[];
type Attributes = Record<string, unknown>;
// What a colour means. kit.css gives everything with a tone its colour.
export type Tone = "accent" | "good" | "bad" | "warn" | "info" | "quiet";

// Set by the frame: the language of the learner, and the words of the kit in it.
export const local = { language: "en", words: {} as Record<string, string> };
// The pictures of the course that this tool names, by their id.
export interface Picture {
  id: string;
  name: string;
  ratio: number;
  svg?: string;
  data?: string;
}
export const pictures = new Map<string, Picture>(),
  // Asked for and not there.
  missing = new Set<string>();
export const say = (text: string, ...parts: unknown[]) => {
  let i = 0;
  return (local.words[text] || text).replace(/\{\}/g, () => String(parts[i++]));
};

function fill(el: Element, attributes: Attributes, children: Child[]) {
  for (const [key, value] of Object.entries(attributes || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on") && typeof value === "function")
      el.addEventListener(
        key.slice(2).toLowerCase(),
        value as unknown as EventListener,
      );
    else if (key === "text") el.textContent = String(value);
    else if (key === "value" && "value" in el) (el as any).value = value;
    // { width: "40%", "--at": 3 } as well as a text.
    else if (key === "style" && typeof value === "object")
      for (const [name, x] of Object.entries(value as object))
        (el as HTMLElement).style.setProperty(
          name.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase()),
          String(x),
        );
    else el.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat(4) as Exclude<Child, readonly Child[]>[])
    if (child !== undefined && child !== null && child !== false)
      el.append(child instanceof Node ? child : String(child));
  return el;
}
const plain = (x: unknown): x is Attributes =>
  !!x && typeof x === "object" && !(x instanceof Node) && !Array.isArray(x);
// el("p", { class: "note" }, "Hello") and svg("circle", { r: 4 }) build one element.
// The attributes can be left out.
const make =
  <E extends Element>(create: (tag: string) => E) =>
  (tag: string, first?: Attributes | Child, ...children: Child[]) =>
    plain(first)
      ? (fill(create(tag), first, children) as E)
      : (fill(create(tag), {}, [first as Child, ...children]) as E);
export const el = make<HTMLElement>((tag) => document.createElement(tag));
export const svg = make<SVGElement>((tag) =>
  document.createElementNS("http://www.w3.org/2000/svg", tag),
);

// --- numbers ------------------------------------------------------------------------
// 1234.5 as people write it in the language of the learner.
export const number = (n: number, digits = 3) =>
  !Number.isFinite(n)
    ? "–"
    : (n === 0 ? 0 : Number(n.toPrecision(digits)))
        .toLocaleString(local.language, { maximumFractionDigits: 12 })
        .replace("-", "−");
const steps: [number, string][] = [
  [1e9, "G"],
  [1e6, "M"],
  [1e3, "k"],
  [1, ""],
  [1e-3, "m"],
  [1e-6, "µ"],
  [1e-9, "n"],
  [1e-12, "p"],
];
// 0.015 with "A" is 15 mA, 4700 with "Ω" is 4.7 kΩ.
export function format(n: number, unit = "", digits = 3) {
  if (!Number.isFinite(n) || !unit)
    return number(n, digits) + (unit ? " " + unit : "");
  const size = Math.abs(Number(n.toPrecision(digits))),
    [by, prefix] =
      size < 1e-12
        ? [1, ""]
        : steps.find(([by]) => size >= by) || steps.at(-1)!;
  return number(size < 1e-12 ? 0 : n / by, digits) + " " + prefix + unit;
}
// Solves a system of linear equations. Null if it has no single solution.
export function solve(matrix: number[][], right: number[]) {
  const n = right.length,
    a = matrix.map((row, i) => [...row, right[i]]);
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++)
      if (Math.abs(a[r][c]) > Math.abs(a[best][c])) best = r;
    if (!(Math.abs(a[best][c]) > 1e-12)) return null;
    [a[c], a[best]] = [a[best], a[c]];
    for (let r = 0; r < n; r++) {
      const by = r === c ? 0 : a[r][c] / a[c][c];
      if (by) for (let k = c; k <= n; k++) a[r][k] -= by * a[c][k];
    }
  }
  return a.map((row, i) => row[n] / row[i]);
}
// Which connections belong together. nets(wires)("R1.0") gives the same name for
// everything that is joined by wires, over any number of steps.
export function nets(wires: { from: string; to: string }[]) {
  const up = new Map<string, string>(),
    root = (x: string): string => {
      const next = up.get(x);
      return next === undefined || next === x ? x : root(next);
    };
  for (const { from, to } of wires) up.set(root(from), root(to));
  return root;
}

// --- controls -------------------------------------------------------------------------
export const toned = (made: Element, tone?: Tone | null) =>
  tone ? made.setAttribute("tone", tone) : made.removeAttribute("tone");
interface Settings {
  tone?: Tone | null;
  pressed?: boolean;
  disabled?: boolean;
  text?: string;
}
// Changes how something looks without making it anew.
export const settable = <E extends HTMLElement>(made: E) =>
  Object.assign(made, {
    set(o: Settings) {
      if ("tone" in o) toned(made, o.tone);
      if (o.pressed !== undefined)
        made.setAttribute("aria-pressed", String(!!o.pressed));
      if (o.disabled !== undefined && made instanceof HTMLButtonElement)
        made.disabled = !!o.disabled;
      if (o.text !== undefined) made.textContent = o.text;
    },
  });
export const button = (text: string, run: () => unknown, more?: Attributes) =>
  settable(el("button", { type: "button", onclick: run, ...more }, text));
interface SliderOptions {
  label: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  unit?: string;
  change: (value: number) => unknown;
  disabled?: boolean;
  key?: string;
}
export function slider(o: SliderOptions) {
  const paint = (n: number) => {
      output.textContent = number(n, 4) + (o.unit ? " " + o.unit : "");
      // How much of the rail is behind the handle.
      const at = (n - o.min) / (o.max - o.min || 1);
      input.style.setProperty("--at", Math.max(0, Math.min(1, at)) * 100 + "%");
    },
    output = el("b"),
    input = el("input", {
      type: "range",
      min: o.min,
      max: o.max,
      step: o.step || (o.max - o.min) / 100,
      "aria-label": o.label,
      disabled: o.disabled,
      oninput() {
        const n = Number((input as HTMLInputElement).value);
        paint(n);
        o.change(n);
      },
    });
  // Only after its limits, or the browser would cut it to the ones it starts with.
  const show = (n: number) => {
    (input as HTMLInputElement).value = String(n);
    paint(n);
  };
  show(o.value);
  return Object.assign(
    el(
      "label",
      { class: "slider", "data-key": o.key },
      el("span", o.label, output),
      input,
    ),
    { show },
  );
}
type Option = string | number | { value: string | number; label: string };
interface ChoiceOptions {
  label: string;
  options: Option[];
  value: string | number;
  change: (value: string | number) => unknown;
  disabled?: boolean;
  key?: string;
}
export function choice(o: ChoiceOptions) {
  const rows = o.options.map((x) =>
    typeof x === "object" ? x : { value: x, label: String(x) },
  );
  // A few short ones stand side by side, one tap each. More go into a list.
  if (rows.length < 5 && rows.map((x) => x.label).join("").length <= 26) {
    const all = rows.map((x) =>
        button(
          x.label,
          () => {
            show(x.value);
            o.change(x.value);
          },
          { disabled: o.disabled },
        ),
      ),
      show = (value: string | number) => {
        for (const [i, b] of all.entries())
          b.set({ pressed: rows[i].value === value });
      };
    show(o.value);
    return Object.assign(
      el(
        "div",
        {
          class: "choice",
          role: "group",
          "aria-label": o.label,
          "data-key": o.key,
        },
        el("span", o.label),
        el("div", { class: "taps" }, all),
      ),
      { show },
    );
  }
  const select = el(
    "select",
    {
      disabled: o.disabled,
      onchange: () =>
        o.change(rows[(select as HTMLSelectElement).selectedIndex].value),
    },
    rows.map((x) => el("option", x.label)),
  );
  const show = (value: string | number) => {
    (select as HTMLSelectElement).selectedIndex = Math.max(
      0,
      rows.findIndex((x) => x.value === value),
    );
  };
  show(o.value);
  return Object.assign(
    el(
      "label",
      { class: "choice", "data-key": o.key },
      el("span", o.label),
      select,
    ),
    { show },
  );
}
// A number with its name below it. show() puts another one there.
export function readout(label: string, text = "–", tone?: Tone) {
  const value = el("b", text),
    made = el("div", { class: "readout", tone }, value, el("span", label));
  return Object.assign(made, {
    show(next: string | number, tone?: Tone | null) {
      value.textContent = typeof next === "number" ? number(next) : next;
      toned(made, tone);
    },
  });
}

// --- dragging ---------------------------------------------------------------------------
interface DragOptions {
  // The picture whose coordinates count. Otherwise the one around the element.
  svg?: SVGSVGElement;
  // Where the thing is now, and how far an arrow key moves it.
  at: () => [number, number];
  step?: number;
  begin?: () => unknown;
  move: (x: number, y: number) => unknown;
  // "moved" is false after a mere tap.
  end?: (moved: boolean) => unknown;
  disabled?: boolean;
}
export function point(
  picture: SVGSVGElement,
  e: { clientX: number; clientY: number },
): [number, number] {
  const box = picture.getBoundingClientRect(),
    view = picture.viewBox.baseVal,
    // A picture keeps its proportions and is centred in what is left.
    scale = Math.min(box.width / view.width, box.height / view.height) || 1;
  return [
    view.x +
      (e.clientX - box.left - (box.width - view.width * scale) / 2) / scale,
    view.y +
      (e.clientY - box.top - (box.height - view.height * scale) / 2) / scale,
  ];
}
// Follows a pointer until it is lifted. The window listens and not the element, because
// a tool draws itself anew while something moves. "start" runs once it is no tap any more.
export function follow(
  picture: () => Element,
  e: PointerEvent,
  far: number,
  start: () => boolean | void,
  move: (e: PointerEvent) => unknown,
  end: (moved: boolean, cancelled: boolean) => unknown,
) {
  const from = [e.clientX, e.clientY];
  let moving = false;
  const moved = (e: PointerEvent) => {
      if (!moving) {
        if (Math.hypot(e.clientX - from[0], e.clientY - from[1]) < far) return;
        if (start() === false) return stop(e);
        moving = true;
        // The picture stays, so a finger stays with it, also outside of the frame.
        try {
          picture().setPointerCapture(e.pointerId);
        } catch {}
      }
      e.preventDefault();
      move(e);
    },
    stop = (e: PointerEvent) => {
      removeEventListener("pointermove", moved);
      removeEventListener("pointerup", stop);
      removeEventListener("pointercancel", stop);
      end(moving, e.type !== "pointerup");
    };
  addEventListener("pointermove", moved, { passive: false });
  addEventListener("pointerup", stop);
  addEventListener("pointercancel", stop);
}
// Makes something move with a finger, a mouse or the arrow keys.
export function drag(thing: Element, o: DragOptions) {
  const target = thing as SVGElement | HTMLElement;
  if (o.disabled) {
    // Only a picture now, even if the tool called it a button.
    if (target.getAttribute("role") === "button")
      target.setAttribute("role", "img");
    return target;
  }
  if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "0");
  target.style.touchAction = "none";
  target.style.cursor = "grab";
  const picture = () => o.svg || (target as SVGElement).ownerSVGElement!;
  target.addEventListener("pointerdown", ((e: PointerEvent) => {
    if (e.button) return;
    e.stopPropagation();
    const svg = picture(),
      from = point(svg, e),
      at = o.at(),
      off = [at[0] - from[0], at[1] - from[1]];
    o.begin?.();
    follow(
      () => svg,
      e,
      4,
      () => {},
      (e) => {
        const [x, y] = point(svg, e);
        o.move(x + off[0], y + off[1]);
      },
      (moved) => o.end?.(moved),
    );
  }) as EventListener);
  target.addEventListener("keydown", ((e: KeyboardEvent) => {
    const by = ARROWS[e.key];
    if (!by || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const [x, y] = o.at(),
      step = o.step || 1,
      reach = () => [
        ...document.querySelectorAll<HTMLElement>(
          "[tabindex],button,input,select",
        ),
      ],
      place = reach().indexOf(target as HTMLElement);
    o.begin?.();
    o.move(x + by[0] * step, y + by[1] * step);
    o.end?.(true);
    // It may have been drawn anew. The next key belongs to the new one.
    if (!target.isConnected) reach()[place]?.focus({ preventScroll: true });
  }) as EventListener);
  return target;
}
export const ARROWS: Record<string, [number, number] | undefined> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

// --- a graph ------------------------------------------------------------------------------
interface Curve {
  points: [number, number][];
  label?: string;
  colour?: string;
  tone?: Tone;
  // "marks" are short lines, for example what theory says above the bar of what happened.
  as?: "line" | "bars" | "dots" | "marks";
}
interface PlotOptions {
  // From where to where, or the names of what stands beside each other, at 0, 1, 2 ...
  x: [number, number] | string[];
  y: [number, number];
  xLabel?: string;
  yLabel?: string;
  curves?: Curve[];
}
const tones = ["accent", "warn", "info", "good"].map((x) => `var(--${x})`),
  ink = (c: Curve, i: number) =>
    c.colour ||
    (c.tone
      ? `var(--${c.tone === "quiet" ? "dim" : c.tone})`
      : tones[i % tones.length]);
// A step between the lines of an axis that people can count with.
const ticks = ([low, high]: [number, number], most = 5) => {
  const raw = (high - low) / most,
    size = 10 ** Math.floor(Math.log10(raw)),
    by = [1, 2, 5, 10].map((k) => k * size).find((k) => k >= raw * 0.999)!,
    out: number[] = [];
  if (!(raw > 0 && Number.isFinite(raw))) return [low];
  for (let v = Math.ceil(low / by - 1e-9) * by; v <= high + by / 1e6; v += by)
    out.push(Math.abs(v) < by / 1e6 ? 0 : v);
  return out;
};
export function plot(o: PlotOptions) {
  const [W, H, l, r, b] = [440, 230, 48, 10, 44],
    clip = "clip" + Math.random().toString(36).slice(2),
    key = el("div", { class: "legend" }),
    picture = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "plot" });
  let curves = o.curves || [];
  function paint() {
    const names = typeof o.x[0] === "string" ? (o.x as string[]) : null,
      [low, high] = names
        ? [-0.5, names.length - 0.5]
        : (o.x as [number, number]),
      t = o.yLabel ? 28 : 12,
      X = (x: number) => l + ((x - low) / (high - low)) * (W - l - r),
      Y = (y: number) =>
        H - b - ((y - o.y[0]) / (o.y[1] - o.y[0])) * (H - t - b),
      // So many names that they would touch: only every second one, every third ...
      wide = innerWidth > 480 ? 7.5 : 10,
      every = names
        ? Math.ceil(
            (names.length *
              (Math.max(...names.map((x) => x.length)) * wide + 6)) /
              (W - l - r),
          )
        : 1,
      foot = (x: number, text: string) =>
        svg("text", { x: X(x), y: H - b + 17, "text-anchor": "middle" }, text),
      // Whole numbers that are countable get a line each.
      span = high - low;
    picture.replaceChildren(
      svg(
        "clipPath",
        { id: clip },
        svg("rect", { x: l, y: t, width: W - l - r, height: H - t - b }),
      ),
      ...(names
        ? names.flatMap((name, i) => (i % every ? [] : foot(i, name)))
        : ticks([low, high], span >= 4 && span <= 14 ? span : 5).flatMap(
            (v) => [
              svg("line", {
                class: "grid",
                x1: X(v),
                x2: X(v),
                y1: t,
                y2: H - b,
              }),
              foot(v, number(v)),
            ],
          )),
      ...ticks(o.y).flatMap((v) => [
        svg("line", { class: "grid", x1: l, x2: W - r, y1: Y(v), y2: Y(v) }),
        svg("text", { x: l - 7, y: Y(v) + 4, "text-anchor": "end" }, number(v)),
      ]),
      o.xLabel
        ? svg("text", { x: W - r, y: H - 5, "text-anchor": "end" }, o.xLabel)
        : "",
      o.yLabel ? svg("text", { x: 4, y: 14 }, o.yLabel) : "",
      svg(
        "g",
        { "clip-path": `url(#${clip})` },
        curves.map((c, i) => curve(c, ink(c, i), X, Y, [low, high])),
      ),
    );
    key.replaceChildren(
      ...curves.flatMap((c, i) =>
        c.label
          ? el(
              "span",
              el("i", {
                class: c.as === "bars" || c.as === "dots" ? c.as : undefined,
                style: "background:" + ink(c, i),
              }),
              c.label,
            )
          : [],
      ),
    );
  }
  function curve(
    c: Curve,
    colour: string,
    X: (x: number) => number,
    Y: (y: number) => number,
    [low, high]: [number, number],
  ) {
    const points = c.points.filter((p) => p.every(Number.isFinite));
    if (!c.as || c.as === "line")
      return svg("polyline", {
        points: points
          .map(([x, y]) => X(x).toFixed(1) + "," + Y(y).toFixed(1))
          .join(" "),
        fill: "none",
        stroke: colour,
        "stroke-width": 3,
        "stroke-linejoin": "round",
      });
    // As wide as the two that are closest to each other leave room for.
    const sorted = points.map((p) => p[0]).sort((a, b) => a - b),
      near = Math.min(
        ...sorted.slice(1).map((x, i) => x - sorted[i] || Infinity),
        (high - low) / 6,
      ),
      wide = Math.max(1, X(low + near) - X(low)) * 0.72,
      zero = Y(Math.max(o.y[0], Math.min(o.y[1], 0)));
    return svg(
      "g",
      points.map(([x, y]) =>
        c.as === "dots"
          ? svg("circle", { cx: X(x), cy: Y(y), r: 4.5, fill: colour })
          : c.as === "marks"
            ? svg("rect", {
                x: X(x) - wide / 2 - 2,
                y: Y(y) - 1.5,
                width: wide + 4,
                height: 3,
                rx: 1.5,
                fill: colour,
              })
            : svg("rect", {
                x: X(x) - wide / 2,
                y: Math.min(zero, Y(y)),
                width: wide,
                height: Math.abs(Y(y) - zero),
                rx: Math.min(4, wide / 4),
                fill: colour,
              }),
      ),
    );
  }
  paint();
  return Object.assign(el("div", picture, key), {
    // The axes stay, unless there are new ones.
    draw(next: Curve[], axes: Partial<Pick<PlotOptions, "x" | "y">> = {}) {
      curves = next;
      Object.assign(o, axes);
      paint();
    },
  });
}

// --- pictures ------------------------------------------------------------------------------
interface ImageOptions {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  turn?: number;
}
// One of the pictures of the course as part of a drawing.
export function image(id: string, o: ImageOptions = {}) {
  const p = pictures.get(id),
    ratio = p?.ratio || 1.5,
    { x = 0, y = 0, turn = 0 } = o,
    width = o.width || (o.height ? o.height * ratio : 100),
    height = o.height || width / ratio,
    place = { x, y, width, height },
    box = svg("g", {
      "data-picture": id,
      role: "img",
      "aria-label": p?.name || id,
      transform:
        turn && `rotate(${turn * 90} ${x + width / 2} ${y + height / 2})`,
    });
  if (!p) missing.add(id);
  if (p?.svg) {
    const doc = new DOMParser().parseFromString(p.svg, "image/svg+xml"),
      drawing = document.importNode(doc.documentElement, true);
    for (const [k, v] of Object.entries(place))
      drawing.setAttribute(k, String(v));
    box.append(drawing);
  } else if (p?.data) box.append(svg("image", { ...place, href: p.data }));
  // Not on this device yet. Its name says what belongs there.
  else
    box.append(
      svg("rect", {
        ...place,
        rx: 4,
        fill: "var(--soft)",
        stroke: "var(--line)",
      }),
      svg(
        "text",
        {
          x: x + width / 2,
          y: y + height / 2,
          "text-anchor": "middle",
          "dominant-baseline": "middle",
          "font-size": Math.min(
            16,
            height / 2,
            (width * 1.7) / (p?.name || id).length,
          ),
        },
        p?.name || id,
      ),
    );
  return box;
}
