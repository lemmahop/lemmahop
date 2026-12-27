// One course: its map in the whole window, and beside it the contents and the
// material. The map shows the plan as a pencil sketch, written paths as islands
// and learned ideas as plants.
import { App } from "./app.ts";
import { assignments } from "./assignments.ts";
import { Atlas, type MapModel, type MapPath, type Stop } from "./atlas.ts";
import { Cheat } from "./cheat.ts";
import { Courses } from "./courses.ts";
import { Exam } from "./exam.ts";
import { $, h, icon, math } from "./dom.ts";
import { Journey } from "./journey.ts";
import { Lesson } from "./lesson.ts";
import { Material } from "./material.ts";
import { Memory } from "./memory.ts";
import { Pip } from "./pip.ts";
import { Placement } from "./placement.ts";
import { Project } from "./project.ts";
import { Replan } from "./replan.ts";
import { Scenes } from "./scenes.ts";
import { courseTutor, studyPage } from "./studio.ts";
import { Theme } from "./theme.ts";
import { Gallery } from "./gallery.ts";
import { since } from "./since.ts";
import { Toolbox } from "./toolbox.ts";
import { Tutor } from "./tutor.ts";
import { Words, tr } from "./words.ts";
import { Workspace } from "./workspace.ts";
import { Writer } from "./writer.ts";
import type {
  Course,
  LessonData,
  Page,
  PlannedLesson,
  PlannedPath,
  Area,
} from "./types.ts";

// --- what the map shows -----------------------------------------------------------
// Atlas draws plain data. This turns a course into it.
function model(c: Course, now = Date.now()): MapModel {
  const next = Courses.next(c),
    areas = Courses.areas(c),
    plan = c.plan?.paths || [],
    have = new Set(areas.map((a) => a.source));
  function stop(t: LessonData): Stop {
    const m = Courses.done(c, t.id) ? Memory.get(c, t.id) : null,
      due = !!m && Memory.due(m, now),
      first = t.id === next?.id;
    return {
      id: t.id,
      name: t.name,
      scene: Scenes.resolve(c, t),
      stage: m ? Memory.stage(m) : 0,
      due,
      next: first,
      status: due
        ? "learned, due for a recall"
        : m
          ? "learned"
          : first
            ? "next lesson"
            : "not started",
    };
  }
  function draft(row: PlannedLesson): Stop {
    // Skipped a moment ago. Its short entry is still being written.
    if (c.skipped?.[row.id])
      return { id: row.id, name: row.name, stage: 1, status: "skipped" };
    const s = Writer.status(c.id, row.id);
    return {
      id: row.id,
      name: row.name,
      stage: 0,
      planned: true,
      status: s.state === "writing" ? "being written" : "planned",
    };
  }
  const note = (stops: Stop[], written: boolean) => {
    const n = stops.filter((s) => s.stage).length;
    return !written
      ? "planned"
      : n === stops.length
        ? "learned"
        : n
          ? tr`${n} of ${stops.length}`
          : tr`${stops.length}${stops.length === 1 ? " lesson" : " lessons"}`;
  };
  const paths = areas.map((a): MapPath => {
    const row = plan.find((p) => p.id === a.source),
      written = new Map(a.lessons.map((t) => [t.id, t])),
      stops = row
        ? row.lessons.map((r) =>
            written.has(r.id) ? stop(written.get(r.id)!) : draft(r),
          )
        : a.lessons.map(stop);
    return {
      id: a.source,
      name: a.name,
      biome: c.biomes?.[a.source] || a.biome,
      parent: a.parent,
      stops,
      note: note(stops, true),
      writing: stops.some((s) => s.status === "being written"),
    };
  });
  let before = paths.at(-1)?.stops.at(-1)?.id || "";
  for (const p of plan) {
    if (have.has(p.id)) continue;
    const stops = p.lessons.map(draft);
    paths.push({
      id: p.id,
      name: p.name,
      biome: p.biome,
      parent: p.parent || before,
      stops,
      sketch: true,
      note: note(stops, false),
      writing: stops.some((s) => s.status === "being written"),
    });
    before = stops.at(-1)!.id;
  }
  return { id: c.id, paths };
}
// Any lesson by its id, written or only planned.
type Located =
  | { t: LessonData; path: Area; written: true }
  | { t: PlannedLesson; path: PlannedPath; written: false };
