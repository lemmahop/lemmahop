// One memory model for every idea in every course: FSRS-6 with its published
// default weights. `s` is stability, the days until recall drops to 90 %.
// `d` is difficulty from 1 to 10. Records live in the course that taught the
// idea (`course.memory[lessonId]`), so they sync, merge and delete with it.
import { tr } from "./words.ts";
import type { Course, Grade, LessonData, MemoryRecord } from "./types.ts";

const DAY = 86400000,
  AGAIN = 1 as const,
  HARD = 2 as const,
  GOOD = 3 as const,
  EASY = 4 as const;
const w = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666,
  0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658,
  0.1542,
];
const DECAY = -w[20],
  FACTOR = Math.pow(0.9, 1 / DECAY) - 1,
  TARGET = 0.9,
  TARGETS = [0.85, 0.9, 0.95];
// How likely recalls in this course should succeed. Lower means fewer of them.
const target = (c: Course | null | undefined) =>
  TARGETS.find((x) => x === c?.retention) ?? TARGET;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
// Only a first rating is clamped. The pull towards "easy" uses the raw value.
const firstDifficulty = (g: number) => w[4] - Math.exp(w[5] * (g - 1)) + 1;
// Probability of recalling the idea `days` after the last review.
const curve = (days: number, s: number) =>
  Math.pow(1 + (FACTOR * Math.max(0, days)) / s, DECAY);
function next(m: MemoryRecord | null, g: Grade, days: number) {
  if (!m)
    return {
      s: Math.max(w[g - 1], 0.001),
      d: clamp(firstDifficulty(g), 1, 10),
    };
  const { s, d } = m,
    r = curve(days, s);
  let grown;
  if (days < 1) {
    // A second look on the same day helps far less than one after a night.
    const k = Math.pow(s, -w[19]) * Math.exp(w[17] * (g - 3 + w[18]));
    grown = s * (g >= HARD ? Math.max(k, 1) : k);
  } else if (g === AGAIN)
    grown = Math.min(
      w[11] *
        Math.pow(d, -w[12]) *
        (Math.pow(s + 1, w[13]) - 1) *
        Math.exp((1 - r) * w[14]),
      s / Math.exp(w[17] * w[18]),
    );
  else
    grown =
      s *
      (1 +
        Math.exp(w[8]) *
          (11 - d) *
          Math.pow(s, -w[9]) *
          (Math.exp((1 - r) * w[10]) - 1) *
          (g === HARD ? w[15] : 1) *
          (g === EASY ? w[16] : 1));
  const moved = d + (-w[6] * (g - 3) * (10 - d)) / 9;
  return {
    s: clamp(grown, 0.001, 36500),
    d: clamp(w[7] * firstDifficulty(EASY) + (1 - w[7]) * moved, 1, 10),
  };
}
const interval = (s: number, wanted = TARGET) =>
  clamp(Math.round((s / FACTOR) * (Math.pow(wanted, 1 / DECAY) - 1)), 1, 3650);
const stageOf = (s: number) =>
  s < 5 ? 1 : s < 15 ? 2 : s < 45 ? 3 : s < 120 ? 4 : 5;
