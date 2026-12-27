// Practice tools: interactive elements that a tutor wrote for a course, such as a board
// for circuits or a beam with weights. A tool is code, and it comes from a tutor or from
// a course somebody shared. So it runs in a sealed frame without network, files or a way
// to the rest of the app, and only plain data goes in and out. app/kit/frame.ts is the
// other end, app/toolsmith.ts has them built.
import { javascriptLanguage } from "@codemirror/lang-javascript";
import { Courses } from "./courses.ts";
import { h } from "./dom.ts";
import { Library } from "./library.ts";
import { Theme } from "./theme.ts";
import { Words, tr } from "./words.ts";
import type { Report as Findings, Sample } from "./kit/exam.ts";
import type { Spot } from "./flight.ts";
import type { Row } from "./kit/frame.ts";
import type { CoursePicture, CourseTool, Step, ToolStep } from "./types.ts";

export type { Row, Sample, Findings };

// --- the code of a tool ----------------------------------------------------------------
// A loop that never ends would freeze the whole app, because the frame shares its
// thread. So every loop and every function counts, and the frame ends what takes too long.
export function guard(code: string) {
  const more: { at: number; text: string }[] = [],
    tick = "__tick();";
  const body = (node: any) => {
    if (!node) return;
    if (node.name === "Block") more.push({ at: node.from + 1, text: tick });
    else
      more.push(
        { at: node.from, text: "{" + tick },
        { at: node.to, text: "}" },
      );
  };
  javascriptLanguage.parser.parse(code).iterate({
    enter({ node }) {
      if (["ForStatement", "WhileStatement"].includes(node.name))
        body(node.lastChild);
      else if (node.name === "DoStatement") body(node.firstChild?.nextSibling);
      else if (
        [
          "FunctionDeclaration",
          "FunctionExpression",
          "ArrowFunction",
          "MethodDeclaration",
          // { show() {} }
          "Property",
        ].includes(node.name) &&
        node.lastChild?.name === "Block"
      )
        body(node.lastChild);
    },
  });
  let out = code;
  for (const { at, text } of more
    .map((x, i) => ({ ...x, i }))
    .sort((a, b) => b.at - a.at || b.i - a.i))
    out = out.slice(0, at) + text + out.slice(at);
  return out;
}
// The line that JavaScript cannot read. A browser does not say which one it is. Only for
// code that the browser has refused: this parser also refuses a little that is right,
// such as [a[i], a[j]] = [a[j], a[i]].
export function unreadable(code: string) {
  let at = -1;
  javascriptLanguage.parser.parse(code).iterate({
    enter({ node }) {
      if (node.type.isError && at < 0) at = node.from;
    },
  });
  if (at < 0) return "";
  const line = code.slice(0, at).split("\n").length;
  return `JavaScript cannot read line ${line}: ${code.split("\n")[line - 1].trim().slice(0, 120)}`;
}

// --- the frame ----------------------------------------------------------------------------
const words = [
  "Undo",
  "Start again",
  "Board",
  "Parts",
  "Wire from {} to {}",
  "{}, connection {}",
  "Add {}",
  "Now tap where the wire should go.",
  "Tap two connections to wire them.",
  "Tap a part to change it.",
  "Turn",
  "Remove",
  "Remove the wire to {}",
  "Put {} here: {}",
  "Less",
  "More",
  "Play",
  "Pause",
  "Step",
  "One step back",
  "One step forward",
];
// The names a tool uses for the colours of the app.
const colours: Record<string, string> = {
  ink: "text",
  dim: "dim",
  line: "line",
  raised: "raised",
  hover: "hover",
  paper: "panel",
  soft: "ground",
  rail: "shade",
  accent: "violet",
  "accent-soft": "violet-soft",
  "accent-edge": "violet-shade",
  "on-accent": "on-violet",
  good: "moss",
  "good-soft": "moss-soft",
  bad: "berry",
  "bad-soft": "berry-soft",
  warn: "amber",
  "warn-soft": "amber-soft",
  info: "sky",
};
function look() {
  const style = getComputedStyle(document.documentElement);
  return {
    dark: Theme.light() === "dusk",
    colours: Object.fromEntries(
      Object.entries(colours).map(([name, token]) => [
        name,
        style.getPropertyValue("--" + token).trim(),
      ]),
    ),
  };
}
const once = <T>(make: () => Promise<T>) => {
  let made: Promise<T> | undefined;
  return () =>
    (made ||= make().catch((e) => ((made = undefined), Promise.reject(e))));
};
const text = (path: string) =>
  fetch(path).then((r) => (r.ok ? r.text() : Promise.reject(Error(path))));
