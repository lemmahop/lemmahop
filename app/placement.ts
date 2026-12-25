// Finds out where a course should start. It asks a few hard questions first.
// Whoever solves one probably knows what it is built on, so one answer can
// decide about several lessons. After a miss the parts are asked one by one.
//
// One right answer proves little. A skipped idea is therefore not gone: it comes
// back as a recall after a few days, and if it is missed the lesson returns.
import { Courses } from "./courses.ts";
import { Journey } from "./journey.ts";
import { Memory } from "./memory.ts";
import { Tutor } from "./tutor.ts";
import { Writer } from "./writer.ts";
import type {
  Course,
  LessonData,
  PlacementQuestion,
  PlacementState,
  Row,
} from "./types.ts";

const MOST = 8,
  MISSES = 4,
  // Below this a course is started faster than it is tested.
  LEAST = 4,
  // Skipping a lesson saves minutes. Knowing that one is needed saves only a
  // question. Without this difference the test would begin with the basics.
  RULED_OUT = 0.25,
  CONFIRM = 3;

// --- what is known about whom. Pure functions, no page and no tutor -----------------
// Every lesson of the course in order, written or planned. Needs are positions.
function rows(c: Course): Row[] {
  const plan = c.plan?.paths || [],
    planned = new Set(plan.map((p) => p.id)),
    paths = [
      ...Courses.areas(c).filter((a) => !planned.has(a.source)),
      ...plan,
    ],
    known = new Map<string, number>(),
    out: Row[] = [];
  const written = new Map(Courses.lessons(c).map((t) => [t.id, t]));
  for (const p of paths)
    for (const row of p.lessons) {
      const t: Partial<LessonData> & { name: string; needs?: string[] } =
          written.get(row.id) || row,
        n: number = out.length + 1;
      out.push({
        n,
        id: row.id,
        name: t.name,
        can: t.can || "",
        path: p.name,
        done: Courses.done(c, row.id) || !!c.skipped?.[row.id],
        written: written.has(row.id),
        needs: (("needs" in row && row.needs) || t.requires || []).flatMap(
          (x) => known.get(Journey.key(x)) ?? [],
        ),
      });
      for (const name of [t.name, t.concept])
        if (name && !known.has(Journey.key(name)))
          known.set(Journey.key(name), n);
    }
  return out;
}
const available = (c: Course) => rows(c).filter((t) => !t.done).length >= LEAST;
// Everything a lesson builds on, directly or through others.
function below(list: Row[], n: number) {
  const out = new Set<number>(),
    todo = [n];
  while (todo.length)
    for (const need of list[todo.pop()! - 1]?.needs || [])
      if (!out.has(need)) {
        out.add(need);
        todo.push(need);
      }
  return out;
}
const above = (list: Row[], n: number) =>
  new Set(list.filter((t) => below(list, t.n).has(n)).map((t) => t.n));

