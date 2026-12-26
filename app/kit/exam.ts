// Nobody reads the code of a tool before a learner meets it. So it has to solve its own
// samples, and to survive somebody who presses and pulls everything at random. Every
// problem comes back as a sentence that the tutor can repair.
import { describe, judge, now, open, trouble } from "./frame.ts";
import { missing } from "./parts.ts";

export interface Sample {
  setup: any;
  goal: any;
  // A state that reaches the goal, and states that a learner could end up with that
  // do not.
  solved: any;
  wrong?: any[];
}
export interface Report {
  problems: string[];
  // What each sample says about its solution, for a second look.
  says: { start: string; solved: string; rows: string[] }[];
}

const root = () => document.querySelector("main")!;
const pause = () => new Promise((done) => setTimeout(done));
// The same places on every run, or a problem could not be found again.
function dice(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}
// The size of letters after the picture was made to fit.
function small() {
  const found: string[] = [];
  for (const t of root().querySelectorAll<SVGTextElement>("svg text")) {
    if (t.closest("button,[data-picture]") || !t.textContent?.trim()) continue;
    const size = parseFloat(getComputedStyle(t).fontSize),
      scale = t.getScreenCTM()?.a || 1,
      turned = Math.hypot(t.getScreenCTM()?.a || 1, t.getScreenCTM()?.b || 0);
    if (size * Math.max(Math.abs(scale), turned) < 9)
      found.push(t.textContent.trim().slice(0, 30));
  }
  return found;
}
// Letters that hang over the edge of their picture are cut off there.
function cut() {
  const found: string[] = [];
  for (const picture of root().querySelectorAll("svg")) {
    if (picture.closest("button") || picture.parentElement?.closest("svg"))
      continue;
    const edge = picture.getBoundingClientRect();
    for (const t of picture.querySelectorAll("text")) {
      const box = t.getBoundingClientRect();
      if (
        t.textContent?.trim() &&
        !t.closest("[data-picture]") &&
        Math.max(
          edge.left - box.left,
          box.right - edge.right,
          edge.top - box.top,
          box.bottom - edge.bottom,
        ) > 4
      )
        found.push(t.textContent.trim().slice(0, 30));
    }
  }
  return found;
}
function crowded() {
  const all = [...root().querySelectorAll<SVGTextElement>("svg text")]
    .filter((t) => t.textContent?.trim() && !t.closest("button,[data-picture]"))
    .map((t) => ({
      text: t.textContent!.trim().slice(0, 30),
      box: t.getBoundingClientRect(),
    }));
  for (const [i, a] of all.entries())
    for (const b of all.slice(i + 1)) {
      const w =
          Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left),
        h =
          Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top),
        least = Math.min(
          a.box.width * a.box.height,
          b.box.width * b.box.height,
        );
      if (w > 0 && h > 0 && w * h > least * 0.35) return [a.text, b.text];
    }
  return null;
}
const press = (el: Element, type: string, x: number, y: number) =>
  el.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      pointerId: 7,
      isPrimary: true,
      button: 0,
      buttons: type === "pointerup" ? 0 : 1,
      clientX: x,
      clientY: y,
    }),
  );
