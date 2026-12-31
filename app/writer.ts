// Plans courses and writes their lessons.
//
// A plan is part of the course: paths with lesson names and what each lesson
// enables. Lessons are written one by one, a little ahead of the learner, so a
// new course can start within a minute and later lessons can use what is known
// about the learner by then.
//
// Nobody proofreads a generated lesson before it is learned. So every question
// is solved a second time by a reader who does not see the answer. Where the two
// disagree the question is repaired, and if they still disagree it is removed.
import { wholeProgram } from "./code.ts";
import { Clues } from "./clues.ts";
import { Courses } from "./courses.ts";
import { Figures } from "./figures.ts";
import type { Found, Offer } from "./figures.ts";
import { Gaps } from "./gaps.ts";
import { Journal } from "./journal.ts";
import { Journey } from "./journey.ts";
import { Languages } from "./languages.ts";
import { Lesson } from "./lesson.ts";
import { Library } from "./library.ts";
import type { PictureGuide } from "./library.ts";
import { Material } from "./material.ts";
import { Placement } from "./placement.ts";
import { Plugins } from "./plugins.ts";
import { Progress } from "./progress.ts";
import { Prompts } from "./prompts.ts";
import { Recall } from "./recall.ts";
import type { ToolGuide } from "./prompts.ts";
import { Scenes } from "./scenes.ts";
import { Sources } from "./sources.ts";
import { state } from "./state.ts";
import { courseTutor } from "./studio.ts";
import { CodeTask } from "./task.ts";
import { Spots } from "./spots.ts";
import { Tools } from "./tools.ts";
import { Toolsmith } from "./toolsmith.ts";
import { Travel } from "./travel.ts";
import { Tutor } from "./tutor.ts";
import { tr } from "./words.ts";
import type {
  Case,
  Area,
  Check,
  Course,
  CoursePicture,
  ExplainCheck,
  LessonData,
  SheetEntry,
  Outline,
  Page,
  Passage,
  PlacementQuestion,
  PlannedLesson,
  PlannedPath,
  Refresher,
  Reply,
  Report,
  Row,
  Step,
  ToolStep,
  TutorRequest,
  WebPage,
  Work,
  WriteMode,
} from "./types.ts";

// A passage as Material.passagesOf() numbers them across all sources.
interface Numbered {
  n: number;
  page: string;
  source: string;
  i: number;
  label: string;
  text: string;
}
// What a course is planned from.
export interface PlanInput {
  goal?: string;
  background?: string;
  minutes?: number;
  deadline?: string;
  course?: Course | null;
  pages?: Page[];
  strict?: boolean;
  // Pip looked the pages up, nobody gave them.
  found?: boolean;
  // An earlier suggestion and what should be different.
  previous?: Outline;
  wish?: string;
  signal?: AbortSignal;
  report?: Report;
  // The plan as far as it has arrived.
  onPlan?: (early: Outline) => void;
}
// What the tutor gets to write one lesson.
export interface LessonInput {
  course: string;
  goal?: string;
  packages: string[];
  languages: string[];
  path: { name: string; intro?: string };
  name: string;
  can?: string;
  why?: string;
  before: { name: string; can?: string; taught?: string }[];
  after: string[];
  learner: ReturnType<typeof learner>;
  material: { where: string; text: string }[];
  // Looked up for this lesson.
  facts?: string[];
  // The figures on the pages it is based on, and all of them in one picture.
  originals?: Found[];
  sheet?: string;
  // The practice tools of the course, and how to get one that is missing. Afterwards
  // it returns all there are.
  tools?: ToolGuide[];
  build?: (order: unknown, work: Work) => Promise<ToolOffer>;
  // The pictures of the course, and how to get those that the steps ask for.
  library?: PictureGuide[];
  find?: (parts: Step[][], work: Work) => Promise<Step[][]>;
  strict?: boolean;
  previous?: { steps: Step[] };
  wish?: string;
}
type ToolOffer = Pick<LessonInput, "tools" | "build" | "library" | "find">;
// A lesson that was written and checked.
export interface Written {
  steps: Step[];
  cards: Check[];
  audit: { found: number; repaired: number; removed: number };
  concept: string;
  aliases: string[];
  refresher?: Refresher;
  // The first steps after the check, and null for one that is gone.
  opening?: (Step | null)[];
  // What a drawing of it could show.
  cue: string;
  sources?: WebPage[];
  // Found while the course was not saved yet.
  library?: CoursePicture[];
}
// A lesson that is being written now.
interface Job {
  course: string;
  lesson: string;
  making: Making;
  control: AbortController;
  promise?: Promise<void>;
}
// How far a lesson is that is still being written.
export interface Making {
  note: string;
  // When it began.
  since: number;
  steps: number;
  // The steps before the first question that counts. They are complete, so the
  // learner can begin while the rest is written and checked.
  opening: Step[];
  // Another number when the lesson is written anew. Then the opening is another one.
  round: number;
}
export interface Status extends Partial<Making> {
  state: "writing" | "failed" | "waiting" | "planned";
  // The next attempt goes on where this one stopped.
  kept?: boolean;
}

const AHEAD = 2;
const device = (() => {
  try {
    const saved =
      localStorage.getItem("lemmahop-device") || crypto.randomUUID();
    localStorage.setItem("lemmahop-device", saved);
    return saved;
  } catch {
    return crypto.randomUUID();
  }
})();

// --- planning --------------------------------------------------------------------
const words = (s: unknown, max: number) =>
  String(s || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
// Whole sentences for the page. Links have no place in them, and what is too long
// ends after a sentence or at least after a word.
function sentences(s: unknown, max: number) {
  const text = words(s, 4000)
    .replace(/\s*\(\[[^\]]*\]\([^)\s]*\)\)/g, "")
    .replace(/\[([^\]]*)\]\([^)\s]*\)/g, "$1");
  if (text.length <= max) return text;
  const start = text.slice(0, max),
    end = [...start.matchAll(/[.!?](?=\s)/g)].at(-1);
  return end && end.index > max / 3
    ? start.slice(0, end.index + 1)
    : start.replace(/[\s,;:]*\S*$/, "") + "…";
}
function checkPlan(plan: Reply, total: number) {
  if (!Array.isArray(plan?.paths) || !plan.paths.length)
    return ["Return at least one path with lessons."];
  const found: string[] = [],
    names = new Set<string>();
  for (const p of plan.paths) {
    if (!words(p.name, 1)) found.push("Every path needs a name.");
    if (!Array.isArray(p.lessons) || !p.lessons.length)
      found.push("The path “" + p.name + "” has no lessons.");
    for (const t of p.lessons || []) {
      const key = Journey.key(String(t.name || ""));
      if (!words(t.name, 1) || !words(t.can, 1))
        found.push("Every lesson needs a name and “can”.");
      else if (names.has(key))
        found.push("The lesson “" + t.name + "” appears twice.");
      names.add(key);
      if (
        total &&
        !(t.from || []).some(
          (n: number) => Number.isInteger(n) && n >= 1 && n <= total,
        )
      )
        found.push(
          "“" +
            t.name +
            "” needs the numbers of the passages it is built on, from 1 to " +
            total +
            ".",
        );
    }
  }
  return [...new Set(found)];
}
// Long material is summarised in parts first, so nothing in it is skipped.
// Counted in bytes, because a Chinese character costs a model more than a
// Latin one.
const WHOLE = 220000,
  PART = 130000;
