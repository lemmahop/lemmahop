// Practice whenever somebody wants it: a round of questions about a path or about what
// is shaky, or a mock exam. The exam has a time limit and new questions, says nothing
// until it is handed in, and then goes through every answer.
import { App } from "./app.ts";
import { Blocks } from "./blocks.ts";
import { languageOf } from "./code.ts";
import { Courses } from "./courses.ts";
import { $, h, icon, math } from "./dom.ts";
import { Journey } from "./journey.ts";
import { Languages } from "./languages.ts";
import { Lesson } from "./lesson.ts";
import { Marks } from "./marks.ts";
import { Memory } from "./memory.ts";
import { Objection } from "./objection.ts";
import type { Answer } from "./objection.ts";
import { Player } from "./player.ts";
import { Progress } from "./progress.ts";
import { Recall } from "./recall.ts";
import { Session } from "./session.ts";
import { CodeTask } from "./task.ts";
import { Tutor } from "./tutor.ts";
import { tr, Words } from "./words.ts";
import { Writer } from "./writer.ts";
import type {
  Check,
  Course,
  Grade,
  LessonData,
  MemoryRecord,
} from "./types.ts";

interface Question {
  id: string;
  step: Check;
  // It was on the page, and something was answered.
  seen?: boolean;
  answer?: Answer;
  // How much of it is right, from 0 to 1. Null: the learner compares it.
  share?: number | null;
  says?: string;
}
interface Sheet {
  course: string;
  time: number;
  minutes: number;
  at: number;
  items: Question[];
  // When it was handed in, and what was known about each idea before.
  handed?: number;
  before?: Record<string, { m: MemoryRecord | null; time: number }>;
}
interface Job {
  control: AbortController;
  done: number;
  all: number;
}
const page = $("#exam"),
  jobs = new Map<string, Job>(),
  failed = new Map<string, string>(),
  // What was chosen on the page, by course.
  wishes = new Map<string, Wish>();
interface Wish {
  // The paths that are left out.
  without: Set<string>;
  shaky: boolean;
  count: number;
  // Null: what fits the number of questions.
  minutes: number | null;
}
let id: string = null!,
  marking = false;
const PER = 3, // questions about one idea
  SOLID = 0.75; // from here on an answer counts as known

// --- which ideas ----------------------------------------------------------------------
interface Idea {
  lesson: LessonData;
  path: string;
  recall: number;
  shaky: boolean;
}
const usable = (s: Check) =>
  s.kind !== "tool" &&
  !s.guess &&
  CodeTask.possible(s) &&
  (s.kind !== "explain" || Tutor.ready());
function ideas(c: Course, now = Date.now()): Idea[] {
  return Courses.areas(c).flatMap((a) =>
    a.lessons
      .filter((t) => Courses.done(c, t.id) && Lesson.cards(t).some(usable))
      .map((lesson) => {
        const recall = Memory.recall(Memory.get(c, lesson.id), now),
          last = c.evidence?.[lesson.id]?.findLast((e) => e.type === "recall");
        return {
          lesson,
          path: a.source,
          recall,
          shaky: last?.result === false || recall < 0.9,
        };
      }),
  );
}
const wish = (c: Course) => {
  if (!wishes.has(c.id))
    wishes.set(c.id, {
      without: new Set(),
      shaky: false,
      count: 10,
      minutes: null,
    });
  return wishes.get(c.id)!;
};
const chosen = (all: Idea[], w: Wish) =>
  all
    .filter((x) => !w.without.has(x.path) && (!w.shaky || x.shaky))
    .sort((a, b) => a.recall - b.recall);
// Every idea once before one comes twice, the weakest first.
const spread = (list: Idea[], count: number) =>
  Array.from({ length: Math.min(count, list.length * PER) }, (_, i) => {
    return list[i % list.length].lesson;
  });
