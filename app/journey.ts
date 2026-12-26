// Evidence stays in the course that produced it. Build a workspace concept index
// from those records so deleting a course also removes its contribution.
import { Memory } from "./memory.ts";
import { tr } from "./words.ts";
import type { Course, Evidence, EvidenceType, LessonData } from "./types.ts";

const day = (date = new Date()) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
// Whoever learns after midnight still learns in the evening before.
const learningDay = (time: number) => day(new Date(Memory.morning(time, 0)));
const key = (name: string) =>
  "topic:" + name.normalize("NFKC").trim().toLowerCase().replace(/\s+/gu, " ");
// One idea in every course that has it, with all answers to it.
export interface Idea {
  id: string;
  name: string;
  links: { course: string; lesson: string }[];
  needs: Set<string>;
  events: (Evidence & { source?: string })[];
  preference?: { style?: string; time: number };
  style?: string;
  level?: "new" | "review" | "confident" | "practiced";
  confusion?: string;
}
export type Graph = Map<string, Idea>;
const index = (
  courses: Course[],
  lessons: (c: Course) => LessonData[],
): Graph => {
  const topics: Graph = new Map();
  for (const course of courses)
    for (const t of lessons(course)) {
      const id = key(t.concept || t.name);
      const node: Idea = topics.get(id) || {
        id,
        name: t.name,
        links: [],
        needs: new Set(),
        events: [],
      };
      node.links.push({ course: course.id, lesson: t.id });
      for (const need of t.requires || [])
        if (key(need) !== id) node.needs.add(key(need));
      const events = course.evidence?.[t.id] || [];
      node.events.push(
        ...events.map((e) => ({
          ...e,
          source: course.id + "/" + t.id,
          confusion:
            e.confusion ||
            (!e.result && t.choices?.[e.choice ?? -1]
              ? tr`Check the reasoning behind “${t.choices[e.choice ?? -1].slice(0, 100)}”`
              : undefined),
        })),
      );
      const pref = course.preferences?.[t.id];
      if (pref && (!node.preference || pref.time >= node.preference.time))
        node.preference = pref;
      if (!events.length && course.done.includes(t.id))
        node.events.push({ time: 0, result: true, type: "legacy" });
      topics.set(id, node);
    }
  for (const t of topics.values()) {
    t.events.sort((a, b) => a.time - b.time);
    t.style = t.preference?.style;
    const miss = t.events.findLastIndex((e) => !e.result);
    const wins = t.events.slice(miss + 1);
    // A retry is useful practice. Require a second context or a later recall
    // before treating the first corrected answer as independent evidence.
    const independent = new Set(
      wins
        .filter((e) => e.type !== "retry")
        .map((e) => e.source + "|" + learningDay(e.time)),
    ).size;
    const repaired =
      independent >= 2 ||
      wins.some(
        (e) =>
          e.type === "recall" && e.time > (t.events[miss]?.time ?? 0) + 3600000,
      );
    t.level = !t.events.length
      ? "new"
      : miss >= 0 && !repaired
        ? "review"
        : independent >= 2
          ? "confident"
          : "practiced";
    if (t.level === "review") t.confusion = t.events[miss].confusion;
  }
  return topics;
};
function record(
  c: Course,
  id: string,
  result: boolean,
  type: EvidenceType,
  choice?: number,
  confusion?: string,
  extra?: Partial<Evidence>,
): Course {
  const time = Date.now(),
    evidence = c.evidence || {},
    history = evidence[id] || [];
  const event = {
    time,
    ...(!result && typeof confusion === "string" && confusion.trim()
      ? { confusion: confusion.trim().slice(0, 140) }
      : {}),
    result,
    type,
    ...(choice !== undefined ? { choice } : {}),
    ...extra,
  };
  const date = learningDay(time),
    activity = { ...c.activity },
    today = activity[date] || { xp: 0, items: [] };
  const item = (type === "recall" ? "review:" : "learn:") + id;
  if (result && !today.items.includes(item))
    activity[date] = {
      items: [...today.items, item],
      xp: today.xp + (type === "recall" ? 5 : 10),
    };
  return {
    ...c,
    activity,
    evidence: { ...evidence, [id]: [...history.slice(-19), event] },
  };
}
function context(c: Course, graph: Graph) {
  const learned: string[] = [],
    weak: string[] = [];
  const support: object[] = [];
  for (const t of [...graph.values()].sort(
    (a, b) => (a.events.at(-1)?.time || 0) - (b.events.at(-1)?.time || 0),
  )) {
    if (t.style || t.confusion)
      support.push({
        topic: t.name,
        style: t.style,
        possibleConfusion: t.confusion,
      });
    if (t.level === "review") weak.push(t.name);
    else if (t.level !== "new") learned.push(t.name);
  }
  return {
    course: c.name,
    ...c.target,
    support: support.slice(-8),
    practiced: learned.slice(-20),
    needsReview: weak.slice(-15),
  };
}
export const Journey = { day, key, index, record, context };