// One slow or lost reply must not end the reading of a whole book.
async function patient<T>(
  signal: AbortSignal | undefined,
  send: () => Promise<T>,
) {
  for (let round = 1; ; round++)
    try {
      return await send();
    } catch (e) {
      if (
        round > 2 ||
        signal?.aborted ||
        !["timeout", "failed"].includes((e as { code: string }).code)
      )
        throw e;
      await new Promise((done) => setTimeout(done, 3000 * round));
      signal?.throwIfAborted();
    }
}
async function digest(passages: Numbered[], { signal, report }: Work) {
  const parts: Numbered[][] = [[]];
  let size = 0;
  for (const p of passages) {
    const more = Material.bytes(p.text);
    if (size + more > PART) {
      parts.push([]);
      size = 0;
    }
    parts.at(-1)!.push(p);
    size += more;
  }
  let read = 0;
  const tell = () =>
    report?.(
      tr`Reading the material · ${read} of ${parts.length} parts`,
      read / parts.length,
    );
  tell();
  const rows = await Promise.all(
    parts.map(async (part) => {
      const known = new Set(part.map((p) => p.n)),
        prompt = Prompts.digest({
          name: [...new Set(part.map((p) => p.source))].join(", "),
          passages: part.map(({ n, label, text }) => ({ n, label, text })),
        });
      const ideas = await Material.remember(prompt.prompt, () =>
        patient(signal, async () => {
          const r = await Tutor.json(
            {
              ...prompt,
              kind: "background",
              soon: true,
              signal,
              title: "Reading the material",
            },
            (v) =>
              Array.isArray(v?.ideas) && v.ideas.length
                ? []
                : ["List the ideas this part teaches."],
          );
          return r.ideas;
        }),
      );
      read++;
      tell();
      return ideas
        .map((x: any) => ({
          ...x,
          from: (x.from || []).filter((n: number) => known.has(n)),
        }))
        .filter((x: any) => x.from.length);
    }),
  );
  return rows.flat();
}
// What the course should be built on if nobody gave any material. Mostly nothing.
async function seek({
  goal,
  background,
  course,
  signal,
}: PlanInput): Promise<{ url: string; name: string }[]> {
  if (!goal || !Tutor.searches()) return [];
  try {
    const { documents } = await Tutor.json({
      ...Prompts.sources({
        goal,
        background,
        known: course
          ? Courses.lessons(course)
              .map((t) => t.name)
              .slice(-60)
          : [],
      }),
      kind: "background",
      research: true,
      urgent: true,
      signal,
      title: "Looking for material",
    });
    return (Array.isArray(documents) ? documents : [])
      .map((d: any) => ({
        url: String(d?.url || ""),
        name: words(d?.name, 80),
      }))
      .filter((d: any) => /^https:\/\/\S{4,400}$/i.test(d.url) && d.name)
      .slice(0, 3);
  } catch (error: any) {
    // Without these there will be no plan either.
    if (["cancelled", "limit", "login", "missing", "plan"].includes(error.code))
      throw error;
    return [];
  }
}
// Returns { name, about, paths, gaps } with ids, ready to be edited and stored.
async function plan({
  goal,
  background,
  minutes,
  deadline,
  course,
  pages = [],
  strict,
  found,
  previous,
  wish,
  signal,
  report,
  onPlan,
}: PlanInput) {
  let passages: Numbered[] = [];
  if (pages.length) {
    report?.("Reading the material");
    passages = await Material.passagesOf(pages);
    if (!passages.length)
      throw Error("There is no readable text in this material.");
  }
  const size = passages.reduce((n, p) => n + Material.bytes(p.text), 0),
    material = !size
      ? []
      : size <= WHOLE
        ? passages.map(({ n, source, label, text }) => ({
            n,
            where: source + " · " + label,
            text,
          }))
        : await digest(passages, { signal, report });
  report?.("Planning the paths");
  let raw = "";
  const reply = await Tutor.json(
    {
      ...Prompts.outline({
        runs: CodeTask.runs(),
        addons: Plugins.catalog(),
        goal,
        background,
        minutes,
        deadline,
        strict,
        found,
        wish,
        material,
        research: !material.length && Tutor.searches(),
        previous: previous && strip(previous),
        known: course
          ? Courses.lessons(course)
              .map((t) => t.name)
              .slice(-120)
          : [],
      }),
      kind: "write",
      research: !material.length,
      urgent: true,
      signal,
      title: "Planning a course",
      onLooking: () => {
        raw = "";
        report?.("Looking things up");
      },
      onRepair: () => (raw = ""),
      onJson(delta: string) {
        raw += delta;
        const early = Tutor.partial(raw);
        if (early?.paths?.length) onPlan?.(shape(early, passages));
      },
    },
    (v) => checkPlan(v, found ? 0 : passages.length),
  );
  return shape(reply, passages);
}
const strip = (p: Outline) => ({
  name: p.name,
  about: p.about,
  paths: p.paths.map(({ name, intro, lessons }) => ({
    name,
    intro,
    lessons: lessons.map(({ name, can }) => ({ name, can })),
  })),
});
const biomes = ["woodland", "alpine", "autumn", "marsh"];
function shape(reply: Reply, passages: Numbered[]): Outline {
  const at = (n: number): Passage | undefined =>
    passages[n - 1] && [passages[n - 1].page, passages[n - 1].i];
  return {
    name: words(reply.name, 80),
    about: sentences(reply.about, 400),
    gaps: sentences(reply.gaps, 500),
    ...addons(reply.addons),
    paths: (reply.paths || [])
      .filter((p: any) => p?.name && Array.isArray(p.lessons))
      .slice(0, 8)
      .map((p: any, i: number) => ({
        id: crypto.randomUUID(),
        name: words(p.name, 90),
        intro: sentences(p.intro, 500),
        biome: biomes.includes(p.biome) ? p.biome : biomes[i % 4],
        lessons: p.lessons
          .filter((t: any) => t?.name)
          .slice(0, 10)
          .map((t: any) => ({
            id: crypto.randomUUID(),
            name: words(t.name, 90),
            can: sentences(t.can, 240),
            needs: (Array.isArray(t.needs) ? t.needs : [])
              .map((x: unknown) => words(x, 90))
              .filter(Boolean)
              .slice(0, 4),
            ...(passages.length
              ? {
                  from: [
                    ...new Set<number>((t.from || []).filter(Number.isInteger)),
                  ]
                    .map(at)
                    .filter(Boolean)
                    .slice(0, 14) as Passage[],
                }
              : {}),
          })),
      }))
      .filter((p: PlannedPath) => p.lessons.length),
  };
}
const addons = (...lists: unknown[]) => {
  const ids = Plugins.known(
    lists.flatMap((x) => (Array.isArray(x) ? x : [])),
  ).map((p) => p.id);
  return ids.length ? { addons: ids } : {};
};
// Puts a plan into a course. New paths continue where the course ends, or
// branch off from the lesson somebody asked about.
function adopt(
  c: Course,
  outline: Outline,
  { parent = "", strict = false }: { parent?: string; strict?: boolean } = {},
): Course {
  const old = c.plan;
  return {
    ...c,
    plan: {
      ...old,
      device,
      write: old?.write || "ahead",
      about: old?.about || outline.about,
      ...addons(old?.addons, outline.addons),
      paths: [
        ...(old?.paths || []),
        ...outline.paths.map((p, i) => ({
          ...p,
          ...(strict ? { strict } : {}),
          ...(i === 0 && parent ? { parent } : {}),
        })),
      ],
    },
  };
}

// --- one lesson ---------------------------------------------------------------------
const stepsOf = (value: Reply, originals?: Found[]): any[] =>
  Array.isArray(value?.steps)
    ? Figures.place(
        value.steps.filter((s: any) => s && typeof s === "object").map(tidy),
        originals,
      )
    : [];
// Its picture still has to be found, or something in it.
const searched = (s: Step) => !!Library.of(s) || !!Spots.wanted(s).length;
// The beginning of a lesson whose last step may still be growing. look() gives what a
// step with a picture became, and nothing while the picture is still being looked for.
function openingOf(
  raw: any[],
  originals: Found[] | undefined,
  look: (s: Step) => Step[] | undefined,
): Step[] {
  const whole = raw.slice(0, -1);
  // A picture belongs to the text before it, so that text waits for what follows.
  if (
    whole.at(-1)?.type === "text" &&
    !["text", "check", "example", "do"].includes(raw.at(-1)?.type)
  )
    whole.pop();
  const steps: Step[] = [];
  for (const s of stepsOf({ steps: whole }, originals)) {
    const there = searched(s) ? look(s) : [s];
    if (!there) {
      if (steps.at(-1)?.type === "text") steps.pop();
      break;
    }
    steps.push(...there);
    // What comes after it is not shown yet, so nobody has to look for its pictures.
    if (beginning(steps).length < steps.length) break;
  }
  return beginning(steps);
}
// Code that is explained line by line has to be a program, or nobody can try it.
const unfinished = (steps: Step[]) =>
  steps.flatMap((s, i) =>
    s.type === "example" &&
    s.steps.some((x) => x.code) &&
    !wholeProgram(s.steps, s.lang)
      ? [
          `Step ${i + 1}: The lines of code in this example are not one whole program in ${s.lang || "python"}. Something is missing, not closed, or not indented.`,
        ]
      : [],
  );
function beginning(steps: Step[]) {
  const end = steps.findIndex(
    (s) => (s.type === "check" && !s.guess) || Lesson.problem(s),
  );
  return end < 0 ? steps : steps.slice(0, end);
}
const cardsOf = (value: Reply, originals?: Found[], steps?: Step[]): any[] =>
  Array.isArray(value?.cards)
    ? Figures.place(
        value.cards
          .filter((s: any) => s?.kind)
          .map((s: any) => tidy({ ...s, type: "check" })),
        originals,
        steps,
      )
    : [];
