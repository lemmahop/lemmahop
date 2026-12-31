// Pointing at things in a picture. Outlines, names and covers lie on the same sheet as
// the picture, so they grow and move with it, see viewer.ts. Where the things are was
// found while the lesson was written, see spots.ts.
import { Blocks } from "./blocks.ts";
import { h, icon } from "./dom.ts";
import type { Child } from "./dom.ts";
import { Figures } from "./figures.ts";
import { Lesson } from "./lesson.ts";
import { Library } from "./library.ts";
import { Shapes } from "./shapes.ts";
import type { Point } from "./shapes.ts";
import { Viewer } from "./viewer.ts";
import { tr } from "./words.ts";
import type {
  Check,
  FigureStep,
  LabelCheck,
  Mark,
  SpotCheck,
  Stop,
} from "./types.ts";

type Pictured = Extract<FigureStep, { kind: "original" | "picture" }>;
type Guide = Pictured & { tour: Stop[] };
const pictured = (f?: FigureStep | null): f is Pictured =>
  f?.kind === "original" || f?.kind === "picture";
const view = (f: Pictured) =>
  f.kind === "original" ? Figures.view(f) : Library.view(f);

const NS = "http://www.w3.org/2000/svg";
const shape = (name: string, attributes: Record<string, string>) => {
  const el = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, v);
  return el;
};
// --- a picture with something on it -------------------------------------------------
interface Shown {
  // What is outlined.
  marks: Mark[];
  // What stands beside it: its name, a number, a question mark, or nothing.
  tag?: (m: Mark, i: number) => Child;
  press?: (m: Mark, i: number) => unknown;
  state?: (m: Mark, i: number) => string;
  // Everything else is a little darker.
  dim?: boolean;
  // Names in the picture that must not be read.
  cover?: Mark[];
  // Where a finger was.
  pin?: Point | null;
  // Goes closer to what is outlined.
  near?: boolean;
}
// Two colours never stand for the same thing, and one alone is always the first.
const COLOURS = 6,
  // How far apart two letters stand at least.
  DOT = 34;