const source = once(async () => {
  const [code, style] = await Promise.all([
    text("build/kit.js"),
    text("build/kit.css"),
  ]);
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data:"><style>${style}</style></head><body><script>${code.replace(/<\/(script)/gi, "<\\/$1")}</script></body></html>`;
});
// The letters of the app. The frame cannot fetch them, so it is given the files.
const fonts = once(async () => {
  const found: { name: string; bytes: ArrayBuffer; range: string }[] = [];
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of rules) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const name = rule.style
          .getPropertyValue("font-family")
          .replace(/["']/g, ""),
        url = /url\(["']?([^"')]+)/.exec(
          rule.style.getPropertyValue("src"),
        )?.[1];
      if (!name.startsWith("Atkinson") || !url) continue;
      if (rule.style.getPropertyValue("font-style") === "italic") continue;
      const file = await fetch(new URL(url, sheet.href || location.href)).catch(
        () => null,
      );
      if (file?.ok)
        found.push({
          name,
          bytes: await file.arrayBuffer(),
          range: rule.style.getPropertyValue("unicode-range") || "U+0-10FFFF",
        });
    }
  }
  return found;
});

interface Task {
  setup: unknown;
  // Where it begins, if the tool should not decide that.
  state?: unknown;
  // How far the learner has come since.
  now?: unknown;
  locked?: boolean;
}
interface Hooks {
  change?: (state: any) => void;
  height?: (px: number) => void;
  submit?: () => void;
  leave?: () => void;
  error?: (text: string) => void;
}
const broken = (message: string) =>
  Object.assign(Error(message), { code: "tool" });