const names = (raw: unknown): string[] => [
  ...new Set(
    (Array.isArray(raw) ? raw : [raw])
      .filter((x) => typeof x === "string")
      .map((x) => words(x, 60))
      .filter(Boolean),
  ),
];
// Small habits of models that would fail the format check for no good reason.
function tidy(s: any): any {
  const t = { ...s };
  for (const k of Object.keys(t)) if (t[k] === null || t[k] === "") delete t[k];
  if (typeof t.lang === "string") t.lang = Languages.id(t.lang);
  if (t.kind === "tool") {
    // Some models write JSON into a string here.
    for (const k of ["setup", "state", "goal", "solved"])
      if (typeof t[k] === "string")
        try {
          t[k] = JSON.parse(t[k]);
        } catch {}
    t.setup ??= {};
  }
  // A guided look needs its texts, and a question only has the picture.
  if (Array.isArray(t.tour)) {
    t.tour = t.tour
      .map((x: any) => ({
        text: words(x?.text, 700),
        show: names(x?.show).slice(0, 6),
      }))
      .filter((x: any) => x.text)
      .slice(0, 8);
    if (!t.tour.length || t.type !== "figure") delete t.tour;
  } else delete t.tour;
  delete t.marks;
  if (t.type === "check") {
    for (const k of ["point", "others", "parts", "extra"])
      if (t[k] !== undefined) {
        t[k] = names(t[k]);
        if (!t[k].length) delete t[k];
      }
    if (t.kind === "spot" && t.others)
      t.others = t.others.filter((n: string) => n !== t.target);
    if (t.kind === "label" && t.extra)
      t.extra = t.extra
        .filter((n: string) => !t.parts?.includes(n))
        .slice(0, 2);
    if (t.point && ["spot", "label"].includes(t.kind)) delete t.point;
    if (t.figure?.tour) {
      const { tour, ...rest } = t.figure;
      t.figure = rest;
    }
  }
  if (t.figure?.kind === "tool") {
    t.figure = tidy({ ...t.figure, type: "figure" });
    if (Lesson.problem(t.figure)) delete t.figure;
  }
  const plainCode = (x: unknown) =>
    typeof x === "string"
      ? x
          .replace(/^\s*```\w*\n|\n?```\s*$/g, "")
          .replace(/[ \t]+$/gm, "")
          .replace(/\n+$/, "")
      : x;
  if (t.type === "example" && Array.isArray(t.steps))
    t.steps = t.steps.map((x: any) => {
      const row = typeof x === "string" ? { text: x } : { ...x };
      if ("code" in row) row.code = plainCode(row.code);
      for (const k of ["code", "text", "ask"])
        if (typeof row[k] !== "string" || !row[k].trim()) delete row[k];
      return row;
    });
  if (t.type === "check" && t.kind !== "code" && t.code)
    t.code = plainCode(t.code);
  if (t.type === "check" && t.kind === "gap") {
    if (Array.isArray(t.accept)) t.accept = t.accept.map(Lesson.bare);
    // One that would be right as well cannot be picked as the wrong one.
    const wrong = Array.isArray(t.accept)
      ? names(t.decoys)
          .map(Lesson.bare)
          .filter((x) => x && !Lesson.grade(t, x).right)
          .slice(0, 4)
      : [];
    if (wrong.length > 1) t.decoys = wrong;
    else delete t.decoys;
  } else delete t.decoys;
  if (t.claims !== undefined) {
    t.claims = (Array.isArray(t.claims) ? t.claims : [])
      .filter((x: any) => words(x?.text, 1) && typeof x.true === "boolean")
      .map((x: any) => ({
        text: words(x.text, 260),
        true: x.true,
        ...(!x.true && words(x.why, 1) ? { why: words(x.why, 320) } : {}),
      }))
      .slice(0, 6);
    if (t.type !== "check" || t.kind !== "explain" || !Lesson.judged(t))
      delete t.claims;
  }
  if (t.type === "check") {
    if (typeof t.answer === "string" && t.kind === "number") {
      const n = Lesson.parseNumber(t.answer);
      if (Number.isFinite(n)) t.answer = n;
    }
    if (t.kind === "sort" && Array.isArray(t.items))
      t.items = t.items.map((x: any) =>
        typeof x === "string" ? { text: x } : x,
      );
    if (t.kind === "order" && Array.isArray(t.items))
      t.items = t.items.map((x: any) => (typeof x === "string" ? x : x?.text));
    if (t.type === "check" && t.kind === "code") {
      for (const k of ["starter", "solution"])
        if (typeof t[k] === "string")
          t[k] = (plainCode(t[k]) as string).trimEnd();
      if (Array.isArray(t.tests))
        t.tests = t.tests.map((x: any) => ({
          ...x,
          want: typeof x?.want === "string" ? x.want : JSON.stringify(x?.want),
        }));
    }
    if (t.traps && t.kind === "number")
      t.traps = t.traps.filter(
        (x: any) =>
          Number.isFinite(x?.value) &&
          Math.abs(x.value - t.answer) > (t.tolerance || 0) + 1e-9,
      );
  }
  if (t.type === "figure" && Array.isArray(t.items))
    t.items = t.items.map((x: any) => (typeof x === "string" ? x : x?.text));
  if (t.type === "try") {
    for (const row of [...(t.bars || []), ...(t.readouts || [])])
      if (typeof row.value === "number") row.value = String(row.value);
    for (const v of t.sliders || []) {
      v.value = Math.min(v.max, Math.max(v.min, v.value));
      if (v.stops)
        v.stops = v.stops.filter((x: number) => x >= v.min && x <= v.max);
      if (v.stops && !v.stops.length) delete v.stops;
    }
  }
  return t;
}
// What stands in for typing and speaking is only as good as its second look. A statement
// that key and reader judge differently teaches something wrong, so all of them go.
function second(s: Step, holds: unknown) {
  if (s.type !== "check") return;
  const list = (Array.isArray(holds) ? holds : []).map(String),
    said = new Set(list.map(Lesson.exact));
  if (s.kind === "explain" && s.claims)
    if (!s.claims.every((x) => x.true === said.has(Lesson.exact(x.text))))
      delete s.claims;
  if (s.kind === "gap" && s.decoys) {
    s.decoys = s.decoys.filter((x) => !list.some((y) => y.trim() === x.trim()));
    if (s.decoys.length < 2) delete s.decoys;
  }
}
// Compares the reader's answer with the key. Returns "" when they agree.
function disagrees(s: Check, said: unknown) {
  // Code is proved by running it, and so is a task in a practice tool.
  if (s.guess || ["explain", "code", "tool", "spot", "label"].includes(s.kind))
    return "";
  const p = Lesson.plain,
    parts = String(said)
      .split(/\s*[|\n]\s*/)
      .map((x) => p(x.replace(/^\d+[.)]\s*/, ""))),
    off =
      "A careful reader answered “" +
      words(said, 160) +
      "”, but the key says “" +
      words(Lesson.solution(s).replace(/\n/g, " | "), 200) +
      "”.";
  if (s.kind === "choice") {
    const by = (f: (text: unknown) => string) =>
        s.options.findIndex((o) => f(o.text) === f(said)),
      chosen = by(Lesson.exact) >= 0 ? by(Lesson.exact) : by(p);
    const loose =
      chosen >= 0
        ? chosen
        : s.options.findIndex(
            (o) => p(o.text).includes(p(said)) || p(said).includes(p(o.text)),
          );
    return loose === s.correct ? "" : off;
  }
  if (s.kind === "number") {
    const n = Lesson.parseNumber(
      String(said)
        .replace(/[^\d.,/%eE+-]+/g, " ")
        .trim()
        .split(" ")[0],
    );
    return Number.isFinite(n) &&
      Math.abs(n - s.answer) <=
        Math.max(s.tolerance || 0, Math.abs(s.answer) * 0.011, 1e-9)
      ? ""
      : off;
  }
  if (s.kind === "gap") return Lesson.grade(s, said).right ? "" : off;
  if (s.kind === "order")
    return (parts.length === s.items.length &&
      parts.every((x, i) => x === p(s.items[i]))) ||
      // A line of code can have the | in it that separates the items.
      p(said) === p(s.items.join(" "))
      ? ""
      : off;
  if (s.kind === "sort")
    return parts.length === s.items.length &&
      parts.every((x, i) => x === p(s.bins[s.items[i].bin]))
      ? ""
      : off;
  return "";
}
// Plays the tasks in practice tools through. What the tool shows then is noted in the
// step, for the tutor and for a device that does not have the tool.
async function played(s: Step): Promise<string[]> {
  const uses = [s, (s as Check).figure].filter(
      (x): x is ToolStep => Tools.uses(x as Step) && !Lesson.problem(x),
    ),
    rows = await Promise.all(uses.map((x) => Tools.examine(x)));
  rows.forEach(({ shows }, i) => {
    if (shows) uses[i].shows = shows;
  });
  return rows.flatMap((r) => r.problems);
}
async function reader(
  name: string,
  all: Step[],
  {
    signal,
    later = Infinity,
    alone,
    originals,
    sheet,
    tools,
    known,
  }: {
    signal?: AbortSignal;
    known?: string[];
    later?: number;
    alone?: boolean;
    originals?: Found[];
    sheet?: string;
    tools?: ToolGuide[];
  },
) {
  const games = await Promise.all(all.map(played));
  const tasks = Promise.all(
    all.map((s) =>
      CodeTask.is(s) && !Lesson.problem(s) ? CodeTask.verify(s) : [],
    ),
  );
  const report = await Tutor.json(
    {
      ...Prompts.solve({
        name,
        alone,
        known,
        pictures: !!sheet && all.some(Figures.used),
        tools: all.some((s) => Tools.uses(s)) ? tools : undefined,
        steps: Prompts.blind(Figures.number(all, originals)).map((s, i) =>
          i >= later ? { ...s, later: true } : s,
        ),
      }),
      ...(sheet && all.some(Figures.used) ? { image: sheet } : {}),
      kind: "background",
      // Somebody is waiting for a question, nobody for a lesson.
      urgent: alone || undefined,
      signal,
      title: alone ? "Solving a new question" : "Solving a new lesson",
    },
    (v) =>
      Array.isArray(v?.checks) && Array.isArray(v?.errors)
        ? []
        : ["Return checks and errors."],
  );
  const found = new Map<number, string[]>();
  const add = (n: number, text: string) =>
    all[n - 1] && found.set(n, [...(found.get(n) || []), text]);
  const wrong = new Set<number>();
  for (const [i, problems] of (await tasks).entries())
    for (const text of problems.slice(0, 3)) {
      wrong.add(i + 1);
      add(i + 1, text + ".");
    }
  for (const [i, problems] of games.entries())
    for (const text of problems) {
      wrong.add(i + 1);
      add(i + 1, text.replace(/\.?$/, "."));
    }
  all.forEach((s, i) =>
    second(
      s,
      report.checks.find((row: { step: number }) => row.step === i + 1)?.holds,
    ),
  );
  for (const row of report.checks) {
    const s = all[row.step - 1];
    // A malformed check is repaired for that reason already.
    if (s?.type !== "check" || Lesson.problem(s)) continue;
    const off = disagrees(s, row.answer);
    if (off) {
      wrong.add(row.step);
      add(row.step, off);
    }
    if (
      words(row.doubt, 1) &&
      !/^(none|no doubt|empty|n\/?a|-|—)\.?$/i.test(row.doubt.trim())
    )
      add(row.step, row.doubt.trim());
  }
  for (const e of report.errors)
    if (words(e.problem, 1)) add(e.step, e.problem.trim());
  return { found, wrong };
}
// Write, check, repair. Always returns a lesson that passes Lesson.issues.
// What the lesson will claim, from pages the tutor found just now. A line without
// such a page is left out. Lessons from own material follow that instead.
async function research(input: LessonInput, { signal, report }: Work) {
  const none = { facts: [] as string[], sources: [] as WebPage[] };
  if (input.material?.length || !Tutor.searches()) return none;
  report?.("Looking things up");
  const request: TutorRequest = {
    ...Prompts.facts(input),
    research: true,
    kind: "background",
    soon: true,
    signal,
    title: tr`Looking things up for “${input.name}”`,
  };
  try {
    const { answer, pages } = await Tutor.ask(request);
    const { text, sources } = Sources.cite(answer, pages);
    return {
      facts: text
        .split("\n")
        .filter((line) => line.includes("⁅"))
        .map((line) =>
          // Without the bullet in front and the name of the page behind it.
          words(
            Sources.plain(
              line.replace(/([.!?])[^.!?]*⁅\d+⁆\W*$/, "$1"),
            ).replace(/^(?:[-*•]|\d+[.)])\s+/, ""),
            500,
          ),
        )
        .slice(0, 12),
      sources: sources.slice(0, 8),
    };
  } catch (error: any) {
    // Without these the lesson cannot be written either.
    if (["cancelled", "limit", "login", "missing", "plan"].includes(error.code))
      throw error;
    // The lesson is written without them now, and so is the next attempt.
    await Journal.of(signal)?.keep(request, { answer: "" });
    return none;
  }
}
// How many steps there are so far, and which of them can be read already. None
// at all means that the lesson is written from the start again.
type OnSteps = (steps: number, opening: Step[]) => unknown;
async function compose(
  input: LessonInput,
  work: Work & { onSteps?: OnSteps },
): Promise<Written> {
  try {
    return await written(input, work);
  } catch (e: any) {
    // An old Claude Code takes no pictures. Then the lesson does without them.
    if (!input.sheet || !["failed", "refused", "input"].includes(e.code))
      throw e;
    return written({ ...input, originals: undefined, sheet: undefined }, work);
  }
}
// The same, but what an earlier attempt has finished is not done again.
async function resume(
  c: Course,
  row: PlannedLesson,
  input: LessonInput,
  work: Work & { signal: AbortSignal; onSteps?: OnSteps },
): Promise<Written> {
  const journal = await Journal.begin<
    Pick<LessonInput, "before" | "after" | "learner">
  >([Progress.scope(), c.id, row.id].join("/"), work.signal);
  const { before, after, learner } = input,
    plan = c.plan!.paths.flatMap((p) => p.lessons.map((t) => t.name));
  Object.assign(
    input,
    // A gap that was found meanwhile belongs into the lesson, a further recall does not.
    journal.start(JSON.stringify([row, plan, c.target, Gaps.fresh(c)]), {
      before,
      after,
      learner,
    }),
  );
  try {
    const reply = await compose(input, work);
    void journal.done();
    return reply;
  } catch (e: any) {
    if (e.code === "format") await journal.back(!!e.problems);
    e.kept = journal.size > 0;
    throw e;
  }
}
// Asks for the lesson, and for a practice tool before it if there has to be one.
async function draft(
  input: LessonInput,
  { signal, report, onSteps }: Work & { onSteps?: OnSteps },
): Promise<Reply> {
  const { originals, sheet } = input,
    image = sheet ? { image: sheet } : {};
  report?.("Writing");
  let raw = "",
    count = 0,
    soFar: any[] = [],
    looking = Promise.resolve();
  // The learner may read along, so a picture at the beginning does not wait for the end.
  const seen = new Map<string, Step[] | undefined>(),
    show = () => onSteps?.(count, openingOf(soFar, originals, look)),
    look = (s: Step) => {
      const k = JSON.stringify(s);
      if (!seen.has(k) && input.find) {
        seen.set(k, undefined);
        looking = looking
          .then(() => input.find!([[s]], { signal }))
          .then(([found]) => {
            seen.set(k, found);
            if (count) show();
          })
          .catch(() => {});
      }
      return seen.get(k);
    };
  const anew = () => {
    raw = "";
    count = 0;
    soFar = [];
    onSteps?.(0, []);
  };
  anew();
  const value: Reply = await Tutor.json(
    {
      ...Prompts.lesson({ ...input, sees: Tutor.sees() }),
      ...image,
      kind: "write",
      signal,
      title: tr`Writing “${input.name}”`,
      onRepair: anew,
      onJson(delta: string) {
        raw += delta;
        const now = Tutor.partial(raw)?.steps;
        if (!Array.isArray(now) || now.length <= count) return;
        soFar = now;
        count = now.length;
        if (onSteps) show();
      },
    },
    (v) =>
      stepsOf(v).length >= 5 || (input.build && Toolsmith.wanted(v))
        ? []
        : ["Return the lesson as a list of steps."],
  );
  // The same picture is not looked for twice.
  await looking;
  if (!input.build || stepsOf(value).length >= 5)
    return { ...value, tools: input.tools };
  // Something to practise with is missing. It is built first.
  return draft(
    { ...input, ...(await input.build(value.build, { signal, report })) },
    { signal, report, onSteps },
  );
}
async function written(
  input: LessonInput,
  { signal, report, onSteps }: Work & { onSteps?: OnSteps },
): Promise<Written> {
  const { originals, sheet } = input,
    image = sheet ? { image: sheet } : {};
  const { facts, sources } = await research(input, { signal, report });
  if (facts.length) input = { ...input, facts };
  const value = await draft(input, { signal, report, onSteps });
  // It may have been built only now.
  const { tools } = value;
  let steps: Step[] = stepsOf(value, originals);
  // The questions for later may ask about the same ones, or for more.
  let later: Step[] = cardsOf(value, originals, steps);
  if (input.find && [...steps, ...later].some(searched))
    [steps, later] = await input.find([steps, later], { signal, report });
  let cards = later.filter(
    (s): s is Check => s.type === "check" && !Lesson.problem(s),
  );
  // What the check makes of the steps that may have been read already.
  let opening: (Step | null)[] = beginning(steps);
  const material = input.material,
    known = input.before.map((t) =>
      [t.name, t.can].filter(Boolean).join(": ").slice(0, 200),
    );
  const shapeIssues = () => Lesson.issues(steps);
  // The format check knows step numbers, the reader does as well.
  report?.("Checking every question");
  let all: Step[] = [...steps, ...cards];
  let { found, wrong } = await reader(input.name, all, {
    signal,
    later: steps.length,
    originals,
    sheet,
    tools,
    known,
  });
  const findings = [
    ...shapeIssues(),
    ...Lesson.leaks(all),
    ...unfinished(steps),
    ...[...found].flatMap(([n, texts]) =>
      texts.map((t) => "Step " + n + ": " + t),
    ),
  ];
  const audit = { found: findings.length, repaired: 0, removed: 0 };
  if (findings.length) {
    report?.(
      tr`Improving ${findings.length === 1 ? "one step" : tr`${findings.length} steps`}`,
    );
    const { changes } = await Tutor.json(
      {
        ...Prompts.fix({
          name: input.name,
          can: input.can,
          steps: Figures.number(all, originals).map((s, i) =>
            i >= steps.length ? { ...s, later: true } : s,
          ),
          findings: findings.slice(0, 16),
          material,
          facts,
          originals,
          tools,
          points: !!input.find && Tutor.sees(),
        }),
        ...image,
        kind: "write",
        signal,
        title: tr`Improving “${input.name}”`,
      },
      (v) => (Array.isArray(v?.changes) ? [] : ["Return the list of changes."]),
    );
    const drop = new Set<number>(),
      changed = new Set<number>();
    for (const c of changes) {
      const i = c.at - 1;
      if (!all[i]) continue;
      if (c.remove) drop.add(i);
      else if (c.step) {
        const { at, later, ...rest } = c.step,
          placed = Figures.place(
            [
              tidy({
                ...rest,
                ...(i >= steps.length ? { type: "check" } : {}),
              }),
            ],
            originals,
            all,
          );
        // A new picture, or something else in it, has to be found first.
        const [next] =
          input.find && placed.some(searched)
            ? (await input.find([placed], { signal, report }))[0]
            : placed;
        if (next && !Lesson.problem(next)) {
          // Nobody looks at these a second time after a repair.
          const had = all[i];
          for (const k of ["claims", "decoys"] as const)
            if (
              k in next &&
              JSON.stringify((next as any)[k]) !==
                JSON.stringify((had as any)[k])
            )
              delete (next as any)[k];
          all[i] = next;
          changed.add(i);
        }
      }
    }
    audit.repaired = changed.size;
    for (const i of changed)
      if (
        (CodeTask.is(all[i]) && (await CodeTask.verify(all[i])).length) ||
        (await played(all[i])).length
      )
        drop.add(i);
    // What does not work in its tool goes, even if nobody repaired it.
    for (const n of wrong)
      if (!changed.has(n - 1) && (await played(all[n - 1])).length)
        drop.add(n - 1);
    // A question where key and reader disagreed is solved once more.
    if ([...wrong].some((n) => !drop.has(n - 1))) {
      const again = await reader(input.name, all, {
        signal,
        later: steps.length,
        originals,
        sheet,
        tools,
        known,
      });
      for (const n of again.wrong)
        if (wrong.has(n) || changed.has(n - 1)) drop.add(n - 1);
    }
    for (const [i, s] of all.entries()) if (Lesson.problem(s)) drop.add(i);
    const keep = (s: Step, i: number) => !drop.has(i);
    opening = opening.map((_, i) => (keep(all[i], i) ? all[i] : null));
    cards = all.filter((s, i) => i >= steps.length && keep(s, i)) as Check[];
    steps = all.filter((s, i) => i < steps.length && keep(s, i));
    audit.removed = drop.size;
  }
  // Repairs cannot break the frame of a lesson.
  if ((steps.at(-1) as Check | undefined)?.kind !== "explain") {
    const at = steps.findLastIndex(
        (s) => (s as Check).kind === "explain" && !(s as Check).guess,
      ),
      spare = cards.findIndex((s) => s.kind === "explain");
    if (at >= 0) steps.push(...steps.splice(at, 1));
    else if (spare >= 0) steps.push(...cards.splice(spare, 1));
  }
  const left = shapeIssues();
  if (left.length)
    throw Object.assign(Error(tr`The lesson still has problems. ${left[0]}`), {
      code: "format",
    });
  return {
    steps,
    cards,
    opening,
    audit,
    concept: words(value.concept, 90) || input.name,
    aliases: (Array.isArray(value.aliases) ? value.aliases : [])
      .map((x: unknown) => words(x, 60))
      .filter(Boolean)
      .slice(0, 3),
    refresher:
      words(value.refresher?.term, 1) && words(value.refresher?.meaning, 1)
        ? {
            term: words(value.refresher.term, 80),
            meaning: words(value.refresher.meaning, 300),
          }
        : undefined,
    cue: words(value.cue, 60),
    ...(facts.length ? { sources } : {}),
  };
}

