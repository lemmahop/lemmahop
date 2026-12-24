// Add-ons bring what one subject needs and most learners do not: a programming
// language, a Python with more packages. Each one is a file in ui/plugins/ that calls
// Plugins.add(). Nothing else in the app knows an add-on by its name.
// How to write one is in docs/addons.md.
import { App } from "./app.ts";
import { Courses } from "./courses.ts";
import { h, icon } from "./dom.ts";
import { Languages } from "./languages.ts";
import type { Language } from "./languages.ts";
import { tr } from "./words.ts";

// "none" where this device cannot have it.
export type PluginState = "on" | "off" | "none";
// What somebody can say to the question of an add-on.
export interface Answers {
  yes?: () => unknown;
  no?: () => unknown;
  // The words on the button for no.
  later?: string;
}
// A running Python, such as pythonKernel() gives.
export interface Kernel {
  execute: (code: string) => Promise<{ text: string; png: string | null }>;
  stop: () => void;
}
// A Python with more packages.
export interface PluginPython {
  // What it could offer.
  brings: string[];
  // What lessons may use right now.
  packages: () => string[];
  kernel: (datasets?: { name: string; bytes: ArrayBuffer }[]) => Kernel;
}
// What an add-on passes to Plugins.add(). docs/addons.md says more.
export interface Plugin {
  // Stays the same forever, because courses store it.
  id: string;
  // For the learner. "about" is one sentence on what they can do with it.
  name: string;
  about: string;
  state: () => PluginState;
  // For the planner: which goal needs it.
  when?: string;
  // For the planner: what works in lessons once it is there.
  runs?: string;
  // For the writer of lessons: how a task has to look.
  rules?: string;
  // Shows its setup and calls "after" when that is closed.
  open?: (after?: () => unknown) => unknown;
  // The words on the button that opens the setup.
  invite?: string;
  // What the lessons do after a yes and after a no.
  with?: string;
  without?: string;
  // The question as an element, if one click is the whole setup.
  ask?: (answers: Answers) => HTMLElement;
  // The learner said no for good.
  declined?: () => boolean;
  // One line on how it is doing.
  status?: () => string;
  // A setup is running.
  busy?: () => boolean;
  // Resolves once state() is certain.
  looked?: Promise<unknown>;
  // Calls "fn" whenever the state changes.
  onChange?: (fn: () => void) => unknown;
  // Programming languages it brings.
  languages?: Record<string, Language>;
  python?: PluginPython;
}

const all: Plugin[] = [];
function add(plugin: Plugin) {
  all.push(plugin);
  for (const [id, language] of Object.entries(plugin.languages || {}))
    Languages.all[id] = { ...language, plugin };
  plugin.onChange?.(changed);
}
const get = (id: string) => all.find((p) => p.id === id),
  // "on", "off" or "none", where this device cannot have it.
  on = (p: Plugin) => p.state() === "on",
  off = (p: Plugin) => p.state() === "off",
  declined = (p: Plugin) => !!p.declined?.(),
  known = (ids?: string[]) =>
    [...new Set(ids || [])].map(get).filter(Boolean) as Plugin[],
  looked = () => Promise.all(all.map((p) => p.looked));

// --- what the rest of the app asks ----------------------------------------------------
// The Python that an add-on brings, or null: { packages, kernel }.
const python = () => all.find((p) => p.python && on(p))?.python || null;
// The add-on that a coding task cannot do without.
function needed(step: { lang?: string; uses?: string[] }) {
  const plugin = Languages.of(step)?.plugin;
  if (plugin) return plugin;
  const uses = (step?.uses || []).map(
    (u) => String(u).toLowerCase().replaceAll("-", "_").split(".")[0],
  );
  return uses.length
    ? all.find((p) => uses.every((u) => p.python?.brings.includes(u)))
    : undefined;
}
// For the tutor: what runs here, and what this learner could add for a course.
const runs = () =>
  all
    .filter(on)
    .map((p) => p.runs)
    .filter(Boolean);
const catalog = () =>
  all
    .filter((p) => off(p) && !declined(p))
    .map((p) => ({ id: p.id, if: p.when, adds: p.runs || p.about }));
const rules = () => all.filter(on).flatMap((p) => p.rules || []);