// Everything that is on the page now. It follows the colours of the app.
const live = new Set<Frame>();
Theme.onChange(() => {
  for (const f of live)
    if (f.el.isConnected) f.ask({ do: "look", look: look() }).catch(() => {});
    else live.delete(f);
});
type Frame = ReturnType<typeof frame>;
// One frame with one tool in it. It works as soon as it is on the page, and again if it
// is taken out and put in somewhere else, because a browser then loads it anew.
function frame(
  code: string,
  name: string,
  hooks: Hooks = {},
  library: () => CoursePicture[] = () => [],
) {
  const el = document.createElement("iframe");
  el.sandbox = "allow-scripts";
  el.title = name;
  let port: MessagePort | null = null,
    task: Task | null = null,
    count = 0,
    up = false,
    slow: number | undefined,
    ready!: Promise<void>,
    started!: () => void,
    failed!: (e: Error) => void;
  const waiting = new Map<
    number,
    (reply: { value?: any; error?: Error }) => void
  >();
  const wait = () => {
    up = false;
    ready = new Promise((done, fail) => {
      started = done;
      failed = fail;
    });
    ready.catch(() => {});
  };
  wait();
  // The pictures that the tool or a task names go in before they are needed.
  let given = new Set<string>();
  async function supply(text: string) {
    const news = Library.named(text, library()).filter((p) => !given.has(p.id));
    if (!news.length) return;
    for (const p of news) given.add(p.id);
    await post({ do: "pictures", pictures: await Library.packed(news) });
  }
  const send = <T>(request: object, limit?: number) =>
    library().length
      ? supply(JSON.stringify(request)).then(() => post<T>(request, limit))
      : post<T>(request, limit);
  const post = <T>(request: object, limit = 10000) =>
    new Promise<T>((done, fail) => {
      const id = ++count,
        end = (reply: { value?: any; error?: Error }) => {
          clearTimeout(timer);
          waiting.delete(id);
          if (reply.error) fail(reply.error);
          else done(reply.value);
        },
        timer = setTimeout(
          () => end({ error: broken("The tool did not answer.") }),
          limit,
        );
      waiting.set(id, end);
      port!.postMessage({ id, ...request });
    });
  function hear({ data }: MessageEvent) {
    if (!data || typeof data !== "object") return;
    if (data.ready) start();
    else if (typeof data.id === "number")
      waiting.get(data.id)?.(
        typeof data.error === "string"
          ? { error: broken(data.error.slice(0, 400)) }
          : { value: data.value },
      );
    else if ("change" in data) {
      if (task) task.now = data.change;
      hooks.change?.(data.change);
    } else if (typeof data.height === "number")
      hooks.height?.(Math.max(40, Math.min(4000, data.height)));
    else if (data.submit) hooks.submit?.();
    else if (data.leave) hooks.leave?.();
    else if (typeof data.error === "string")
      hooks.error?.(data.error.slice(0, 400));
  }
  const show = async () => {
    const { state } = await send<{ state: unknown }>({
      do: "open",
      name,
      ...task,
    });
    task!.now = state;
  };
  async function start() {
    try {
      await send({
        do: "load",
        code: guard(code),
        language: Words.language,
        words: Object.fromEntries(words.map((w) => [w, tr(w)])),
        look: look(),
        fonts: await fonts().catch(() => []),
      });
      if (task) await show();
      up = true;
      started();
    } catch (e) {
      failed(e as Error);
    } finally {
      clearTimeout(slow);
    }
  }
  el.addEventListener("load", () => {
    if (!el.srcdoc) return;
    // Loaded for the second time. Whoever asks from now on waits again.
    if (port) {
      port.close();
      wait();
    }
    const channel = new MessageChannel();
    given = new Set();
    port = channel.port1;
    port.onmessage = hear;
    el.contentWindow!.postMessage(null, "*", [channel.port2]);
    slow = setTimeout(() => failed(broken("The tool did not start.")), 20000);
    live.add(me);
  });
  source().then(
    (html) => (el.srcdoc = html),
    () => failed(broken("The tool did not start.")),
  );
  const me = {
    el,
    state: () => task?.now,
    open(next: Task) {
      task = { ...next };
      return up ? show() : ready;
    },
    ask: <T>(request: object, limit?: number) =>
      ready.then(() => send<T>(request, limit)),
    close() {
      clearTimeout(slow);
      live.delete(me);
      failed(broken("Closed."));
      for (const end of [...waiting.values()])
        end({ error: broken("Closed.") });
      port?.close();
      el.remove();
    },
  };
  return me;
}
// Works without being seen. It has a size, because what it draws is measured.
function hidden(code: string, library?: CoursePicture[], width = 640) {
  const f = frame(code, "", {}, () => library || []);
  Object.assign(f.el.style, {
    position: "fixed",
    left: "0",
    top: "0",
    width: width + "px",
    height: "900px",
    opacity: "0",
    border: "0",
    pointerEvents: "none",
    zIndex: "-1",
  });
  f.el.inert = true;
  f.el.setAttribute("aria-hidden", "true");
  document.body.append(f.el);
  return f;
}

// --- finding them -------------------------------------------------------------------------
const get = (id: string): CourseTool | undefined => {
  for (const c of Courses.all()) {
    const found = c.tools?.find((t) => t.id === id);
    if (found) return found;
  }
};
const shelf = (id: string): CoursePicture[] =>
  Courses.all().find((c) => c.tools?.some((t) => t.id === id))?.library || [];
const uses = (s: Step): s is ToolStep =>
  (s as { kind?: string })?.kind === "tool";