// What the writer should know about this learner in this course.
function learner(c: Course) {
  const mistakes = Object.values(c.evidence || {})
    .flat()
    .filter((e) => e.confusion && !e.result && !e.settled)
    .sort((a, b) => b.time - a.time)
    .slice(0, 5)
    .map((e) => e.confusion);
  const gaps = Gaps.fresh(c).map(({ idea, wrong }) => ({ idea, wrong }));
  const t = c.target || {},
    known = Placement.rows(c)
      .filter((x) => c.skipped?.[x.id])
      .map((x) => x.name)
      .slice(-12);
  // How the last lessons felt, from the buttons "Too easy" and "Too hard".
  const felt = Object.values(c.evidence || {})
      .flat()
      .filter((e) => e.type === "quiz" && e.result)
      .sort((a, b) => b.time - a.time)
      .slice(0, 5),
    easy = felt.filter((e) => e.p! > 0).length,
    hard = felt.filter((e) => e.p! < 0).length;
  return {
    pace:
      easy > hard
        ? `Skipped ahead in ${easy} of the last ${felt.length} lessons, because they were too easy. Write 7 to 10 steps with 2 or 3 checks that count, and come to the hard part sooner.`
        : hard > easy
          ? `Asked for smaller steps in ${hard} of the last ${felt.length} lessons. Take smaller steps, solve one more example completely and make the first check really easy.`
          : undefined,
    goal: t.goal || c.plan?.about || undefined,
    already_knows: t.background || undefined,
    how_to_teach_them: t.manner || undefined,
    recent_mistakes: mistakes.length ? mistakes : undefined,
    gaps_in_their_code: gaps.length ? gaps : undefined,
    skipped_because_already_known: known.length ? known : undefined,
  };
}
const idea = (t: LessonData) =>
  Lesson.steps(t).findLast(
    (s): s is ExplainCheck => (s as Check).kind === "explain",
  )?.answer;
