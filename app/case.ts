// A case at the end of a path: something happened, several explanations are possible,
// and only a few clues may be looked at. The game is to find the ones that decide it.
// It says nothing about the memory of an idea, because one can also be lucky.
import { App } from "./app.ts";
import { Blocks } from "./blocks.ts";
import { Clues } from "./clues.ts";
import { Courses } from "./courses.ts";
import { $, h, icon, math } from "./dom.ts";
import { Player } from "./player.ts";
import { Progress } from "./progress.ts";
import { Tutor } from "./tutor.ts";
import { tr } from "./words.ts";
import { Writer } from "./writer.ts";
import type { Area, Case as Mystery, Course } from "./types.ts";

interface Job {
  control: AbortController;
  stage: "write" | "test" | "repair";
}
const page = $("#case"),
  jobs = new Map<string, Job>(),
  failed = new Map<string, unknown>(),
  // What was just said about an accusation: the answer and the clue against it.
  said = new Map<string, { pick: number; clue: number; seen: boolean }>();
let id = "",
  path = "";

const key = (course: string, source: string) => course + "/" + source;
// A path is finished when nothing of it is left to learn or to write.
const whole = (c: Course, a: Area) =>
  a.lessons.length > 1 &&
  a.lessons.every((t) => Courses.done(c, t.id)) &&
  !Writer.missing(c).some((x) => x.path.id === a.source);
const area = (c: Course, source: string) =>
  Courses.areas(c).find((a) => a.source === source);
// The first one somebody could play, for a day on which everything else is done.
function waiting(courses: Course[]) {
  for (const c of courses)
    for (const a of Courses.areas(c)) {
      const x = c.cases?.[a.source];
      if (whole(c, a) && (x ? !x.solved && !x.gaveUp : Tutor.ready()))
        return { course: c.id, path: a.source, name: x?.title || a.name };
    }
  return null;
}
const redraw = (course: string, source: string) => {
  if (App.view() === "case" && id === course && path === source) draw();
};
const change = (more: Partial<Mystery>) =>
  Courses.update(id, (c) => ({
    ...c,
    cases: {
      ...c.cases,
      [path]: { ...c.cases![path], ...more, time: Date.now() },
    },
  }));

// --- setting it up ----------------------------------------------------------------------
async function prepare(course: string, source: string) {
  const c = Courses.get(course),
    a = c && area(c, source),
    k = key(course, source);
  if (!c || !a || jobs.has(k)) return;
  const job: Job = { control: new AbortController(), stage: "write" },
    scope = Progress.scope(),
    last = c.cases?.[source],
    old = last ? [...(last.old || []), last.title].slice(-8) : [];
  jobs.set(k, job);
  failed.delete(k);
  said.delete(k);
  redraw(course, source);
  try {
    const made = await Writer.mystery(c, a, old, {
      signal: job.control.signal,
      onStage(stage) {
        job.stage = stage;
        redraw(course, source);
      },
    });
    jobs.delete(k);
    if (
      job.control.signal.aborted ||
      scope !== Progress.scope() ||
      !Courses.get(course)
    )
      return;
    Courses.update(course, (c) => ({
      ...c,
      cases: {
        ...c.cases,
        [source]: {
          ...made,
          time: Date.now(),
          seen: [],
          out: [],
          missed: [],
          old,
          count: last?.count || 0,
        },
      },
    }));
    if (App.view() === "case" && id === course && path === source)
      return redraw(course, source);
    App.toast(tr`Your case “${made.title}” is ready`, {
      label: tr("Open"),
      run: () => App.go("case", { course, path: source }),
    });
  } catch (e: any) {
    jobs.delete(k);
    if (!job.control.signal.aborted) failed.set(k, e);
    redraw(course, source);
  }
}
function working(job: Job) {
  return h(
    "div.feedback.plain",
    { role: "status" },
    h("span.thinking", h("i"), h("i"), h("i")),
    h(
      "div",
      h(
        "strong",
        job.stage === "write"
          ? "Pip thinks up a case"
          : job.stage === "test"
            ? "Somebody who does not know the solution tries it"
            : "One clue was not clear enough. Pip repairs it",
      ),
      h("p", "You can leave this page, Pip tells you when it is ready."),
      h(
        "button.link",
        {
          onclick() {
            job.control.abort();
            jobs.delete(key(id, path));
            draw();
          },
        },
        "Stop",
      ),
    ),
  );
}
function trouble(e: unknown) {
  const way = Tutor.remedy(e as any);
  return h(
    "div.notice",
    { role: "status" },
    h("p", Tutor.explainError(e as any)),
    h(
      "div.actions",
      way &&
        h(
          "button.primary",
          { onclick: () => way.run((worked) => worked && prepare(id, path)) },
          way.label,
        ),
      h("button", { onclick: () => prepare(id, path) }, "Try again"),
    ),
  );
}