// Requests of six questions at most. Those about the same idea belong into the same
// one, otherwise nobody notices that two are alike.
function batches(list: LessonData[], most = 6) {
  const parts: LessonData[][] = [];
  for (const id of new Set(list.map((t) => t.id))) {
    const same = list.filter((t) => t.id === id),
      room = parts.find((p) => p.length + same.length <= most);
    if (room) room.push(...same);
    else parts.push(same);
  }
  return parts;
}
const shuffle = <T>(list: T[]) =>
  list
    .map((x) => [Math.random(), x] as const)
    .sort((a, b) => a[0] - b[0])
    .map(([, x]) => x);

// --- the sheet ------------------------------------------------------------------------
const key = (course: string) =>
  "lemmahop-exam:" + Progress.scope() + ":" + course;
let open: Sheet | null = null;
function sheet(course: string): Sheet | null {
  if (open?.course === course) return open;
  try {
    const old = JSON.parse(localStorage.getItem(key(course)) || "null");
    return Array.isArray(old?.items) && old.items.length ? old : null;
  } catch {
    return null;
  }
}
function save() {
  if (!open) return;
  try {
    localStorage.setItem(key(open.course), JSON.stringify(open));
  } catch {}
}
const ends = (x: Sheet) => (x.minutes ? x.time + x.minutes * 60000 : Infinity);
// A question of the lesson for each idea without a new one.
function stock(c: Course, t: LessonData, used: Set<string>): Check | null {
  const first = Recall.next(c, t)?.step,
    all = [...(first ? [first] : []), ...Lesson.cards(t)].filter(
      (s) => usable(s) && !used.has(s.prompt),
    );
  return all[0] || null;
}
async function compose(course: string, w: Wish) {
  const c = Courses.get(course)!,
    parts = batches(spread(chosen(ideas(c), w), w.count)),
    list = parts.flat(),
    scope = Progress.scope(),
    job: Job = { control: new AbortController(), done: 0, all: list.length };
  jobs.set(course, job);
  failed.delete(course);
  redraw(course);
  const items: (Question | null)[] = list.map(() => null);
  let trouble: unknown = null;
  if (Tutor.ready()) {
    await Promise.all(
      parts.map(async (some, n) => {
        const from = parts.slice(0, n).flat().length;
        try {
          for (const q of await Writer.questions(c, some, {
            exam: true,
            signal: job.control.signal,
          }))
            if (usable(q.step))
              items[from + q.n - 1] ??= { id: q.id, step: q.step };
        } catch (e) {
          trouble = e;
        }
        job.done += some.length;
        redraw(course);
      }),
    );
  }
  jobs.delete(course);
  if (job.control.signal.aborted || scope !== Progress.scope())
    return redraw(course);
  const used = new Set(items.flatMap((x) => (x ? [x.step.prompt] : [])));
  list.forEach((t, i) => {
    const step = items[i] ? null : stock(c, t, used);
    if (!step) return;
    used.add(step.prompt);
    items[i] = { id: t.id, step };
  });
  const ready = shuffle(items.filter((x) => !!x));
  if (!ready.length || !Courses.get(course)) {
    failed.set(
      course,
      trouble
        ? Tutor.explainError(trouble as any)
        : tr("There are no questions about these ideas yet."),
    );
    return redraw(course);
  }
  const next: Sheet = {
    course,
    // The clock starts when the first question is on the page.
    time: 0,
    minutes: w.minutes ?? fitting(ready.length),
    at: 0,
    items: ready,
  };
  controls.clear();
  open = next;
  save();
  if (App.view() === "exam" && id === course) return redraw(course);
  App.toast(tr`Your mock exam in “${c.name}” is ready`, {
    label: tr("Open"),
    run: () => App.go("exam", { course }),
  });
}

// --- answering ------------------------------------------------------------------------
type Control = ReturnType<typeof Player.control>;
const controls = new Map<Question, Control>();
const packed = (q: Question) =>
  q.answer === undefined
    ? null
    : typeof q.answer === "object"
      ? JSON.stringify(q.answer)
      : String(q.answer);