// What the writer of a lesson can use, and order if it is missing. The first lesson of
// a course is there at once, so no tool is built for it.
const workshop = (
  c: Course,
  row: { id: string; name: string },
  orders = 2,
): ToolOffer => ({
  tools: c.tools,
  library: Library.guides(c),
  find: async (parts, work) =>
    Spots.mark(
      await Library.fill(Courses.get(c.id) ? c.id : c, parts, work),
      work,
      ((Courses.get(c.id) || c).areas || []).flatMap((a) =>
        a.lessons.flatMap((t) => [...Lesson.steps(t), ...Lesson.cards(t)]),
      ),
    ),
  ...(orders && Toolsmith.may(c, row.id)
    ? {
        build: async (order: unknown, work: Work) => {
          await Toolsmith.fulfil(c.id, row, order, work);
          return {
            build: undefined,
            ...workshop(Courses.get(c.id)!, row, orders - 1),
          };
        },
      }
    : {}),
});
async function brief(
  c: Course,
  path: Pick<PlannedPath, "name" | "intro" | "strict">,
  row: PlannedLesson,
): Promise<LessonInput & { reference: string }> {
  const order = c.plan!.paths.flatMap((p) => p.lessons),
    at = order.findIndex((t) => t.id === row.id),
    written = new Map(Courses.lessons(c).map((t) => [t.id, t]));
  const older = Courses.lessons(c).filter(
    (t) => !order.some((o) => o.id === t.id),
  );
  const before = [
    ...older.map((t) => ({ name: t.name })),
    ...order.slice(0, at).map((t) => ({
      name: t.name,
      can: t.can,
      taught:
        (row.needs || []).some((n) => Journey.key(n) === Journey.key(t.name)) &&
        written.has(t.id)
          ? idea(written.get(t.id)!)
          : undefined,
    })),
  ].slice(-24);
  let material: LessonInput["material"] = [],
    figures: Offer | null = null,
    reference = "";
  if (row.from?.length) {
    const texts = new Map<
      string,
      { name: string; rows: ReturnType<typeof Material.passages> } | null
    >();
    for (const [page] of row.from)
      if (!texts.has(page)) {
        const p = c.pages.find((x) => x.id === page);
        texts.set(
          page,
          p
            ? {
                name: p.name,
                rows: Material.passages(await Material.read(p)),
              }
            : null,
        );
      }
    material = row.from
      .map(
        ([page, i]) =>
          texts.get(page) &&
          texts.get(page)!.rows[i] && {
            where:
              texts.get(page)!.name + " · " + texts.get(page)!.rows[i].label,
            text: texts.get(page)!.rows[i].text,
          },
      )
      .filter(Boolean) as LessonInput["material"];
    if (Tutor.sees())
      figures = await Figures.offer(c.pages, row.from).catch(() => null);
    const first = texts.get(row.from[0][0]);
    reference = first?.rows[row.from[0][1]]
      ? first.rows[row.from[0][1]].label
      : "";
  }
  await CodeTask.looked;
  // It was planned because of this. The learner sees the reason, the writer
  // needs what really was in the code.
  const gap = Object.values(c.gaps || {}).find((g) => g.made === row.id);
  return {
    course: c.name,
    goal: c.target?.goal,
    packages: CodeTask.packages(),
    languages: CodeTask.languages(),
    path: { name: path.name, intro: path.intro },
    name: row.name,
    can: row.can,
    why: gap ? [row.why, gap.wrong].filter(Boolean).join(" ") : row.why,
    before,
    after: order.slice(at + 1, at + 6).map((t) => t.name),
    learner: learner(c),
    material,
    ...(figures?.sheet
      ? { originals: figures.figures, sheet: figures.sheet }
      : {}),
    strict: path.strict,
    ...workshop(c, row, before.length && Courses.get(c.id) ? 2 : 0),
    reference,
  };
}
function build(
  row: PlannedLesson,
  reply: Written,
  reference?: string,
): LessonData {
  return {
    id: row.id,
    name: row.name,
    can: row.can,
    ...Lesson.classic(reply.steps),
    steps: reply.steps,
    cards: reply.cards,
    concept: reply.concept,
    aliases: reply.aliases,
    requires: row.needs || [],
    ...(reply.refresher ? { refresher: reply.refresher } : {}),
    ...(row.from?.length
      ? { from: row.from, pageId: row.from[0][0], reference }
      : {}),
    ...(reply.audit.found ? { audit: reply.audit } : {}),
    ...(reply.sources ? { sources: reply.sources } : {}),
  };
}
// Store a lesson at its place in the plan, whatever was written before it.
function place(c: Course, path: PlannedPath, lesson: LessonData): Course {
  const order = path.lessons.map((t) => t.id),
    areas = c.areas || [],
    old = areas.find((a) => a.source === path.id);
  const lessons = [
    ...(old?.lessons || []).filter((t) => t.id !== lesson.id),
    lesson,
  ].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  if (old)
    return {
      ...c,
      areas: areas.map((a) => (a === old ? { ...a, lessons } : a)),
    };
  const all = c.plan!.paths,
    at = all.findIndex((p) => p.id === path.id),
    before = all
      .slice(0, at)
      .findLast((p) => areas.some((a) => a.source === p.id));
  const parent =
    path.parent ||
    areas.find((a) => a.source === before?.id)?.lessons.at(-1)?.id ||
    (at === 0 ? areas.at(-1)?.lessons.at(-1)?.id : "") ||
    "";
  const area = {
    source: path.id,
    planId: c.plan!.device,
    pageId: lesson.pageId,
    goal: c.target?.goal || path.name,
    name: path.name,
    intro: path.intro,
    biome: path.biome,
    parent,
    lessons,
  };
  const rank = new Map(all.map((p, i) => [p.id, i]));
  const mine = [...areas.filter((a) => rank.has(a.source)), area].sort(
    (a, b) => rank.get(a.source)! - rank.get(b.source)!,
  );
  return {
    ...c,
    areas: [...areas.filter((a) => !rank.has(a.source)), ...mine],
  };
}

// --- where to start -----------------------------------------------------------------
// Hard to guess, so a right answer means something.
const telling = (s: any): boolean =>
  s?.type === "check" &&
  !s.guess &&
  ["number", "gap", "order", "sort"].includes(s.kind) &&
  !Lesson.problem(s) &&
  (!["order", "sort"].includes(s.kind) || s.items.length >= 4);
