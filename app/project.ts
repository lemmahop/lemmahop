// The end of a course: something of one's own that needs its ideas together. Pip
// suggests projects or plans the learner's idea, looks at the work when asked and
// says which milestones are there. The next step stays the learner's.
import { App } from "./app.ts";
import { Blocks } from "./blocks.ts";
import { Certificate } from "./certificate.ts";
import { Courses } from "./courses.ts";
import { $, h, math, woven } from "./dom.ts";
import { Journey } from "./journey.ts";
import { openPythonNotebook } from "./notebook.ts";
import { Pip } from "./pip.ts";
import { Placement } from "./placement.ts";
import { Progress } from "./progress.ts";
import { Prompts } from "./prompts.ts";
import { Replan } from "./replan.ts";
import { courseTutor } from "./studio.ts";
import { CodeTask } from "./task.ts";
import { Tutor } from "./tutor.ts";
import { tr } from "./words.ts";
import type {
  Cell,
  Course,
  LessonData,
  Milestone,
  ProjectData,
  ProjectIdea,
  Reply,
} from "./types.ts";

// A question to Pip that is still open.
interface Job {
  control: AbortController;
  text: string;
}
// What the work for one question gets.
interface Asking {
  key: string;
  signal: AbortSignal;
  // Throws if it was stopped. False if nobody wants the answer any more.
  here: () => boolean;
  say: (now: string) => void;
}

const page = $("#project"),
  working = new Map<string, Job>(), // course id → { control, text }
  failed = new Map<string, string>(); // course id → text for the learner
// Set by show(), which comes before everything that reads it.
let id: string = null!,
  idea = "", // what somebody typed as their own idea
  typing = 0,
  flush: (() => void) | null = null; // saves the text that is being typed
