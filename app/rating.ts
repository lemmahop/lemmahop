// The learner says how easily something came to mind, and may think better of it a moment
// later. What followed from the first rating is taken back then.
import { Courses } from "./courses.ts";
import type { Course } from "./types.ts";

const put = <T>(map: Record<string, T> | undefined, id: string, value?: T) => {
  const { [id]: _, ...rest } = map || {};
  return value === undefined ? rest : { ...rest, [id]: value };
};
// Only the memory of this idea, as it was in `before`. Everything else stays.
const memory = (c: Course, before: Course, id: string): Course => ({
  ...c,
  memory: put(c.memory, id, before.memory?.[id]),
  owls: { ...c.owls, cards: put(c.owls?.cards, id, before.owls?.cards?.[id]) },
});
// As if the recall at `time` had not been answered yet. A lesson that came back because
// of it is skipped again.
function undo(c: Course, before: Course, id: string, time: number): Course {
  c = memory(c, before, id);
  const event = c.evidence?.[id]?.find(
    (e) => e.type === "recall" && e.time === time,
  );
  if (event)
    c = {
      ...c,
      evidence: {
        ...c.evidence,
        [id]: c.evidence![id].filter((e) => e !== event),
      },
    };
  const skipped = before.skipped?.[id];
  if (skipped === undefined) return c;
  const area = before.areas?.find((a) => a.lessons.some((t) => t.id === id));
  // Its short entry had made room for the real lesson.
  if (area && !Courses.find(c, id)) {
    const at = area.lessons.findIndex((t) => t.id === id),
      lesson = area.lessons[at],
      here = c.areas?.some((a) => a.source === area.source);
    c = {
      ...c,
      areas: here
        ? c.areas!.map((a) =>
            a.source === area.source
              ? { ...a, lessons: a.lessons.toSpliced(at, 0, lesson) }
              : a,
          )
        : (c.areas || []).toSpliced(before.areas!.indexOf(area), 0, {
            ...area,
            lessons: [lesson],
          }),
    };
  }
  return {
    ...c,
    done: c.done.includes(id) ? c.done : [...c.done, id],
    skipped: put(c.skipped, id, skipped),
  };
}
export const Rating = { memory, undo };