// --- offering one ------------------------------------------------------------------------
// Beside a plan and in front of a task. An add-on that only needs a yes asks itself.
function ask(p: Plugin, { yes, no, later = "Not now" }: Answers) {
  if (p.ask) return p.ask({ yes, no, later });
  const box = h("section.addonAsk"),
    fill = () => {
      if (on(p)) return yes?.();
      box.replaceChildren(
        h("strong", tr`Add ${p.name}?`),
        h("p", p.about),
        h(
          "div.actions",
          h(
            "button.primary",
            { onclick: () => p.open!(fill) },
            p.busy?.() ? "Show the setup" : p.invite,
          ),
          h("button.quiet", { onclick: () => no?.() }, later),
        ),
      );
    };
  fill();
  // It may get ready while its own page is closed.
  listeners.add(function look() {
    if (!box.isConnected) listeners.delete(look);
    else if (!document.querySelector("dialog[open]")) fill();
  });
  return box;
}
// The offers for a plan. "again" plans once more with a wish.
const offers = (
  ids: string[] | undefined,
  {
    answered,
    again,
  }: { answered?: () => unknown; again?: (wish: string) => unknown },
) =>
  known(ids)
    .filter((p) => off(p) && !declined(p))
    .map((p) => {
      const box = h("div.notice.addonOffer"),
        say = (...parts: (string | undefined | HTMLElement)[]) => {
          box.replaceChildren(
            ...parts.map((x) =>
              typeof x === "string"
                ? h("p", { role: "status" }, x)
                : (x as HTMLElement),
            ),
          );
          answered?.();
        };
      box.append(
        ask(p, {
          yes: () => say(p.with),
          no: () =>
            say(
              tr`${p.without} You can add it later in the settings, under Add-ons.`,
              h(
                "button",
                {
                  onclick: () =>
                    again!(
                      p.name +
                        " is not there and will not be added. Plan the course without it.",
                    ),
                },
                tr`Plan again without ${p.name}`,
              ),
            ),
        }),
      );
      return box;
    });

// --- the page in the settings -----------------------------------------------------------
let dialog: HTMLDialogElement | null = null,
  after: (() => unknown) | null = null;
const listeners = new Set<() => void>();
function changed() {
  if (dialog?.open) App.keepFocus(dialog, draw);
  for (const fn of listeners) fn();
}
function row(p: Plugin, names: string[]) {
  return h(
    "li",
    h(
      "div",
      h("strong", p.name),
      h("p", p.about),
      names.length > 0 &&
        h("small", tr`For “${names.slice(0, 3).join("”, “")}”`),
    ),
    h("small.addonState", on(p) ? p.status?.() || "It is there." : ""),
    p.open &&
      h(
        ("button" + (names.length && off(p) ? ".primary" : "")) as "button",
        {
          onclick: () => p.open!(() => App.keepFocus(dialog!, draw)),
          "aria-label": on(p) ? tr`Change ${p.name}` : tr`Set up ${p.name}`,
        },
        on(p) ? "Change" : p.busy?.() ? "Show the setup" : "Set up",
      ),
  );
}
function draw() {
  const rows = all
      .filter((p) => p.state() !== "none")
      .map((p) => ({
        p,
        names: Courses.all()
          .filter((c) => c.plan?.addons?.includes(p.id))
          .map((c) => c.name),
      })),
    list = (title: string | number, some: { p: Plugin; names: string[] }[]) =>
      some.length
        ? [
            title && h("h3", title),
            h(
              "ul.addons",
              some.map(({ p, names }) => row(p, names)),
            ),
          ]
        : [],
    yours = rows.filter((x) => x.names.length),
    others = rows.filter((x) => !x.names.length);
  dialog!.replaceChildren(
    ...([
      h(
        "div.dialogHead",
        h("h2", { id: "addonsTitle" }, "Add-ons"),
        h(
          "button.quiet.icon",
          { "aria-label": "Close", onclick: () => dialog!.close() },
          icon("close"),
        ),
      ),
      h(
        "p",
        rows.length
          ? "Some subjects need something extra. Pip suggests it with the plan of a course, so you can ignore everything here until then."
          : "There is no add-on for this device yet.",
      ),
      ...list("For your courses", yours),
      ...list(yours.length && "More", others),
    ].filter(Boolean) as Node[]),
  );
}
function open(callback?: () => unknown) {
  if (!dialog) {
    dialog = h("dialog#addons", {
      "aria-labelledby": "addonsTitle",
      tabIndex: -1,
    });
    dialog.onclose = () => {
      const done = after;
      after = null;
      done?.();
    };
    document.body.append(dialog);
  }
  after = callback || null;
  if (!dialog.open) dialog.showModal();
  draw();
  dialog.focus();
}
export const Plugins = {
  add,
  all: () => all,
  get,
  on,
  off,
  known,
  declined,
  looked,
  python,
  needed,
  runs,
  catalog,
  rules,
  ask,
  offers,
  open,
};
