// All courses and what the learner did with them. No drawing happens here.
// Courses are plain data inside `state.courses`. Every field an earlier version
// wrote is still read, and everything new is an addition it can ignore.
import { App } from "./app.ts";
import { bundledCourses } from "./bundled.ts";
import { Journey } from "./journey.ts";
import { Lesson } from "./lesson.ts";
import { Memory } from "./memory.ts";
import { Scenes } from "./scenes.ts";
import { persist, state } from "./state.ts";
import type { Area, BundledCourse, Course, LessonData } from "./types.ts";

// course.json of a course that comes with the app, and the files it names.
export interface Manifest {
  id: string;
  name: string;
  about: string;
  credit?: string;
  paths: { id: string; title: string; file: string }[];
}
type LessonFile = Partial<LessonData> & {
  name: string;
  intro?: string;
  explanation?: string;
  example?: string;
};
export interface CourseFile {
  name: string;
  intro?: string;
  biome?: string;
  buildsOn?: string;
  lessons: LessonFile[];
}
const bundled = new Map<string, BundledCourse>();
for (const { manifest, files, names = [] } of bundledCourses || [])
  bundled.set(manifest.id, {
    ...unpack(manifest, files),
    names,
  });
// Lesson ids come from the path and the position. They must never change,
// because progress is stored under them.
function unpack(
  manifest: Manifest,
  files: Record<string, CourseFile>,
): Omit<BundledCourse, "names"> {
  const seen = new Map<string, string>();
  const areas = manifest.paths.map((path) => {
    const file = files[path.file];
    const lessons = file.lessons.map((row, i): LessonData => ({
      ...(row.steps ? Lesson.classic(row.steps) : {}),
      ...row,
      id: row.id || path.id + "-" + (i + 1),
      ...(row.intro
        ? { body: [row.intro, row.explanation ?? "", row.example ?? ""] }
        : {}),
      scene: Scenes.valid(row.scene) ? row.scene : undefined,
    }));
    const parent = seen.get(file.buildsOn ?? "") || "";
    for (const t of lessons) seen.set(t.name, t.id);
    const { lessons: _, buildsOn, ...rest } = file;
    return { ...rest, lessons, source: path.id, credit: path.title, parent };
  });
  return {
    id: manifest.id,
    name: manifest.name,
    about: manifest.about,
    credit: manifest.credit,
    areas,
  };
}
const start = (id: string): Course => {
  return { id, name: bundled.get(id)!.name, pages: [], done: [] };
};
// New learners start with the course about the app. The others wait below it.
const fresh = () => ["lemmahop"].filter((id) => bundled.has(id)).map(start);
// A course that comes with the app has its name in the language of the app, also
// if it was started in another one. A name the learner gave stays.
const named = new WeakMap<Course, Course>();
function name(c: Course): Course {
  const b = bundled.get(c.id);
  if (!b || c.name === b.name || !b.names.includes(c.name)) return c;
  if (!named.has(c)) named.set(c, { ...c, name: b.name });
  return named.get(c)!;
}
const all = () => (state?.courses ?? fresh()).map(name);
const get = (id: string | null | undefined): Course | undefined =>
  all().find((c) => c.id === id);
