// “I’m sure”: a bet in a recall. There are no points in it, only one's own time. Right
// means that the idea rests longer. Wrong costs one more recall, because mistakes that
// felt right are the ones that come back.
import { Courses } from "./courses.ts";
import { Memory } from "./memory.ts";
import type { Course, Evidence, Grade } from "./types.ts";

const DAY = Memory.DAY,
  lastRecall = (c: Course, id: string) =>
    c.evidence?.[id]?.findLast((e) => e.type === "recall");
// The last time somebody was sure and wrong, so knowing it once is not enough yet.
const owes = (c: Course, id: string) => {
  const e = lastRecall(c, id);
  return !!e?.u && !e.result;
};
// The grade of a right answer that came without help.
const grade = (c: Course, id: string, sure: boolean): Grade =>
  owes(c, id) ? Memory.HARD : sure ? Memory.EASY : Memory.GOOD;
// What is at stake, in days. Null if a bet would change nothing.
function stake(c: Course, id: string, now = Date.now()) {
  if (owes(c, id) || Memory.today(c, id, now)) return null;
  const [, , good, easy] = Memory.preview(c, id, now);
  return easy > good ? { good, easy } : null;
}
const won = (e: Evidence) => e.result && (e.g || 0) >= Memory.GOOD;
// How often somebody was sure in the last months, and how often they were right.
function record(courses: Course[], now = Date.now()) {
  const bets = courses.flatMap((c) =>
    Object.values(c.evidence || {})
      .flat()
      .filter((e) => e.u && e.time > now - 90 * DAY),
  );
  return { n: bets.length, right: bets.filter(won).length };
}

// --- what lasted ---------------------------------------------------------------------------
// The longest time after which an idea was still there, before this moment.
function longest(courses: Course[], before: number) {
  let most = 0;
  for (const c of courses)
    for (const list of Object.values(c.evidence || {}))
      list.forEach((e, i) => {
        if (i && e.type === "recall" && won(e) && e.time < before)
          most = Math.max(most, e.time - list[i - 1].time);
      });
  return Math.floor(most / DAY);
}
// The idea of this round that lasted longer than any before.
function best<T extends { course: string; lesson: { id: string } }>(
  results: T[],
  since: number,
) {
  const old = Math.max(13, longest(Courses.all(), since));
  let top: { row: T; days: number } | null = null;
  for (const row of results) {
    const list = Courses.get(row.course)?.evidence?.[row.lesson.id] || [],
      at = list.findIndex(
        (e) => e.time >= since && e.type === "recall" && won(e),
      );
    if (at < 1) continue;
    const days = Math.floor((list[at].time - list[at - 1].time) / DAY);
    if (days > (top?.days ?? old)) top = { row, days };
  }
  return top;
}
export const Sure = { owes, grade, stake, record, longest, best };