function control(q: Question): Control {
  let item = controls.get(q);
  if (item) return item;
  const { step: s } = q,
    c = Courses.get(open!.course),
    t = c && Courses.find(c, q.id)?.lesson,
    lang = t ? languageOf(Lesson.steps(t)) : "",
    note = () => {
      const now = item!.answer?.();
      q.answer = item!.empty?.() || blank(s, now) ? undefined : now;
      save();
      numbers();
    };
  item = Player.control(
    s.kind === "gap"
      ? { ...s, ...Player.codeGap(s) }
      : // An exam wants an answer in own words.
        s.kind === "explain"
        ? { ...s, claims: undefined }
        : s,
    (answer) => {
      if (s.kind === "choice") {
        q.answer = answer;
        item!.show("guess", answer);
        save();
        numbers();
      } else if (s.kind === "code") tryOut(q, answer as string);
      else go(open!.at + 1);
    },
    note,
    packed(q),
    lang && Languages.id(lang),
  );
  controls.set(q, item);
  return item;
}
function blank(s: Check, answer: unknown) {
  return s.kind === "sort" || s.kind === "label"
    ? (answer as unknown[]).every((x) => x == null)
    : s.kind === "spot"
      ? !(answer as unknown[]).length
      : typeof answer === "string" &&
        (!answer.trim() ||
          (s.kind === "code" && answer.trim() === s.starter.trim()));
}
// Running the program is allowed. It shows the examples of the task and no more.
const runs = new WeakMap<Question, HTMLElement>();
async function tryOut(q: Question, code: string) {
  if (q.step.kind !== "code") return;
  const out = runs.get(q)!,
    s = { ...q.step, tests: CodeTask.open(q.step) };
  out.replaceChildren(
    h(
      "small",
      { role: "status" },
      tr`${Languages.of(s)!.name} runs your code.`,
    ),
  );
  const r = await CodeTask.run(s, code);
  out.replaceChildren(
    ...(r.sorry || r.unavailable
      ? [h("small", r.sorry || "This does not run here.")]
      : Player.outcome(s, r)),
  );
}
const clock = h("strong.clock", { role: "timer" }),
  dots = h("div.sheet"),
  place = h("div.check"),
  steps = h("div.actions");
let ticking: number | undefined;
function tick() {
  clearTimeout(ticking);
  if (!open || open.handed || !open.time) return;
  const left = ends(open) - Date.now();
  if (left <= 0) {
    App.view() === "exam" ||
      App.toast(tr("The time of your mock exam is over. It was handed in."));
    return void handIn();
  }
  const s = Math.ceil(left / 1000),
    two = (n: number) => String(n).padStart(2, "0");
  clock.textContent = Number.isFinite(left)
    ? Math.floor(s / 60) + ":" + two(s % 60)
    : tr("No time limit");
  clock.classList.toggle("late", left < 120000);
  ticking = setTimeout(tick, Number.isFinite(left) ? 1000 : 60000);
}
function numbers() {
  if (!open) return;
  dots.replaceChildren(
    ...open.items.map((q, i) =>
      h(
        "button",
        {
          "aria-label": tr`Question ${i + 1}, ${q.answer === undefined ? tr("open") : tr("answered")}`,
          "aria-current": i === open!.at ? "step" : null,
          data: { state: q.answer === undefined ? "open" : "answered" },
          onclick: () => go(i),
        },
        String(i + 1),
      ),
    ),
  );
}
function go(at: number) {
  const x = open!;
  x.at = Math.min(Math.max(at, 0), x.items.length - 1);
  save();
  numbers();
  question();
}
function question() {
  const x = open!,
    q = x.items[x.at],
    s = q.step,
    item = control(q);
  q.seen = true;
  if (!runs.has(q)) runs.set(q, h("div"));
  place.replaceChildren(
    h("small.kind", Player.kinds[s.kind]),
    ...(s.figure ? [Marks.above(s)].filter((x) => !!x) : []),
    item.prompt || h("div.prompt", Blocks.prose(s.prompt)),
    ...(Lesson.program(s)
      ? [
          Blocks.render({
            type: "figure",
            kind: "code",
            code: s.code!,
            lang: s.lang,
          })!,
        ]
      : []),
    item.el,
    ...(s.kind === "code"
      ? [
          h(
            "button",
            { onclick: () => tryOut(q, item.answer!() as string) },
            "Run",
          ),
        ]
      : []),
    runs.get(q)!,
  );
  const last = x.at === x.items.length - 1;
  steps.replaceChildren(
    h(
      "button.quiet",
      { disabled: !x.at, onclick: () => go(x.at - 1) },
      "Previous",
    ),
    last
      ? h("button.primary", { onclick: ask }, "Hand in")
      : h("button.primary", { onclick: () => go(x.at + 1) }, "Next question"),
    ...(last ? [] : [h("button.quiet", { onclick: ask }, "Hand in")]),
  );
  if (matchMedia("(pointer: fine)").matches) item.focus?.();
}
async function ask() {
  const missing = open!.items.filter((q) => q.answer === undefined).length;
  if (
    missing &&
    !(await App.confirm({
      title: tr("Hand in?"),
      text:
        missing === 1
          ? tr("One question is still open.")
          : tr`${missing} questions are still open.`,
      action: tr("Hand in"),
      other: tr("Go on"),
    }))
  )
    return;
  handIn();
}

