// The inside of the sealed frame that a practice tool lives in. The page around it
// sends the code of the tool, which a tutor wrote, and a task. The frame has no
// network, no files and no way to the page but this one port, over which only plain
// data goes. app/tools.ts is the other end.
import * as parts from "./parts.ts";
import * as ui from "./ui.ts";
import { board } from "./board.ts";
import { exam } from "./exam.ts";
import { picture } from "./picture.ts";

export interface Row {
  ok: boolean;
  text: string;
  // The data-key of what it is about. Pip lands there.
  at?: string;
}
export interface Show {
  setup: any;
  state: any;
  change: (state: any) => void;
  locked: boolean;
}
// What a tool consists of. The instructions for the tutor are in app/toolsmith.ts.
export interface Spec {
  start: (setup: any) => any;
  show: (root: HTMLElement, io: Show) => unknown;
  judge: (state: any, goal: any, setup: any) => Row[];
  describe: (state: any, setup: any) => string;
}
export const copy = <T>(x: T): T =>
  x === undefined ? x : JSON.parse(JSON.stringify(x));
// No task needs more, and it has to fit into the lesson.
export const LARGEST = 30000;
export const packed = (state: any, what: string) => {
  const text = JSON.stringify(state);
  if (text === undefined || state === null || typeof state !== "object")
    throw Error(what + " has to be an object of plain data.");
  if (text.length > LARGEST) throw Error(what + " is too large.");
  return text;
};
// Asked for by the page around it.
type Request = { id: number } & (
  | {
      do: "load";
      code: string;
      language: string;
      words: Record<string, string>;
      look: Look;
      fonts: Font[];
    }
  | {
      do: "open";
      setup: any;
      state?: any;
      now?: any;
      locked?: boolean;
      name: string;
    }
  | { do: "judge"; goal: any; setup?: any; state?: any }
  | { do: "describe"; setup?: any; state?: any }
  | { do: "look"; look: Look }
  // Comes before the task that needs them.
  | { do: "pictures"; pictures: parts.Picture[] }
  | { do: "focus" }
  | { do: "where"; key: string }
  | { do: "things" }
  | { do: "exam"; samples: any[] }
  | { do: "picture" }
);
interface Look {
  dark: boolean;
  colours: Record<string, string>;
}
interface Font {
  name: string;
  bytes: ArrayBuffer;
  range: string;
}

let spec: Spec | null = null,
  port: MessagePort,
  setup: any,
  state = "null",
  first = "null",
  past: string[] = [],
  locked = false,
  // A drag is one step for "Undo", however often the tool reports it.
  gesture = 0,
  last = -1;
// On Windows every frame gets the way to the native side of the app. The app takes
// nothing from here, and what a tutor wrote does not even get to knock.
for (const name of ["chrome", "webkit"])
  try {
    Object.defineProperty(window, name, { value: undefined });
  } catch {}

const root = parts.el("main"),
  undo = parts.button("", () => {
    if (!past.length) return;
    state = past.pop()!;
    last = -1;
    mount();
    post({ change: JSON.parse(state) });
  }),
  again = parts.button("", () => {
    if (state === first) return;
    past.push(state);
    state = first;
    last = -1;
    mount();
    post({ change: JSON.parse(state) });
  }),
  bar = parts.el("nav", undo, again);
const post = (data: object) => port?.postMessage(data);