// Pulls, presses and types without knowing what it does. It returns how much of it
// changed something.
async function play(seed: number) {
  const roll = dice(seed),
    any = <T>(list: T[]) => list[Math.floor(roll() * list.length)];
  let changes = 0,
    before = JSON.stringify(now());
  const look = () => {
    const after = JSON.stringify(now());
    if (after !== before) changes++;
    before = after;
  };
  for (let round = 0; round < 45; round++) {
    const things = [
      ...root().querySelectorAll<HTMLElement>(
        "button:not(:disabled),select,input,[tabindex]",
      ),
    ];
    if (round % 3 === 2 || !things.length) {
      // Somewhere in the picture.
      const picture = [...root().querySelectorAll("svg")].find(
        (s) => !s.closest("button"),
      );
      if (!picture) continue;
      const box = picture.getBoundingClientRect(),
        spot = () => [
          box.left + roll() * box.width,
          box.top + roll() * box.height,
        ],
        [x, y] = spot(),
        [a, b] = spot(),
        target = any(things) || picture;
      press(target.isConnected ? target : picture, "pointerdown", x, y);
      press(
        picture.isConnected ? picture : root(),
        "pointermove",
        (x + a) / 2,
        (y + b) / 2,
      );
      press(picture.isConnected ? picture : root(), "pointermove", a, b);
      press(picture.isConnected ? picture : root(), "pointerup", a, b);
    } else {
      const el = any(things);
      if (el instanceof HTMLSelectElement) {
        el.selectedIndex = Math.floor(roll() * el.options.length);
        el.dispatchEvent(new Event("change", { bubbles: true }));
      } else if (el instanceof HTMLInputElement) {
        const [low, high] = [Number(el.min || 0), Number(el.max || 100)];
        if (el.type === "checkbox") el.click();
        else {
          el.value = String(any([low, high, low + roll() * (high - low)]));
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
        }
      } else if (roll() < 0.3)
        for (const key of ["ArrowRight", "ArrowDown", "Enter"])
          el.dispatchEvent(
            new KeyboardEvent("keydown", {
              key,
              bubbles: true,
              cancelable: true,
            }),
          );
      else {
        const box = el.getBoundingClientRect(),
          [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
        press(el, "pointerdown", x, y);
        press(el, "pointerup", x, y);
        el.dispatchEvent(
          new MouseEvent("click", {
            bubbles: true,
            cancelable: true,
            clientX: x,
            clientY: y,
          }),
        );
      }
    }
    look();
    if (round % 9 === 8) await pause();
  }
  return changes;
}

export async function exam(samples: Sample[]): Promise<Report> {
  const problems = new Set<string>(),
    says: Report["says"] = [],
    broken: string[] = [];
  const hear = (e: ErrorEvent | PromiseRejectionEvent) => {
    e.preventDefault();
    broken.push(trouble("reason" in e ? e.reason : e.error || e.message));
  };
  addEventListener("error", hear);
  addEventListener("unhandledrejection", hear as (e: Event) => void);
  // A made-up finger cannot be held on to. Tools that try should not fail for it.
  const { setPointerCapture } = Element.prototype,
    { focus } = HTMLElement.prototype;
  Element.prototype.setPointerCapture = () => {};
  // Somebody may be writing in the app right now.
  HTMLElement.prototype.focus = SVGElement.prototype.focus = () => {};
  const width = innerWidth,
    step = (name: string, run: () => void) => {
      try {
        run();
        return true;
      } catch (e) {
        problems.add(name + ": " + trouble(e));
        return false;
      }
    };
  let changes = 0;
  missing.clear();
  try {
    for (const [i, s] of samples.entries()) {
      const name = "Sample " + (i + 1);
      let start = "",
        solved = "",
        rows: string[] = [];
      const seen = (what: string) => {
        const wide = document.documentElement.scrollWidth - width,
          tall = document.body.getBoundingClientRect().height,
          narrow = Math.max(
            0,
            ...[...root().querySelectorAll(".k-table")].map(
              (t) => t.scrollWidth - t.clientWidth,
            ),
          ),
          tiny = small(),
          two = crowded(),
          over = cut();
        for (const id of missing)
          problems.add(`${name}, ${what}: there is no picture “${id}”.`);
        if (!root().childElementCount)
          problems.add(`${name}: show() draws nothing.`);
        if (wide > 1)
          problems.add(
            `${name}, ${what}: it is ${wide} pixels wider than a screen of ${width} pixels.`,
          );
        if (tall > 1100)
          problems.add(
            `${name}, ${what}: it is ${Math.round(tall)} pixels high at a width of ${width}. Keep it below 1100, or learners cannot see all of it.`,
          );
        // Every engine rounds in its own way.
        if (narrow > 6)
          problems.add(
            `${name}, ${what}: a table is ${narrow} pixels wider than there is room at a width of ${width}, so its last column is cut off. Fewer or shorter columns, or the rest in a line below.`,
          );
        if (tiny.length)
          problems.add(
            `${name}, ${what}: letters are too small to read at a width of ${width}: ${tiny
              .slice(0, 3)
              .map((t) => "“" + t + "”")
              .join(", ")}.`,
          );
        if (over.length)
          problems.add(
            `${name}, ${what}: these letters are cut off at the edge of the picture: ${over
              .slice(0, 3)
              .map((t) => "“" + t + "”")
              .join(", ")}.`,
          );
        if (two)
          problems.add(
            `${name}, ${what}: “${two[0]}” and “${two[1]}” are on top of each other at a width of ${width}.`,
          );
      };
      const opened = step(name + ", at the beginning", () => {
        open({ setup: s.setup });
        const twice = JSON.stringify(now());
        open({ setup: s.setup });
        if (JSON.stringify(now()) !== twice)
          throw Error("start() has to return the same state every time.");
        start = describe();
        seen("at the beginning");
        if (judge(s.goal).every((r) => r.ok))
          throw Error("the goal is reached before the learner does anything.");
      });
      if (!opened) continue;
      step(name + ", solved", () => {
        open({ setup: s.setup, state: s.solved });
        solved = describe();
        seen("solved");
        const all = judge(s.goal);
        rows = all.map((r) => (r.ok ? "✓ " : "✕ ") + r.text);
        const bad = all.filter((r) => !r.ok);
        if (bad.length)
          throw Error(
            "its solution does not reach the goal: " +
              bad.map((r) => r.text).join(" "),
          );
      });
      if (start && start === solved)
        problems.add(
          name +
            ": describe() says the same about the beginning and the solution.",
        );
      for (const [k, state] of (s.wrong || []).entries())
        step(`${name}, wrong state ${k + 1}`, () => {
          open({ setup: s.setup, state });
          describe();
          if (judge(s.goal).every((r) => r.ok))
            throw Error("it counts as solved, although it is given as wrong.");
        });
      says.push({ start, solved, rows });
      // From the beginning, and from the solution, where there is more to pull at.
      for (const state of [undefined, s.solved]) {
        try {
          open({ setup: s.setup, state });
          changes += await play(11 + i);
          judge(s.goal);
          describe();
          open({ setup: s.setup, state: now() });
        } catch (e) {
          problems.add(
            name + ", while somebody tries things out: " + trouble(e),
          );
        }
        for (const text of broken.splice(0))
          problems.add(name + ", while somebody tries things out: " + text);
      }
      step(name + ", locked", () =>
        open({ setup: s.setup, state: s.solved, locked: true }),
      );
      const before = JSON.stringify(now());
      await play(5).catch(() => {});
      for (const text of broken.splice(0))
        problems.add(name + ", locked: " + text);
      if (JSON.stringify(now()) !== before)
        problems.add(name + ": it can be changed although it is locked.");
    }
    if (samples.length && !problems.size && !changes)
      problems.add(
        "Nothing changes, whatever somebody presses or pulls. Call change() after everything the learner does, and give what can be moved kit.drag().",
      );
  } finally {
    removeEventListener("error", hear);
    removeEventListener("unhandledrejection", hear as (e: Event) => void);
    Element.prototype.setPointerCapture = setPointerCapture;
    HTMLElement.prototype.focus = SVGElement.prototype.focus = focus;
  }
  return { problems: [...problems].slice(0, 14), says };
}