const begin = (list: Row[], only?: string[]): PlacementState => ({
  list,
  asked: [],
  ...(only ? { only } : {}),
});
// What the answers so far say about each lesson:
//   shown    solved a question that needs it
//   likely   something was solved that builds on it
//   missing  missed, or builds on something that was missed
// Lessons nothing is known about are left out.
function covers(list: Row[], q: PlacementQuestion) {
  const out = new Set([q.lesson, ...q.uses]);
  for (const n of [...out]) for (const x of below(list, n)) out.add(x);
  return out;
}
// A solved question that needs something the learner has just missed was
// probably luck, unless a second solved question points the same way.
function lucky(
  list: Row[],
  asked: PlacementState["asked"],
  a: PlacementState["asked"][number],
) {
  const mine = covers(list, a.q);
  return (
    asked.some((b) => !b.right && mine.has(b.q.lesson)) &&
    !asked.some(
      (b) =>
        b !== a &&
        b.right &&
        (mine.has(b.q.lesson) || covers(list, b.q).has(a.q.lesson)),
    )
  );
}
function verdict({ list, asked }: PlacementState) {
  const out = new Map<number, "shown" | "likely" | "missing">(),
    solved = asked.filter((a) => a.right && !lucky(list, asked, a));
  for (const { q, right } of asked)
    if (!right) for (const n of above(list, q.lesson)) out.set(n, "missing");
  for (const { q } of solved)
    for (const n of covers(list, q)) out.set(n, "likely");
  for (const { q } of solved)
    for (const n of [q.lesson, ...q.uses]) out.set(n, "shown");
  // A direct miss counts more than any conclusion.
  for (const { q, right } of asked) if (!right) out.set(q.lesson, "missing");
  return out;
}
// The question that settles most, whichever way it goes. After a miss it gets
// clearly easier, so nobody meets three of the hardest in a row. Undefined when
// nothing fits. While more questions are on their way it is worth waiting for.
function pick(
  state: PlacementState,
  questions: PlacementQuestion[],
  more = false,
): PlacementQuestion | undefined {
  const { list, asked } = state,
    row = asked.length - 1 - asked.findLastIndex((a) => a.right);
  if (asked.length >= MOST) return;
  // Somebody said that they know these lessons. Then each one gets its question,
  // the hardest first, unless an earlier answer has settled it.
  if (state.only) {
    const now = verdict(state);
    return questions
      .filter(
        (q) =>
          state.only!.includes(list[q.lesson - 1].id) &&
          !now.has(q.lesson) &&
          !asked.some((a) => a.q.lesson === q.lesson),
      )
      .sort((a, b) => b.lesson - a.lesson)[0];
  }
  if (row >= MISSES) return;
  const right = asked.filter((a) => a.right).length,
    chance = (right + 1) / (asked.length + 2),
    now = verdict(state),
    open = (n: number) => !now.has(n) && !list[n - 1].done,
    lowest = Math.min(
      ...asked.filter((a) => !a.right).map((a) => a.q.lesson),
      Infinity,
    );
  function best(limit: number) {
    let found: PlacementQuestion | undefined,
      most = 0;
    for (const q of questions) {
      if (q.lesson > limit || q.lesson === lowest) continue;
      if (asked.some((a) => a.q === q) || !open(q.lesson)) continue;
      const wins = covers(list, q);
      const lost = new Set([q.lesson, ...above(list, q.lesson)]);
      const worth =
        chance * [...wins].filter(open).length +
        (1 - chance) * [...lost].filter(open).length * RULED_OUT;
      if (worth > most) [found, most] = [q, worth];
    }
    return found;
  }
  // One answer that would skip many lessons is confirmed by a second one, from
  // the middle of what it covers.
  const only = right === 1 && asked.find((a) => a.right);
  if (only && !row && !lucky(list, asked, only)) {
    const inside = [...covers(list, only.q)]
        .filter((n) => n !== only.q.lesson && !list[n - 1].done)
        .sort((a, b) => a - b),
      middle = inside[Math.floor(inside.length / 2)],
      found = questions
        .filter(
          (q) => inside.includes(q.lesson) && !asked.some((a) => a.q === q),
        )
        .sort(
          (a, b) => Math.abs(a.lesson - middle) - Math.abs(b.lesson - middle),
        )[0];
    if (inside.length >= CONFIRM && (found || more)) return found;
  }
  // The first one is hard. An easier one may arrive earlier and has to wait.
  if (!asked.length && more) {
    const late = (list.findLast((t) => !t.done)?.n ?? 0) * 0.6;
    if (!questions.some((q) => q.lesson >= late && open(q.lesson))) return;
  }
  return row
    ? best(Math.max(1, lowest * 0.6)) || (more ? undefined : best(lowest))
    : best(lowest);
}
// Which lessons to ask about: the last one, the middle, the quarters and so
// on. The first few already tell a beginner from somebody who knows most.
function targets(list: Row[]) {
  const open = list.filter((t) => !t.done).map((t) => t.n),
    most = Math.min(9, Math.max(4, Math.ceil(open.length * 0.6))),
    out = new Set([open.at(-1)!]);
  for (let parts = 2; out.size < most && parts <= 64; parts *= 2)
    for (let i = 1; i < parts && out.size < most; i += 2)
      out.add(open[Math.ceil((open.length * i) / parts) - 1]);
  return [...out];
}
const answer = (
  state: PlacementState,
  q: PlacementQuestion,
  right: boolean,
  more: { why?: string } = {},
): PlacementState => ({
  ...state,
  asked: [...state.asked, { q, right, ...more }],
});
const skippable = (state: PlacementState) => {
  const now = verdict(state);
  return state.list.filter(
    (t) =>
      !t.done &&
      // Nobody asked to leave out anything else.
      (!state.only || state.only.includes(t.id)) &&
      ["shown", "likely"].includes(now.get(t.n) ?? ""),
  );
};