// Three small requests at once are faster than a big one, and a broken reply
// costs only its part. Every question is handed over as soon as a second reader
// has solved it.
interface Asking {
  signal?: AbortSignal;
  onQuestion: (q: PlacementQuestion) => void;
}
async function placement(
  c: Course,
  list: Row[],
  { signal, onQuestion, only }: Asking & { only?: string[] },
) {
  const wantedLessons = only
      ? list.filter((t) => only.includes(t.id) && !t.done).map((t) => t.n)
      : Placement.targets(list),
    groups = [0, 1, 2]
      .map((g) => wantedLessons.filter((_, i) => i % 3 === g))
      .filter((g) => g.length);
  const results = await Promise.allSettled(
    groups.map((about) => ask(c, list, about, { signal, onQuestion })),
  );
  if (results.every((r) => r.status === "rejected")) throw results[0].reason;
}
async function ask(
  c: Course,
  list: Row[],
  about: number[],
  { signal, onQuestion }: Asking,
) {
  let raw = "",
    seen = 0;
  const checks: Promise<void>[] = [];
  const take = (rows: any[]) => {
    for (const row of rows.slice(seen)) {
      seen++;
      const step = tidy({ ...row?.check, type: "check" });
      delete step.hint;
      if (!about.includes(row?.lesson) || !telling(step)) continue;
      const uses = (Array.isArray(row.uses) ? row.uses : []).filter(
        (n: number) => n !== row.lesson && list[n - 1],
      );
      checks.push(
        reader(c.name, [step], { signal, alone: true }).then(({ found }) => {
          if (!found.size) onQuestion({ lesson: row.lesson, uses, step });
        }),
      );
    }
  };
  const value = await Tutor.json(
    {
      ...Prompts.placement({
        goal: c.target?.goal || c.plan?.about,
        background: c.target?.background,
        about,
        lessons: list.map(({ n, name, can, needs }) => ({
          n,
          name,
          can: can || undefined,
          needs: needs.length ? needs : undefined,
        })),
      }),
      kind: "background",
      urgent: true,
      signal,
      title: "Finding the starting point",
      onRepair: () => (raw = ""),
      onJson(delta: string) {
        raw += delta;
        // The last one may still be growing.
        take((Tutor.partial(raw)?.questions || []).slice(0, -1));
      },
    },
    (v) =>
      Array.isArray(v?.questions) ? [] : ["Return the list of questions."],
  );
  take(value.questions);
  const results = await Promise.allSettled(checks),
    failed = results.find((r) => r.status === "rejected");
  if (failed && results.every((r) => r.status === "rejected"))
    throw failed.reason;
}
// Skipped lessons without an entry. They count as learned once it is there.
const bare = (c: Course) =>
  c.plan?.device !== device || c.plan.write === "paused"
    ? []
    : missing(c, true).filter(({ row }) => c.skipped?.[row.id]);
const filling = new Set();
async function fill(courseId: string) {
  const c = Courses.get(courseId)!,
    rows = bare(c).slice(0, 8),
    scope = Progress.scope(),
    k = key(courseId, "entries");
  filling.add(courseId);
  try {
    if (!Courses.room()) throw full();
    const reply = await Tutor.json(
      {
        ...Prompts.entries({
          course: c.name,
          goal: c.target?.goal,
          lessons: rows.map(({ row }, i) => ({
            n: i + 1,
            name: row.name,
            can: row.can,
          })),
        }),
        kind: "write",
        title: "Noting what you know",
      },
      (v) =>
        Array.isArray(v?.entries) && v.entries.length
          ? []
          : ["Return the list of entries."],
    );
    const made = reply.entries
      .map((e: any) => {
        const steps = [
            { type: "text", text: words(e.summary, 1400) },
            tidy({
              type: "check",
              kind: "explain",
              prompt: words(e.ask, 900),
              answer: words(e.summary, 1200),
              points: (e.points || []).slice(0, 4),
            }),
          ],
          check = tidy({ ...e.check, type: "check" });
        return {
          ...rows[e.n - 1],
          steps,
          cards: telling(check) ? [check] : [],
        };
      })
      .filter(
        (e: { row?: PlannedLesson; steps: Step[] }) =>
          e.row && !e.steps.some((s) => Lesson.problem(s)),
      );
    if (!made.length)
      throw Object.assign(Error("No usable entry."), { code: "format" });
    const all = made.flatMap((e: { cards: Check[] }) => e.cards),
      { found } = all.length
        ? await reader(c.name, all, { alone: true })
        : { found: new Map<number, string[]>() };
    const bad = new Set([...found.keys()].map((n) => all[n - 1]));
    if (scope !== Progress.scope() || !Courses.get(courseId)) return;
    Courses.update(courseId, (now) => {
      for (const { path, row, steps, cards } of made)
        if (now.skipped?.[row.id] && !Courses.find(now, row.id))
          now = Placement.settle(
            place(now, path, {
              id: row.id,
              name: row.name,
              can: row.can,
              brief: true,
              ...Lesson.classic(steps),
              steps,
              cards: cards.filter((s: Check) => !bad.has(s)),
              concept: row.name,
              requires: row.needs || [],
              ...(row.from?.length
                ? { from: row.from, pageId: row.from[0][0] }
                : {}),
            }),
            row.id,
          );
      return now;
    });
    trouble.delete(k);
  } catch (error) {
    const count = (trouble.get(k)?.count || 0) + 1;
    trouble.set(k, { count, until: Date.now() + 20000 * 2 ** count });
  } finally {
    filling.delete(courseId);
    tell();
    clearTimeout(timer);
    timer = setTimeout(pump, 300);
  }
}
// New questions for ideas that come back soon, see recall.ts. Somebody else solves
// each of them first. Without a tutor the old questions do.
const stale = (c: Course) =>
  c.plan?.write === "paused"
    ? []
    : Recall.wanted(c)
        .filter((t) => (unlucky.get(key(c.id, t.id)) || 0) < 2)
        .slice(0, 6);
// Ideas for which no question passed. Nobody asks for them without end.
const unlucky = new Map<string, number>();
let asking = false;
async function renew(courseId: string) {
  const c = Courses.get(courseId)!,
    list = stale(c),
    scope = Progress.scope(),
    k = key(courseId, "questions");
  asking = true;
  try {
    if (!Courses.room()) throw full();
    const good = await questions(c, list);
    if (scope !== Progress.scope() || !Courses.get(courseId)) return;
    for (const { id } of list) {
      const own = key(courseId, id);
      if (good.some((x) => x.id === id)) unlucky.delete(own);
      else unlucky.set(own, (unlucky.get(own) || 0) + 1);
    }
    trouble.delete(k);
    if (!good.length) return;
    Courses.update(courseId, (now) =>
      good.reduce((all: Course, x) => Recall.keep(all, x.id, x.step), now),
    );
  } catch (error: any) {
    // What passes by itself, such as a used up limit, does not count.
    const passes = ["limit", "offline", "login", "missing", "full"].includes(
        error.code,
      ),
      count = (trouble.get(k)?.count || 0) + (passes ? 0 : 1);
    trouble.set(k, {
      count,
      until: Date.now() + (passes ? 15 : 2 ** count) * 60000,
    });
  } finally {
    asking = false;
    clearTimeout(timer);
    timer = setTimeout(pump, 300);
  }
}
// The language of its coding task. One without a name is Python.
function programming(t: LessonData) {
  const task = Lesson.steps(t).find((s) => CodeTask.is(s)) as
    { lang?: string } | undefined;
  return task && (task.lang || "python");
}
// A lesson can show a program without asking for one.
const shownIn = (t: LessonData) =>
  programming(t) ||
  (
    Lesson.steps(t).find((s) => (s as { lang?: string }).lang) as
      { lang?: string } | undefined
  )?.lang;
// What a lesson says, without its questions.
const taught = (t: LessonData) =>
  Lesson.steps(t)
    .flatMap((s) =>
      s.type === "text"
        ? [s.text]
        : s.type === "example"
          ? s.steps.map((x) => Lesson.line(x, s.lang))
          : s.type === "check" && !s.guess && s.why
            ? [s.why]
            : [],
    )
    .join("\n");
// The lines of these ideas for the cheat sheet.
async function cheat(
  c: Course,
  list: LessonData[],
  signal?: AbortSignal,
): Promise<{ id: string; entry: Omit<SheetEntry, "time"> }[]> {
  const text = (v: unknown, most: number) =>
      typeof v === "string" && v.trim() && v.length <= most
        ? v.trim()
        : undefined,
    reply = await Tutor.json(
      {
        ...Prompts.cheat(
          c.name,
          list.map((t, i) => ({
            n: i + 1,
            lesson: t.name,
            can: t.can,
            taught: taught(t).slice(0, 3000),
            code: shownIn(t),
            missed: c.evidence?.[t.id]?.findLast((e) => e.confusion)?.confusion,
          })),
        ),
        kind: "background",
        urgent: true,
        title: "Writing your cheat sheet",
        signal,
      },
      (v) =>
        Array.isArray(v?.entries) &&
        v.entries.some((x: any) => text(x?.idea, 600))
          ? []
          : ["Return the list of entries."],
    );
  return reply.entries.flatMap((x: any) => {
    const t = list[x?.n - 1],
      idea = text(x?.idea, 600);
    if (!t || !idea) return [];
    const lang = shownIn(t);
    return [
      {
        id: t.id,
        entry: {
          idea,
          formula: text(x.formula, 500),
          code: lang && text(x.code, 800),
          lang,
          watch: text(x.watch, 400),
        },
      },
    ];
  });
}
// One new question for each of these ideas, those that somebody else could solve.
// For an exam an idea can be on the list twice.
async function questions(
  c: Course,
  list: LessonData[],
  { exam, signal }: { exam?: boolean; signal?: AbortSignal } = {},
): Promise<{ n: number; id: string; step: Check }[]> {
  const reply = await Tutor.json(
      {
        ...Prompts.fresh(
          c.name,
          list.map((t, i) => ({
            n: i + 1,
            lesson: t.name,
            can: t.can,
            taught:
              Lesson.steps(t)
                .flatMap((s) => (s.type === "text" ? [s.text] : []))
                .join("\n")
                .slice(0, 1800) || undefined,
            asked: Recall.asked(c, t).map((x) => x.slice(0, 300)),
            last_kind: Recall.lastKind(c, t),
            missed: c.evidence?.[t.id]?.findLast((e) => e.type === "recall")
              ?.confusion,
            code: programming(t),
          })),
          exam,
        ),
        kind: exam ? "write" : "background",
        // Somebody waits for an exam, but nobody for lessons further ahead.
        urgent: exam,
        title: exam ? "Writing a mock exam" : "Writing new questions",
        signal,
      },
      (v) =>
        Array.isArray(v?.questions) && v.questions.length
          ? []
          : ["Return the list of questions."],
    ),
    seen = new Set<string>(),
    made: { n: number; id: string; step: Check }[] = reply.questions.flatMap(
      (q: any) => {
        const t = list[q?.n - 1],
          step = tidy({ ...q?.check, type: "check" });
        // The question stands on its own, there is nothing to show with it.
        delete step.figure;
        delete step.guess;
        if (
          !t ||
          ["tool", "spot", "label"].includes(step.kind) ||
          step.point ||
          Lesson.problem(step) ||
          Recall.asked(c, t).includes(step.prompt) ||
          seen.has(step.prompt)
        )
          return [];
        seen.add(step.prompt);
        return [{ n: q.n, id: t.id, step: step as Check }];
      },
    ),
    { found } = made.length
      ? await reader(
          c.name,
          made.map((x) => x.step),
          { alone: true, signal },
        )
      : { found: new Map<number, string[]>() };
  return made.filter((_, i) => !found.has(i + 1));
}
// A case that needs the ideas of a path. Somebody else has gone through it, and the app
// has worked out that it can be solved and not at a glance.
async function mystery(
  c: Course,
  path: { name: string; lessons: LessonData[] },
  before: string[],
  {
    signal,
    onStage,
  }: {
    signal?: AbortSignal;
    onStage?: (stage: "test" | "repair") => void;
  } = {},
): Promise<
  Pick<Case, "title" | "story" | "question" | "clues" | "answers" | "ending">