// --- testing ----------------------------------------------------------------------------------
// The whole exam, on the width of a phone and on a wide one at once.
async function exam(
  code: string,
  samples: Sample[],
  library?: CoursePicture[],
): Promise<Findings> {
  const rows = await Promise.all(
    [320, 700].map(async (width) => {
      const f = hidden(code, library, width);
      try {
        return await f.ask<Findings>({ do: "exam", samples }, 90000);
      } catch (e) {
        const { message } = e as Error,
          line =
            message.startsWith("JavaScript cannot read") && unreadable(code);
        return { problems: [line || message], says: [] };
      } finally {
        f.close();
      }
    }),
  );
  return {
    problems: [...new Set(rows.flatMap((r) => r.problems))].slice(0, 16),
    says: rows[1].says,
  };
}
// What a tool draws for a task, for a tutor who can see. Null if there is no drawing.
async function picture(
  code: string,
  tasks: { setup: unknown; state?: unknown }[],
  library?: CoursePicture[],
) {
  const f = hidden(code, library),
    drawn: { svg: string; width: number; height: number; ground: string }[] =
      [];
  try {
    for (const task of tasks) {
      await f.open({ ...task, locked: true });
      drawn.push(...(await f.ask<typeof drawn>({ do: "picture" })));
    }
  } catch {
  } finally {
    f.close();
  }
  if (!drawn.length) return null;
  const gap = 24,
    width = Math.max(...drawn.map((d) => d.width)),
    height = drawn.reduce((sum, d) => sum + d.height + gap, 0),
    scale = Math.min(1.6, 1500 / Math.max(width, height)),
    canvas = Object.assign(document.createElement("canvas"), {
      width: Math.ceil(width * scale),
      height: Math.ceil(height * scale),
    }),
    pen = canvas.getContext("2d")!;
  pen.fillStyle = drawn[0].ground || "#fff";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  let y = 0;
  for (const d of drawn) {
    const image = new Image();
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(d.svg);
    try {
      await image.decode();
      pen.drawImage(image, 0, y * scale, d.width * scale, d.height * scale);
    } catch {
      return null;
    }
    y += d.height + gap;
  }
  try {
    return canvas.toDataURL("image/jpeg", 0.85);
  } catch {
    return null;
  }
}
// Frames for lessons that are checked right now. They are gone a little later.
const idle = new Map<
  string,
  { f: ReturnType<typeof hidden>; timer?: number }
>();
function helper(tool: CourseTool) {
  const key = tool.id + ":" + tool.time,
    entry = idle.get(key) || { f: hidden(tool.code, shelf(tool.id)) };
  idle.set(key, entry);
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => {
    idle.delete(key);
    entry.f.close();
  }, 30000);
  return entry.f;
}
const list = (rows: Row[]) =>
  rows
    .filter((r) => !r.ok)
    .map((r) => "“" + r.text + "”")
    .join(" ");
// Does a task of a lesson work? It is played through once, like a coding task.
// "shows" is what the tool says about what can be seen, for everybody without it.
async function examine(
  s: ToolStep,
): Promise<{ problems: string[]; shows?: string }> {
  const tool = get(s.tool);
  if (!tool)
    return { problems: ["There is no practice tool “" + s.tool + "”"] };
  const f = helper(tool),
    { setup } = s,
    open = (state?: unknown, locked = false) =>
      f
        .ask<{ state: unknown }>({ do: "open", name: "", setup, state, locked })
        .then((r) => r.state),
    describe = (state: unknown) =>
      f.ask<string>({ do: "describe", setup, state });
  try {
    if (s.type !== "check")
      return {
        problems: [],
        shows: await describe(await open(s.state, s.type === "figure")),
      };
    const rows = (state: unknown) =>
      f.ask<Row[]>({ do: "judge", goal: s.goal, setup, state });
    if ((await rows(await open())).every((r) => r.ok))
      return {
        problems: ["The goal is reached before the learner does anything"],
      };
    const after = await rows(await open(s.solved));
    if (!after.every((r) => r.ok))
      return {
        problems: [
          "“solved” does not reach the goal. The tool says: " + list(after),
        ],
      };
    return { problems: [], shows: await describe(s.solved) };
  } catch (e) {
    return {
      problems: [
        "The practice tool fails with this task: " + (e as Error).message,
      ],
    };
  }
}

// --- in a lesson --------------------------------------------------------------------------------
export interface Mounted {
  el: HTMLElement;
  state: () => any;
  judge: (goal: unknown) => Promise<Row[]>;
  describe: () => Promise<string>;
  // Shows another state. Locked, it is a picture.
  show: (state: unknown, locked?: boolean) => Promise<unknown>;
  focus: () => void;
  // The place of a part on the page, by its key or its name, and the names of all.
  where: (key: string) => Promise<Spot>;
  things: () => Promise<string[]>;
  works: () => boolean;
  close: () => void;
}
interface MountOptions extends Task {
  tool: string;
  // What is written there if the tool is missing or fails.
  instead?: string;
  change?: (state: any) => void;
  submit?: () => void;
  leave?: () => void;
  failed?: () => void;
}
// What is on the page, by the tool, for the moment when Pip has repaired it.
const shown = new Set<WeakRef<HTMLElement>>(),
  anew = new WeakMap<HTMLElement, () => void>();