function locate(c: Course, id: string): Located | null {
  const found = Courses.find(c, id);
  if (found) return { t: found.lesson, path: found.area, written: true };
  for (const p of c.plan?.paths || []) {
    const t = p.lessons.find((x) => x.id === id);
    if (t) return { t, path: p, written: false };
  }
  return null;
}

// --- the page -----------------------------------------------------------------------
const root = $("#course"),
  host = h("div#map"),
  tabs = h("div#courseTabs"),
  card = h("div#stopCard.mapPanel", { hidden: true, "aria-live": "polite" }),
  tools = h(
    "div#mapTools.mapPanel",
    h(
      "button.icon",
      {
        "aria-label": "Zoom in",
        title: "Zoom in (+)",
        onclick: () => atlas.zoom(1.35),
      },
      icon("plus"),
    ),
    h(
      "button.icon",
      {
        "aria-label": "Zoom out",
        title: "Zoom out (−)",
        onclick: () => atlas.zoom(1 / 1.35),
      },
      icon("minus"),
    ),
    h(
      "button.icon",
      {
        "aria-label": "Show the whole map",
        title: "Show the whole map (0)",
        onclick: () => atlas.fit(),
      },
      icon("fit"),
    ),
  ),
  panel = h("aside#sidePanel.mapPanel", { hidden: true });
root.append(host, tabs, card, tools, panel);
let atlas: ReturnType<typeof Atlas.create>,
  open = "",
  chosen: string | null = null,
  tab: "" | "contents" | "sources" | "plan" = "";
// Which paths are unfolded in the contents, and the stop they were opened for.
let unfolded: { course: string; at: string | null; paths: Set<string> } = {
  course: "",
  at: null,
  paths: new Set(),
};
const current = () => Courses.get(open);

function begin(c: Course, t: LessonData) {
  const state = Courses.status(c, t);
  if (state === "due")
    App.go("lesson", {
      recall: [{ course: c.id, lesson: t.id }],
      back: c.id,
    });
  else
    App.go("lesson", {
      course: c.id,
      lesson: t.id,
      ...(state === "known" ? { read: true } : {}),
    });
}
const sentence = (text: string) => Lesson.sentences(text)[0] || "";
let hop: number | undefined;
function select(id: string) {
  clearTimeout(hop);
  chosen = id;
  const c = current(),
    found = c && locate(c, id);
  if (!found) return void (card.hidden = true);
  card.hidden = false;
  if (!found.written) return sketch(c, found.t, found.path);
  const { t, path } = found;
  const state = Courses.status(c, t),
    first = Courses.next(c)?.id === t.id,
    m = Memory.get(c, t.id),
    learned = state !== "ahead",
    names = new Map(Courses.lessons(c).map((x) => [Journey.key(x.name), x])),
    needs = learned
      ? []
      : (t.requires || [])
          .map((n) => names.get(Journey.key(n)))
          .filter((x) => x !== undefined)
          .filter((x) => !Courses.done(c, x.id)),
    whole =
      path.lessons.every((x) => Courses.done(c, x.id)) &&
      (c.plan?.paths.find((p) => p.id === path.source)?.lessons.length || 0) <=
        path.lessons.length;
  card.replaceChildren(
    ...[
      h(
        "div.row",
        h(
          "span.chip" +
            (state === "due"
              ? ".due"
              : learned
                ? ".known"
                : first
                  ? ".next"
                  : ""),
          state === "due"
            ? "Time to recall"
            : learned
              ? c.skipped?.[t.id]
                ? "Skipped"
                : "Learned"
              : first
                ? "Next lesson"
                : "Not started",
        ),
        h(
          "small",
          learned
            ? tr`${Words.percent(Memory.recall(m))} likely to be recalled`
            : tr`About ${Lesson.minutes(t)} minutes`,
        ),
      ),
      math("h2", t.name),
      math(
        "p",
        t.can
          ? tr`Afterwards you can ${t.can.replace(/^\p{Lu}(?=\p{Ll})/u, (x) => x.toLocaleLowerCase(Words.language)).replace(/\.$/, "")}.`
          : sentence(
              Lesson.steps(t).find((s) => s.type === "text")?.text || "",
            ),
      ),
      needs.length > 0 &&
        h(
          "small",
          "Easier after ",
          needs.map((x, i) => [
            i ? " and " : "",
            h("button.link", { onclick: () => atlas.choose(x.id) }, x.name),
          ]),
        ),
      !learned &&
        !whole &&
        h("small", "At the end of this path you explain it to Lemma."),
      h(
        "div.actions",
        h(
          "button.primary",
          { onclick: () => begin(c, t) },
          state === "due"
            ? "Recall it now"
            : learned
              ? t.brief
                ? "Read the summary"
                : c.skipped?.[t.id]
                  ? "Read the lesson"
                  : "Read it again"
              : c.started?.includes(t.id)
                ? "Continue"
                : "Start",
        ),
        state === "known" &&
          h(
            "button",
            {
              onclick: () =>
                App.go("lesson", {
                  recall: [{ course: c.id, lesson: t.id }],
                  back: c.id,
                }),
            },
            "Recall now",
          ),
        (t.brief || c.skipped?.[t.id]) && takeAnyway(c, t),
        state === "ahead" &&
          !c.done.length &&
          Placement.available(c) &&
          findStart(c),
        whole &&
          h(
            "button",
            {
              onclick: () =>
                App.go("teach", { course: c.id, path: path.source }),
            },
            "Explain this path to Lemma",
          ),
        whole && caseButton(c, path.source, "button"),
      ),
    ].filter(Boolean),
  );
}
// The case of a finished path, by its name once there is one.
function caseButton(c: Course, path: string, kind: string, style = "") {
  const x = c.cases?.[path];
  return h(
    kind,
    { style, onclick: () => App.go("case", { course: c.id, path }) },
    x ? tr`Case: ${x.title}` + (x.solved ? " ✓" : "") : "Solve a case with it",
  );
}
const takeAnyway = (c: Course, t: LessonData) =>
  h(
    "button",
    {
      onclick() {
        Courses.update(c.id, (x) => Placement.restore(x, t.id));
        select(t.id);
        view();
      },
    },
    "Take the lesson",
  );