> {
  // A long path gives the ideas that were learned last.
  const list = path.lessons.slice(-8),
    lessons = list.map((t, i) => ({
      n: i + 1,
      lesson: t.name,
      can: t.can,
      taught: taught(t).slice(0, 2600),
    })),
    given = Prompts.mystery({
      course: c.name,
      path: path.name,
      lessons,
      before: before.length ? before : undefined,
    });
  let note = "";
  for (let round = 0; ; round++) {
    const v = await Tutor.json(
        {
          ...given,
          prompt: given.prompt + note,
          kind: "write",
          urgent: true,
          title: "Setting up a case",
          signal,
          repairs: 2,
        },
        Clues.problems,
      ),
      draft = {
        title: v.title.trim(),
        story: v.story.trim(),
        question: v.question.trim(),
        ending: v.ending.trim(),
        clues: v.clues.map((x: any) => ({ look: x.look, shows: x.shows })),
        answers: v.answers.map((a: any) => ({
          text: a.text,
          why: a.why,
          against: [...new Set<number>(a.against)].map((n) => n - 1),
          lesson: list[a.lesson - 1]?.id,
        })),
      } as Pick<
        Case,
        "title" | "story" | "question" | "clues" | "answers" | "ending"
      >;
    onStage?.("test");
    const reply = await Tutor.json(
        {
          ...Prompts.detective({
            story: draft.story,
            question: draft.question,
            clues: draft.clues,
            answers: draft.answers.map((a) => a.text),
            lessons: lessons.map(({ lesson, taught }) => ({ lesson, taught })),
          }),
          kind: "write",
          urgent: true,
          title: "Testing a case",
          signal,
        },
        (r) =>
          Array.isArray(r?.answers) &&
          draft.answers.every((_, i) =>
            r.answers.some(
              (a: any) => a?.n === i + 1 && Array.isArray(a.against),
            ),
          )
            ? []
            : ["Return every answer with its number and its list."],
      ),
      read = draft.answers.map((_, i) =>
        reply.answers
          .find((a: any) => a.n === i + 1)
          .against.map((n: number) => n - 1),
      ),
      doubts = Clues.doubts(draft, read);
    if (!doubts.length) return Clues.shuffled(Clues.agree(draft, read));
    if (round >= 1) throw Error("This case did not work out.");
    onStage?.("repair");
    note =
      "\n\nYour previous case had these problems. Return the complete corrected object.\n- " +
      doubts.join("\n- ") +
      "\nPrevious case:\n" +
      JSON.stringify(v);
  }
}
// Lessons in the making that nobody needs any more.
function drop(courseId: string, ids: string[]) {
  for (const job of jobs.values())
    if (job.course === courseId && ids.includes(job.lesson))
      job.control.abort();
  for (const id of ids) early.get(id)?.control.abort();
}

// --- the queue ------------------------------------------------------------------------
// Nothing about the queue is stored. What is missing follows from the plan, so
// writing continues after a restart without any bookkeeping.
const jobs = new Map<string, Job>(),
  trouble = new Map<string, { count: number; until: number; text?: string }>(),
  // Lessons that go on where they stopped.
  halves = new Set<string>();
let pausedUntil = 0,
  pauseReason = "",
  timer: number | undefined;
const key = (c: string, t: string) => c + "/" + t;
const tell = () => window.dispatchEvent(new Event("writing"));
function missing(c: Course, all = false) {
  const have = new Set(Courses.lessons(c).map((t) => t.id));
  return (c.plan?.paths || []).flatMap((path) =>
    path.lessons
      .filter((t) => !have.has(t.id) && (all || !c.skipped?.[t.id]))
      .map((row) => ({ path, row })),
  );
}
function wanted(c: Course) {
  const open = missing(c);
  if (!open.length || c.plan!.device !== device) return [];
  if (c.plan!.write === "all" && !Placement.running(c.id)) return open;
  if (c.plan!.write === "paused") return [];
  // Until the starting point is known, most of the next lessons may be skipped.
  const ahead = Placement.running(c.id) ? 1 : AHEAD,
    near = new Set(
      Placement.rows(c)
        .filter((t) => !t.done)
        .slice(0, ahead)
        .map((t) => t.id),
    );
  // In the order of the course, so a lesson that has returned comes first.
  return open.filter(({ row }) => near.has(row.id));
}
function pump() {
  clearTimeout(timer);
  if (!Progress || !state) return;
  if (Date.now() < pausedUntil) {
    timer = setTimeout(pump, pausedUntil - Date.now() + 500);
    return;
  }
  if (!Tutor.settled()) return;
  if (!Tutor.ready() || (!navigator.onLine && !courseTutor.offlineCapable()))
    return;
  let next = Infinity;
  for (const c of Courses.all()) {
    const bad = trouble.get(key(c.id, "entries"));
    if (filling.has(c.id) || bad?.count! >= 3 || !bare(c).length) continue;
    if (bad && Date.now() < bad.until) next = Math.min(next, bad.until);
    else fill(c.id);
  }
  for (const c of asking ? [] : Courses.all()) {
    const bad = trouble.get(key(c.id, "questions"));
    if (bad?.count! >= 3 || !stale(c).length) continue;
    if (bad && Date.now() < bad.until) next = Math.min(next, bad.until);
    else {
      renew(c.id);
      break;
    }
  }
  // One drawing request at a time, and not while the learner waits for a lesson.
  for (const c of painting || jobs.size ? [] : Courses.all()) {
    const bad = trouble.get(key(c.id, "pictures"));
    if (bad?.count! >= 3 || !(plain(c).length || uncovered(c))) continue;
    if (bad && Date.now() < bad.until) next = Math.min(next, bad.until);
    else {
      decorate(c.id);
      break;
    }
  }
  for (const c of Courses.all())
    for (const { row } of wanted(c)) {
      if (jobs.size >= Travel.limit()) return;
      const k = key(c.id, row.id),
        bad = trouble.get(k);
      if (jobs.has(k) || bad?.count! >= 3) continue;
      if (bad && Date.now() < bad.until) {
        next = Math.min(next, bad.until);
        continue;
      }
      write(c.id, row.id).catch(() => {});
    }
  if (next < Infinity) timer = setTimeout(pump, next - Date.now() + 100);
}
const full = () =>
  Object.assign(
    Error("Your courses are full. Delete one you no longer need."),
    { code: "full" },
  );
function write(courseId: string, lessonId: string): Promise<void> {
  const k = key(courseId, lessonId);
  if (jobs.has(k)) return jobs.get(k)!.promise!;
  const job: Job = {
    course: courseId,
    lesson: lessonId,
    making: early.get(lessonId)?.making || begun(),
    control: new AbortController(),
  };
  const scope = Progress.scope();
  jobs.set(k, job);
  job.promise = (async () => {
    const c = Courses.get(courseId)!,
      path = c.plan!.paths.find((p) =>
        p.lessons.some((t) => t.id === lessonId),
      )!,
      row = path.lessons.find((t) => t.id === lessonId)!,
      ready = early.get(lessonId);
    if (!Courses.room()) throw full();
    const { reference, ...input } = await brief(c, path, row);
    const reply = await (
      ready ? ready.promise.catch(() => null) : Promise.resolve(null)
    ).then(
      (r: Written | null) =>
        r ||
        resume(c, row, input, {
          signal: job.control.signal,
          ...follow(job.making),
        }),
    );
    early.delete(lessonId);
    if (scope !== Progress.scope() || !Courses.get(courseId)) return;
    openings.set(lessonId, {
      round: job.making.round,
      steps: reply.opening || [],
    });
    try {
      Courses.update(courseId, (now) =>
        Courses.find(now, lessonId) ||
        !now.plan?.paths.some((p) => p.id === path.id)
          ? now
          : Placement.settle(
              place(
                Library.having(now, reply.library),
                now.plan.paths.find((p) => p.id === path.id)!,
                build(row, reply, reference),
              ),
              row.id,
            ),
      );
    } catch {
      // Nothing is written twice only because there was no room for it.
      early.set(lessonId, {
        making: job.making,
        control: job.control,
        promise: Promise.resolve(reply),
      });
      throw full();
    }
    trouble.delete(k);
    halves.delete(k);
    if (reply.cue) cues.set(lessonId, reply.cue);
  })()
    .catch((error) => {
      if (error.code === "cancelled") throw error;
      if (error.kept) halves.add(k);
      const wait = (
        {
          limit: 15,
          offline: 0.5,
          login: 60,
          missing: 60,
          full: 60,
        } as Record<string, number>
      )[error.code];
      if (wait) {
        pausedUntil = Date.now() + wait * 60000;
        pauseReason = Tutor.explainError(error);
      } else {
        const bad = trouble.get(k) || { count: 0 };
        trouble.set(k, {
          count: bad.count + 1,
          until: Date.now() + 20000 * 2 ** bad.count,
          text: Tutor.explainError(error),
        });
      }
      throw error;
    })
    .finally(() => {
      jobs.delete(k);
      tell();
      clearTimeout(timer);
      timer = setTimeout(pump, 300);
    });
  tell();
  return job.promise!;
}
// The first lesson can be written while the learner still looks at the plan.
const early = new Map<
  string,
  { making: Making; control: AbortController; promise: Promise<Written> }