// --- playing ----------------------------------------------------------------------------
const over = (x: Mystery) => !!x.solved || !!x.gaveUp;
const left = (x: Mystery) =>
  Math.max(0, Clues.looks(x) - x.seen.length + (x.free || 0));
function look(i: number) {
  const x = Courses.get(id)!.cases![path];
  if (x.seen.includes(i) || (!over(x) && !left(x))) return;
  said.delete(key(id, path));
  change({ seen: [...x.seen, i] });
  draw();
  page.querySelectorAll<HTMLElement>(".clue")[i].focus({ preventScroll: true });
}
function accuse(pick: number) {
  const x = Courses.get(id)!.cases![path],
    v = Clues.verdict(x, x.seen, pick),
    k = key(id, path);
  if (v.kind === "proven" || v.kind === "lucky") {
    said.delete(k);
    change({
      solved: Date.now(),
      proven: v.kind === "proven" && !x.missed.length,
      count: (x.count || 0) + 1,
    });
    draw();
    Player.cheer(page.querySelector<HTMLElement>(".solution .mark"));
    page
      .querySelector(".solution")
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
    return;
  }
  said.set(k, { pick, clue: v.clue!, seen: v.kind === "seen" });
  change({
    missed: [...x.missed, pick],
    out: [...new Set([...x.out, pick])],
    // What rules it out is on the table now, and it costs no look.
    ...(v.kind === "unseen"
      ? { seen: [...x.seen, v.clue!], free: (x.free || 0) + 1 }
      : {}),
  });
  draw();
}
function clue(x: Mystery, i: number) {
  const { look: what, shows } = x.clues[i],
    seen = x.seen.includes(i),
    shut = !over(x) && !left(x);
  return seen
    ? h(
        "div.clue.open",
        { tabIndex: -1 },
        math("strong", what),
        Blocks.prose(shows),
      )
    : h(
        "button.clue",
        { onclick: () => look(i), disabled: shut },
        icon("search"),
        math("span", what),
      );
}
function answer(x: Mystery, i: number) {
  const a = x.answers[i],
    note = said.get(key(id, path)),
    missed = x.missed.includes(i),
    out = x.out.includes(i),
    end = over(x),
    right = Clues.right(x) === i;
  return h(
    "div.suspect" +
      (end && right ? ".right" : missed ? ".wrong" : out && !end ? ".out" : ""),
    math("p", a.text),
    !end &&
      !missed &&
      h(
        "div.actions",
        h(
          "button.quiet",
          {
            "aria-pressed": String(out),
            onclick() {
              change({
                out: out ? x.out.filter((n) => n !== i) : [...x.out, i],
              });
              draw();
            },
          },
          out ? "Possible after all" : "Rule it out",
        ),
        !out && h("button", { onclick: () => accuse(i) }, "This is it"),
      ),
    note?.pick === i &&
      !end &&
      h(
        "div.feedback.wrong",
        { role: "status" },
        h("span.mark", { "aria-hidden": "true" }, "✕"),
        h(
          "div",
          h(
            "strong",
            note.seen
              ? "A clue you have seen speaks against it"
              : "It was possible, but this speaks against it",
          ),
          math("p", x.clues[note.clue].look + ": " + x.clues[note.clue].shows),
          Blocks.prose(a.why),
          a.lesson && reread(a.lesson),
        ),
      ),
    end && h("small", Blocks.prose(a.why)),
  );
}
function reread(lesson: string) {
  const t = Courses.find(Courses.get(id)!, lesson)?.lesson;
  return (
    t &&
    h(
      "button.link",
      { onclick: () => App.go("lesson", { course: id, lesson, read: true }) },
      tr`Read “${t.name}” again`,
    )
  );
}
// How well it was solved, in words. The shortest way is something to compare with.
function score(x: Mystery) {
  const best = Clues.shortest(x),
    names = best.map((i) => tr`“${x.clues[i].look}”`),
    others = Clues.open(x, x.seen).length - 1;
  if (x.gaveUp)
    return tr`These clues would have been enough: ${names.join(", ")}.`;
  if (x.missed.length)
    return (
      tr(
        x.missed.length === 1
          ? "Solved at the second try."
          : x.missed.length === 2
            ? "Solved at the third try."
            : "Solved in the end.",
      ) +
      " " +
      tr`These clues would have been enough: ${names.join(", ")}.`
    );
  if (!x.proven)
    return others === 1
      ? tr`A good nose: one other explanation still fits what you saw. These clues prove it: ${names.join(", ")}.`
      : tr`A good nose: ${others} other explanations still fit what you saw. These clues prove it: ${names.join(", ")}.`;
  return x.seen.length <= best.length
    ? tr`Proven with ${x.seen.length} clues. Fewer are not enough.`
    : tr`Proven with ${x.seen.length} clues. The shortest way takes ${best.length}: ${names.join(", ")}.`;
}
function solution(x: Mystery) {
  return h(
    "div.solution.panel",
    h(
      "div.row",
      h("span.mark", { "aria-hidden": "true" }, x.gaveUp ? "→" : "✓"),
      h("h2", x.gaveUp ? "The solution" : "Case solved"),
    ),
    math("p", score(x)),
    Blocks.prose(x.ending),
    h(
      "div.actions",
      h(
        "button.primary",
        { onclick: () => App.go("course", { id }) },
        "Back to the map",
      ),
      Tutor.ready() &&
        h("button", { onclick: () => prepare(id, path) }, "Another case"),
    ),
  );
}
function board(x: Mystery) {
  const n = left(x),
    end = over(x);
  return [
    math("h1", x.title),
    Blocks.prose(x.story),
    math("p.lead", x.question),
    end && solution(x),
    h(
      "section",
      h(
        "div.row",
        h("h2", "What you can look at"),
        !end &&
          h(
            "span.chip",
            { role: "status" },
            n === 0
              ? "No look left. Now decide."
              : n === 1
                ? "One look left"
                : tr`${n} looks left`,
          ),
      ),
      h(
        "div.clues",
        x.clues.map((_, i) => clue(x, i)),
      ),
    ),
    h(
      "section",
      h("h2", "What it could have been"),
      h(
        "div.suspects",
        x.answers.map((_, i) => answer(x, i)),
      ),
    ),
    !end &&
      h(
        "button.link",
        {
          async onclick() {
            if (
              await App.confirm({
                title: "Show the solution?",
                text: "You then see what happened and what each clue shows.",
                action: "Show it",
              })
            ) {
              said.delete(key(id, path));
              change({ gaveUp: true });
              draw();
            }
          },
        },
        "Show me the solution",
      ),
  ];
}
function invite(a: Area) {
  return [
    h("h1", "A case to solve"),
    h(
      "p.lead",
      tr`Something happened, and what you learned in “${a.name}” explains it. You may look at only a few of the clues. Which ones settle it?`,
    ),
    Tutor.ready()
      ? h(
          "div.actions",
          h(
            "button.primary",
            { onclick: () => prepare(id, path) },
            "Set up the case",
          ),
        )
      : h("div.notice", "Pip needs an AI to think up a case."),
  ];
}
function draw() {
  const c = Courses.get(id)!,
    a = area(c, path)!,
    k = key(id, path),
    job = jobs.get(k),
    x = c.cases?.[path],
    top = scrollY;
  page.replaceChildren(
    h(
      "div.page",
      ...(job
        ? [h("h1", "A case to solve"), working(job)]
        : failed.has(k)
          ? [h("h1", "A case to solve"), trouble(failed.get(k))]
          : x
            ? board(x)
            : invite(a)),
    ),
  );
  window.scrollTo(0, top);
}
function show(data?: { course?: string; path?: string }) {
  if (data?.course) id = data.course;
  if (data?.path) path = data.path;
  const c = Courses.get(id),
    a = c && area(c, path);
  if (!a) {
    queueMicrotask(() => App.go("today"));
    return {};
  }
  draw();
  return {
    title: a.name,
    over: tr("A case to solve"),
    back: () => App.go("course", { id }),
  };
}
App.register("case", { show });
export const Case = { whole, waiting };