// --- marking --------------------------------------------------------------------------
async function mark(q: Question) {
  const { step: s, answer } = q;
  if (answer === undefined) return void (q.share = 0);
  if (s.kind === "explain")
    try {
      const v = await Tutor.judge(s, String(answer));
      q.share = v.points.filter(Boolean).length / (v.points.length || 1);
      q.says = v.feedback;
    } catch {
      q.share = null;
    }
  else if (s.kind === "code") {
    const r = await CodeTask.run(s, String(answer));
    q.share = r.sorry || r.unavailable ? null : +!!r.passed;
    if (!r.passed) q.says = r.error ? CodeTask.explain(r.error, s) : undefined;
  } else {
    const r = Lesson.grade(s, answer);
    q.share = +!!r.right;
    if (!r.right && !r.invalid) q.says = r.why;
  }
}
// What the answers about one idea say together. Null if there were none.
function judged(x: Sheet, idea: string): Grade | null {
  const shares = x.items
    .filter((q) => q.id === idea && q.answer !== undefined && q.share != null)
    .map((q) => q.share!);
  if (!shares.length) return null;
  const mean = shares.reduce((a, b) => a + b, 0) / shares.length;
  return mean >= SOLID ? Memory.GOOD : mean >= 0.5 ? Memory.HARD : Memory.AGAIN;
}
const points = (x: Sheet) => x.items.reduce((n, q) => n + (q.share || 0), 0);
async function handIn() {
  const x = open;
  if (!x || x.handed || marking) return;
  marking = true;
  redraw(x.course);
  try {
    await Promise.all(x.items.map(mark));
  } finally {
    marking = false;
  }
  if (open !== x || !Courses.get(x.course)) return;
  x.handed = Math.min(Date.now(), ends(x));
  x.before = {};
  for (const idea of new Set(x.items.map((q) => q.id))) {
    const g = judged(x, idea);
    if (!g) continue;
    const c = Courses.get(x.course)!,
      right = g > Memory.AGAIN;
    x.before[idea] = { m: Memory.get(c, idea), time: 0 };
    Courses.update(x.course, (c) =>
      Journey.record(
        right && Memory.today(c, idea) ? c : Memory.rate(c, idea, g),
        idea,
        right,
        "recall",
        undefined,
        x.items.find((q) => q.id === idea && q.share === 0)?.says,
        { g, q: "exam" },
      ),
    );
    x.before[idea].time =
      Courses.get(x.course)!.evidence?.[idea]?.at(-1)?.time || 0;
  }
  note(x);
  save();
  controls.clear();
  redraw(x.course);
}
// The result stays with the course, so that the next one can be compared.
const note = (x: Sheet) =>
  Courses.update(x.course, (c) => ({
    ...c,
    exams: [
      ...(c.exams || []).filter((e) => e.time !== x.time),
      {
        time: x.time,
        n: x.items.length,
        k: Math.round(points(x) * 10) / 10,
        spent: x.handed! - x.time,
      },
    ]
      .sort((a, b) => a.time - b.time)
      .slice(-20),
  }));