export function mount() {
  if (!spec) throw Error("There is no tool.");
  for (const stop of running.splice(0)) stop();
  root.replaceChildren();
  spec.show(root, {
    setup: copy(setup),
    state: JSON.parse(state),
    change,
    locked,
  });
  buttons();
  // An observer sleeps while the frame is out of sight.
  measure();
}
function buttons() {
  bar.hidden = locked;
  undo.set({ disabled: !past.length });
  again.set({ disabled: state === first });
}
function change(next: any) {
  if (locked) return;
  const text = packed(next, "The state");
  if (text === state) return;
  if (gesture !== last) past.push(state);
  if (past.length > 200) past.shift();
  last = gesture;
  state = text;
  buttons();
  post({ change: JSON.parse(state) });
}
export const now = () => JSON.parse(state);
export function open(task: {
  setup: any;
  // Where the task begins, if not where start() says.
  state?: any;
  // How far somebody has come. "Start again" leads back to the beginning.
  now?: any;
  locked?: boolean;
}) {
  if (!spec) throw Error("There is no tool.");
  setup = task.setup;
  first = packed(
    task.state === undefined ? spec.start(copy(setup)) : task.state,
    "The state",
  );
  state = task.now === undefined ? first : packed(task.now, "The state");
  past = [];
  locked = !!task.locked;
  last = -1;
  mount();
}
// Rows for the learner. A tool that returns something else is broken.
export function judge(goal: any, given?: any, about = setup): Row[] {
  const rows = spec!.judge(
    copy(given === undefined ? now() : given),
    copy(goal),
    copy(about),
  );
  if (
    !Array.isArray(rows) ||
    !rows.length ||
    !rows.every(
      (r) => typeof r?.ok === "boolean" && typeof r.text === "string" && r.text,
    )
  )
    throw Error(
      'judge has to return a list of { ok: true or false, text: "..." } with at least one entry.',
    );
  return rows.slice(0, 12).map((r) => ({
    ok: r.ok,
    text: r.text.slice(0, 300),
    ...(typeof r.at === "string" ? { at: r.at.slice(0, 60) } : {}),
  }));
}
export function describe(given?: any, about = setup) {
  const text = spec!.describe(
    copy(given === undefined ? now() : given),
    copy(about),
  );
  if (typeof text !== "string" || !text.trim())
    throw Error("describe has to return a text.");
  return text.slice(0, 1500);
}

// Whatever moves by itself ends when the tool is drawn anew. The tool gets these
// in place of the ones of the browser.
const running: (() => void)[] = [],
  clocks = {
    requestAnimationFrame(run: FrameRequestCallback) {
      const id = requestAnimationFrame(run);
      running.push(() => cancelAnimationFrame(id));
      if (running.length > 500) running.splice(0, 250);
      return id;
    },
    setInterval(run: () => void, ms: number) {
      const id = setInterval(run, Math.max(16, ms || 0));
      running.unshift(() => clearInterval(id));
      return id;
    },
    setTimeout(run: () => void, ms: number) {
      const id = setTimeout(run, ms);
      running.unshift(() => clearTimeout(id));
      return id;
    },
  };

// How a mistake in the grammar begins. The page looks for its line then.
const UNREADABLE = "JavaScript cannot read the code";

// --- loading ---------------------------------------------------------------------------
const { typed: _, moved: __, ...pieces } = ui,
  kit = { ...parts, ...pieces, board };
function load(code: string) {
  let found: Spec | null = null;
  // Loops and functions count what they do, see guard() in app/tools.ts.
  let from = 0,
    count = 0;
  const tick = () => {
    if (!count++) {
      from = performance.now();
      setTimeout(() => (count = 0));
    } else if (!(count & 255) && performance.now() - from > 3000)
      throw Error(
        "The code ran for more than three seconds. Is there a loop that never ends?",
      );
  };
  const names = ["tool", "kit", "__tick", ...Object.keys(clocks)];
  let run: Function;
  try {
    run = new Function(
      ...names,
      '"use strict";' + code + "\n//# sourceURL=tool.js",
    );
  } catch (e) {
    throw Error(UNREADABLE + ": " + (e as Error).message);
  }
  run(
    (given: Spec) => {
      if (found) throw Error("Call tool() only once.");
      for (const name of ["start", "show", "judge", "describe"] as const)
        if (typeof given?.[name] !== "function")
          throw Error(`tool() needs the function "${name}".`);
      found = given;
    },
    kit,
    tick,
    ...Object.values(clocks),
  );
  if (!found)
    throw Error("The code has to call tool({ start, show, judge, describe }).");
  spec = found;
}
// Where it broke, in the code of the tool.
export function trouble(e: unknown) {
  const { message, stack } = (e || {}) as Error,
    line = Number(/tool\.js:(\d+)/.exec(stack || "")?.[1]) - LINES;
  return (
    String(message || e).slice(0, 300) + (line > 0 ? ` (line ${line})` : "")
  );
}
// new Function() puts a head of its own in front. Where it ends differs by browser.
const LINES = (() => {
  try {
    new Function("throw Error()\n//# sourceURL=tool.js")();
  } catch (e) {
    return (
      (Number(/tool\.js:(\d+)/.exec((e as Error).stack || "")?.[1]) || 1) - 1
    );
  }
  return 0;
})();
function dress({ dark, colours }: Look) {
  const { style } = document.documentElement;
  style.colorScheme = dark ? "dark" : "light";
  for (const [name, value] of Object.entries(colours))
    style.setProperty("--" + name, value);
}

