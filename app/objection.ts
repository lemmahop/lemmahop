// "I think I was right": Pip solves the question once more, reads what the learner
// answered, and corrects the question or the result. Whoever is right gets it counted.
import { Courses } from "./courses.ts";
import { Languages } from "./languages.ts";
import { Lesson } from "./lesson.ts";
import { Memory } from "./memory.ts";
import { Prompts } from "./prompts.ts";
import { CodeTask } from "./task.ts";
import { Tutor } from "./tutor.ts";
import type { Check, Course, Evidence, LessonData, Step } from "./types.ts";

// An option, a number, words or code, or places in a list.
export type Answer = number | string | number[] | (number | null)[];
export interface Ruling {
  right: boolean;
  says: string;
  // The question as it should be, if something was wrong with it.
  step?: Check;
}
const KINDS = ["choice", "number", "gap", "order", "sort", "code"];
const possible = (s: Check) =>
  KINDS.includes(s.kind) && !s.guess && !s.play && Tutor.ready();

// An answer in words, as the learner saw it.
function said(s: Check, answer: any): string {
  if (s.kind === "choice") return s.options[answer].text;
  if (s.kind === "order")
    return answer.map((n: number) => s.items[n]).join(" | ");
  if (s.kind === "sort")
    return s.items
      .map((x, i) => x.text + ": " + (s.bins[answer[i]] ?? "–"))
      .join(" | ");
  return [Lesson.said(s, answer)].flat().join(" | ");
}
// The same answer to the corrected question, whose options may stand elsewhere.
function moved(old: Check, next: Check, answer: any): Answer | null {
  if (old.kind === "choice" && next.kind === "choice") {
    const at = next.options.findIndex(
      (o) => Lesson.exact(o.text) === Lesson.exact(old.options[answer].text),
    );
    return at < 0 ? null : at;
  }
  if (old.kind === "order" && next.kind === "order") {
    const at = answer.map((n: number) => next.items.indexOf(old.items[n]));
    return at.length !== next.items.length || at.includes(-1) ? null : at;
  }
  if (old.kind === "sort" && next.kind === "sort") {
    const at = next.items.map((x) => {
      const i = old.items.findIndex((o) => o.text === x.text);
      return i < 0 ? -1 : next.bins.indexOf(old.bins[answer[i]]);
    });
    return at.includes(-1) ? null : at;
  }
  return answer;
}
// Only what a question consists of can change. Its figure and its place stay.
function corrected(s: Check, reply: any): Check | null {
  if (!reply || typeof reply !== "object") return null;
  const next: any = { ...s };
  for (const k of [
    "prompt",
    "options",
    "correct",
    "answer",
    "tolerance",
    "unit",
    "traps",
    "items",
    "bins",
    "accept",
    "code",
    "starter",
    "solution",
    "tests",
    "why",
    "hint",
  ])
    if (reply[k] !== undefined && reply[k] !== null && reply[k] !== "")
      next[k] = reply[k];
  // Traps of the old answer could now stand for the right one.
  if (s.kind === "number" && !reply.traps) delete next.traps;
  return next;
}
async function rule(
  {
    lesson,
    step: s,
    answer,
    reason,
    open,
    outcome,
  }: {
    lesson: LessonData;
    step: Check;
    answer: Answer;
    reason?: string;
    // They are still trying, so the solution stays a secret.
    open: boolean;
    // What happened when their code ran.
    outcome?: string;
  },
  signal?: AbortSignal,
): Promise<Ruling> {
  const steps = Lesson.steps(lesson),
    at = steps.findIndex((x) => x === s || (x as Check).prompt === s.prompt);
  let next: Check | null = null;
  const reply = await Tutor.json(
    {
      ...Prompts.object({
        lesson: {
          name: lesson.name,
          can: lesson.can,
          steps: at < 0 ? steps : steps.slice(0, at),
        },
        question: Prompts.blind([s])[0],
        key: s,
        they_answered: said(s, answer),
        they_say: reason || undefined,
        their_code_ran: outcome,
        still_trying: open || undefined,
        language: s.kind === "code" ? Languages.of(s)?.name : undefined,
      }),
      kind: "write",
      urgent: true,
      quiet: true,
      signal,
      title: "Checking an objection",
    },
    (v) => {
      next = null;
      if (typeof v?.right !== "boolean" || typeof v?.says !== "string")
        return ["Return solved, right, says and step."];
      if (!v.step) return [];
      next = corrected(s, v.step);
      const problem = Lesson.problem(next);
      if (problem) return ["The corrected question: " + problem];
      if (!v.right || s.kind === "code") return [];
      const same = moved(s, next!, answer);
      return same !== null && Lesson.grade(next!, same).right
        ? []
        : [
            "You said that they are right, but the corrected question does not accept their answer.",
          ];
    },
  );
  // Code is proved by running it.
  if (next && s.kind === "code") {
    const fair =
      !(await CodeTask.verify(next)).length &&
      (!reply.right || (await CodeTask.run(next, answer as string)).passed);
    if (!fair) next = null;
  }
  return {
    right: reply.right,
    says: reply.says.trim(),
    ...(next && JSON.stringify(next) !== JSON.stringify(s)
      ? { step: next }
      : {}),
  };
}