// An answer was right after all, or the learner compared it. Then the idea gets
// another mark, as long as nothing else has happened to it since.
function regrade(x: Sheet, q: Question, share: number) {
  q.share = share;
  note(x);
  const old = x.before?.[q.id],
    g = judged(x, q.id);
  if (g)
    Courses.update(x.course, (c) => {
      const all = c.evidence?.[q.id] || [],
        event = all.at(-1);
      if (old && (event?.q !== "exam" || event.time !== old.time)) return c;
      const time = old?.time || Date.now(),
        memory = { ...c.memory };
      if (old) {
        if (old.m) memory[q.id] = old.m;
        else delete memory[q.id];
      }
      return {
        ...Memory.rate({ ...c, memory }, q.id, g, time),
        evidence: {
          ...c.evidence,
          [q.id]: [
            ...(old ? all.slice(0, -1) : all),
            {
              time,
              type: "recall" as const,
              result: g > Memory.AGAIN,
              g,
              q: "exam",
            },
          ],
        },
      };
    });
  if (g && !old) (x.before ||= {})[q.id] = { m: null, time: 0 };
  if (g && !old)
    x.before![q.id].time =
      Courses.get(x.course)!.evidence?.[q.id]?.at(-1)?.time || 0;
  save();
}

// --- the page -------------------------------------------------------------------------
// About a minute and a half for a question, in steps that somebody would choose.
const TIMES = [10, 15, 20, 30, 45, 60, 90, 120];
const fitting = (count: number) =>
  TIMES.find((m) => m >= count * 1.5) || TIMES.at(-1)!;
const amount = (n: number) =>
  n.toLocaleString(Words.locale, { maximumFractionDigits: 1 });