// Reviews become due at the start of a day, so an evening session does not
// push tomorrow's recall into the night. A day starts at four: who learns after
// midnight still learns in the evening before.
function morning(time: number, days: number) {
  const date = new Date(time);
  date.setDate(date.getDate() + days - (date.getHours() < 4 ? 1 : 0));
  date.setHours(4, 0, 0, 0);
  return +date;
}
// The model counts nights, not hours. An idea learned in the evening and
// recalled at breakfast has been slept on, so that is one day.
function dayNumber(time: number) {
  const date = new Date(morning(time, 0));
  return Math.round(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY,
  );
}
function advance(
  m: MemoryRecord | null,
  g: Grade,
  time: number,
  wanted: number = TARGET,
): MemoryRecord {
  const days = m ? Math.max(0, dayNumber(time) - dayNumber(m.last)) : 0,
    { s, d } = next(m, g, days),
    gap = g === AGAIN ? 1 : interval(s, wanted);
  return {
    s: Number(s.toFixed(4)),
    d: Number(d.toFixed(4)),
    last: time,
    due: morning(time, gap),
    // The target behind this date, so another one can move it later.
    ...(wanted === TARGET ? {} : { target: wanted }),
    reps: (m?.reps || 0) + 1,
    lapses: (m?.lapses || 0) + (m && g === AGAIN ? 1 : 0),
    // A forgotten idea loses at most one stage on the map.
    top: Math.max(stageOf(s), (m?.top || 1) - (g === AGAIN ? 1 : 0)),
  };
}
// Earlier versions kept only an interval and a due date. The same fields are
// still written, so both versions can open the same course.
function legacy(c: Course, id: string): MemoryRecord | null {
  const card = c.owls?.cards?.[id],
    events = c.evidence?.[id] || [];
  if (!card && !c.done?.includes(id)) return null;
  const s = Math.max(1, card?.interval || 2),
    last = card ? card.due - s * DAY : events.at(-1)?.time || 0;
  return {
    s,
    d: clamp(5 + events.filter((e) => !e.result).length * 0.6, 1, 10),
    last,
    // Finished without a card: ask from the next morning on.
    due: card?.due || (last ? morning(last, 1) : 0),
    reps: Math.max(1, events.filter((e) => e.type === "recall").length),
    lapses: 0,
    top: stageOf(s),
  };
}
// A date follows the target of its course. A missed idea still comes back the
// next day, and a date that was not an interval of the model stays.
function follow(m: MemoryRecord, wanted: number): MemoryRecord {
  const was = m.target || TARGET,
    gap = m.last ? dayNumber(m.due) - dayNumber(m.last) : 0;
  if (was === wanted || gap !== interval(m.s, was) || (gap === 1 && m.lapses))
    return m;
  return {
    ...m,
    due: morning(m.last, interval(m.s, wanted)),
    target: wanted,
  };
}
function get(c: Course, id: string): MemoryRecord | null {
  let m = c.memory?.[id] || legacy(c, id);
  if (!m) return null;
  // Recalls recorded by an earlier version carry no grade.
  if (c.memory?.[id])
    for (const e of c.evidence?.[id] || [])
      if (e.type === "recall" && !e.g && e.time > m.last + 1000)
        m = advance(m, e.result ? GOOD : AGAIN, e.time, target(c));
  return follow(m, target(c));
}
function rate(
  c: Course,
  id: string,
  g: Grade,
  time: number = Date.now(),
): Course {
  // A lesson that was finished a moment ago has no memory yet. Only a card or
  // an older answer means that this idea has been recalled before.
  const known =
    c.memory?.[id] ||
    c.owls?.cards?.[id] ||
    (c.evidence?.[id] || []).some((e) => e.time < time - 60000);
  const m = advance(known ? get(c, id) : null, g, time, target(c));
  return {
    ...c,
    memory: { ...c.memory, [id]: m },
    owls: {
      ...c.owls,
      cards: {
        ...c.owls?.cards,
        [id]: {
          interval: Math.max(1, Math.round((m.due - time) / DAY)),
          due: m.due,
        },
      },
    },
  };
}
// Was it asked today already?
function today(c: Course, id: string, now = Date.now()) {
  const m = get(c, id);
  return !!m && dayNumber(m.last) === dayNumber(now);
}
const recall = (m: MemoryRecord | null | undefined, at = Date.now()) =>
  m && m.last ? curve((at - m.last) / DAY, m.s) : m ? 0.5 : 0;
const due = (m: MemoryRecord | null | undefined, now = Date.now()) =>
  !!m && m.due <= now;
const stage = (m: MemoryRecord | null | undefined) =>
  m
    ? clamp(Math.max(stageOf(m.s), (m.top || 1) - (m.lapses ? 1 : 0)), 1, 5)
    : 0;
// When each grade would bring the idea back, for the buttons in a review.
function preview(c: Course, id: string, now = Date.now()) {
  const m = get(c, id);
  return [AGAIN, HARD, GOOD, EASY].map((g) =>
    Math.round((advance(m, g, now, target(c)).due - morning(now, 0)) / DAY),
  );
}
// How often an idea comes back in its first year if it is never forgotten.
function firstYear(wanted: number, now = Date.now()) {
  let m = advance(null, GOOD, now, wanted),
    n = 0;
  for (; m.due < now + 365 * DAY; n++)
    m = advance(m, GOOD, m.due + 3600000, wanted);
  return n;
}
// Expected share of a course that would be recalled at a point in time.
// Ideas that were never learned count as zero.
function forecast(c: Course, lessons: LessonData[], at = Date.now()) {
  if (!lessons.length) return { share: 0, ideas: 0, learned: 0 };
  let sum = 0,
    learned = 0;
  for (const t of lessons) {
    const m = get(c, t.id);
    if (!m) continue;
    learned++;
    sum += recall(m, at);
  }
  return { share: sum / lessons.length, ideas: sum, learned };
}
const distance = (days: number) =>
  days <= 0
    ? "today"
    : days === 1
      ? "tomorrow"
      : days < 14
        ? tr`in ${days} days`
        : days < 60
          ? tr`in ${Math.round(days / 7)} weeks`
          : days < 700
            ? tr`in ${Math.round(days / 30.4)} months`
            : tr`in ${Math.round(days / 365)} years`;
export const Memory = {
  AGAIN,
  HARD,
  GOOD,
  EASY,
  DAY,
  next,
  interval,
  curve,
  advance,
  get,
  rate,
  recall,
  due,
  stage,
  preview,
  target,
  firstYear,
  forecast,
  today,
  distance,
  morning,
};