function board(f: Pictured, all: Mark[]) {
  const picture = view(f),
    ratio = picture?.ratio || 1.5,
    layer = shape("svg", {
      viewBox: "0 0 100 100",
      preserveAspectRatio: "none",
      "aria-hidden": "true",
    }),
    tags = h("div.tags"),
    content = h("div.picture"),
    view_ = Viewer.stage(content, ratio, { moved: () => arrange() }),
    round = (
      label: string,
      name: Parameters<typeof icon>[0],
      act: () => void,
    ) =>
      h(
        "button.icon",
        { "aria-label": label, title: tr(label), onclick: act },
        icon(name),
      ),
    less = round("Show all of it (0)", "fit", () => view_.to()),
    more = round("Zoom in (+)", "plus", () => view_.zoom(1.7)),
    el = h(
      "div.board." + (picture?.kind || "gone"),
      { style: `--ratio:${ratio}` },
      view_.host,
      h("div.zoomKeys", less, more),
    );
  layer.classList.add("marks");
  view_.sheet.append(layer, tags);
  let most = 4,
    gone: (() => void) | undefined,
    lost = !picture;
  const missing = () => {
    lost = true;
    el.classList.add("gone");
    el.replaceChildren(
      h("p", f.shows),
      h("small", "The picture is not on this device right now."),
    );
    gone?.();
  };
  if (!picture) missing();
  else
    picture
      .load()
      .then((img) => {
        if (!img) return missing();
        content.append(img);
        const sized = () => {
          const wide = (img as HTMLImageElement).naturalWidth || 1400;
          // Not so close that only spots of colour are left.
          if (!picture.sharper && picture.kind !== "diagram")
            most = Math.max(
              1.6,
              (wide * 2.2) / Math.max(320, view_.host.clientWidth),
            );
        };
        if (img instanceof HTMLImageElement) img.decode().then(sized, () => {});
      })
      .catch(missing);
  let sharp = false;
  // Names must not lie on each other. Whatever has no room goes below or further down.
  function arrange() {
    less.disabled = view_.level() < 1.01;
    if (view_.level() > 1.3 && !sharp && picture?.sharper) {
      sharp = true;
      picture
        .sharper()
        .then((better) => better && content.replaceChildren(better))
        .catch(() => {});
    }
    const taken: DOMRect[] = [],
      room = view_.host.getBoundingClientRect();
    if (!room.width) return;
    // Two small things close together: both letters have to be seen and pressed.
    const dots: Point[] = [];
    for (const dot of tags.querySelectorAll<HTMLElement>(".tag.dot")) {
      const box = dot.dataset.box!.split(",").map(Number),
        sheet = view_.sheet.getBoundingClientRect(),
        at: Point = [box[4] * sheet.width, box[5] * sheet.height],
        there = [...at];
      for (const [x, y] of dots) {
        const far = Math.hypot(at[0] - x, at[1] - y) || 0.1,
          push = (DOT - far) / far;
        if (push > 0) {
          at[0] += (at[0] - x || 0.1) * push;
          at[1] += (at[1] - y) * push;
        }
      }
      dots.push(at);
      dot.style.translate = `${at[0] - there[0]}px ${at[1] - there[1]}px`;
    }
    for (const tag of tags.querySelectorAll<HTMLElement>(".tag.name")) {
      const box = tag.dataset.box!.split(",").map(Number),
        sheet = view_.sheet.getBoundingClientRect(),
        [w, tall] = [tag.offsetWidth, tag.offsetHeight],
        [left, top] = [
          sheet.left + box[0] * sheet.width,
          sheet.top + box[1] * sheet.height,
        ],
        [wide, high] = [box[2] * sheet.width, box[3] * sheet.height],
        // On the thing itself if that is large enough, or else right beside it.
        inside = wide > w * 1.3 && high > tall * 2.6,
        x = Math.min(
          room.right - w - 4,
          Math.max(
            room.left + 4,
            (inside ? sheet.left + box[4] * sheet.width : left + wide / 2) -
              w / 2,
          ),
        ),
        places = [
          ...(inside
            ? [sheet.top + box[5] * sheet.height - tall / 2]
            : [top - tall - 5, top + high + 5]),
        ];
      for (let i = 1; i < 7; i++) places.push(top + high + 5 + i * (tall + 3));
      tag.style.visibility =
        left > room.right ||
        left + wide < room.left ||
        top > room.bottom ||
        top + high < room.top
          ? "hidden"
          : "";
      const free = (y: number) =>
          y > room.top + 2 &&
          y + tall < room.bottom - 2 &&
          !taken.some(
            (t) =>
              x < t.right && t.left < x + w && y < t.bottom && t.top < y + tall,
          ),
        y = places.find(free) ?? places[0];
      taken.push(new DOMRect(x, y, w, tall));
      tag.style.transform = `translate(${x - sheet.left}px, ${y - sheet.top}px)`;
    }
  }
  function draw({
    marks,
    tag,
    press,
    state,
    dim,
    cover = [],
    pin,
    near,
  }: Shown) {
    const path = (m: Mark) =>
      "M" +
      m.outline
        .map(([x, y]) => (x * 100).toFixed(2) + " " + (y * 100).toFixed(2))
        .join("L") +
      "Z";
    layer.replaceChildren(
      ...(dim && marks.length
        ? [
            shape("path", {
              class: "dark",
              "fill-rule": "evenodd",
              d: "M0 0H100V100H0Z" + marks.map(path).join(""),
            }),
          ]
        : []),
      ...marks.flatMap((m, i) => {
        const colour = `c${(marks.length > 1 ? i : 0) % COLOURS} ${state?.(m, i) || ""}`;
        return ["halo", "line"].map((k) =>
          shape("path", { class: k + " " + colour, d: path(m) }),
        );
      }),
    );
    const held = [...tags.querySelectorAll("button")].indexOf(
      document.activeElement as HTMLButtonElement,
    );
    const placed = ([x, y]: Point) => `left:${x * 100}%;top:${y * 100}%`;
    tags.replaceChildren(
      ...cover
        .filter((m) => m.label)
        .map((m) => {
          const [x, y, w, tall] = m.label!;
          return h("i.cover", {
            style: `left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${tall * 100}%`,
          });
        }),
      ...marks.flatMap((m, i) => {
        const text = tag?.(m, i);
        if (text == null || text === "") return [];
        const small = String(text).length === 1,
          colour = `.c${(marks.length > 1 ? i : 0) % COLOURS}`,
          spec = (small ? ".tag.dot" : ".tag.name") + colour,
          more = {
            className: "",
            data: {
              box: [...Shapes.bounds([m]), ...m.at].join(),
              state: state?.(m, i) || "",
            },
            style: small ? placed(m.at) : "",
          };
        delete (more as { className?: string }).className;
        return [
          press
            ? h(
                ("button" + spec) as "button",
                {
                  ...more,
                  type: "button",
                  "aria-label": small && tr`Place ${i + 1} of ${marks.length}`,
                  onclick: () => press(m, i),
                },
                text,
              )
            : h(("span" + spec) as "span", more, text),
        ];
      }),
      ...(pin ? [h("i.pin", { style: placed(pin) })] : []),
    );
    if (held >= 0)
      tags.querySelectorAll("button")[held]?.focus({ preventScroll: true });
    if (near !== undefined) {
      const box = near && marks.length ? Shapes.bounds(marks) : null;
      // What fills half of it is large enough already.
      view_.to(box && Math.max(box[2], box[3]) < 0.45 ? box : null, most);
    }
    requestAnimationFrame(arrange);
  }
  return {
    el,
    host: view_.host,
    all,
    draw,
    source: picture && h("small.from", picture.source()),
    level: view_.level,
    // Calls it at once if the picture is known to be missing.
    onGone(act: () => void) {
      gone = act;
      if (lost) act();
    },
    // Where on the picture something happened.
    at(e: MouseEvent): Point | null {
      const r = view_.sheet.getBoundingClientRect(),
        p: Point = [
          (e.clientX - r.left) / r.width,
          (e.clientY - r.top) / r.height,
        ];
      return Shapes.point(p) ? [round3(p[0]), round3(p[1])] : null;
    },
  };
}
const round3 = (x: number) => Math.round(x * 1000) / 1000;