function mount(o: MountOptions): Mounted {
  const tool = get(o.tool),
    el = h("div.tool"),
    note = h("p.toolNote", { role: "status" });
  let works = !!tool;
  const give = (text: string) => {
    works = false;
    el.classList.remove("starting");
    el.replaceChildren(
      ...(o.instead ? [h("p.toolInstead", o.instead)] : []),
      h("p.toolNote", text),
    );
  };
  if (!tool) {
    give(tr("The practice tool for this is not on this device."));
    const none = () => Promise.reject(broken("The tool is missing."));
    return {
      el,
      state: () => o.now ?? o.state,
      judge: none,
      describe: () => Promise.resolve(o.instead || ""),
      show: none,
      focus: () => {},
      where: () => Promise.resolve({ rects: [] }),
      things: () => Promise.resolve([]),
      works: () => false,
      close: () => {},
    };
  }
  const build = (code: string): Frame => {
    const f: Frame = frame(
      code,
      tr`Practice tool: ${tool.name}`,
      {
        change(next) {
          note.textContent = "";
          o.change?.(next);
        },
        height: (px) => (f.el.style.height = px + "px"),
        submit: o.submit,
        leave() {
          f.el.focus();
          o.leave?.();
        },
        error() {
          note.textContent = tr(
            "Something in this tool went wrong. Undo your last step, or start again.",
          );
        },
      },
      () => shelf(tool.id),
    );
    return f;
  };
  let f = build(tool.code);
  // Whoever made a picture is named where it is shown.
  const credits = Library.named(
    tool.code + JSON.stringify([o.setup, o.state, o.now]),
    shelf(tool.id),
  ).filter((p) => p.page);
  el.classList.add("starting");
  el.append(f.el, note);
  if (credits.length)
    el.append(
      h(
        "small.from",
        credits.map((p) => h("span", Library.credit(p))),
      ),
    );
  const task: Task = {
    setup: o.setup,
    state: o.state,
    now: o.now,
    locked: o.locked,
  };
  const begin = () =>
    f.open(task).then(
      () => el.classList.remove("starting"),
      (e) => {
        if (e.message === "Closed.") return;
        give(tr("This practice tool does not start."));
        o.failed?.();
      },
    );
  begin();
  el.dataset.tool = o.tool;
  shown.add(new WeakRef(el));
  anew.set(el, () => {
    const code = get(o.tool)?.code;
    if (!code) return;
    // They go on with what they had built.
    task.now = f.state() ?? task.now;
    f.close();
    f = build(code);
    works = true;
    el.replaceChildren(f.el, note);
    el.classList.add("starting");
    begin();
  });
  return {
    el,
    state: () => f.state(),
    judge: (goal) => f.ask<Row[]>({ do: "judge", goal }),
    describe: () => f.ask<string>({ do: "describe" }),
    show(state, locked) {
      Object.assign(task, { state, now: undefined, locked });
      return f.open(task);
    },
    focus() {
      f.el.focus();
      f.ask({ do: "focus" }).catch(() => {});
    },
    async where(key) {
      const all = await f
          .ask<DOMRect[]>({ do: "where", key })
          .catch((): DOMRect[] => []),
        box = f.el.getBoundingClientRect(),
        [at, ...others] = all.map(
          (r) => new DOMRect(box.x + r.x, box.y + r.y, r.width, r.height),
        );
      return { rects: at ? [at] : [], others: at ? [at, ...others] : [] };
    },
    things: () => f.ask<string[]>({ do: "things" }),
    works: () => works,
    close() {
      anew.delete(el);
      f.close();
    },
  };
}
// Pip has changed a tool. Whoever has it in front of them gets the new one.
function renew(id: string) {
  for (const ref of shown) {
    const el = ref.deref(),
      again = el && anew.get(el);
    if (!again) shown.delete(ref);
    else if (el.dataset.tool === id) again();
  }
}
const figure = (s: Exclude<ToolStep, { type: "check" }>) =>
  mount({
    tool: s.tool,
    setup: s.setup,
    state: s.state,
    locked: s.type === "figure",
    instead: s.shows,
  }).el;

export const Tools = {
  get,
  uses,
  exam,
  examine,
  picture,
  mount,
  figure,
  renew,
};
