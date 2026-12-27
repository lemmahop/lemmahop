// The cheat sheet of a course: everything it has taught so far on a page or two. Pip
// writes a few lines for each learned idea, the learner changes them as they like, and
// the browser prints it.
import { App } from "./app.ts";
import { Blocks } from "./blocks.ts";
import { Courses } from "./courses.ts";
import { $, h, icon, math } from "./dom.ts";
import { Progress } from "./progress.ts";
import { Tutor } from "./tutor.ts";
import { tr } from "./words.ts";
import { Writer } from "./writer.ts";
import type { Course, LessonData, SheetEntry } from "./types.ts";

const page = $("#cheat"),
  // How many ideas go into one request.
  MOST = 8,
  writing = new Map<string, AbortController>(),
  failed = new Map<string, unknown>();
let id = "",
  editing = "";

const learned = (c: Course) =>
  Courses.lessons(c).filter((t) => Courses.done(c, t.id));
const missing = (c: Course) => learned(c).filter((t) => !c.sheet?.[t.id]);
const redraw = (course: string) => {
  if (App.view() === "cheat" && id === course && Courses.get(course)) draw();
};
function keep(course: string, lesson: string, more: Partial<SheetEntry>) {
  Courses.update(course, (c) => ({
    ...c,
    sheet: {
      ...c.sheet,
      [lesson]: { idea: "", ...c.sheet?.[lesson], ...more, time: Date.now() },
    },
  }));
}
// Writes what is missing. What arrives is on the page at once.
async function write(course: string) {
  const c = Courses.get(course),
    list = c ? missing(c) : [];
  if (!c || !list.length || writing.has(course) || !Tutor.ready()) return;
  const control = new AbortController(),
    scope = Progress.scope();
  writing.set(course, control);
  failed.delete(course);
  redraw(course);
  const parts = Array.from({ length: Math.ceil(list.length / MOST) }, (_, i) =>
    list.slice(i * MOST, (i + 1) * MOST),
  );
  await Promise.all(
    parts.map(async (some) => {
      try {
        const rows = await Writer.cheat(c, some, control.signal);
        if (scope !== Progress.scope() || control.signal.aborted) return;
        for (const { id: lesson, entry } of rows)
          // Meanwhile the learner may have written a line of their own.
          if (Courses.get(course) && !Courses.get(course)!.sheet?.[lesson])
            keep(course, lesson, entry);
      } catch (e: any) {
        if (e.code !== "cancelled") failed.set(course, e);
      }
      if (!editing) redraw(course);
    }),
  );
  writing.delete(course);
  if (!editing) redraw(course);
}

// --- one idea ---------------------------------------------------------------------------
function entry(c: Course, t: LessonData) {
  const x = c.sheet?.[t.id],
    own = x?.own ?? x?.idea,
    name = math("h3", t.name);
  if (editing === t.id) return editor(c, t);
  return h(
    "article",
    h(
      "div.row",
      name,
      h(
        "button.quiet.icon",
        {
          "aria-label": tr`Change “${t.name}”`,
          title: "Change",
          onclick() {
            editing = t.id;
            draw();
            page.querySelector("textarea")?.focus();
          },
        },
        icon("pen"),
      ),
    ),
    // Until Pip has written about it, the lesson says what it is about.
    own ? Blocks.prose(own) : t.can && math("p", t.can),
    x?.formula && h("div.formula", Blocks.prose(x.formula)),
    x?.code &&
      Blocks.render({
        type: "figure",
        kind: "code",
        code: x.code,
        lang: x.lang,
      }),
    x?.watch && h("div.watch", h("strong", "Watch out"), Blocks.prose(x.watch)),
  );
}
function editor(c: Course, t: LessonData) {
  const x = c.sheet?.[t.id],
    area = h("textarea", {
      rows: 5,
      maxLength: 1500,
      "aria-label": tr`Your words for “${t.name}”`,
    }),
    end = () => {
      editing = "";
      draw();
    };
  area.value = x?.own ?? x?.idea ?? "";
  area.onkeydown = (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save();
    if (e.key !== "Escape") return;
    e.stopPropagation();
    end();
  };
  function save() {
    const text = area.value.trim();
    keep(c.id, t.id, { own: text && text !== x?.idea ? text : undefined });
    end();
  }
  return h(
    "article",
    math("h3", t.name),
    h(
      "small",
      "In your own words it stays with you best. **bold**, `code` and $k^2$ work here.",
    ),
    area,
    h(
      "div.actions",
      h("button.primary", { onclick: save }, "Save"),
      h("button.quiet", { onclick: end }, "Cancel"),
      h(
        "button.quiet",
        {
          onclick() {
            keep(c.id, t.id, { off: true });
            end();
          },
        },
        "Leave it out",
      ),
    ),
  );
}