>();
const begun = (): Making => ({
  note: "Writing",
  since: Date.now(),
  steps: 0,
  opening: [],
  round: 0,
});
let rounds = 0;
const follow = (making: Making) => ({
  report(note: string) {
    making.note = note;
    tell();
  },
  onSteps: ((steps, opening) => {
    if (!steps) making.round = ++rounds;
    Object.assign(making, { steps, opening });
    tell();
  }) as OnSteps,
});
// What became of the first steps, for whoever has begun with them already.
const openings = new Map<string, { round: number; steps: (Step | null)[] }>();
function headStart(
  course: Partial<Course> & { name: string },
  outline: Outline,
) {
  const path = outline.paths[0],
    row = path?.lessons[0];
  if (!row || early.has(row.id)) return () => {};
  const control = new AbortController();
  const c = {
    pages: [],
    done: [],
    ...course,
    plan: { paths: [...(course.plan?.paths || []), ...outline.paths] },
  } as Course;
  const making = begun(),
    entry = {
      making,
      control,
      promise: brief(c, path, row).then(({ reference, ...input }) =>
        resume(c, row, input, {
          signal: control.signal,
          ...follow(making),
        }).then((reply) =>
          Courses.get(c.id) ? reply : { ...reply, library: c.library },
        ),
      ),
    };
  entry.promise.catch(() => {});
  early.set(row.id, entry);
  return () => {
    control.abort();
    early.delete(row.id);
  };
}
function retry(courseId: string, lessonId: string) {
  pausedUntil = 0;
  pauseReason = "";
  trouble.delete(key(courseId, lessonId));
  return write(courseId, lessonId);
}
// Drawings are decoration. They come last and may fail without a word. A lesson
// that has none yet, because it is old or the drawing failed, gets one later.
const cues = new Map<string, string>();
let painting = false;
function plain(c: Course) {
  if (c.plan?.write === "paused") return [];
  const list = Courses.lessons(c).filter((t) => !Scenes.own(c, t)),
    at = list.findIndex((t) => !Courses.done(c, t.id));
  // What the learner sees next comes first.
  return at > 0 ? [...list.slice(at), ...list.slice(0, at)] : list;
}
// The picture for the card of the course. One that comes with the app has its own.
const uncovered = (c: Course) =>
  !!c.plan &&
  c.plan.write !== "paused" &&
  Courses.lessons(c).length > 0 &&
  !c.scenery?.[Scenes.COVER];
async function decorate(courseId: string) {
  const course = Courses.get(courseId)!,
    lessons = plain(course).slice(0, 8),
    whole = uncovered(course),
    ids = [...(whole ? [Scenes.COVER] : []), ...lessons.map((t) => t.id)],
    scope = Progress.scope(),
    k = key(courseId, "pictures");
  painting = true;
  try {
    const { pictures } = await Tutor.json(
        {
          ...Prompts.draw([
            ...(whole
              ? [
                  {
                    name: course.name,
                    idea: (course.plan!.about || course.target?.goal)?.slice(
                      0,
                      400,
                    ),
                    whole_course: true,
                  },
                ]
              : []),
            ...lessons.map((t) => ({
              name: t.name,
              idea: t.body?.[0]?.slice(0, 400),
              object: cues.get(t.id),
            })),
          ]),
          kind: "background",
          title: "Drawing for the map",
          repairs: 0,
        },
        (v) => (v?.pictures?.some?.(Scenes.valid) ? [] : ["No valid picture"]),
      ),
      made = ids
        .map((id, i) => [id, pictures[i]])
        .filter(([, scene]) => Scenes.valid(scene));
    if (scope !== Progress.scope() || !Courses.get(courseId)) return;
    Courses.update(courseId, (c) => ({
      ...c,
      scenery: { ...c.scenery, ...Object.fromEntries(made) },
    }));
    for (const [id] of made) cues.delete(id);
    trouble.delete(k);
  } catch {
    const count = (trouble.get(k)?.count || 0) + 1;
    trouble.set(k, { count, until: Date.now() + 20000 * 2 ** count });
  } finally {
    painting = false;
    clearTimeout(timer);
    timer = setTimeout(pump, 300);
  }
}

// --- changing a finished lesson ---------------------------------------------------------
async function rewrite(
  courseId: string,
  lessonId: string,
  wish: string,
  { signal, report }: { signal?: AbortSignal; report: Report },
) {
  const c = Courses.get(courseId)!,
    { area, index, lesson } = Courses.find(c, lessonId)!;
  let source: Partial<LessonInput> = {};
  if (lesson.from?.length) {
    const { material, originals, sheet } = await brief(
      // A course with this one path. An area has what brief() reads of it.
      {
        ...c,
        plan: { paths: [{ ...area, lessons: [lesson] }] },
      } as unknown as Course,
      area,
      lesson,
    ).catch((): Partial<LessonInput> => ({}));
    source = { material, originals, sheet };
  }
  const reply = await compose(
    {
      course: c.name,
      packages: CodeTask.packages(),
      languages: CodeTask.languages(),
      goal: c.target?.goal,
      path: { name: area.name },
      name: lesson.name,
      can: lesson.can || "explain and use the idea of this lesson",
      before: area.lessons.slice(0, index).map((t) => ({ name: t.name })),
      after: area.lessons.slice(index + 1, index + 5).map((t) => t.name),
      learner: learner(c),
      material: source.material || [],
      originals: source.originals,
      sheet: source.sheet,
      ...workshop(c, lesson),
      previous: {
        steps: Figures.number(Lesson.steps(lesson), source.originals),
      },
      wish,
    },
    {
      signal,
      report,
      onSteps: (n: number) => n && report(tr`Writing · step ${n}`),
    },
  );
  const next = {
    ...lesson,
    ...Lesson.classic(reply.steps),
    steps: reply.steps,
    cards: reply.cards,
    ...(reply.audit.found ? { audit: reply.audit } : {}),
    ...(reply.sources ? { sources: reply.sources } : {}),
  };
  Courses.update(courseId, (now) => Courses.replace(now, next));
}
// One or two smaller steps for somebody who is stuck in a lesson right now.
// The question among them is solved a second time while the learner reads.
async function smaller(
  c: Course,
  lesson: LessonData,
  { seen, next, wrong }: { seen: Step[]; next: Step[]; wrong?: unknown[] },
  { signal }: { signal: AbortSignal },
) {
  const usable = (v: Reply): Step[] => {
    const steps = stepsOf(v).filter((s) => !Lesson.problem(s)),
      at = steps.findIndex((s) => s.type === "check" && !s.guess);
    return at < 0 ? steps.slice(0, 3) : steps.slice(0, Math.min(at, 3) + 1);
  };
  const value = await Tutor.json(
      {
        ...Prompts.smaller({
          course: c.name,
          lesson: { name: lesson.name, can: lesson.can },
          learner: learner(c),
          seen: seen.slice(-8),
          next,
          wrong,
        }),
        kind: "chat",
        urgent: true,
        signal,
        title: "Finding a smaller step",
      },
      (v) =>
        usable(v)[0] && usable(v)[0].type !== "check"
          ? []
          : ["Start with a text, figure or example step, then one check."],
    ),
    steps = usable(value),
    test = steps.at(-1)!.type === "check" ? steps.at(-1) : null;
  return {
    steps,
    checked: test
      ? reader(lesson.name, steps, { signal }).then(
          ({ found }) => !found.has(steps.length),
          () => true,
        )
      : Promise.resolve(true),
  };
}
function mode(courseId: string, write: WriteMode) {
  pausedUntil = 0;
  Courses.update(courseId, (c) => ({
    ...c,
    plan: { ...c.plan!, write, device },
  }));
  if (write === "paused")
    for (const job of jobs.values())
      if (job.course === courseId) job.control.abort();
  pump();
}
function status(courseId: string, lessonId: string): Status {
  const k = key(courseId, lessonId),
    job = jobs.get(k);
  if (job) return { state: "writing", ...job.making };
  const bad = trouble.get(k);
  const kept = halves.has(k);
  if (bad?.count! >= 3) return { state: "failed", note: bad!.text, kept };
  if (Date.now() < pausedUntil)
    return { state: "waiting", note: pauseReason, kept };
  // After one or two failures it is tried again by itself in a moment.
  return { state: "planned", note: bad?.text };
}
// The next lesson, if Pip is writing it right now. It can be opened already.
function coming(c: Course) {
  const next = Placement.rows(c).find((t) => !t.done && !c.skipped?.[t.id]);
  return next && jobs.has(key(c.id, next.id)) ? next : undefined;
}
window.addEventListener("online", () => {
  pausedUntil = 0;
  pump();
});
window.addEventListener("tutorChanged", () => {
  pausedUntil = 0;
  pump();
});
// Other ideas come back tomorrow, and they may need a new question.
window.addEventListener("newday", pump);
Courses.onChange(() => {
  clearTimeout(timer);
  // Deleting a course makes room again.
  if (/ full\./.test(pauseReason) && Courses.room()) {
    pausedUntil = 0;
    pauseReason = "";
  }
  timer = setTimeout(pump, 400);
});
export const Writer = {
  seek,
  plan,
  adopt,
  write,
  retry,
  rewrite,
  smaller,
  headStart,
  questions,
  cheat,
  mystery,
  placement,
  drop,
  mode,
  status,
  opening: (lessonId: string) => openings.get(lessonId),
  coming,
  missing,
  pump,
  compose,
  disagrees,
  checkPlan,
  busy: (id: string) => [...jobs.values()].some((j) => j.course === id),
  paused: () => (Date.now() < pausedUntil ? pauseReason : ""),
  mine: (c: Course) => c.plan?.device === device,
  place,
};
