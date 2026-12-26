// The ready-made pieces of a practice tool beyond the simple controls: what the lessons
// around it are made of too, so that a tool looks as if it belonged there. Every piece
// is an element, and what shows a value has show() to put another one there.
import {
  button,
  el,
  follow,
  local,
  number,
  say,
  settable,
  toned,
  type Child,
  type Tone,
} from "./parts.ts";

type Attributes = Record<string, unknown>;

// --- layout ---------------------------------------------------------------------------
const box =
  (name: string) =>
  (first?: Attributes | Child, ...children: Child[]) => {
    const made = el("div", first, ...children);
    made.classList.add(name);
    return made;
  };
// Side by side as wide as they are, below each other, and in columns of the same width
// that go below each other on a phone.
export const row = box("row"),
  stack = box("k-stack"),
  columns = box("k-columns");

// --- styles of its own -------------------------------------------------------------------
// A tool can add what the kit does not have. It stays in the frame of the tool, and comes
// after the styles of the kit, so it wins. Drawing the tool again adds nothing twice.
const own = new Set<string>();
let sheet: HTMLStyleElement | null = null;
export function style(css: string) {
  const text = String(css);
  if (own.has(text)) return;
  own.add(text);
  sheet ||= document.head.appendChild(document.createElement("style"));
  sheet.append(text + "\n");
}

// --- pieces that show something -------------------------------------------------------------
interface CardOptions {
  title?: string;
  tone?: Tone;
  key?: string;
  // With it the whole card is a button.
  press?: () => unknown;
  pressed?: boolean;
  disabled?: boolean;
}
export function card(o: CardOptions = {}, ...children: Child[]) {
  const inside = [o.title && el("b", o.title), ...children],
    look = { class: "k-card", tone: o.tone, "data-key": o.key };
  if (!o.press) return settable(el("div", look, inside));
  const made = button("", o.press, look);
  made.append(...el("div", inside).childNodes);
  made.set({ pressed: o.pressed, disabled: o.disabled });
  return made;
}
const spoken = (name: string) => (text: string, tone?: Tone) => {
  const made = el("div", { class: name });
  const show = (text: string, tone?: Tone | null) => {
    made.textContent = text;
    toned(made, tone);
  };
  show(text, tone);
  return Object.assign(made, { show });
};
// A sentence about what is happening, and one or two words beside something.
export const message = spoken("k-message"),
  badge = spoken("k-badge");

interface BarRow {
  label: string;
  value: number;
  // What stands at the end of the row, if not the number.
  text?: string;
  tone?: Tone;
  // A line across the bar, for a limit.
  mark?: number;
  key?: string;
}
export function bars(o: { rows: BarRow[]; max?: number; unit?: string }) {
  const made = el("div", { class: "k-bars" }),
    draw = (rows: BarRow[]) => {
      const top =
          o.max ||
          Math.max(...rows.flatMap((r) => [r.value, r.mark || 0]), 0) ||
          1,
        share = (n: number) =>
          Math.max(0, Math.min(100, ((Number(n) || 0) / top) * 100)) + "%";
      // The rows stay, so that a bar can glide to its new length.
      while (made.childElementCount > rows.length) made.lastChild!.remove();
      for (const [i, r] of rows.entries()) {
        const old =
          made.children[i] ||
          made.appendChild(
            el("div", el("span"), el("b"), el("p", el("i"), el("u"))),
          );
        const [label, value, rail] = old.children,
          [bar, mark] = rail.children as HTMLCollectionOf<HTMLElement>;
        label.textContent = r.label;
        value.textContent =
          r.text ?? number(r.value) + (o.unit ? " " + o.unit : "");
        bar.style.width = share(r.value);
        mark.hidden = r.mark === undefined || r.mark === null;
        mark.style.left = share(r.mark || 0);
        toned(old, r.tone);
        if (r.key) old.setAttribute("data-key", r.key);
      }
    };
  draw(o.rows);
  return Object.assign(made, { draw });
}

type Cell =
  | Child
  | { text: Child; tone?: Tone; strong?: boolean; key?: string; span?: number };
type Line = Cell[] | { cells: Cell[]; tone?: Tone; key?: string };
interface TableOptions {
  head?: Cell[];
  rows: Line[];
  // As narrow as what is in it, and in the middle.
  compact?: boolean;
}
const isCell = (x: Cell): x is Extract<Cell, { text: Child }> =>
  !!x && typeof x === "object" && !Array.isArray(x) && !(x instanceof Node);