// --- the page ---------------------------------------------------------------------------
// On a Mac the app has to open the dialog itself.
const print = async () => {
  try {
    await (window.print() as unknown);
  } catch {
    await window
      .__TAURI__!.core.invoke("print_page")
      .catch(() => App.toast("The page could not be printed."));
  }
};
function status(c: Course) {
  const open = missing(c).length,
    trouble = failed.get(c.id);
  if (writing.has(c.id))
    return h(
      "p.writingNote",
      { role: "status" },
      h("span.thinking", h("i"), h("i"), h("i")),
      " ",
      open === 1 ? "Pip is adding an idea." : tr`Pip is adding ${open} ideas.`,
      " ",
      h("button.link", { onclick: () => writing.get(c.id)?.abort() }, "Stop"),
    );
  if (!open) return null;
  if (trouble) {
    const way = Tutor.remedy(trouble as any);
    return h(
      "div.notice",
      { role: "status" },
      h("p", Tutor.explainError(trouble as any)),
      h(
        "div.actions",
        way &&
          h(
            "button.primary",
            { onclick: () => way.run((worked) => worked && write(c.id)) },
            way.label,
          ),
        h("button", { onclick: () => write(c.id) }, "Try again"),
      ),
    );
  }
  return h(
    "div.notice",
    h(
      "p",
      Tutor.ready()
        ? open === 1
          ? "One idea has no lines from Pip yet."
          : tr`${open} ideas have no lines from Pip yet.`
        : "With an AI connected, Pip writes the key lines, formulas and pitfalls of each idea.",
    ),
    Tutor.ready() &&
      h(
        "div.actions",
        h("button", { onclick: () => write(c.id) }, "Write them"),
      ),
  );
}
function draw() {
  const c = Courses.get(id)!,
    all = learned(c),
    shown = (t: LessonData) => !c.sheet?.[t.id]?.off,
    out = all.filter((t) => !shown(t)),
    note = status(c),
    top = scrollY;
  page.replaceChildren(
    h(
      "div.page",
      h(
        "div.row",
        math("h1", c.name),
        all.length > 0 &&
          h(
            "button",
            { onclick: print },
            icon("file"),
            " Print or save as PDF",
          ),
      ),
      h(
        "p.lead",
        "What this course has taught you so far. It grows with each lesson.",
      ),
      ...(note ? [note] : []),
      ...(all.length
        ? Courses.areas(c).flatMap((a) => {
            const rows = a.lessons.filter((t) => all.includes(t) && shown(t));
            return rows.length
              ? [
                  h(
                    "section",
                    math("h2", a.name),
                    h(
                      "div.cheats",
                      rows.map((t) => entry(c, t)),
                    ),
                  ),
                ]
              : [];
          })
        : [h("p", "It begins with your first lesson.")]),
      ...(out.length
        ? [
            h(
              "p.left",
              h(
                "small",
                out.length === 1
                  ? "One idea is left out."
                  : tr`${out.length} ideas are left out.`,
                " ",
              ),
              h(
                "button.link",
                {
                  onclick() {
                    for (const t of out) keep(c.id, t.id, { off: undefined });
                    draw();
                  },
                },
                "Show them again",
              ),
            ),
          ]
        : []),
    ),
  );
  window.scrollTo(0, top);
}
function show(data?: { course?: string }) {
  id = data?.course || id || Courses.current()?.id!;
  const c = Courses.get(id);
  if (!c) {
    queueMicrotask(() => App.go("today"));
    return {};
  }
  if (data) {
    editing = "";
    // Whoever opens the sheet wants to read it. After an error they decide.
    if (!failed.has(id)) write(id);
  }
  draw();
  return {
    title: c.name,
    over: tr("Cheat sheet"),
    back: () => App.go("course", { id: c.id }),
  };
}
App.register("cheat", {
  show,
  hide: () => (editing = ""),
});
export const Cheat = {
  possible: (c: Course) => learned(c).length > 0,
  write,
};
