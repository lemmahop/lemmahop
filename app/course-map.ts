// The notebook, the whiteboard, the assignments and the question about a
// passage were written against this interface.
import { App } from "./app.ts";
import { linkConcepts } from "./concepts.ts";
import { Courses } from "./courses.ts";
import { Journey } from "./journey.ts";
import type { Course, LessonData, Page } from "./types.ts";

export const courseMap = {
  current: () => Courses.current(),
  hasCourse: (id: string) => !!Courses.get(id),
  refresh: () => App.redraw(),
  patch: (fn: (c: Course) => Course) =>
    Courses.update(Courses.current()?.id, fn),
  returnToCourse: (id: string) => Courses.get(id) && App.go("course", { id }),
  outline: () => {
    const c = Courses.current();
    return c ? Courses.lessons(c) : [];
  },
  knowledge: () => Courses.graph(),
  profile: () => {
    const c = Courses.current();
    return c ? Journey.context(c, Courses.graph()) : {};
  },
  assigned: (id: string) =>
    Courses.all().some((c) => c.pages.some((p) => p.id === id)),
  add: (page: Page) =>
    Courses.update(Courses.current()?.id, (c) => ({
      ...c,
      pages: [...c.pages, page],
    })),
  linkConcepts(root: HTMLElement, topic: LessonData) {
    const c = Courses.current();
    if (!c) return;
    linkConcepts(root, topic, [
      { name: c.name, local: true, lessons: Courses.lessons(c) },
      ...Courses.all()
        .filter((other) => other.id !== c.id)
        .map((other) => ({
          name: other.name,
          lessons: Courses.lessons(other),
        })),
    ]);
  },
};