// --- a guided look ----------------------------------------------------------------------
// One stop after the other: what it is about is outlined, has its name and comes closer.
// Afterwards all names can be covered, to try whether one still knows them.
function tour(f: Guide) {
  const { tour: stops, marks = [] } = f,
    b = board(f, marks),
    asks = h(
      "div",
      h("p", "Which names do you still know? Press a question mark to check."),
    ),
    texts = stops.map((s) => Blocks.prose(s.text)),
    // All of them take the same place, so the picture stays where it is.
    text = h("div.stops", { "aria-live": "polite" }, texts, asks),
    back = h(
      "button.quiet.icon",
      { "aria-label": "Back", onclick: () => go(at - 1) },
      icon("back"),
    ),
    on = h(
      "button.quiet.icon",
      { "aria-label": "Next", onclick: () => go(at + 1) },
      icon("next"),
    ),
    dots = h(
      "span.dots",
      stops.map((_, i) =>
        h("button", {
          "aria-label": tr`Place ${i + 1} of ${stops.length}`,
          onclick: () => go(i),
        }),
      ),
    ),
    quiz = h(
      "button.quiet",
      { "aria-pressed": "false", onclick: () => cover(!covered) },
      "",
    ),
    known = marks.filter((m) => stops.some((s) => s.show.includes(m.name)));
  let at = 0,
    covered = false,
    open = new Set<Mark>();
  function go(next: number) {
    if (next < 0 || next >= stops.length) return;
    at = next;
    covered = false;
    show(true);
    // The picture and what is said about it are seen together.
    const all = el.closest("figure") || el,
      box = all.getBoundingClientRect();
    if (box.top < 70 || box.bottom > innerHeight - 90)
      all.scrollIntoView({
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
    el.dispatchEvent(new Event("stop"));
  }
  function cover(yes: boolean) {
    covered = yes;
    open = new Set();
    show(true);
  }
  function show(move = false) {
    const stop = stops[at],
      now = marks.filter((m) => stop.show.includes(m.name));
    if (covered)
      b.draw({
        marks: known,
        cover: known,
        tag: (m) => (open.has(m) ? m.name : "?"),
        press(m) {
          if (!open.delete(m)) open.add(m);
          show();
        },
        ...(move ? { near: false } : {}),
      });
    else
      b.draw({
        marks: now,
        tag: (m) => m.name,
        dim: true,
        ...(move ? { near: true } : {}),
      });
    texts.forEach((t, i) => t.classList.toggle("now", !covered && i === at));
    asks.classList.toggle("now", covered);
    back.disabled = covered || at === 0;
    on.disabled = covered || at === stops.length - 1;
    [...dots.children].forEach((d, i) =>
      d.setAttribute("aria-current", String(!covered && i === at)),
    );
    quiz.hidden = known.length < 2;
    quiz.setAttribute("aria-pressed", String(covered));
    quiz.textContent = tr(covered ? "Show the names" : "Cover the names");
  }
  const el = h(
    "div.tour",
    text,
    b.el,
    b.source,
    h("div.tourBar", back, stops.length > 1 && dots, on, quiz),
  );
  show();
  // The first place comes closer once somebody has seen all of it.
  setTimeout(() => el.isConnected && at === 0 && !covered && show(true), 900);
  return Object.assign(el, {
    more: () => go(at + 1),
    left: () => stops.length - 1 - at,
  });
}
const guided = (f: FigureStep): f is Guide => pictured(f) && !!f.tour?.length;

// --- in a question ------------------------------------------------------------------------
// The picture above a question. What it asks about is outlined and has no name.
function above(s: Check): Node | null {
  if (!s.figure || s.kind === "spot" || s.kind === "label") return null;
  const f = s.figure,
    marks = s.marks?.filter((m) => s.point?.includes(m.name));
  if (!pictured(f) || !marks?.length) return Blocks.render(f);
  const b = board(f, marks);
  b.draw({ marks, dim: true, cover: s.marks, near: true });
  return h("figure.figure", b.el, b.source);
}
// The same picture with every name, once it was answered.
function solved(s: Check): Node | null {
  if (!pictured(s.figure) || !s.marks?.length) return null;
  const b = board(s.figure, s.marks),
    marks =
      s.kind === "spot"
        ? s.marks.filter((m) => m.name === s.target)
        : s.kind === "label"
          ? s.marks.filter((m) => s.parts.includes(m.name))
          : s.marks.filter((m) => s.point?.includes(m.name));
  b.draw({ marks, tag: (m) => m.name, near: false });
  return h("figure.figure", b.el, b.source);
}
interface Result {
  right: boolean | null;
  wrong?: number[];
}
// "Tap on …". A pin says where, and counts only once it is handed in.
function spot(s: SpotCheck, changed: () => void, old?: string | null) {
  const b = board(s.figure as Pictured, s.marks!),
    target = s.marks!.find((m) => m.name === s.target)!;
  let pin: Point | null = null,
    won = false,
    locked = false;
  try {
    const kept = JSON.parse(old || "null");
    if (Shapes.point(kept)) pin = kept;
  } catch {}
  const fresh = () => b.draw({ marks: [], cover: s.marks, pin });
  const put = (next: Point) => {
    pin = next;
    fresh();
    changed();
  };
  b.host.tabIndex = 0;
  b.host.setAttribute("role", "application");
  b.host.setAttribute(
    "aria-label",
    tr`${(s.figure as Pictured).shows} Move the pin with the arrow keys.`,
  );
  b.host.addEventListener("click", (e) => {
    const at = !locked && b.at(e);
    if (at) put(at);
  });
  b.host.addEventListener("keydown", (e) => {
    const way = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[e.key];
    if (!way || locked) return;
    e.preventDefault();
    e.stopPropagation();
    const by = e.shiftKey ? 0.1 : 0.02,
      [x, y] = pin || [0.5, 0.5],
      hold = (v: number) => round3(Math.min(1, Math.max(0, v)));
    put([hold(x + way[0] * by), hold(y + way[1] * by)]);
  });
  fresh();
  return {
    el: h("div.spotTask", b.el, b.source),
    gone: b.onGone,
    answer: () => (pin ? [...pin] : []),
    ready: () => !!pin,
    focus: () => b.host.focus({ preventScroll: true }),
    show(result: Result | "guess" | number | null) {
      if (!result || typeof result !== "object") return;
      won = !!result.right;
      if (won) return;
      // What they hit has its name. Where the right one is stays open.
      const other = pin && Shapes.hit(s.marks!, pin);
      b.draw({
        marks: other && other !== target ? [other] : [],
        tag: (m) => m.name,
        state: () => "wrong",
        cover: s.marks,
        pin,
      });
    },
    lock(reveal?: boolean) {
      locked = true;
      b.host.removeAttribute("tabindex");
      if (!reveal && !won) return;
      b.draw({
        marks: [target],
        tag: (m) => m.name,
        state: () => "right",
        pin,
      });
    },
  };
}
// Letters, because a picture can have numbers of its own.
const letter = (n: number) => String.fromCharCode(65 + n);
// Letters in the picture and names below it. A name goes to the place that is marked.
function label(s: LabelCheck, changed: () => void, old?: string | null) {
  const marks = s.parts.map((n) => s.marks!.find((m) => m.name === n)!),
    b = board(s.figure as Pictured, s.marks!),
    names = Lesson.names(s),
    order = shuffled(names.length),
    places = shuffled(marks.length);
  let picks: (number | null)[] = marks.map(() => null),
    now: number | null = places[0],
    bad: number[] | null = null,
    locked = false;
  try {
    const kept = JSON.parse(old || "null");
    if (Array.isArray(kept) && kept.length === picks.length) picks = kept;
  } catch {}
  const empty = () => places.find((i) => picks[i] === null) ?? null;
  const chips = h("div.chips", { role: "group", "aria-label": "Names" });
  function draw() {
    b.draw({
      // The letters follow no order that would tell something.
      marks: places.map((i) => marks[i]),
      cover: s.marks,
      tag: (_, n) => letter(n),
      state(m) {
        const i = marks.indexOf(m);
        return bad
          ? bad.includes(i)
            ? "wrong"
            : "right"
          : i === now && !locked
            ? "now"
            : "";
      },
      ...(locked
        ? {}
        : {
            press(m) {
              const i = marks.indexOf(m);
              if (picks[i] !== null) {
                picks[i] = null;
                bad = null;
                changed();
              }
              now = i;
              draw();
            },
          }),
    });
    chips.replaceChildren(
      ...order.map((n) => {
        const part = picks.indexOf(n),
          place = places.indexOf(part);
        return h(
          "button",
          {
            type: "button",
            disabled: locked,
            data: {
              state:
                !bad || part < 0 ? "" : bad.includes(part) ? "wrong" : "right",
            },
            "aria-pressed": String(part >= 0),
            onclick() {
              const there = picks.indexOf(n);
              if (there >= 0) {
                picks[there] = null;
                now = there;
              } else {
                now ??= empty();
                if (now === null) return;
                picks[now] = n;
                now = empty();
              }
              bad = null;
              draw();
              changed();
              chips.querySelectorAll("button")[order.indexOf(n)]?.focus();
            },
          },
          part >= 0 && h("b.c" + (place % COLOURS), letter(place)),
          names[n],
        );
      }),
    );
  }
  now = empty();
  draw();
  return {
    el: h("div.spotTask", b.el, b.source, chips),
    gone: b.onGone,
    answer: () => [...picks],
    ready: () => !picks.includes(null),
    show(result: Result | "guess" | number | null) {
      if (!result || typeof result !== "object") return;
      bad = result.wrong || [];
      now = null;
      draw();
    },
    lock(reveal?: boolean) {
      locked = true;
      now = null;
      if (reveal) {
        picks = marks.map((_, i) => i);
        bad = [];
      }
      draw();
    },
  };
}
const shuffled = (n: number) => {
  const list = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
};
export const Marks = {
  tour,
  guided,
  above,
  solved,
  spot,
  label,
  pictured,
  view,
};