export function table(o: TableOptions) {
  const body = el("tbody"),
    cell = (tag: string) => (x: Cell) => {
      const c = isCell(x) ? x : { text: x };
      return el(
        tag,
        {
          // An empty cell in a colour only makes people wonder.
          tone: c.text === "" ? undefined : c.tone,
          "data-key": c.key,
          colspan: c.span,
          class: c.strong && "strong",
        },
        c.text === null || c.text === undefined
          ? ""
          : typeof c.text === "number"
            ? number(c.text, 6)
            : c.text,
      );
    },
    draw = (rows: Line[]) =>
      body.replaceChildren(
        ...rows.map((r) => {
          const line = Array.isArray(r) ? { cells: r } : r;
          return el(
            "tr",
            { tone: line.tone, "data-key": line.key },
            line.cells.map(cell("td")),
          );
        }),
      ),
    made = el(
      "div",
      { class: "k-table" + (o.compact ? " compact" : "") },
      el(
        "table",
        o.head && el("thead", el("tr", o.head.map(cell("th")))),
        body,
      ),
    );
  draw(o.rows);
  return Object.assign(made, { draw });
}

// Lines of a program. The ones that run right now stand out.
export function code(text: string, at?: number | number[]) {
  const lines = text
      .replace(/\n$/, "")
      .split("\n")
      .map((line) => el("span", line || " ")),
    show = (at?: number | number[] | null) => {
      const now = at === undefined || at === null ? [] : [at].flat();
      for (const [i, line] of lines.entries())
        line.classList.toggle("on", now.includes(i + 1));
    };
  show(at);
  return Object.assign(el("pre", { class: "k-code" }, lines), { show });
}