// A few hard questions instead of lessons somebody does not need.
function findStart(c: Course, kind: "button" | "button.link" = "button") {
  const go = () => App.go("lesson", { find: c.id });
  return h(
    kind,
    {
      title: "A few hard questions show which lessons you can skip",
      onclick: () =>
        Tutor.ready()
          ? go()
          : courseTutor.configure(() => Tutor.ready() && go()),
    },
    Placement.running(c.id) ? "Continue the questions" : "Skip what I know",
  );
}
function sketch(c: Course, t: PlannedLesson, path: PlannedPath) {
  if (c.skipped?.[t.id])
    return card.replaceChildren(
      h("div.row", h("span.chip.known", "Skipped"), h("small", path.name)),
      math("h2", t.name),
      math("p", t.can),
      h(
        "small",
        "You solved a question that needs this. Pip is noting it down for a recall in a few days.",
      ),
      h("div.actions", takeAnyway(c, t)),
    );
  const s = Writer.status(c.id, t.id),
    busy = s.state === "writing",
    begin = busy && !!s.opening?.length;
  const write: HTMLButtonElement = h(
    `button${busy && !begin ? "" : ".primary"}`,
    {
      disabled: busy && !begin,
      onclick() {
        if (begin) return App.go("lesson", { course: c.id, lesson: t.id });
        if (!Tutor.ready())
          return courseTutor.configure(() => Tutor.ready() && write.click());
        Writer.retry(c.id, t.id).catch(
          (e) =>
            e.code !== "cancelled" && App.view() === "course" && select(t.id),
        );
        select(t.id);
      },
    },
    begin
      ? "Begin while Pip writes"
      : busy
        ? "Writing…"
        : s.state === "failed"
          ? "Try again"
          : "Write it now",
  );
  card.replaceChildren(
    ...[
      h(
        "div.row",
        h(
          "span.chip" + (busy ? ".next" : ""),
          busy
            ? h(
                "span",
                s.note,
                !!s.steps && tr` · step ${s.steps}`,
                " · ",
                since(s.since!),
              )
            : "Planned",
        ),
        h("small", path.name),
      ),
      math("h2", t.name),
      math("p", t.can),
      t.why && math("small", tr`In your plan because: ${t.why}`),
      s.state === "failed" || s.state === "waiting"
        ? h(
            "small",
            s.note,
            s.kept && " " + tr("What is finished already is kept."),
          )
        : !busy &&
          h(
            "small",
            Writer.mine(c)
              ? "Pip writes lessons shortly before you reach them."
              : "This course is written on the device it was planned on. You can also write single lessons here.",
          ),
      h(
        "div.actions",
        write,
        !c.done.length && Placement.available(c) && findStart(c),
      ),
    ].filter(Boolean),
  );
}