const words = (s: unknown, max: number) =>
  String(s || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
const course = () => Courses.get(id),
  of = (c: { project?: Course["project"] } | undefined): ProjectData | null =>
    c?.project?.title ? (c.project as ProjectData) : null,
  // Several weeks may lie between two visits, so every change goes to the course.
  change = (
    key: string,
    fn: (p: Partial<ProjectData>, c: Course) => Partial<ProjectData>,
  ) => Courses.update(key, (c) => ({ ...c, project: fn(c.project || {}, c) }));

// --- what a project is ----------------------------------------------------------------
// Problems of a reply, and the ideas in it that can be used.
function problem(x: any) {
  if (!words(x?.title, 9) || !words(x?.task, 9))
    return "Every idea needs a title and a task.";
  if (!["code", "text"].includes(x.kind))
    return 'The kind of an idea is "code" or "text".';
  if (
    !Array.isArray(x.steps) ||
    x.steps.length < 2 ||
    x.steps.length > 6 ||
    !x.steps.every((s: unknown) => typeof s === "string" && s.trim())
  )
    return "Every idea needs 3 to 5 steps, each one a text.";
  return "";
}
const read = (x: any): ProjectIdea => ({
  title: words(x.title, 80),
  task: String(x.task).trim().slice(0, 1200),
  kind: x.kind,
  steps: x.steps.map((s: unknown) => words(s, 240)),
  ...(x.kind === "code" && typeof x.starter === "string" && x.starter.trim()
    ? { starter: x.starter.trim().slice(0, 4000) }
    : {}),
});
const begin = (idea: ProjectIdea, ideas: ProjectIdea[]): ProjectData => ({
  ...idea,
  id: crypto.randomUUID(),
  time: Date.now(),
  steps: idea.steps.map((name) => ({
    id: crypto.randomUUID(),
    name,
    done: false,
  })),
  ideas,
});
// Finished when every milestone is there. Taking one back opens it again.
function settle(p: ProjectData): ProjectData {
  const { finished, ...rest } = p;
  return p.steps.every((s) => s.done)
    ? { ...rest, finished: finished || Date.now() }
    : rest;
}
// The answer to a look at the work. What was there once is not taken away again.
function judge(
  p: ProjectData,
  reply: Reply,
  lessons: LessonData[] = [],
): ProjectData {
  const by = new Map<number, any>(reply.steps.map((s: any) => [s.step, s]));
  return settle({
    ...p,
    look: {
      time: Date.now(),
      seen: String(reply.seen).trim().slice(0, 1200),
      next: String(reply.next || "")
        .trim()
        .slice(0, 600),
    },
    steps: p.steps.map(({ note, lesson, ...s }, i) => {
      const r = by.get(i + 1);
      if (!r || s.done || r.met === "yes")
        return { ...s, done: s.done || r?.met === "yes" };
      const help = lessons.find(
        (t) => Journey.key(t.name) === Journey.key(words(r.look_again, 200)),
      );
      return {
        ...s,
        ...(words(r.note, 9) ? { note: words(r.note, 400) } : {}),
        ...(help ? { lesson: help.id } : {}),
      };
    }),
  });
}

// --- the work -------------------------------------------------------------------------
const book = (p: ProjectData) => "project-" + p.id;
// What the notebook starts with.
const first = (p: ProjectData): Cell[] => [
  {
    cell_type: "markdown",
    source: p.task + "\n\n" + p.steps.map((s) => "- " + s.name).join("\n"),
  },
  { cell_type: "code", source: p.starter || "" },
];
const cells = (c: Course, p: ProjectData): Cell[] =>
  c.notebooks?.[book(p)]?.at(-1)?.cells || first(p);
const started = (c: Course, p: ProjectData) =>
  p.kind === "code" ? !!c.notebooks?.[book(p)] : !!p.text?.trim();

// --- asking Pip -----------------------------------------------------------------------
// One request per course. Leaving the page does not stop it.
async function ask(
  text: string,
  fn: (asking: Asking) => Promise<unknown>,
): Promise<unknown> {
  const key = id;
  if (working.has(key)) return;
  if (!Tutor.ready())
    return courseTutor.configure(() => Tutor.ready() && ask(text, fn));
  const scope = Progress.scope(),
    control = new AbortController(),
    job = { control, text };
  working.set(key, job);
  failed.delete(key);
  draw();
  const say = (now: string) => {
      job.text = now;
      if (id === key) draw();
    },
    here = () => {
      if (control.signal.aborted) throw { code: "cancelled" };
      return scope === Progress.scope() && !!Courses.get(key);
    };
  try {
    await fn({ key, signal: control.signal, here, say });
  } catch (e) {
    if (
      (e as { code?: string }).code !== "cancelled" &&
      !control.signal.aborted
    )
      failed.set(key, (e as { plain?: string }).plain || Tutor.explainError(e));
  } finally {
    working.delete(key);
    if (id === key) draw();
  }
}
const suggest = (own = "") =>
  ask(
    own ? "Pip plans your idea." : "Pip looks for projects that fit you.",
    async ({ key, signal, here }) => {
      await CodeTask.looked;
      const c = Courses.get(key)!,
        before = c.project?.ideas || [];
      const reply = await Tutor.json(
        {
          ...Prompts.project({
            ...Replan.brief(c),
            own_idea: own || undefined,
            already_suggested: before.length
              ? before.map((x) => x.title)
              : undefined,
          }),
          kind: "write",
          signal,
          title: tr`Project ideas for “${c.name}”`,
        },
        (v) =>
          Array.isArray(v?.ideas) && v.ideas.length
            ? [...new Set<string>(v.ideas.map(problem).filter(Boolean))]
            : ['Return the list "ideas".'],
      );
      const ideas: ProjectIdea[] = reply.ideas.slice(0, own ? 1 : 3).map(read);
      // Starting with somebody else's error is no fun.
      for (const x of ideas)
        if (x.starter) {
          const [out] = await CodeTask.play([x.starter], { signal }).catch(
            () => [],
          );
          if (out?.error) delete x.starter;
        }
      if (here())
        change(key, (p) =>
          of({ project: p }) ? p : own ? begin(ideas[0], before) : { ideas },
        );
    },
  );
const look = () =>
  ask("Pip looks at your work.", async ({ key, signal, here, say }) => {
    const c = Courses.get(key)!,
      p = c.project as ProjectData;
    let work;
    if (p.kind === "code") {
      const all = cells(c, p),
        code = all.filter((x) => x.cell_type === "code" && x.source.trim());
      if (!code.length) throw { plain: "Your notebook is still empty." };
      say("Pip runs your notebook from the top.");
      const out = await CodeTask.play(
        code.map((x) => x.source),
        { signal },
      );
      here();
      say("Pip looks at your work.");
      work = all
        .filter((x) => x.source.trim())
        .map((x) =>
          x.cell_type === "code"
            ? {
                code: x.source,
                ...(out[code.indexOf(x)] || { not_run: true }),
              }
            : { text: x.source },
        );
    } else work = p.text;
    const known = Courses.lessons(c).filter((t) => Courses.done(c, t.id));
    const reply = await Tutor.json(
      {
        ...Prompts.look({
          goal: c.target?.goal || c.name,
          project: p.title,
          task: p.task,
          milestones: p.steps.map((s, i) => ({ step: i + 1, name: s.name })),
          learned: known.map((t) => t.name),
          their_work: work,
        }),
        kind: "write",
        signal,
        title: tr`Looking at the project “${p.title}”`,
      },
      (v) =>
        Array.isArray(v?.steps) &&
        p.steps.every((_, i) =>
          v.steps.some(
            (s: any) =>
              s?.step === i + 1 && ["yes", "partly", "no"].includes(s.met),
          ),
        ) &&
        words(v.seen, 9)
          ? []
          : ['Return "seen" and one entry in "steps" for every milestone.'],
    );
    if (!here()) return;
    // Somebody may have started another one in the meantime.
    if (Courses.get(key)!.project?.id === p.id)
      update(key, (now) => judge(now, reply, known));
  });
// A finished project shows on the certificate, unless it is switched off there.
function update(key: string, fn: (p: ProjectData) => ProjectData) {
  Courses.update(key, (c) => {
    const project = fn(c.project as ProjectData),
      show = c.certificate?.show;
    return {
      ...c,
      project,
      ...(project.finished && !c.project!.finished && show
        ? {
            certificate: {
              ...c.certificate!,
              show: [...new Set([...show, "project"])],
            },
          }
        : {}),
    };
  });
}

// --- the page ---------------------------------------------------------------------------
const busy = () => {
  const job = working.get(id);
  return (
    job &&
    h(
      "p.wait",
      { role: "status" },
      h("span.thinking", h("i"), h("i"), h("i")),
      " " + job.text + " ",
      h("button.link", { onclick: () => job.control.abort() }, "Stop"),
    )
  );
};
const trouble = () =>
  failed.has(id) && h("p.notice", { role: "alert" }, failed.get(id));
function choose(c: Course) {
  const ideas = c.project?.ideas || [],
    job = working.get(id),
    learned = Courses.lessons(c).filter((t) => Courses.done(c, t.id)).length,
    all = Placement.rows(c).length;
  const own = h("textarea", {
    rows: 2,
    maxLength: 1000,
    "aria-label": "Your own idea",
    placeholder: "I would like to …",
    value: idea,
    oninput: (e) => (idea = e.target.value),
  });
  return [
    h("h1", "A project of your own"),
    h(
      "p.lead",
      "Use what you learned to make something you care about. You practise putting the separate ideas together.",
    ),
    learned < all &&
      h(
        "small",
        tr`You have learned ${learned} of ${all} lessons. You can start now and use the next ones as they come.`,
      ),
    busy(),
    trouble(),
    !job &&
      h(
        "div.ideas",
        ideas.map((x) =>
          h(
            "article.idea",
            math("h2", x.title),
            Blocks.prose(x.task),
            h(
              "ul",
              x.steps.map((s) => math("li", s)),
            ),
            h(
              "div.actions",
              h(
                "button.primary",
                {
                  onclick() {
                    change(id, () => begin(x, ideas));
                    draw(true);
                  },
                },
                "Take this one",
              ),
              h(
                "small",
                x.kind === "code"
                  ? "In the Python notebook"
                  : "On paper, in a text or out in the world",
              ),
            ),
          ),
        ),
      ),
    !job &&
      h(
        "div.actions",
        h(
          ("button" + (ideas.length ? "" : ".primary")) as "button",
          { onclick: () => suggest() },
          ideas.length ? "Three other ideas" : "Suggest three projects",
        ),
      ),
    !job &&
      h(
        "div.ownIdea",
        h("h2", "Or your own idea"),
        own,
        h(
          "div.actions",
          h(
            "button",
            {
              onclick() {
                const said = own.value.trim();
                if (said) suggest(said);
                else own.focus();
              },
            },
            "Plan it with Pip",
          ),
        ),
      ),
  ];
}
function doing(c: Course, p: ProjectData) {
  const job = working.get(id),
    has = started(c, p),
    open = () =>
      openPythonNotebook({ id: book(p), name: p.title, cells: first(p) }, id);
  const area: false | HTMLTextAreaElement =
    p.kind === "text" &&
    h("textarea.work", {
      rows: 12,
      maxLength: 20000,
      "aria-label": "Your work",
      placeholder:
        "Write it here. If you make something elsewhere, describe what you did and what came out.",
      value: p.text || "",
      oninput() {
        clearTimeout(typing);
        typing = setTimeout((flush = save), 400);
        show.disabled =
          !(area as HTMLTextAreaElement).value.trim() || !!working.get(id);
      },
      onblur: () => save(),
    });
  const key = id,
    save = () => {
      clearTimeout(typing);
      flush = null;
      if (
        Courses.get(key)?.project?.id === p.id &&
        (Courses.get(key)!.project!.text || "") !==
          (area as HTMLTextAreaElement).value
      )
        change(key, (now) => ({
          ...now,
          text: (area as HTMLTextAreaElement).value,
        }));
    };
  const show = h(
    ("button" + (has && !p.finished ? ".primary" : "")) as "button",
    {
      disabled: !!job || !has,
      onclick() {
        if (area) save();
        look();
      },
    },
    "Show it to Pip",
  );
  const milestone = (s: Milestone, i: number) =>
    h(
      "li",
      h(
        "label",
        h("input", {
          type: "checkbox",
          checked: s.done,
          onchange(e) {
            const done = e.currentTarget.checked;
            update(id, (now) =>
              settle({
                ...now,
                // What was missing is settled when it is there.
                steps: now.steps.map(({ note, lesson, ...x }) =>
                  x.id === s.id
                    ? { ...x, done }
                    : now.steps.find((y) => y.id === x.id)!,
                ),
              }),
            );
            draw();
            page.querySelectorAll<HTMLElement>(".milestones input")[i]?.focus();
          },
        }),
        math("span", s.name),
      ),
      s.note &&
        h(
          "div.note",
          math("p", s.note),
          s.lesson &&
            Courses.find(c, s.lesson) &&
            h(
              "button.link",
              {
                onclick: () =>
                  App.go("lesson", { course: id, lesson: s.lesson }),
              },
              ...woven(
                "Look at “{}” again",
                math("span", Courses.find(c, s.lesson)!.lesson.name),
              ),
            ),
        ),
    );
  return [
    p.finished &&
      h(
        "div.sealBox",
        h("strong", "Your project is done"),
        h("p", "You made this with what you learned here."),
        c.certificate &&
          h(
            "button",
            { onclick: () => Certificate.open(id) },
            "See it on your certificate",
          ),
      ),
    math("h1", p.title),
    Blocks.prose(p.task),
    h("h2", "What it needs"),
    h("ul.milestones", p.steps.map(milestone)),
    p.look &&
      h(
        "section.look",
        { "aria-label": "What Pip says" },
        Pip.portrait("pip", 40),
        h(
          "div",
          Blocks.prose(p.look.seen),
          p.look.next &&
            h(
              "p",
              h("strong", p.finished ? "If you like: " : "Next: "),
              math("span", p.look.next),
            ),
        ),
      ),
    busy(),
    trouble(),
    area,
    h(
      "div.actions",
      p.kind === "code" &&
        h(
          ("button" + (has ? "" : ".primary")) as "button",
          { onclick: open },
          has ? "Go on in the notebook" : "Open the notebook",
        ),
      show,
      h("button.quiet", { onclick: again }, "Another project"),
    ),
    h(
      "small",
      p.kind === "code"
        ? "Pip runs your notebook from the top and reads the code and what it prints. You can check a milestone yourself as well."
        : "Pip reads your text when you show it. You can check a milestone yourself as well.",
    ),
  ];
}
async function again() {
  const key = id,
    c = Courses.get(key)!,
    p = c.project as ProjectData;
  if (
    (started(c, p) || p.steps.some((s) => s.done)) &&
    !(await App.confirm({
      title: "Start another project?",
      text:
        p.kind === "code"
          ? "The notebook and the milestones of this one are deleted."
          : "Your text and the milestones of this one are deleted.",
      action: "Delete and start another",
      danger: true,
    }))
  )
    return;
  working.get(key)?.control.abort();
  Courses.update(key, (x) => {
    const { [book(p)]: gone, ...notebooks } = x.notebooks || {};
    return { ...x, notebooks, project: { ideas: p.ideas || [] } };
  });
  draw(true);
}
function draw(top = false) {
  const c = course();
  if (App.view() !== "project" || !c) return;
  flush?.();
  const old = document.activeElement as HTMLTextAreaElement | null,
    at =
      old?.tagName === "TEXTAREA" &&
      ([old.selectionStart, old.selectionEnd] as const),
    now = course();
  App.keepFocus(page, () =>
    page.replaceChildren(
      h(
        "div.column",
        (of(now)
          ? doing(now!, now!.project as ProjectData)
          : choose(now!)
        ).filter(Boolean) as Node[],
      ),
    ),
  );
  // Somebody may be writing while Pip is reading.
  const field = document.activeElement as HTMLTextAreaElement;
  if (at && field !== old && field.tagName === "TEXTAREA")
    field.setSelectionRange(...at);
  if (top) window.scrollTo(0, 0);
}
const place = () => ({
  title: "Your project",
  over: course()?.name,
  back: () => App.go("course", { id }),
});
function show(data?: { course?: string }) {
  if (data?.course && data.course !== id) idea = "";
  if (data?.course) id = data.course;
  if (!course()) {
    setTimeout(() => App.go("today"));
    return {};
  }
  Courses.select(id);
  // Two devices may have reached the last milestones together.
  const p = of(course());
  if (p && !p.finished && p.steps.every((x) => x.done)) update(id, settle);
  draw();
  return place();
}
App.register("project", { show, hide: () => flush?.() });
window.addEventListener("notebookClosed", () => draw());
// One line for the contents of a course.
function line(c: Course) {
  const p = of(c);
  return p
    ? {
        name: p.title,
        note: p.finished
          ? "done"
          : tr`${p.steps.filter((s) => s.done).length} of ${p.steps.length}`,
        state: p.finished ? "known" : "next",
      }
    : { name: tr("A project of your own"), note: "", state: "planned" };
}
export const Project = {
  of,
  line,
  problem,
  read,
  begin,
  settle,
  judge,
  first,
  cells,
};
