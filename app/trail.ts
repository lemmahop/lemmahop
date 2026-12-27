// Where somebody is in a lesson, worked out from small records. Every device writes its
// own, and all of them come to the same result from the same records. So nothing has to
// decide which device is right.
import type { Answer } from "./records.ts";
import type { Grade } from "./types.ts";

// A question of a lesson: which step it is, and how often it has come back.
export type Mark = [step: number, again: number];
export interface Miss {
  prompt: string;
  thought?: string;
  why?: string;
}
// One question that was answered. The number says in which order.
export interface Went {
  n: number;
  kind: string;
  result: "right" | "fixed" | "wrong" | "unsure" | "guess" | "seen" | "said";
  // What it means for the lesson. Only "missed" comes again.
  mark: "right" | "missed" | null;
  // Whether it counts for the grade, and whether it was the first try.
  counts?: boolean;
  first?: boolean;
  test?: boolean;
  answer?: Answer;
  tries?: number;
  hinted?: boolean;
  grade?: Grade;
  // The drafts of other devices that went into it.
  saw?: Record<string, number>;
  wrong?: Miss[];
}
export interface Place {
  // Every time through the lesson has its own number, so old answers never come back.
  round: number;
  at: Mark;
  slow?: number;
  fast?: boolean;
  peeked?: boolean;
}
// What somebody has typed or built and not handed in yet.
export interface Draft {
  n: number;
  text: string;
  // The drafts of other devices that this one has seen.
  saw?: Record<string, number>;
  // For a coding task, the tries that failed.
  trail?: unknown[];
}
export interface Row {
  id: string;
  data: string;
}
export const id = {
  place: (device: string) => `p.${device}`,
  answer: (round: number, [step, again]: Mark) => `${round}.a${step}.${again}`,
  draft: (round: number, [step, again]: Mark, device: string) =>
    `${round}.d${step}.${again}.${device}`,
};
function read<T>(row: Row): T | null {
  try {
    const value = JSON.parse(row.data);
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}
const isMark = (m: unknown): m is Mark =>
  Array.isArray(m) && m.length === 2 && m.every((n) => Number.isInteger(n));

export interface Trail {
  round: number;
  // Nothing is written for a lesson that nobody has begun.
  begun: boolean;
  answers: Map<string, Went>;
  // In the order of the lesson: every beat with its mark.
  line: Mark[];
  // Where the device is that has come furthest.
  at: number;
  slow: number;
  fast: boolean;
  peeked: boolean;
}
const same = (a: Mark, b: Mark) => a[0] === b[0] && a[1] === b[1];
export const find = (line: Mark[], mark: Mark) =>
  line.findIndex((m) => same(m, mark));

// The beats are given by the first step of each one. Their kinds tell whether an answer
// still belongs to its question, after a lesson was written again.
export function walk(
  rows: Row[],
  beats: number[],
  kinds: (string | undefined)[],
  closed: boolean,
): Trail {
  const places = rows
      .filter((r) => r.id.startsWith("p."))
      .map((r) => read<Place>(r))
      .filter((p): p is Place => !!p && isMark(p.at) && p.round >= 0),
    round = Math.max(0, ...places.map((p) => p.round)),
    now = places.filter((p) => p.round === round),
    answers = new Map<string, Went>();
  const log: [Mark, Went][] = [];
  for (const row of rows) {
    const m = /^(\d+)\.a(\d+)\.(\d+)$/.exec(row.id);
    if (!m || Number(m[1]) !== round) continue;
    const mark: Mark = [Number(m[2]), Number(m[3])],
      went = read<Went>(row);
    if (went && kinds[mark[0]] === went.kind) log.push([mark, went]);
  }
  log.sort(([a, x], [b, y]) => x.n - y.n || a[0] - b[0] || a[1] - b[1]);
  const line: Mark[] = beats.map((step) => [step, 0]);
  for (const [mark, went] of log) {
    answers.set(String(mark), went);
    // What was missed comes once more, before the question from memory. An explanation that
    // somebody rated themselves comes back on another day.
    if (went.mark !== "missed" || went.test || went.grade || mark[1] >= 2)
      continue;
    const next: Mark = [mark[0], mark[1] + 1];
    if (find(line, next) < 0)
      line.splice(closed ? line.length - 1 : line.length, 0, next);
  }
  // A question that no longer comes again, because the answer was right after all.
  const where = (mark: Mark) => {
    const i = find(line, mark);
    if (i >= 0) return i;
    const last = line.findLastIndex((m) => answers.has(String(m)));
    return Math.min(last + 1, line.length - 1);
  };
  return {
    round,
    begun: now.length > 0,
    answers,
    line,
    at: Math.max(0, ...now.map((p) => where(p.at))),
    slow: Math.max(0, ...now.map((p) => p.slow || 0)),
    fast: now.some((p) => p.fast),
    peeked: now.some((p) => p.peeked),
  };
}

// The draft that counts, and another one that was written without knowing of it.
export function drafts(rows: Row[], round: number, mark: Mark, device: string) {
  const start = `${round}.d${mark[0]}.${mark[1]}.`,
    all = rows
      .filter((r) => r.id.startsWith(start))
      .map((r) => ({ by: r.id.slice(start.length), ...read<Draft>(r)! }))
      .filter((d) => Number.isInteger(d.n) && typeof d.text === "string")
      .sort((a, b) => b.n - a.n || (a.by < b.by ? -1 : 1)),
    own = all.find((d) => d.by === device),
    // Whoever has written something here goes on with that. The rest is an offer.
    apart = (d: (typeof all)[number]) =>
      !!own &&
      own.text !== "" &&
      d !== own &&
      d.text !== own.text &&
      d.text !== "" &&
      !((own.saw?.[d.by] || 0) >= d.n) &&
      !((d.saw?.[device] || 0) >= own.n),
    other = all.find(apart),
    now = other ? own! : all[0];
  return {
    now: now?.text ? now : null,
    other: other || null,
    // The number of the next draft, and what it has seen.
    next: (all[0]?.n || 0) + 1,
    saw: Object.fromEntries(
      all.filter((d) => d.by !== device && d !== other).map((d) => [d.by, d.n]),
    ),
  };
}