function setup(c: Course) {
  const all = ideas(c),
    w = wish(c),
    paths = Courses.areas(c).filter((a) =>
      all.some((x) => x.path === a.source),
    ),
    list = chosen(all, w),
    old = sheet(c.id),
    most = list.length * PER,
    counts = [5, 10, 15, 20, 30].filter((n) => n < most),
    count = Math.min(w.count, most),
    again = () => redraw(c.id);
  if (!all.length)
    return [
      h("h1", "Practise"),
      h("p.lead", "Learn a lesson first. Then you can practise it here."),
      h(
        "button.primary",
        { onclick: () => App.go("course", { id: c.id }) },
        "Back to the map",
      ),
    ];
  const tick = (checked: boolean, change: () => void, ...what: any[]) =>
      h(
        "label.tick",
        h("input", {
          type: "checkbox",
          checked,
          onchange() {
            change();
            again();
          },
        }),
        h("span", what),
      ),
    shaky = all.filter((x) => x.shaky).length,
    size = h(
      "select",
      {
        onchange(e) {
          w.count = Number((e.currentTarget as HTMLSelectElement).value);
          again();
        },
      },
      [...counts, ...(most <= 30 ? [most] : [])].map((n) =>
        h("option", { value: n }, tr`${n} questions`),
      ),
    ),
    time = h(
      "select",
      {
        onchange(e) {
          w.minutes = Number((e.currentTarget as HTMLSelectElement).value);
        },
      },
      TIMES.map((n) => h("option", { value: n }, tr`${n} minutes`)),
      h("option", { value: 0 }, "No time limit"),
    );
  size.value = String(counts.includes(count) ? count : Math.min(most, 30));
  time.value = String(w.minutes ?? fitting(count));
  const past = c.exams || [];
  return [
    h("h1", "Practise"),
    h("p.lead", "Choose what you want to practise, a round or a mock exam."),
    (paths.length > 1 || (shaky > 0 && shaky < all.length)) &&
      h(
        "fieldset.what",
        h("legend", "What is it about?"),
        paths.length > 1 &&
          paths.map((a) =>
            tick(
              !w.without.has(a.source),
              () =>
                w.without.has(a.source)
                  ? w.without.delete(a.source)
                  : w.without.add(a.source),
              math("strong", a.name),
              h(
                "small",
                tr`${all.filter((x) => x.path === a.source).length} learned`,
              ),
            ),
          ),
        shaky > 0 &&
          shaky < all.length &&
          tick(
            w.shaky,
            () => (w.shaky = !w.shaky),
            h("strong", "Only what is shaky"),
            h(
              "small",
              tr`${shaky} that you missed the last time or would soon forget`,
            ),
          ),
      ),
    failed.has(c.id) && h("div.notice", { role: "status" }, failed.get(c.id)!),
    h(
      "div.ways",
      h(
        "section.panel",
        icon("refresh"),
        h("h2", "A round of practice"),
        h(
          "p",
          "One question after the other. After each one you see what was right and why.",
        ),
        h(
          "button",
          {
            disabled: !list.length,
            onclick: () =>
              App.go("lesson", {
                recall: Session.mix(
                  list.slice(0, 10).map((x) => ({
                    course: c.id,
                    path: x.path,
                    lesson: x.lesson.id,
                    recall: x.recall,
                  })),
                ),
                practice: true,
                back: c.id,
              }),
          },
          tr`Practise ${Math.min(10, list.length)} ideas`,
        ),
      ),
      h(
        "section.panel",
        icon("calendar"),
        h("h2", "A mock exam"),
        h(
          "p",
          Tutor.ready()
            ? "Pip writes new questions. The clock runs, and you see the result after you hand it in."
            : "The clock runs, and you see the result after you hand it in. Without a tutor the questions come from your lessons.",
        ),
        old?.handed === undefined && old
          ? [
              h(
                "button.primary",
                {
                  onclick() {
                    open = old;
                    redraw(c.id);
                  },
                },
                "Go on with your exam",
              ),
            ]
          : [
              h(
                "div.fields",
                h("label.field", "Length", size),
                h("label.field", "Time", time),
              ),
              h(
                "button.primary",
                {
                  disabled: !list.length,
                  onclick: () => compose(c.id, { ...w, count }),
                },
                Tutor.ready() ? "Write the exam" : "Start the exam",
              ),
            ],
      ),
    ),
    past.length > 0 && [
      h("h2", "Your mock exams"),
      h(
        "div.past",
        past
          .slice(-6)
          .reverse()
          .map((e) => {
            const row: any[] = [
              h("strong", tr`${amount(e.k)} of ${e.n}`),
              bar(e.k / e.n),
              h(
                "small",
                new Date(e.time).toLocaleDateString(Words.locale, {
                  day: "numeric",
                  month: "long",
                }),
              ),
            ];
            return old?.handed && old.time === e.time
              ? h(
                  "button.pastRow",
                  {
                    onclick() {
                      open = old;
                      redraw(c.id);
                    },
                  },
                  row,
                )
              : h("div.pastRow", row);
          }),
      ),
    ],
  ];
}
const bar = (share: number) =>
  h(
    "span.share",
    { "aria-hidden": "true" },
    h("i", { style: `width:${Math.round(share * 100)}%` }),
  );
