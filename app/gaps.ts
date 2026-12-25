// What failed tries at a coding task say about their author. Code that works in the
// end is a success, but the way there shows what somebody did not know. Pip reads it
// once the task is over and tells slips from gaps. A gap is explained on the spot,
// reaches the writer of the next lessons, and can get a lesson of its own.
import { Courses } from "./courses.ts";
import { h, math } from "./dom.ts";
import { Blocks } from "./blocks.ts";
import { Placement } from "./placement.ts";
import { Prompts } from "./prompts.ts";
import { CodeTask } from "./task.ts";
import type { Result } from "./task.ts";
import { Tutor } from "./tutor.ts";
import { tr } from "./words.ts";
import { Writer } from "./writer.ts";
import type { CodeCheck, Course, Gap, PlannedLesson } from "./types.ts";

// One run that did not pass.
export interface Try {
  code: string;
  result: object;
}
const DAY = 86400000,
  // More tries say nothing new. The first ones show what somebody thought.
  MOST = 8,
  KEPT = 24;
const words = (s: unknown, max: number) =>
  String(s || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

// --- one task ----------------------------------------------------------------------
// Running the same code twice, or before anything is written, is no try.
function note(tries: Try[], step: CodeCheck, code: string, r: Result): Try[] {
  const text = code.trim().slice(0, 2500);
  if (text === step.starter.trim() || tries.at(-1)?.code === text) return tries;
  const all = [...tries, { code: text, result: CodeTask.brief(step, r) }];
  return all.length > MOST
    ? [...all.slice(0, 2), ...all.slice(-MOST + 2)]
    : all;
}

// --- what is known -------------------------------------------------------------------
// Open gaps, the latest first. A gap closes when the learner says so, when its own
// lesson is learned, or when it has not shown for two months.
const open = (c: Course, now = Date.now()) =>
  Object.entries(c.gaps || {})
    .filter(
      ([, g]) =>
        !g.clear &&
        !(g.made && Courses.done(c, g.made)) &&
        now - g.seen < 60 * DAY,
    )
    .sort(([, a], [, b]) => b.seen - a.seen)
    .map(([id, g]) => ({ id, ...g }));
export type OpenGap = ReturnType<typeof open>[number];
// For whoever writes the next lessons. Three lessons have worked on it then, and a
// reminder in every single one would be a nuisance.
const fresh = (c: Course) =>
  open(c)
    .filter(
      (g) =>
        !g.made &&
        Object.values(c.evidence || {})
          .flat()
          .filter((e) => e.type === "quiz" && e.result && e.time > g.seen)
          .length < 4,
    )
    .slice(0, 4);
const tell = () => window.dispatchEvent(new Event("gaps"));
function change(course: string, id: string, more: Partial<Gap>) {
  Courses.update(course, (c) =>
    c.gaps?.[id]
      ? {
          ...c,
          gaps: {
            ...c.gaps,
            [id]: { ...c.gaps[id], ...more, time: Date.now() },
          },
        }
      : c,
  );
  tell();
}
const clear = (course: string, id: string) =>
  change(course, id, { clear: true, offer: undefined });

// --- a lesson for it --------------------------------------------------------------------
// The learner wanted nothing but the material, or another device writes the lessons.
const grows = (c: Course) =>
  !!c.plan &&
  Writer.mine(c) &&
  c.plan.write !== "paused" &&
  !c.plan.paths.some((p) => p.strict) &&
  // A finished course stays finished.
  Placement.rows(c).some((t) => !t.done);
// It comes before everything that is still open.
function plant(c: Course, id: string, lesson: string): Course {
  const g = c.gaps?.[id],
    next =
      g?.offer &&
      grows(c) &&
      c
        .plan!.paths.flatMap((p) => p.lessons)
        .find((t) => !Courses.done(c, t.id) && !c.skipped?.[t.id]);
  if (!next) return c;
  const { name, can, why } = g.offer!,
    row: PlannedLesson = { id: lesson, name, can, why, needs: [] };
  return {
    ...c,
    gaps: { ...c.gaps, [id]: { ...g, made: lesson, time: Date.now() } },
    plan: {
      ...c.plan!,
      paths: c.plan!.paths.map((p) => ({
        ...p,
        lessons: p.lessons.flatMap((t) => (t === next ? [row, t] : [t])),
      })),
    },
  };
}
function add(course: string, id: string) {
  const lesson = crypto.randomUUID(),
    next = Courses.update(course, (c) => plant(c, id, lesson));
  tell();
  return next.gaps?.[id]?.made === lesson ? lesson : "";
}
// Added by mistake. The offer is there again.
function undo(course: string, id: string) {
  const lesson = Courses.get(course)?.gaps?.[id]?.made;
  if (!lesson) return;
  Writer.drop(course, [lesson]);
  Courses.update(course, (c) => ({
    ...c,
    areas: c.areas
      ?.map((a) => ({
        ...a,
        lessons: a.lessons.filter((t) => t.id !== lesson),
      }))
      .filter((a) => a.lessons.length),
    gaps: {
      ...c.gaps,
      [id]: { ...c.gaps![id], made: undefined, time: Date.now() },
    },
    plan: {
      ...c.plan!,
      paths: c.plan!.paths.map((p) => ({
        ...p,
        lessons: p.lessons.filter((t) => t.id !== lesson),
      })),
    },
  }));
  tell();
}

// --- asking ---------------------------------------------------------------------------------
interface Looking {
  course: string;
  lesson: string;
  step: CodeCheck;
  tries: Try[];
  // The code that worked, or "" for somebody who gave up.
  code: string;
}
const looking = new Map<string, number>(); // course id → how many tasks are being read
// Returns the gaps it found, with their ids. Slips alone give an empty list.
async function look({ course, lesson, step, tries, code }: Looking) {
  const c = Courses.get(course)!,
    known = open(c).slice(0, 6),
    rows = Placement.rows(c),
    at = rows.findIndex((t) => t.id === lesson),
    learned = rows.filter((t, i) => t.done || i === at).slice(-40),
    later = rows.filter((t, i) => !t.done && i !== at).slice(0, 20);
  looking.set(course, (looking.get(course) || 0) + 1);
  try {
    const reply = await Tutor.json(
      {
        ...Prompts.tries({
          lesson: rows[at] && { name: rows[at].name, can: rows[at].can },
          goal: c.target?.goal || undefined,
          already_knows: c.target?.background || undefined,
          how_they_want_to_learn: c.target?.manner || undefined,
          task: step.prompt,
          code_given: step.starter,
          tries: tries.map((t, i) => ({ try: i + 1, ...t })),
          ended: code
            ? { how: "it works now", code: code.slice(0, 2500) }
            : { how: "gave up and read the solution", solution: step.solution },
          learned_lessons: learned.map((t, i) => ({
            number: i + 1,
            name: t.name,
            can: t.can || undefined,
          })),
          later_lessons: later.map((t) => t.name),
          known_gaps: known.map(({ idea, wrong, times }, i) => ({
            number: i + 1,
            idea,
            wrong,
            times,
          })),
        }),
        kind: "chat",
        title: "Reading your tries",
      },
      (v) => (Array.isArray(v?.gaps) ? [] : ['Return the list "gaps".']),
    );
    const found: string[] = [],
      now = Date.now();
    if (!Courses.get(course)) return found;
    Courses.update(course, (x) => {
      const gaps = { ...x.gaps };
      for (const row of reply.gaps.slice(0, 2)) {
        const idea = words(row?.idea, 80),
          wrong = words(row?.wrong, 200),
          right = String(row?.right || "")
            .trim()
            .slice(0, 500);
        if (!idea || !wrong || !right) continue;
        const old = known[row.known - 1],
          id = old && gaps[old.id] ? old.id : crypto.randomUUID(),
          taught = learned[row.learned - 1]?.id,
          name = words(row.lesson?.name, 90),
          can = words(row.lesson?.can, 240);
        gaps[id] = {
          time: now,
          seen: now,
          times: (gaps[id]?.times || 0) + 1,
          lesson,
          idea,
          wrong,
          right,
          ...(taught ? { taught } : {}),
          // One that is planned already does not need a second lesson.
          ...(gaps[id]?.made && !Courses.done(x, gaps[id].made)
            ? { offer: gaps[id].offer, made: gaps[id].made }
            : name && can && !taught
              ? {
                  offer: {
                    name,
                    can,
                    why: words(row.lesson.why, 240) || wrong,
                  },
                }
              : {}),
        };
        found.push(id);
      }
      if (!found.length) return x;
      return {
        ...x,
        gaps: Object.fromEntries(
          Object.entries(gaps)
            .sort(([, a], [, b]) => b.time - a.time)
            .slice(0, KEPT),
        ),
      };
    });
    return found;
  } finally {
    looking.set(course, looking.get(course)! - 1);
    tell();
  }
}

// --- the words for it -------------------------------------------------------------------------
// What to do about one gap. "done" is told which lesson was added, if one was.
function actions(
  c: Course,
  g: OpenGap,
  read: (lesson: string) => void,
  done: (lesson?: string) => void,
) {
  const taught = g.taught && Courses.find(c, g.taught)?.lesson;
  return [
    !!taught &&
      h(
        "button.link",
        { onclick: () => read(taught.id) },
        "Look at “",
        math("span", taught.name),
        "” again",
      ),
    !!g.offer &&
      !g.made &&
      grows(c) &&
      h(
        "button.link",
        { onclick: () => done(add(c.id, g.id)) },
        "Add a lesson about it",
      ),
    h(
      "button.link",
      {
        onclick() {
          clear(c.id, g.id);
          done();
        },
      },
      "This is clear now",
    ),
  ];
}
interface After {
  course: string;
  // When the lesson began, and what was explained during it already.
  since: number;
  shown: Set<string>;
  read: (lesson: string) => void;
  // The lesson that comes next now, or nothing when it was taken back.
  next: (lesson?: { id: string; name: string }) => void;
}
// At the end of a lesson: what the tries in it showed, and the lesson that would
// help. Pip may still be reading, so it fills itself.
function card({ course, since, shown, read, next }: After) {
  const box = h("section.replan", { "aria-live": "polite", hidden: true }),
    no = new Set<string>();
  let last = "",
    there = false;
  function draw() {
    const c = Courses.get(course);
    if (!c || (there && !box.isConnected))
      return window.removeEventListener("gaps", draw);
    there ||= box.isConnected;
    const rows = Object.entries(c.gaps || {})
      .map(([id, g]) => ({ id, ...g }))
      .filter(
        (g) =>
          g.seen >= since &&
          !g.clear &&
          !no.has(g.id) &&
          // What was explained at the task and needs no decision is done.
          (g.made || (g.offer && grows(c)) || !shown.has(g.id)),
      );
    const now = JSON.stringify(rows);
    if (now === last) return;
    last = now;
    box.hidden = !rows.length;
    box.replaceChildren(
      ...rows.map((g) =>
        g.made ? made(g) : g.offer && grows(c) ? ask(g) : say(c, g),
      ),
    );
  }
  const ask = (g: OpenGap) =>
    h(
      "div",
      h("h3", "A lesson just for this?"),
      math("p", g.offer!.why),
      h(
        "p",
        "New: ",
        math("strong", g.offer!.name),
        math("small", g.offer!.can),
      ),
      h(
        "div.actions",
        h(
          "button",
          {
            onclick() {
              const id = add(course, g.id);
              if (id) next({ id, name: g.offer!.name });
            },
          },
          "Make it the next lesson",
        ),
        h(
          "button.quiet",
          {
            onclick() {
              no.add(g.id);
              change(course, g.id, { offer: undefined });
            },
          },
          "No, thanks",
        ),
      ),
    );
  const say = (c: Course, g: OpenGap) =>
    h(
      "div",
      h("h3", "What your tries showed"),
      Blocks.prose(g.right),
      h(
        "div.actions",
        actions(c, g, read, () => {}),
      ),
    );
  const made = (g: OpenGap) =>
    h(
      "div",
      h("p", math("strong", g.offer!.name), " comes next."),
      h(
        "button.link",
        {
          onclick() {
            undo(course, g.id);
            next();
          },
        },
        "Undo",
      ),
    );
  window.addEventListener("gaps", draw);
  draw();
  return box;
}
export const Gaps = {
  note,
  open,
  fresh,
  look,
  add,
  undo,
  clear,
  actions,
  card,
  busy: (course: string) => !!looking.get(course),
};