// --- in the course ----------------------------------------------------------------
// The corrected question takes the place of the old one, wherever it stands.
function correct(c: Course, id: string, old: Check, next: Check): Course {
  const is = (s: { kind?: string; prompt?: string }) =>
      s.kind === old.kind &&
      s.prompt === old.prompt &&
      JSON.stringify(s.kind === "choice" ? (s as any).options : 0) ===
        JSON.stringify(old.kind === "choice" ? old.options : 0),
    own = c.fresh?.[id];
  if (own && is(own.check))
    c = { ...c, fresh: { ...c.fresh, [id]: { ...own, check: next } } };
  const lesson = Courses.find(c, id)?.lesson;
  if (!lesson) return c;
  const all = Lesson.steps(lesson),
    cards = (lesson.cards || []) as Check[];
  if (![...all, ...cards].some((s) => is(s as Check))) return c;
  const steps = all.map((s): Step => (is(s as Check) ? next : s));
  return Courses.replace(c, {
    ...lesson,
    ...Lesson.classic(steps),
    steps,
    cards: cards.map((s) => (is(s) ? next : s)),
  });
}
// A recall that was counted as missed becomes a right one. `before` is the course as it
// was then.
function acquit(
  c: Course,
  before: Course,
  id: string,
  card?: number | string,
): Course {
  const known = new Set((before.evidence?.[id] || []).map((e) => e.time)),
    event = c.evidence?.[id]?.findLast(
      (e) => e.type === "recall" && !e.result && !known.has(e.time),
    );
  // Skipped before, and its lesson is back. That one stays.
  if (!event || !c.memory?.[id]) return c;
  const put = <T>(map: Record<string, T> | undefined, value?: T) => {
    const { [id]: _, ...rest } = map || {};
    return value === undefined ? rest : { ...rest, [id]: value };
  };
  const past: Course = {
    ...c,
    memory: put(c.memory, before.memory?.[id]),
    owls: { ...c.owls, cards: put(c.owls?.cards, before.owls?.cards?.[id]) },
    evidence: put(c.evidence, before.evidence?.[id]),
  };
  const right: Evidence = {
    time: event.time,
    result: true,
    type: "recall",
    g: Memory.GOOD,
    ...(card !== undefined ? { q: card } : {}),
  };
  return {
    ...Memory.rate(past, id, Memory.GOOD, event.time),
    evidence: {
      ...c.evidence,
      [id]: c.evidence![id].map((e) => (e === event ? right : e)),
    },
  };
}
// The lesson is over already. What it noted about this question is no mistake.
const forget = (c: Course, id: string, notes: string[]): Course => ({
  ...c,
  evidence: {
    ...c.evidence,
    [id]: (c.evidence?.[id] || []).filter(
      (e) =>
        e.type !== "quiz" ||
        e.result ||
        !notes.some((x) => x.trim().slice(0, 140) === e.confusion),
    ),
  },
});
export const Objection = { possible, rule, correct, acquit, forget, said };
