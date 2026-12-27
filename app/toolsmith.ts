// Has practice tools built. A tutor writes the code, the app tests it, a second look
// checks what a program cannot, and what they find goes back until nothing is left. Only
// then a lesson may use the tool. Afterwards it belongs to the course: every lesson can
// set tasks in it, and it can be changed without breaking the tasks there are.
import { Courses } from "./courses.ts";
import { Lesson } from "./lesson.ts";
import { Library } from "./library.ts";
import { Prompts } from "./prompts.ts";
import type { ToolOrder } from "./prompts.ts";
import { Tools } from "./tools.ts";
import type { Sample } from "./tools.ts";
import { Tutor } from "./tutor.ts";
import { tr } from "./words.ts";
import type {
  Check,
  Course,
  CoursePicture,
  CourseTool,
  LessonData,
  Step,
  ToolCheck,
  Work,
} from "./types.ts";

export interface Draft {
  code: string;
  guide: string;
  samples: Sample[];
  // Only if the order came from the learner, who gave it no name.
  name?: string;
  about?: string;
}
// More would only be a sign that every lesson gets its own.
const MOST = 12,
  ROUNDS = 5;

// --- reading a reply -------------------------------------------------------------------
const fail = (text: string) => Object.assign(Error(text), { code: "format" });
const object = (x: unknown) =>
  !!x && typeof x === "object" && !Array.isArray(x);