// --- beside the map -------------------------------------------------------------------
function show(name: typeof tab) {
  tab = tab === name ? "" : name;
  draw();
  if (tab) panel.querySelector("button")?.focus({ preventScroll: true });
}
function draw() {
  const c = current()!;
  panel.hidden = !tab;
  root.classList.toggle("withPanel", !!tab);
  const next = assignments.next(c);
  tabs.replaceChildren(
    ...[
      h(
        "button",
        {
          "aria-pressed": String(tab === "contents"),
          onclick: () => show("contents"),
        },
        icon("list"),
        " Contents",
      ),
      h(
        "button",
        {
          "aria-pressed": String(tab === "sources"),
          onclick: () => show("sources"),
        },
        icon("file"),
        " Material",
      ),
      h(
        "button#openTasks" + (next?.late ? ".late" : ""),
        { onclick: () => assignments.open() },
        icon("calendar"),
        " " + (next ? next.text : "Assignments"),
      ),
      h(
        "button",
        { onclick: () => App.go("create", { course: c.id }) },
        icon("plus"),
        " Add",
      ),
      Exam.possible(c) &&
        h(
          "button#practise",
          { onclick: () => App.go("exam", { course: c.id }) },
          icon("pen"),
          Exam.running(c) ? " Your mock exam" : " Practise",
        ),
      Cheat.possible(c) &&
        h(
          "button#cheatSheet",
          { onclick: () => App.go("cheat", { course: c.id }) },
          icon("notes"),
          " Cheat sheet",
        ),
      (Replan.proposal(c) || Replan.busy(c.id) || tab === "plan") &&
        h(
          "button#planIdeas",
          {
            "aria-pressed": String(tab === "plan"),
            onclick: () => show("plan"),
          },
          icon("leaf"),
          " Your plan",
        ),
      Project.of(c) &&
        !c.project!.finished &&
        h(
          "button#ownProject",
          { onclick: () => App.go("project", { course: c.id }) },
          icon("pen"),
          " Your project",
        ),
    ].filter(Boolean),
  );
  if (!tab) return;
  const body = h(
      "div.body",
      tab === "contents"
        ? contents(c)
        : tab === "sources"
          ? sources(c)
          : planned(c),
    ),
    top = panel.querySelector(".body")?.scrollTop || 0;
  panel.replaceChildren(
    h(
      "header",
      h(
        "h2",
        { contents: "Contents", sources: "Material", plan: "Your plan" }[tab],
      ),
      h(
        "button.quiet.icon",
        { "aria-label": "Close", onclick: () => show(tab) },
        icon("close"),
      ),
    ),
    body,
  );
  body.scrollTop = top;
}
function checkPlan(c: Course) {
  const ask = () => {
    if (!Tutor.ready()) return;
    Replan.check(c.id);
    if (tab !== "plan") show("plan");
  };
  const steer = () => Tutor.ready() && Pip.open({ tell: c.id });
  return [
    h(
      "button",
      {
        onclick: () => (Tutor.ready() ? ask() : courseTutor.configure(ask)),
      },
      "Does it still fit me?",
    ),
    Writer.mine(c) &&
      h(
        "button",
        {
          onclick: () =>
            Tutor.ready() ? steer() : courseTutor.configure(steer),
        },
        "Tell Pip what should change",
      ),
  ];
}
function planned(c: Course) {
  return h(
    "div",
    Replan.card(c.id),
    h(
      "p",
      { style: "color:var(--dim)" },
      "After each path Pip compares your answers with the rest of the plan. Nothing changes unless you say so.",
    ),
    !Replan.busy(c.id) &&
      !Replan.proposal(c) &&
      Writer.missing(c).length > 1 &&
      h("div.actions", checkPlan(c)),
  );
}
function contents(c: Course) {
  const m = model(c),
    box = h("div.outline"),
    left = Writer.missing(c).length;
  const known = Courses.bundled(c.id),
    about = [c.plan?.about || known?.about, known?.credit || c.credit]
      .filter(Boolean)
      .join(" ");
  if (about) box.append(h("p", { style: "color:var(--dim)" }, about));
  if (Placement.available(c))
    box.append(
      h("p", "Know some of this already? ", findStart(c, "button.link")),
    );
  // Only the path somebody is on starts unfolded, so a long course stays easy
  // to survey. Choosing a stop on the map unfolds its path as well.
  if (unfolded.course !== c.id)
    unfolded = { course: c.id, at: null, paths: new Set() };
  const here = m.paths.some((p) => p.stops.some((s) => s.id === chosen))
    ? chosen
    : m.paths.flatMap((p) => p.stops).find((s) => s.next)?.id;
  if (here && here !== unfolded.at) {
    unfolded.at = here;
    unfolded.paths.add(
      m.paths.find((p) => p.stops.some((s) => s.id === here))!.id,
    );
  }
  const list = h("div.paths");
  box.append(list);
  for (const p of m.paths) {
    const learned = p.stops.filter((s) => s.stage).length,
      due = p.stops.filter((s) => s.due).length,
      mine = unfolded.paths;
    const area =
      Courses.areas(c).find((a) => a.source === p.id) ||
      c.plan?.paths.find((x) => x.id === p.id);
    list.append(
      h(
        "details",
        {
          open: mine.has(p.id),
          ontoggle: (e) => mine[e.currentTarget.open ? "add" : "delete"](p.id),
        },
        h(
          "summary",
          h("h3", p.name),
          h(
            "small",
            { className: due ? "due" : "" },
            due
              ? tr`${due} to recall`
              : learned
                ? tr`${learned} of ${p.stops.length}`
                : tr`${p.stops.length}${p.stops.length === 1 ? " lesson" : " lessons"}`,
          ),
        ),
        area?.intro && math("p", area.intro),
        p.stops.map((s) =>
          h(
            "button.lessonRow",
            {
              "aria-label": tr`${s.name}, ${s.status}`,
              onclick() {
                if (innerWidth < 900) show(tab);
                atlas.choose(s.id);
              },
            },
            h("span.dot", {
              data: {
                state: s.due
                  ? "due"
                  : s.stage
                    ? "known"
                    : s.next
                      ? "next"
                      : s.planned
                        ? "planned"
                        : "ahead",
              },
            }),
            math("span", s.name),
            h(
              "small",
              s.status === "being written"
                ? "writing"
                : s.due
                  ? "recall"
                  : s.next
                    ? "next"
                    : "",
            ),
          ),
        ),
        p.stops.every((s) => s.stage) &&
          h(
            "button.link",
            {
              style: "margin:6px 10px",
              onclick: () => App.go("teach", { course: c.id, path: p.id }),
            },
            "Explain this path to Lemma",
          ),
        p.stops.every((s) => s.stage) &&
          caseButton(c, p.id, "button.link", "margin:6px 10px"),
      ),
    );
  }
  const own = Project.line(c);
  list.append(
    h(
      "button.lessonRow.ownProject",
      { onclick: () => App.go("project", { course: c.id }) },
      h("span.dot", { data: { state: own.state } }),
      h("span", h("small", "At the end"), math("span", own.name)),
      h("small", own.note),
    ),
  );
  if (left || c.tools?.length) box.append(Toolbox.section(c));
  if (left || c.library?.length) box.append(Gallery.section(c));
  if (left) {
    const mode = c.plan!.write,
      paused = Writer.paused();
    box.append(
      h(
        "div.notice",
        h(
          "p",
          { style: "margin-bottom:10px" },
          tr`${left}${left === 1 ? " lesson is" : " lessons are"} still a plan. ${paused || (mode === "all" ? "Pip is writing all of them." : mode === "paused" ? "Writing is paused." : "Pip writes them shortly before you reach them, so they fit what you know by then.")}`,
        ),
        h(
          "div.actions",
          mode !== "all" &&
            h(
              "button",
              {
                onclick: () =>
                  Tutor.ready()
                    ? Writer.mode(c.id, "all")
                    : courseTutor.configure(() => {}),
              },
              "Write everything now",
            ),
          mode === "paused"
            ? h(
                "button",
                { onclick: () => Writer.mode(c.id, "ahead") },
                "Continue",
              )
            : h(
                "button",
                { onclick: () => Writer.mode(c.id, "paused") },
                "Pause",
              ),
          left > 1 && checkPlan(c),
        ),
      ),
    );
  }
  return box;
}
function sources(c: Course) {
  const box = h("div");
  if (!c.pages.length)
    box.append(
      h(
        "p",
        { style: "color:var(--dim);margin-bottom:14px" },
        "Nothing here yet. Add slides, a script, notes, a video or a web page, and Pip builds lessons that follow it.",
      ),
    );
  for (const page of c.pages) {
    const used =
      [...Courses.lessons(c), ...Writer.missing(c).map((x) => x.row)].filter(
        (t) =>
          ("pageId" in t && t.pageId === page.id) ||
          t.from?.some(([p]) => p === page.id),
      ).length ||
      (c.areas || []).filter(
        (a) => a.source === page.id || a.pageId === page.id,
      ).length;
    box.append(
      h(
        "div.sourceRow",
        h("button.link", { onclick: () => read(c, page) }, page.name),
        h("small", used ? "in use" : ""),
        h(
          "button.quiet.icon",
          {
            "aria-label": tr`Remove ${page.name}`,
            title: "Remove",
            async onclick() {
              if (
                !(await App.confirm({
                  title: tr`Remove “${page.name}”?`,
                  text: tr`The lessons stay. ${used ? "Lessons that are still planned will be written without it." : "The original file is not touched."}`,
                  action: "Remove",
                }))
              )
                return;
              Courses.update(c.id, (x) => ({
                ...x,
                pages: x.pages.filter((p) => p.id !== page.id),
              }));
              if (
                !Workspace.active() &&
                !Courses.all().some((x) =>
                  x.pages.some((p) => p.id === page.id),
                )
              )
                Material.forget(page.id);
              draw();
            },
          },
          icon("trash"),
        ),
      ),
    );
  }
  const skipped = c.importSummary?.skipped || [];
  if (skipped.length)
    box.append(
      h(
        "details",
        { style: "margin-top:14px" },
        h(
          "summary",
          tr`${skipped.length}${skipped.length === 1 ? " file was" : " files were"} skipped`,
        ),
        h("small", skipped.join(" · ")),
      ),
    );
  box.append(
    h(
      "div.actions",
      { style: "margin-top:18px" },
      h(
        "button.primary",
        { onclick: () => App.go("create", { course: c.id, ways: true }) },
        "Add material",
      ),
    ),
  );
  const unused = c.pages.filter(
    (p) =>
      !Courses.areas(c).some(
        (a) =>
          a.source === p.id ||
          a.pageId === p.id ||
          a.lessons.some((t) => t.from?.some(([x]) => x === p.id)),
      ) &&
      !(c.plan?.paths || []).some((x) =>
        x.lessons.some((t) => t.from?.some(([y]) => y === p.id)),
      ),
  );
  if (unused.length)
    (box.lastChild as HTMLElement).append(
      h(
        "button",
        {
          onclick: () =>
            App.go("create", {
              course: c.id,
              pages: unused.map((p) => p.id),
            }),
        },
        tr`Plan lessons from ${unused.length === 1 ? "“" + unused[0].name + "”" : tr`${unused.length} unused sources`}`,
      ),
    );
  if (Workspace.active() && c.pages.some((p) => !p.text)) {
    const tidy: HTMLButtonElement = h(
      "button.link",
      {
        style: "display:block;margin-top:16px;font-size:14px",
        async onclick() {
          tidy.disabled = true;
          const n = await Workspace.organize(c).catch(() => 0);
          tidy.textContent = tr(
            n
              ? tr`Moved ${n} pages to Lemmahop in Any`
              : "All pages are already in place",
          );
        },
      },
      "Move older pages into the Lemmahop folder in Any",
    );
    box.append(tidy);
  }
  return box;
}
// The original text, as Pip reads it.
async function read(c: Course, page: Page) {
  const text = h("div.sourceText", { tabIndex: 0 }, "Loading…"),
    dialog: HTMLDialogElement = h(
      "dialog#sourceReader",
      { "aria-label": page.name },
      h(
        "div.row",
        h("h2", page.name),
        h(
          "button.quiet.icon",
          { "aria-label": "Close", onclick: () => dialog.close() },
          icon("close"),
        ),
      ),
      text,
      h(
        "div.actions",
        { style: "margin-top:14px" },
        h(
          "button",
          {
            onclick() {
              const marked = String(getSelection()),
                content = marked.trim() || text.dataset.full || "";
              dialog.close();
              studyPage(page.name, content);
            },
          },
          "Discuss it on the whiteboard",
        ),
      ),
    );
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  try {
    const full = await Material.read(page);
    text.dataset.full = full.slice(0, 10000);
    text.replaceChildren(
      ...Material.passages(full).map((p) =>
        h("p", h("small", p.label), h("br"), p.text),
      ),
    );
  } catch (e) {
    text.textContent = tr(String((e as Error).message || e));
  }
}