// --- pieces to set something ------------------------------------------------------------------
interface ToggleOptions {
  label: string;
  value: boolean;
  change: (value: boolean) => unknown;
  disabled?: boolean;
  key?: string;
}
export function toggle(o: ToggleOptions) {
  let on = !!o.value;
  const show = (value: boolean) => {
      on = !!value;
      made.setAttribute("aria-checked", String(on));
    },
    made: HTMLElement = el(
      "button",
      {
        type: "button",
        role: "switch",
        class: "k-toggle",
        "data-key": o.key,
        disabled: o.disabled,
        onclick() {
          show(!on);
          o.change(on);
        },
      },
      el("i"),
      el("span", o.label),
    );
  show(on);
  return Object.assign(made, { show });
}
// "1,5" and "1.5" are the same number for whoever types it.
export function typed(text: string) {
  const plain = text.replace(/[\s_']/g, "").replace("−", "-"),
    dots = plain.split(".").length - 1,
    commas = plain.split(",").length - 1;
  // Both, or one of them several times: then it only groups the digits.
  const last = plain.lastIndexOf(",") > plain.lastIndexOf(".") ? "," : ".",
    n =
      dots && commas
        ? plain.replaceAll(last === "," ? "." : ",", "").replace(",", ".")
        : dots > 1 || commas > 1
          ? plain.replace(/[.,]/g, "")
          : local.language === "en" && /^-?[1-9]\d{0,2},\d{3}$/.test(plain)
            ? plain.replace(",", "")
            : plain.replace(",", ".");
  return n && /\d/.test(n) ? Number(n) : NaN;
}
type FieldOptions = {
  label: string;
  unit?: string;
  disabled?: boolean;
  key?: string;
} & (
  | {
      type?: "number";
      value: number | null;
      min?: number;
      max?: number;
      whole?: boolean;
      change: (value: number | null) => unknown;
    }
  | { type: "text"; value: string; change: (value: string) => unknown }
);
export function field(o: FieldOptions) {
  const words = o.type === "text",
    // Who begins with an empty field may empty it again.
    empty = !words && (o.value === null || o.value === undefined),
    write = (value: string | number | null | undefined) =>
      value === null || value === undefined
        ? ""
        : typeof value === "number"
          ? String(value).replace(".", local.language === "en" ? "." : ",")
          : String(value);
  let value: string | number | null = o.value ?? null;
  const input = el("input", {
    type: "text",
    inputmode: words ? undefined : "decimal",
    autocomplete: "off",
    spellcheck: "false",
    class: words ? undefined : "short",
    "aria-label": o.label + (o.unit ? ", " + o.unit : ""),
    disabled: o.disabled,
    oninput() {
      if (o.type === "text") return void o.change(input.value);
      const { min = -Infinity, max = Infinity } = o,
        n = typed(input.value);
      if (!input.value.trim() && empty) o.change((value = null));
      // Half a number, or one that is out of bounds, waits until somebody is done.
      else if (n >= min && n <= max && (!o.whole || Number.isInteger(n)))
        o.change((value = n));
    },
    onchange() {
      if (o.type === "text") return;
      const { min = -Infinity, max = Infinity } = o,
        n = typed(input.value);
      if (!Number.isNaN(n)) {
        const next = Math.min(max, Math.max(min, o.whole ? Math.round(n) : n));
        if (next !== value) o.change((value = next));
      }
      input.value = write(value);
    },
  }) as HTMLInputElement;
  input.value = write(o.value);
  return Object.assign(
    el(
      "label",
      { class: "k-field", "data-key": o.key },
      el("span", o.label),
      el("div", input, o.unit && el("span", o.unit)),
    ),
    {
      show(next: string | number | null) {
        value = next;
        // Not under the fingers of somebody who is typing.
        if (document.activeElement !== input) input.value = write(next);
      },
    },
  );
}
interface StepperOptions {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  change: (value: number) => unknown;
  disabled?: boolean;
  key?: string;
}
export function stepper(o: StepperOptions) {
  const { min = 0, max = Infinity, step = 1 } = o;
  let value = o.value;
  const go = (by: number) => {
      // 0.1 + 0.2 is 0.3 here.
      const next = Number((value + by).toPrecision(12));
      if (next < min || next > max) return;
      show(next);
      o.change(next);
    },
    less = button("−", () => go(-step), {
      "aria-label": o.label + ": " + say("Less"),
    }),
    more = button("+", () => go(step), {
      "aria-label": o.label + ": " + say("More"),
    }),
    output = el("b"),
    show = (next: number) => {
      value = next;
      output.textContent = number(next, 6) + (o.unit ? " " + o.unit : "");
      less.set({ disabled: o.disabled || value - step < min });
      more.set({ disabled: o.disabled || value + step > max });
    };
  show(value);
  return Object.assign(
    el(
      "div",
      {
        class: "k-field",
        role: "group",
        "aria-label": o.label,
        "data-key": o.key,
      },
      el("span", o.label),
      el("div", { class: "k-steps" }, less, output, more),
    ),
    { show },
  );
}
interface PlayerOptions {
  at: number;
  // The last step. The first one is 0.
  end: number;
  change: (at: number) => unknown;
  // Steps per second.
  speed?: number;
  label?: string;
  disabled?: boolean;
}
// Goes through something step by step, by hand or by itself.
export function player(o: PlayerOptions) {
  let at = o.at,
    clock = 0;
  const stop = () => {
      clearInterval(clock);
      clock = 0;
      paint();
    },
    go = (next: number) => {
      at = Math.max(0, Math.min(o.end, next));
      paint();
      o.change(at);
    },
    icon = (d: string) =>
      `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="${d}" fill="currentColor"/></svg>`,
    PLAY = icon("M6 3.5v13l11-6.5z"),
    PAUSE = icon("M5 4h3.5v12H5zM11.5 4H15v12h-3.5z"),
    make = (d: string, name: string, run: () => void) => {
      const b = button("", run, { "aria-label": say(name) });
      b.innerHTML = d;
      return b;
    },
    back = make(icon("M4 4h2.5v12H4zM16 4v12L7.5 10z"), "One step back", () => {
      stop();
      go(at - 1);
    }),
    play = make(PLAY, "Play", () => {
      if (clock) return stop();
      if (at >= o.end) go(0);
      clock = window.setInterval(
        () => {
          // Drawn anew or taken away. Nobody sees this one any more.
          if (!made.isConnected) return stop();
          go(at + 1);
          if (at >= o.end) stop();
        },
        1000 / Math.max(0.1, Math.min(30, o.speed || 1.5)),
      );
      paint();
    }),
    on = make(
      icon("M13.5 4H16v12h-2.5zM4 4v12l8.5-6z"),
      "One step forward",
      () => {
        stop();
        go(at + 1);
      },
    ),
    rail = el("input", {
      type: "range",
      min: 0,
      max: o.end,
      step: 1,
      "aria-label": o.label || say("Step"),
      disabled: o.disabled,
      oninput() {
        stop();
        go(Number(rail.value));
      },
    }) as HTMLInputElement,
    output = el("b");
  function paint() {
    rail.value = String(at);
    rail.style.setProperty("--at", (o.end ? at / o.end : 0) * 100 + "%");
    output.textContent = at + " / " + o.end;
    if (play.dataset.on !== String(!!clock)) {
      play.dataset.on = String(!!clock);
      play.innerHTML = clock ? PAUSE : PLAY;
      play.setAttribute("aria-label", say(clock ? "Pause" : "Play"));
    }
    back.set({ disabled: o.disabled || at <= 0 });
    on.set({ disabled: o.disabled || at >= o.end });
    play.set({ disabled: o.disabled || o.end < 1 });
  }
  const made = el("div", { class: "k-player" }, back, play, on, rail, output);
  paint();
  return Object.assign(made, {
    show(next: number, end = o.end) {
      o.end = end;
      rail.max = String(end);
      at = next;
      paint();
    },
  });
}

// --- tiles in trays ----------------------------------------------------------------------------
interface Tile {
  label: string;
  tone?: Tone;
  // Something else than the label, such as a drawing.
  draw?: () => Child;
}
interface Tray {
  id: string;
  label?: string;
  // Its tiles never run out. Whatever comes back disappears in it.
  supply?: boolean;
  // How many fit.
  most?: number;
}
type Lists = Record<string, string[]>;
interface TraysOptions {
  tiles: Record<string, Tile | string>;
  trays: Tray[];
  state: Lists;
  change: (state: Lists) => unknown;
  disabled?: boolean;
  // All trays side by side. Otherwise the first of several lies above the others.
  even?: boolean;
}
// Puts one tile somewhere else, or returns null if it does not go.
export function moved(
  lists: Lists,
  trays: Tray[],
  from: [tray: string, place: number],
  to: [tray: string, place: number],
): Lists | null {
  const tray = (id: string) => trays.find((t) => t.id === id),
    next = Object.fromEntries(
      trays.map((t) => [t.id, [...(lists[t.id] || [])]]),
    ),
    source = tray(from[0]),
    target = tray(to[0]),
    tile = next[from[0]]?.[from[1]];
  if (!source || !target || tile === undefined) return null;
  if (source.supply && target.supply) return null;
  if (!source.supply) next[from[0]].splice(from[1], 1);
  if (target.supply) return next;
  const list = next[to[0]];
  if (source !== target && list.length >= (target.most ?? Infinity)) {
    // Where only one fits, the two change places.
    if (target.most !== 1) return null;
    const [old] = list.splice(0, 1);
    if (!source.supply) next[from[0]].splice(from[1], 0, old);
  }
  const place =
    source === target && to[1] > from[1] ? to[1] - 1 : Math.max(0, to[1]);
  list.splice(Math.min(list.length, place), 0, tile);
  return JSON.stringify(next) === JSON.stringify(lists) ? null : next;
}
// Learners sort tiles into groups, bring them into an order, or build a line of them.
export function trays(o: TraysOptions) {
  let lists: Lists = Object.fromEntries(
      o.trays.map((t) => [t.id, [...(o.state[t.id] || [])]]),
    ),
    chosen: [string, number] | null = null,
    // A drag ends with a click that means nothing.
    dragged = false;
  const made = el("div", {
      class:
        "k-trays" + (o.trays.length < 3 ? " lines" : o.even ? "" : " from"),
    }),
    boxes = new Map<string, HTMLElement>(),
    tile = (id: string): Tile => {
      const t = o.tiles[id] ?? id;
      return typeof t === "string" ? { label: t } : t;
    },
    put = (from: [string, number], to: [string, number]) => {
      const next = moved(lists, o.trays, from, to);
      chosen = null;
      if (next) lists = next;
      draw();
      if (next) o.change(JSON.parse(JSON.stringify(lists)));
      return !!next;
    },
    end = (tray: string): [string, number] => [tray, lists[tray].length];
  function tap(tray: string, place: number) {
    if (chosen && chosen[0] !== tray) return void put(chosen, [tray, place]);
    if (chosen && chosen[1] !== place)
      return void put(chosen, [tray, place + (place > chosen[1] ? 1 : 0)]);
    // With two trays there is only one other place.
    if (!chosen && o.trays.length === 2)
      return void put(
        [tray, place],
        end(o.trays.find((t) => t.id !== tray)!.id),
      );
    chosen = chosen ? null : [tray, place];
    draw();
    focus(tray, place);
  }
  const focus = (tray: string, place: number) =>
    boxes
      .get(tray)
      ?.querySelectorAll<HTMLElement>("button")
      [place]?.focus({ preventScroll: true });
  // Where a tile would land if it was let go here.
  function under(x: number, y: number, held: Element): [string, number] | null {
    for (const [id, where] of boxes) {
      const r = where.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top - 8 || y > r.bottom + 8)
        continue;
      const all = [...where.querySelectorAll("button")],
        after = all.findIndex((b) => {
          if (b === held) return false;
          const t = b.getBoundingClientRect();
          return y < t.top || (y <= t.bottom && x < t.left + t.width / 2);
        });
      return [id, after < 0 ? all.length : after];
    }
    return null;
  }
  function draw() {
    boxes.clear();
    made.replaceChildren(
      ...o.trays.map((t) => {
        const list = lists[t.id],
          free = !!chosen && chosen[0] !== t.id,
          room = el(
            "div",
            {
              class: "k-tray" + (free ? " free" : ""),
              "data-key": t.id,
              // Somebody with a keyboard gets to it once there is something to put.
              ...(free
                ? {
                    role: "button",
                    tabindex: 0,
                    "aria-label": say(
                      "Put {} here: {}",
                      tile(lists[chosen![0]][chosen![1]]).label,
                      t.label || "",
                    ),
                  }
                : { role: "group", "aria-label": t.label }),
              onclick(e: Event) {
                if (dragged || o.disabled || !chosen) return;
                if ((e.target as Element).closest(".k-tile")) return;
                put(chosen, end(t.id));
              },
              onkeydown(e: KeyboardEvent) {
                if (e.target !== room || !chosen) return;
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault();
                e.stopPropagation();
                put(chosen, end(t.id));
              },
            },
            list.map((id, i) => piece(id, t.id, i)),
          );
        boxes.set(t.id, room);
        return el("section", t.label && el("span", t.label), room);
      }),
    );
  }
  function piece(id: string, tray: string, place: number) {
    const t = tile(id),
      on = !!chosen && chosen[0] === tray && chosen[1] === place,
      b: HTMLElement = el(
        "button",
        {
          type: "button",
          class: "k-tile",
          tone: t.tone,
          "data-key": id,
          "aria-label": t.label,
          "aria-pressed": o.trays.length > 2 ? String(on) : undefined,
          disabled: o.disabled,
          onclick() {
            if (!dragged) tap(tray, place);
          },
          onkeydown(e: KeyboardEvent) {
            const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
            if (e.key === "Escape" && chosen) {
              e.stopPropagation();
              chosen = null;
              draw();
              focus(tray, place);
            }
            if (!by || o.trays.find((x) => x.id === tray)?.supply) return;
            e.preventDefault();
            const next = place + by;
            if (next < 0 || next >= lists[tray].length) return;
            put([tray, place], [tray, by > 0 ? next + 1 : next]);
            focus(tray, next);
          },
          onpointerdown(e: PointerEvent) {
            if (e.button || o.disabled) return;
            dragged = false;
            const start = [e.clientX, e.clientY];
            let target: [string, number] | null = null;
            follow(
              () => made,
              e,
              5,
              () => {
                b.classList.add("held");
              },
              (e) => {
                b.style.transform = `translate(${e.clientX - start[0]}px, ${e.clientY - start[1]}px)`;
                target = under(e.clientX, e.clientY, b);
                for (const [id, where] of boxes)
                  where.classList.toggle(
                    "over",
                    id === target?.[0] && id !== tray,
                  );
              },
              (moving, cancelled) => {
                if (!moving) return;
                dragged = true;
                setTimeout(() => (dragged = false));
                if (target && !cancelled) put([tray, place], target);
                else draw();
              },
            );
          },
        },
        t.draw ? t.draw() : t.label,
      );
    return b;
  }
  draw();
  return Object.assign(made, {
    show(next: Lists) {
      lists = Object.fromEntries(
        o.trays.map((t) => [t.id, [...(next[t.id] || [])]]),
      );
      chosen = null;
      draw();
    },
  });
}