function samplesOf(text: string): Sample[] {
  let all: any;
  try {
    all = JSON.parse(text);
  } catch (e) {
    throw fail("The samples are no valid JSON: " + (e as Error).message);
  }
  if (!Array.isArray(all) || all.length < 2)
    throw fail("Send at least two samples as a list.");
  all.slice(0, 6).forEach((s, i) => {
    for (const k of ["setup", "goal", "solved"])
      if (!object(s?.[k]))
        throw fail(`Sample ${i + 1} needs “${k}” as an object.`);
    if (!Array.isArray(s.wrong) || !s.wrong.length || !s.wrong.every(object))
      throw fail(`Sample ${i + 1} needs at least one state in “wrong”.`);
  });
  return all
    .slice(0, 6)
    .map(({ setup, goal, solved, wrong }) => ({ setup, goal, solved, wrong }));
}
// One place in the code gets other lines. Spaces at the end of a line do not count.
function swap(code: string, before: string, after: string) {
  const trim = (s: string) => s.replace(/[ \t]+$/gm, "");
  for (const [where, what] of [
    [code, before],
    [trim(code), trim(before)],
  ]) {
    const at = where.indexOf(what);
    if (!what.trim() || at < 0) continue;
    if (where.indexOf(what, at + 1) >= 0)
      throw fail(
        "These lines are in the code more than once, so it is not clear which ones you mean:\n" +
          before.slice(0, 200),
      );
    return where.slice(0, at) + after + where.slice(at + what.length);
  }
  throw fail("These lines are not in the code:\n" + before.slice(0, 200));
}
// A reply holds the parts of a tool in fences, or places in the code to change.
function read(reply: string, old?: Draft): Draft {
  const found: Record<string, string> = {};
  let code = old?.code || "",
    any = false;
  for (const [, , kind, body] of String(reply)
    .replace(/\r/g, "")
    .matchAll(/^(~~~|```)[ \t]*(\w+)[^\n]*\n([\s\S]*?)\n\1[ \t]*$/gm)) {
    any = true;
    if (kind === "edit") {
      const parts = [
        ...body.matchAll(
          /^<{5,}[^\n]*\n([\s\S]*?)\n?^={5,}[ \t]*\n([\s\S]*?)\n?^>{5,}[^\n]*$/gm,
        ),
      ];
      if (!parts.length) throw fail("An edit block needs both its parts.");
      for (const [, before, after] of parts) code = swap(code, before, after);
    } else found[{ javascript: "js", json: "samples" }[kind] || kind] = body;
  }
  if (!any) throw fail("Send the blocks as described and nothing else.");
  const [name = old?.name, ...about] = (found.name || "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const draft: Draft = {
    ...(name ? { name, about: about.join(" ") || old?.about || "" } : {}),
    code: found.js || code,
    guide: (found.guide || old?.guide || "").trim(),
    samples: found.samples ? samplesOf(found.samples) : old?.samples || [],
  };
  if (!draft.code) throw fail("The ~~~js block with the code is missing.");
  if (!draft.guide) throw fail("The ~~~guide block is missing.");
  if (!draft.samples.length) throw fail("The ~~~samples block is missing.");
  if (draft.code.length > 60000)
    throw fail("The code is longer than 60,000 characters.");
  if (draft.guide.length > 12000)
    throw fail(
      `The guide has ${draft.guide.length} characters. 6,000 are enough, and more than 12,000 are not accepted.`,
    );
  return draft;
}

// Instead of a tool, the pictures it needs.
function asked(reply: string) {
  if (/^(~~~|```)[ \t]*(js|javascript|edit)\b/m.test(reply)) return [];
  const found = /^(~~~|```)[ \t]*(?:pictures|json)[^\n]*\n([\s\S]*?)\n\1/m.exec(
    reply.replace(/\r/g, ""),
  );
  try {
    return Library.wants(JSON.parse(found?.[2] || "[]"));
  } catch {
    return [];
  }
}

// --- building ------------------------------------------------------------------------------
interface Problem {
  text: string;
  serious: boolean;
}
async function look(
  order: ToolOrder,
  draft: Draft,
  says: unknown,
  { signal }: Work,
  library?: CoursePicture[],
): Promise<Problem[]> {
  const drawn = Tutor.sees()
    ? await Tools.picture(
        draft.code,
        draft.samples
          .slice(0, 3)
          .map((s) => ({ setup: s.setup, state: s.solved })),
        library,
      )
    : null;
  const { problems } = await Tutor.seeing(drawn?.split(",")[1], (image) =>
    Tutor.json(
      {
        ...Prompts.inspect({ order, ...draft, says, picture: !!image }),
        ...(image ? { image } : {}),
        kind: "write",
        signal,
        title: tr`Checking “${order.name}”`,
      },
      (v) =>
        Array.isArray(v?.problems) ? [] : ["Return the list of problems."],
    ),
  );
  return problems
    .filter((p: any) => typeof p?.text === "string" && p.text.trim())
    .slice(0, 6)
    .map((p: any) => ({ text: p.text.slice(0, 900), serious: !!p.serious }));
}
// Goes round until the tests and the second look are content. "tasks" are the ones that
// lessons have set in it already.
async function forge(
  courseId: string,
  order: ToolOrder,
  begin: () => { system: string; prompt: string },
  work: Work,
  old?: Draft,
  tasks: Sample[] = [],
): Promise<Draft> {
  const { signal, report } = work,
    library = () => Courses.get(courseId)?.library || [];
  // Whoever programs with pictures has to see them.
  let shown = old ? Library.named(old.code + old.guide, library()) : [];
  if (!order.name) order = { ...order, name: tr("New practice tool") };
  const ask = async (
    prompt: { system: string; prompt: string },
    title: string,
  ) => {
    const image =
      shown.length && Tutor.sees() ? await Library.measured(shown) : "";
    // The lines so far show that it goes on. This is by far the longest part.
    let lines = 0,
      told = Date.now();
    const reply = await Tutor.seeing(image, (image) =>
      Tutor.ask({
        ...prompt,
        ...(image ? { image } : {}),
        kind: "write",
        signal,
        title,
        onText(delta) {
          lines += delta.split("\n").length - 1;
          if (!lines || Date.now() - told < 2000) return;
          told = Date.now();
          report?.(tr`${title} · line ${lines}`);
        },
      }),
    );
    return reply.answer;
  };
  const building = tr`Building “${order.name}”`;
  report?.(building);
  let first = begin(),
    answer = await ask(first, building);
  // It wants pictures before it can begin.
  const needed = asked(answer);
  if (needed.length) {
    const found = await Library.find(courseId, needed, work);
    shown = [...new Set([...shown, ...found.values()])];
    report?.(building);
    first = begin();
    answer = await ask(first, building);
  }
  let draft = old,
    // The last one that passed, should a repair make it worse.
    good: Draft | null = null,
    looked = 0,
    // What still has to be done.
    open = old ? ["This is still missing: " + order.must] : [];
  for (let round = 1; ; round++) {
    let problems: string[] = [],
      serious = true;
    try {
      draft = read(answer, draft);
      if (draft.name) order = { ...order, name: draft.name };
      report?.(tr`Testing “${order.name}”`);
      const found = await Tools.exam(
        draft.code,
        [...draft.samples, ...tasks],
        library(),
      );
      signal?.throwIfAborted();
      problems = found.problems.map((p) =>
        // The lessons are already written, so only the tool can give way.
        p.replace(/^Sample (\d+)/, (name, n) =>
          n > draft!.samples.length
            ? `The task ${JSON.stringify(tasks[n - draft!.samples.length - 1]).slice(0, 1500)} from a lesson that must keep working`
            : name,
        ),
      );
      if (!problems.length) {
        // Once with fresh eyes, and once more if what they found was serious.
        if (looked < 2) {
          const seen = await look(order, draft, found.says, work, library());
          looked = seen.some((p) => p.serious) ? looked + 1 : 2;
          serious = seen.some((p) => p.serious);
          problems = seen.map((p) => p.text);
        }
        if (!serious || !problems.length) good = draft;
        if (!problems.length) return draft;
      }
    } catch (e: any) {
      if (e.code !== "format") throw e;
      // Nothing of the reply counts, so what it was about is still open.
      problems = [
        "Your last reply could not be used: " + e.message,
        ...open.filter((p) => !p.startsWith("Your last reply")),
      ];
    }
    open = problems;
    if (round >= ROUNDS) {
      if (good) return good;
      throw Object.assign(
        Error(tr`“${order.name}” did not pass its tests. ${problems[0]}`),
        { code: "tool" },
      );
    }
    report?.(tr`Improving “${order.name}”`);
    answer = await ask(
      draft
        ? Prompts.mend({
            name: order.name,
            ...draft,
            problems,
            pictures: Library.guides(Courses.get(courseId)),
          })
        : {
            ...first,
            prompt: first.prompt + "\n\n" + problems[0],
          },
      tr`Improving “${order.name}”`,
    );
  }
}

// --- for a course ------------------------------------------------------------------------------
const word = (s: unknown, max: number) =>
  String(s || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
const slug = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[^\w ]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\W+/g, "-")
    .slice(0, 24) || "tool";
// All steps of a lesson in which it uses a tool.
const usesOf = (t: LessonData, id: string) =>
  [...Lesson.steps(t), ...((t.cards || []) as Check[])].filter(
    (s: Step) =>
      (Tools.uses(s) && s.tool === id) ||
      ((s as Check).figure?.kind === "tool" &&
        ((s as Check).figure as { tool?: string }).tool === id),
  );
const tasksOf = (c: Course, id: string): Sample[] =>
  Courses.lessons(c)
    .flatMap((t) => usesOf(t, id))
    .filter((s): s is ToolCheck => Tools.uses(s) && s.type === "check")
    .slice(0, 24)
    .map(({ setup = {}, goal, solved }) => ({ setup, goal, solved }));
const save = (courseId: string, tool: CourseTool) =>
  Courses.update(courseId, (c) => ({
    ...c,
    tools: [...(c.tools || []).filter((t) => t.id !== tool.id), tool],
  }));
async function make(
  courseId: string,
  order: ToolOrder,
  work: Work & { lesson?: string } = {},
) {
  const c = Courses.get(courseId)!,
    { name, about, ...draft } = await forge(
      courseId,
      order,
      () =>
        Prompts.tool({
          order,
          course: c.name,
          goal: c.target?.goal || c.plan?.about,
          lesson: work.lesson,
          lessons: (c.plan?.paths || [])
            .flatMap((p) => p.lessons)
            .map(({ name, can }) => ({ name, can })),
          pictures: Library.guides(Courses.get(courseId)),
        }),
      work,
    ),
    tool: CourseTool = {
      id:
        slug(order.name || name || "") + "-" + crypto.randomUUID().slice(0, 6),
      name: word(order.name || name || "New practice tool", 60),
      about: word(order.about || about, 240),
      ...draft,
      time: Date.now(),
    };
  if (!Courses.get(courseId))
    throw Object.assign(Error(), { code: "cancelled" });
  save(courseId, tool);
  return tool;
}
async function change(
  courseId: string,
  id: string,
  wish: string,
  work: Work = {},
) {
  const c = Courses.get(courseId)!,
    tool = c.tools!.find((t) => t.id === id)!,
    { name, about, code, guide, samples } = tool,
    draft = await forge(
      courseId,
      { name, about, must: about + "\n" + wish },
      () =>
        Prompts.mend({
          name,
          code,
          guide,
          samples,
          wish,
          pictures: Library.guides(Courses.get(courseId)),
        }),
      work,
      { code, guide, samples },
      tasksOf(c, id),
    ),
    next = { ...tool, ...draft, time: Date.now() };
  if (!Courses.get(courseId)?.tools?.some((t) => t.id === id))
    throw Object.assign(Error(), { code: "cancelled" });
  save(courseId, next);
  Tools.renew(id);
  return next;
}
// What is being built right now, by course. One after the other, because two lessons
// that are written at the same time often want the same thing.
interface Site {
  name: string;
  note: string;
  change?: string;
  done: Promise<unknown>;
}
const sites = new Map<string, Site>(),
  // Lessons whose order failed. They are written without it.
  given = new Set<string>();
const tell = () => window.dispatchEvent(new Event("writing"));
function watch<T>(
  courseId: string,
  name: string,
  work: Work,
  run: (work: Work) => Promise<T>,
  change?: string,
) {
  const site: Site = { name, note: "", change, done: Promise.resolve() },
    { report } = work;
  sites.set(courseId, site);
  const done = run({
    ...work,
    report(note) {
      site.note = note;
      report?.(note);
      tell();
    },
  }).finally(() => {
    if (sites.get(courseId) === site) sites.delete(courseId);
    tell();
  });
  site.done = done.catch(() => {});
  tell();
  return done;
}
// A lesson may order something if its course still has room for it.
const may = (c: Course, lessonId: string) =>
  c.plan?.tools !== false &&
  !given.has(lessonId) &&
  (c.tools || []).length < MOST;
const wanted = (reply: any): boolean =>
  object(reply?.build) &&
  word(reply.build.must, 1) !== "" &&
  (word(reply.build.change, 1) !== "" || word(reply.build.name, 1) !== "");
// What the writer of a lesson asked for. Afterwards it asks for the lesson again.
async function fulfil(
  courseId: string,
  lesson: { id: string; name: string },
  build: any,
  work: Work,
) {
  const busy = sites.get(courseId);
  if (busy) {
    // Perhaps it is what this lesson needs as well.
    work.report?.(tr`Waiting for “${busy.name}”`);
    await busy.done;
    work.signal?.throwIfAborted();
    return;
  }
  const old = Courses.get(courseId)?.tools?.find((t) => t.id === build.change),
    must = String(build.must).trim().slice(0, 3000);
  try {
    if (old)
      await watch(
        courseId,
        old.name,
        work,
        (w) => change(courseId, old.id, must, w),
        old.id,
      );
    else {
      const name = word(build.name || build.change, 60);
      await watch(courseId, name, work, (w) =>
        make(
          courseId,
          { name, about: word(build.about, 240), must },
          { ...w, lesson: lesson.name },
        ),
      );
    }
  } catch (e: any) {
    // Without its tool the lesson is still worth reading.
    if (!["tool", "format", "input", "refused"].includes(e.code)) throw e;
    given.add(lesson.id);
  }
}

export const Toolsmith = {
  read,
  may,
  wanted,
  fulfil,
  // The lessons that use a tool.
  lessons: (c: Course, id: string) =>
    Courses.lessons(c).filter((t) => usesOf(t, id).length),
  site: (courseId: string) => sites.get(courseId),
  // By hand, from the page of the course.
  make: (courseId: string, order: ToolOrder, work: Work = {}) =>
    watch(courseId, order.name, work, (w) => make(courseId, order, w)),
  change: (courseId: string, tool: CourseTool, wish: string, work: Work = {}) =>
    watch(
      courseId,
      tool.name,
      work,
      (w) => change(courseId, tool.id, wish, w),
      tool.id,
    ),
  remove: (courseId: string, id: string) =>
    Courses.update(courseId, (c) => ({
      ...c,
      tools: (c.tools || []).filter((t) => t.id !== id),
    })),
  MOST,
};