function waiting(job: Job, c: Course) {
  return [
    h("h1", "Your mock exam"),
    h(
      "div.feedback.plain",
      { role: "status" },
      h("span.thinking", h("i"), h("i"), h("i")),
      h(
        "div",
        h("strong", tr`Pip writes ${job.all} questions`),
        h(
          "p",
          job.done
            ? tr`${job.done} of ${job.all} are ready. Each one is solved once more before you get it.`
            : "Each one is solved once more before you get it. You can leave this page, Pip tells you when it is ready.",
        ),
      ),
    ),
    h(
      "button.quiet",
      {
        onclick() {
          job.control.abort();
          jobs.delete(c.id);
          redraw(c.id);
        },
      },
      "Stop",
    ),
  ];
}
function ready(x: Sheet) {
  return [
    h("h1", "Your mock exam is ready"),
    h(
      "p.lead",
      x.minutes
        ? tr`${x.items.length} questions, ${x.minutes} minutes. You can go back and change your answers until you hand it in.`
        : tr`${x.items.length} questions, no time limit. You can go back and change your answers until you hand it in.`,
    ),
    h("p", "Put your notes away. Then it shows you what you really know."),
    h(
      "div.actions",
      h(
        "button.primary",
        {
          onclick() {
            x.time = Date.now();
            save();
            redraw(x.course);
          },
        },
        "Start",
      ),
      h(
        "button.quiet",
        {
          onclick() {
            forget(x);
            redraw(x.course);
          },
        },
        "Discard",
      ),
    ),
  ];
}
function forget(x: Sheet) {
  try {
    localStorage.removeItem(key(x.course));
  } catch {}
  open = null;
}
function review(x: Sheet, c: Course) {
  const got = points(x),
    missed = x.items.filter((q) => q.share != null && q.share < SOLID),
    past = (c.exams || []).filter((e) => e.time < x.time).at(-1),
    spent = Math.max(1, Math.round((x.handed! - x.time) / 60000)),
    share = got / x.items.length,
    paths = Courses.areas(c)
      .map((a) => ({
        name: a.name,
        items: x.items.filter((q) => a.lessons.some((t) => t.id === q.id)),
      }))
      .filter((p) => p.items.length),
    weak = [...new Set(missed.map((q) => q.id))].filter((t) =>
      Courses.find(c, t),
    );
  return [
    h("h1", tr`${amount(got)} of ${x.items.length} right`),
    h(
      "p.lead",
      spent === 1 ? "You needed a minute." : tr`You needed ${spent} minutes.`,
      past
        ? " " +
            (past.k / past.n < share - 0.02
              ? tr`The last time it was ${amount(past.k)} of ${past.n}, so it goes up.`
              : tr`The last time it was ${amount(past.k)} of ${past.n}.`)
        : "",
    ),
    paths.length > 1 &&
      h(
        "div.past",
        paths.map((p) => {
          const k = p.items.reduce((n, q) => n + (q.share || 0), 0);
          return h(
            "div.pastRow",
            math("span", p.name),
            bar(k / p.items.length),
            h("small", tr`${amount(k)} of ${p.items.length}`),
          );
        }),
      ),
    h(
      "div.actions",
      weak.length > 0 &&
        h(
          "button.primary",
          {
            onclick: () =>
              App.go("lesson", {
                recall: weak.map((lesson) => ({ course: c.id, lesson })),
                practice: true,
                back: c.id,
              }),
          },
          "Practise what you missed",
        ),
      h(
        "button" + (weak.length ? "" : ".primary"),
        {
          onclick() {
            setting = true;
            redraw(c.id);
          },
        },
        "Another exam",
      ),
    ),
    h("h2", "Your answers"),
    ...x.items.map((q, i) => answered(x, c, q, i)),
  ];
}
function answered(x: Sheet, c: Course, q: Question, i: number) {
  const s = q.step,
    t = Courses.find(c, q.id)?.lesson,
    state =
      q.share == null
        ? "open"
        : q.share >= SOLID
          ? "right"
          : q.share > 0
            ? "part"
            : "wrong",
    solution: any =
      s.kind === "code"
        ? Blocks.render({
            type: "figure",
            kind: "code",
            code: s.solution,
            lang: s.lang,
          })
        : s.kind === "order"
          ? h(
              "ol",
              s.items.map((v) => h("li", math("span", v))),
            )
          : s.kind === "sort"
            ? h(
                "ul",
                s.items.map((v) =>
                  h("li", math("span", v.text + ": " + s.bins[v.bin])),
                ),
              )
            : Blocks.prose(Player.short(s)),
    own: any =
      q.answer === undefined
        ? h("p", "You left it open.")
        : s.kind === "code"
          ? Blocks.render({
              type: "figure",
              kind: "code",
              code: String(q.answer),
              lang: s.lang,
            })
          : s.kind === "order"
            ? h(
                "ol",
                (q.answer as number[]).map((n) =>
                  h("li", math("span", s.items[n])),
                ),
              )
            : s.kind === "explain"
              ? Blocks.prose(String(q.answer))
              : math("p", Objection.said(s, q.answer)),
    settle = (share: number) => () => {
      regrade(x, q, share);
      redraw(c.id);
    };
  return h(
    "details.answered",
    { open: state !== "right", data: { state } },
    h(
      "summary",
      h(
        "span.mark",
        {
          "aria-label": {
            right: tr("right"),
            wrong: tr("wrong"),
            part: tr("partly right"),
            open: tr("not marked yet"),
          }[state],
        },
        { right: "✓", wrong: "✕", part: "½", open: "?" }[state],
      ),
      h("span", i + 1 + ". ", math("span", t?.name || "")),
    ),
    h(
      "div.body",
      ...(s.figure ? [Marks.solved(s) || Blocks.render(s.figure)!] : []),
      Blocks.prose(s.prompt.replace("___", "…")),
      ...(s.code && (s.kind === "gap" || Lesson.program(s))
        ? [
            Blocks.render({
              type: "figure",
              kind: "code",
              code: s.code,
              lang: s.lang,
            })!,
          ]
        : []),
      h("h3", "Your answer"),
      own,
      q.says && Blocks.prose(tr(q.says)),
      state !== "right" || s.kind === "explain"
        ? [h("h3", "The answer"), solution]
        : null,
      s.why && Blocks.prose(s.why),
      q.share == null &&
        h(
          "div.actions",
          h("small", "Compare the two. Did you have it?"),
          h("button", { onclick: settle(1) }, "Yes"),
          h("button", { onclick: settle(0.5) }, "Partly"),
          h("button", { onclick: settle(0) }, "No"),
        ),
      state === "wrong" &&
        t &&
        q.answer !== undefined &&
        Objection.possible(s) &&
        Player.protest({
          course: c.id,
          lesson: t,
          step: s,
          answer: q.answer,
          here: () => App.view() === "exam" && open === x,
          acquit() {
            regrade(x, q, 1);
          },
        }),
      t &&
        h(
          "button.link",
          { onclick: () => Player.peek(c.id, t.id) },
          "Read the lesson",
        ),
    ),
  );
}
let setting = false;
function draw(c: Course) {
  const job = jobs.get(c.id),
    x = open?.course === c.id && !setting ? open : null;
  page.classList.toggle("running", !!x?.time && !x.handed);
  const column = h("div.column");
  if (job) column.append(...flat(waiting(job, c)));
  else if (!x) column.append(...flat(setup(c)));
  else if (marking)
    column.append(
      h("h1", "Your mock exam"),
      h(
        "p.lead",
        { role: "status" },
        h("span.thinking", h("i"), h("i"), h("i")),
        " ",
        tr("Your answers are being read."),
      ),
    );
  else if (x.handed) column.append(...flat(review(x, c)));
  else if (!x.time) column.append(...flat(ready(x)));
  else {
    column.append(h("div.sheetHead", dots, clock), place, steps);
    numbers();
    question();
    tick();
  }
  page.replaceChildren(column);
}
const flat = (list: any[]): Node[] =>
  (list.flat(3) as unknown[]).filter((x) => x instanceof Node) as Node[];
