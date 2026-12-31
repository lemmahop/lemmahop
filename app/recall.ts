// Which question brings an idea back. The same one again only shows whether somebody
// remembers its answer, so a recall asks something new as long as there is something.
// Pip writes more before a lesson runs out of questions. Pure functions of the courses.
import { Courses } from "./courses.ts";
import { Lesson } from "./lesson.ts";
import { Memory } from "./memory.ts";
import { CodeTask } from "./task.ts";
import { Ways } from "./ways.ts";
import type { Check, Course, LessonData } from "./types.ts";

// How the answer says that it belongs to a question written later.
const NEW = "new",
  // More than a day needs, so that a break does not order a hundred questions.
  AHEAD = 12;
interface Pick {
  step: Check;
  card: number | typeof NEW;
  // Nobody has seen it yet.
  unseen: boolean;
}
const events = (c: Course, id: string) => c.evidence?.[id] || [];
// The one that Pip wrote for the next recall, until it was asked.
function waiting(c: Course, id: string): Check | null {
  const own = c.fresh?.[id];
  return own &&
    !Lesson.problem(own.check) &&
    CodeTask.possible(own.check) &&
    !events(c, id).some((e) => e.q === NEW && e.time > own.time)
    ? own.check
    : null;
}
function rows(c: Course, t: LessonData) {
  const asked = events(c, t.id)
      .map((e) => e.q)
      .filter((q) => q !== undefined),
    taught = new Set(
      Lesson.steps(t).flatMap((s) => (s.type === "check" ? [s.prompt] : [])),
    );
  return Lesson.cards(t).map((step, card) => ({
    step,
    card,
    can: CodeTask.possible(step),
    // The lesson itself asks this one.
    known: taught.has(step.prompt),
    at: asked.lastIndexOf(card),
  }));
}
// What the idea was asked with the last time. A lesson ends with an explanation.
function lastKind(c: Course, t: LessonData) {
  const q = events(c, t.id).findLast(
    (e) => e.type === "recall" && e.q !== undefined && e.q !== "taught",
  )?.q;
  return q === NEW
    ? c.fresh?.[t.id]?.check.kind
    : typeof q === "number"
      ? Lesson.cards(t)[q]?.kind
      : "explain";
}
const hushed = (s: Check) =>
  s.kind === "explain" && Ways.finger() && Ways.quiet() && !Lesson.judged(s);
// The first difference decides.
const compare = (a: number[], b: number[]) =>
  a.map((x, i) => x - b[i]).find((x) => x) || 0;
// `before` is the question that comes right before this one.
function next(c: Course, t: LessonData, before?: Check): Pick | null {
  const own = waiting(c, t.id);
  if (own) return { step: own, card: NEW, unseen: true };
  const all = rows(c, t),
    first = all.every((x) => x.at < 0),
    last = lastKind(c, t);
  const rank = (x: (typeof all)[number]) => [
    +!x.can,
    // A skipped idea is first asked with a question that has a clear answer.
    +(!!t.brief && first && x.step.kind === "explain"),
    // New ones, then those from the lesson, then the one asked longest ago.
    // On a train a free answer waits, unless it can be given by tapping.
    x.at >= 0 ? 2 + x.at : +x.known + (hushed(x.step) ? 1.5 : 0),
    // Another kind than the last time, and than a moment ago.
    2 * +(x.step.kind === last) + +(x.step.kind === before?.kind),
    x.card,
  ];
  const best = all.sort((a, b) => compare(rank(a), rank(b)))[0];
  return (
    best && {
      step: best.step,
      card: best.card,
      unseen: best.at < 0 && !best.known,
    }
  );
}
// A missed idea comes again at the end. Whoever has just read the answer could repeat
// it word for word, so a short question of the lesson asks for it from another side.
function again(c: Course, t: LessonData, missed: Check): Check {
  const other = rows(c, t)
    .filter(
      (x) =>
        x.known &&
        x.can &&
        x.step.prompt !== missed.prompt &&
        !["explain", "code", "tool"].includes(x.step.kind),
    )
    .sort((a, b) =>
      compare(
        [+(a.step.kind === missed.kind), a.at, -a.card],
        [+(b.step.kind === missed.kind), b.at, -b.card],
      ),
    )[0];
  return other?.step || missed;
}
// Ideas that come back until tomorrow and have no new question left, or were missed the
// last time. Then the new question can go for the mistake.
function wanted(c: Course, now = Date.now()) {
  const tomorrow = Memory.morning(now, 1);
  return Courses.lessons(c)
    .filter((t) => Courses.done(c, t.id) && !c.skipped?.[t.id])
    .map((lesson) => ({ lesson, m: Memory.get(c, lesson.id) }))
    .filter(({ m }) => m && m.due <= tomorrow)
    .sort((a, b) => Memory.recall(b.m, now) - Memory.recall(a.m, now))
    .slice(0, AHEAD)
    .map(({ lesson }) => lesson)
    .filter((t) => {
      if (waiting(c, t.id)) return false;
      const last = events(c, t.id).findLast((e) => e.type === "recall");
      return (
        last?.result === false ||
        !rows(c, t).some((x) => x.at < 0 && !x.known && x.can)
      );
    });
}
// What has been asked about an idea so far, so that nothing comes twice.
const asked = (c: Course, t: LessonData) => {
  const own = c.fresh?.[t.id];
  return [
    ...Lesson.cards(t).map((s) => s.prompt),
    ...(own ? [...(own.old || []), own.check.prompt] : []),
  ];
};
// The question takes the place of the last one, whose text is kept.
const keep = (c: Course, id: string, check: Check, time = Date.now()) => {
  const own = c.fresh?.[id];
  return {
    ...c,
    fresh: {
      ...c.fresh,
      [id]: {
        time,
        check,
        ...(own
          ? { old: [...(own.old || []), own.check.prompt].slice(-5) }
          : {}),
      },
    },
  };
};
export const Recall = { next, again, wanted, asked, keep, lastKind };