// What can be pointed at, with what a screen reader or the eye reads there.
const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const things = () =>
  [...root.querySelectorAll("[data-key], [aria-label]")]
    .map((el) => ({
      el,
      key: el.getAttribute("data-key") || "",
      name: (el.getAttribute("aria-label") || el.textContent || "")
        .trim()
        .slice(0, 60),
    }))
    // A frame around parts is not a part.
    .filter(
      ({ el, key }) =>
        el.getBoundingClientRect().width > 0 &&
        (key || !el.querySelector("[data-key]")),
    )
    .slice(0, 60);
const answers: {
  [K in Request["do"]]: (r: Extract<Request, { do: K }>) => unknown;
} = {
  load(r) {
    parts.local.language = r.language;
    parts.local.words = r.words;
    document.documentElement.lang = r.language;
    dress(r.look);
    for (const f of r.fonts)
      try {
        const face = new FontFace(f.name, f.bytes, {
          weight: "200 800",
          unicodeRange: f.range,
        });
        document.fonts.add(face);
        face.load().catch(() => {});
      } catch {}
    undo.textContent = parts.say("Undo");
    again.textContent = parts.say("Start again");
    load(r.code);
  },
  open(r) {
    root.setAttribute("aria-label", r.name);
    open(r);
    return { state: now() };
  },
  judge: (r) => judge(r.goal, r.state, r.setup),
  describe: (r) => describe(r.state, r.setup),
  look: (r) => dress(r.look),
  pictures(r) {
    for (const p of r.pictures) parts.pictures.set(p.id, p);
  },
  focus: () =>
    root.querySelector<HTMLElement>("button,select,input,[tabindex]")?.focus(),
  // Where Pip has to fly to: a part by its key, or by the name that it goes by.
  where(r) {
    const all = things(),
      name = plain(r.key),
      thing =
        all.find((x) => x.key && x.key === r.key) ||
        all.find((x) => plain(x.name) === name) ||
        all.find((x) => plain(x.el.textContent || "") === name) ||
        all.find((x) => (" " + plain(x.name) + " ").includes(` ${name} `));
    if (!thing) return [];
    const box = ({ el }: { el: Element }) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y, width, height };
    };
    // The thing comes first, then all that Pip should not sit on.
    return [thing, ...all.filter((x) => !x.el.contains(thing.el))].map(box);
  },
  things: () => things().map((x) => x.name || x.key),
  exam: (r) => exam(r.samples),
  picture: () => picture(root),
};
function begin(given: MessagePort) {
  port = given;
  port.onmessage = async ({ data }: MessageEvent<Request>) => {
    try {
      const value = await (answers[data.do] as (r: Request) => unknown)(data);
      post({ id: data.id, value: copy(value) });
    } catch (e) {
      post({ id: data.id, error: trouble(e) });
    }
  };
  post({ ready: true });
}
for (const type of ["pointerdown", "keydown", "change"])
  addEventListener(type, () => gesture++, true);
addEventListener("keydown", (e) => {
  const command = e.ctrlKey || e.metaKey;
  if (command && !e.shiftKey && e.key.toLowerCase() === "z") {
    e.preventDefault();
    undo.click();
  } else if (
    e.key === "Enter" &&
    (e.shiftKey || command || e.target === document.body)
  ) {
    e.preventDefault();
    post({ submit: true });
  } else if (e.key === "Escape") post({ leave: true });
});
addEventListener("error", (e) =>
  post({ error: trouble(e.error || e.message) }),
);
addEventListener("unhandledrejection", (e) =>
  post({ error: trouble(e.reason) }),
);
addEventListener(
  "message",
  (e) => {
    if (e.source === parent && e.ports[0]) begin(e.ports[0]);
  },
  { once: true },
);
document.body.append(root, bar);
// The frame is as high as what is in it. The page does not scroll inside the lesson.
const measure = () =>
  post({ height: Math.ceil(document.body.getBoundingClientRect().height) });
new ResizeObserver(measure).observe(document.body);