function redraw(course: string) {
  if (App.view() === "exam" && id === course && Courses.get(course))
    draw(Courses.get(course)!);
}
function show(data?: { course?: string }) {
  if (data?.course && data.course !== id) setting = false;
  id = data?.course || id || Courses.current()?.id!;
  const c = Courses.get(id);
  if (!c) {
    queueMicrotask(() => App.go("today"));
    return {};
  }
  // An exam that runs is what somebody comes back to. A result only on request.
  const old = sheet(id);
  if (open?.course !== id) {
    open = old && !old.handed ? old : null;
    controls.clear();
  } else if (data && open.handed && !marking) open = null;
  if (data) setting = false;
  if (open?.time && !open.handed && Date.now() >= ends(open)) handIn();
  draw(c);
  return {
    title: c.name,
    over: tr("Practise"),
    back: () => App.go("course", { id: c.id }),
  };
}
App.register("exam", { show });
// The clock goes on while something else is open, also after a restart.
const watch = () => {
  if (open) return tick();
  for (const c of Courses.all()) {
    const x = sheet(c.id);
    if (x?.time && !x.handed) {
      open = x;
      return tick();
    }
  }
};
setTimeout(watch, 1500);
export const Exam = {
  possible: (c: Course) => ideas(c).length > 0,
  running: (c: Course) => {
    const x = sheet(c.id);
    return !!x && !x.handed;
  },
  ideas,
  chosen,
  spread,
  judged,
};