// --- what it changes in a course -------------------------------------------------------
// A lesson counts as learned as soon as there is something to recall. The
// weaker the evidence, the sooner that happens.
function settle(c: Course, id: string): Course {
  const mark = c.skipped?.[id];
  if (!mark || Courses.done(c, id) || !Courses.find(c, id)) return c;
  return Memory.rate(
    { ...c, done: [...c.done, id] },
    id,
    mark.sure ? Memory.EASY : Memory.GOOD,
    mark.time,
  );
}
function apply(
  c: Course,
  state: PlacementState,
  ids: string[],
  time = Date.now(),
): Course {
  const now = verdict(state),
    skipped = { ...c.skipped };
  for (const t of state.list)
    if (ids.includes(t.id))
      skipped[t.id] = { time, sure: now.get(t.n) === "shown" };
  let next: Course = { ...c, skipped };
  for (const id of ids) next = settle(next, id);
  for (const { q, right, why } of state.asked) {
    const { id } = state.list[q.lesson - 1];
    // The writer and Pip see typical mistakes, so the lesson can address them.
    next = Journey.record(next, id, right, "placement", undefined, why);
  }
  return next;
}
// The lesson is back in the course as if it had never been skipped.
function restore(c: Course, id: string): Course {
  const without = <T>(map: Record<string, T> | undefined) => {
    if (!map || !(id in map)) return map;
    const { [id]: _, ...rest } = map;
    return rest;
  };
  return {
    ...c,
    done: c.done.filter((x) => x !== id),
    skipped: without(c.skipped),
    ...(c.memory ? { memory: without(c.memory) } : {}),
    ...(c.owls?.cards
      ? { owls: { ...c.owls, cards: without(c.owls.cards) } }
      : {}),
    // A short entry makes room for the real lesson. The plan still has it.
    ...(c.areas
      ? {
          areas: c.areas
            .map((a) =>
              a.lessons.some((t) => t.id === id && t.brief)
                ? { ...a, lessons: a.lessons.filter((t) => t.id !== id) }
                : a,
            )
            .filter((a) => a.lessons.length),
        }
      : {}),
  };
}
// The recall confirmed it. From now on it is an idea like any other.
function confirm(c: Course, id: string): Course {
  if (!c.skipped?.[id]) return c;
  const { [id]: _, ...skipped } = c.skipped;
  return { ...c, skipped };
}

// --- a running test ----------------------------------------------------------------------
// It survives leaving the page, but not closing the app. Nothing is saved
// before the learner has seen the result.
interface Run {
  course: string;
  state: PlacementState;
  questions: PlacementQuestion[];
  writing: boolean;
  error: string | null;
  onchange: (() => void) | null;
  control: AbortController | null;
}
const running = new Map<string, Run>(),
  same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function open(id: string, only?: string[]) {
  const old = running.get(id);
  // Without a choice of lessons it goes on where it was.
  if (old && (!only || same(old.state.only, only))) return old;
  old?.control?.abort();
  const list = rows(Courses.get(id)!),
    run: Run = {
      course: id,
      state: begin(list, only),
      questions: [],
      writing: false,
      error: null,
      onchange: null,
      control: null,
    };
  running.set(id, run);
  prepare(run);
  return run;
}
async function prepare(run: Run) {
  run.writing = true;
  run.error = null;
  run.control = new AbortController();
  try {
    await Writer.placement(Courses.get(run.course)!, run.state.list, {
      signal: run.control.signal,
      only: run.state.only,
      onQuestion(q: PlacementQuestion) {
        run.questions.push(q);
        run.onchange?.();
      },
    });
  } catch (e: any) {
    if (e.code !== "cancelled") run.error = Tutor.explainError(e);
  }
  run.writing = false;
  run.onchange?.();
}
// Leaving out a course that is being tested saves lessons that may be skipped.
function close(id: string) {
  const run = running.get(id);
  running.delete(id);
  run?.control?.abort();
  Writer.pump();
}
export const Placement = {
  rows,
  available,
  begin,
  verdict,
  pick,
  targets,
  answer,
  skippable,
  settle,
  apply,
  restore,
  confirm,
  open,
  prepare,
  close,
  running: (id: string) => running.has(id),
  MOST,
};