// Bundled lessons stay as they are. A rewritten one is kept beside them.
const rewritten = (c: Course, list: Area[]): Area[] => {
  if (!c.rewrites) return list;
  return list.map((a) =>
    a.lessons.some((t) => c.rewrites![t.id])
      ? { ...a, lessons: a.lessons.map((t) => c.rewrites![t.id] || t) }
      : a,
  );
};
const areas = (c: Course): Area[] => {
  const b = bundled.get(c.id);
  if (!b) return c.areas || [];
  const own = new Set(b.areas.map((a) => a.source));
  return [
    ...rewritten(c, b.areas),
    ...(c.areas || []).filter((a) => !own.has(a.source)),
  ];
};
const lessons = (c: Course): LessonData[] => areas(c).flatMap((a) => a.lessons);
function find(c: Course, id: string) {
  for (const area of areas(c)) {
    const index = area.lessons.findIndex((t) => t.id === id);
    if (index >= 0) return { area, index, lesson: area.lessons[index] };
  }
  return null;
}
// Another version of a lesson. Those that come with the app are never read from the
// copy inside the course, so theirs is kept beside them.
function replace(c: Course, next: LessonData): Course {
  const is = (t: LessonData) => t.id === next.id,
    own = !bundled.get(c.id)?.areas.some((a) => a.lessons.some(is));
  return own && (c.areas || []).some((a) => a.lessons.some(is))
    ? {
        ...c,
        areas: c.areas!.map((a) => ({
          ...a,
          lessons: a.lessons.map((t) => (is(t) ? next : t)),
        })),
      }
    : { ...c, rewrites: { ...c.rewrites, [next.id]: next } };
}
const listeners = new Set<() => void>();
const LIMIT = 8000000,
  size = (list: Course[]) => new Blob([JSON.stringify(list)]).size;
// Is there space for another lesson?
const room = () => size(all()) < LIMIT - 60000;
function save(list: Course[], commit = true) {
  if (size(list) > LIMIT)
    throw Error("Your courses are full. Delete one you no longer need.");
  const previous = state.courses;
  state.courses = list;
  try {
    if (commit) persist();
  } catch (error) {
    state.courses = previous;
    throw error;
  }
  for (const fn of listeners) fn();
}
function update(id: string | undefined, fn: (c: Course) => Course) {
  const c = get(id);
  if (!c) throw Error("This course is no longer here.");
  const next = fn(c);
  if (next !== c) save(all().map((x) => (x.id === id ? next : x)));
  return next;
}
function add(course: Partial<Course> & { name: string }): Course {
  const c = { id: crypto.randomUUID(), pages: [], done: [], ...course };
  save([...all(), c]);
  return c;
}
const remove = (id: string) => save(all().filter((c) => c.id !== id));
const open = (id: string) => {
  if (!get(id)) save([...all(), start(id)]);
  return get(id);
};
// Examples that are not in the list, because it is an older profile or the
// learner deleted them.
const examples = () => [...bundled.values()].filter((b) => !get(b.id));

const done = (c: Course, id: string) => c.done.includes(id);
function status(
  c: Course,
  t: LessonData,
  now = Date.now(),
): "ahead" | "due" | "known" {
  if (!done(c, t.id)) return "ahead";
  return Memory.due(Memory.get(c, t.id), now) ? "due" : "known";
}
// The first open lesson whose prerequisites in this course are learned. Falls
// back to plain order, so an odd prerequisite can never lock a course.
function next(c: Course): LessonData | undefined {
  const open = lessons(c).filter((t) => !done(c, t.id));
  const names = new Map();
  for (const t of lessons(c))
    for (const name of [t.concept, t.name])
      if (name && !names.has(Journey.key(name)))
        names.set(Journey.key(name), t);
  return (
    open.find((t) =>
      (t.requires || []).every((need) => {
        const before = names.get(Journey.key(need));
        return !before || before.id === t.id || done(c, before.id);
      }),
    ) || open[0]
  );
}
function due(c: Course, now = Date.now()): LessonData[] {
  return lessons(c).filter(
    (t) => done(c, t.id) && Memory.due(Memory.get(c, t.id), now),
  );
}
const graph = () => Journey.index(all(), lessons);
let selected: string | null = null;
const current = () => get(selected);
const select = (id: string | null) => (selected = id);
// A source, whichever course it belongs to.
const page = (id: string) =>
  all()
    .flatMap((c) => c.pages)
    .find((p) => p.id === id);
export const Courses = {
  all,
  get,
  page,
  areas,
  lessons,
  find,
  replace,
  save,
  update,
  add,
  remove,
  open,
  examples,
  done,
  status,
  next,
  due,
  graph,
  current,
  select,
  onChange: (fn: () => void) => listeners.add(fn),
  room,
  bundled: (id: string) => bundled.get(id),
};