// --- entry -----------------------------------------------------------------------------
// With data.at the map opens at a lesson, with data.celebrate it grows there.
function view(data?: any) {
  if (data?.id && data.id !== open) {
    tab = "";
    chosen = null;
  }
  if (data?.id) open = data.id;
  const c = current();
  if (!c) return void queueMicrotask(() => App.go("today"));
  Courses.select(c.id);
  const m = model(c),
    total = m.paths.reduce((n, p) => n + p.stops.length, 0),
    learned = c.done.length;
  draw();
  if (!total) {
    host.hidden = tools.hidden = true;
    card.hidden = false;
    card.replaceChildren(
      h("h2", "No lessons yet"),
      h(
        "p",
        c.pages.length
          ? "The material is here. Pip can plan lessons from it."
          : "Tell Pip what you want to learn, or add material.",
      ),
      h(
        "div.actions",
        h(
          "button.primary",
          {
            onclick: () =>
              App.go("create", {
                course: c.id,
                pages: c.pages.map((p) => p.id),
                goal: c.target?.goal,
              }),
          },
          "Plan lessons",
        ),
      ),
    );
  } else {
    host.hidden = tools.hidden = false;
    atlas ??= Atlas.create(host, {
      select: (s) => select(s.id),
      covered: () => ({ w: card.offsetWidth, h: card.offsetHeight }),
      open: (s) => {
        const c = current()!,
          found = locate(c, s.id);
        if (found?.written) begin(c, found.t);
      },
      theme: Theme.light,
    });
    const next = Courses.next(c)?.id,
      fresh = data?.celebrate && next ? next : null;
    atlas.show(m, {
      at:
        data?.celebrate || data?.at || chosen || next || m.paths[0].stops[0].id,
      celebrate: data?.celebrate,
      first: Memory.get(c, data?.celebrate)?.reps === 1,
    });
    // After the new plant has grown the rabbit hops on to the next stone.
    if (fresh && fresh !== data.celebrate)
      hop = setTimeout(
        () => App.view() === "course" && open === c.id && atlas.choose(fresh),
        matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 2100,
      );
    else if (!data?.celebrate && chosen) select(chosen);
  }
  return {
    title: c.name,
    over: total ? tr`${learned} of ${total} lessons` : "",
    back: () => App.go("today"),
  };
}
function keys(e: KeyboardEvent) {
  const target = e.target as Element;
  if (e.key === "Escape" && tab) {
    show(tab);
    return true;
  }
  if (target.closest?.("input,select")) return false;
  if (e.key === "Enter" || e.key === " ") {
    if (target.closest?.("button,summary,a")) return false;
    e.preventDefault();
    card.querySelector<HTMLElement>(".primary")?.click();
    return true;
  }
  if (/^(Arrow|[+=\-0]$)/.test(e.key)) {
    host.dispatchEvent(new KeyboardEvent("keydown", { key: e.key }));
    e.preventDefault();
    return true;
  }
  return false;
}
App.register("course", { show: view, hide: () => clearTimeout(hop), keys });
window.addEventListener("replanning", () => App.keepFocus(root, redraw));
const redraw = () => App.view() === "course" && current() && view();
Theme.onChange(redraw);
let timer: number | undefined;
// Ideas become due with a new day as well.
for (const type of ["writing", "newday"])
  window.addEventListener(type, () => {
    clearTimeout(timer);
    timer = setTimeout(() => App.keepFocus(root, redraw), 250);
  });
export const CourseMap = { model, locate };
