// Plays lessons and recalls. The page grows downwards one step at a time.
//   learn   teaches first, asks often, brings missed questions back and ends
//           with one question answered from memory
//   recall  only questions, mixed across courses, never with the text in view
//   read    a finished lesson as a reference page
//   find    a few hard questions that decide where a course starts
import { answerField, strong } from "./answer.ts";
import { App } from "./app.ts";
import { Blocks } from "./blocks.ts";
import { build } from "./build.ts";
import { Calculator } from "./calculator.ts";
import { Case } from "./case.ts";
import { Certificate } from "./certificate.ts";
import { CloudRun } from "./cloud.ts";
import {
  VimKeys,
  codeEditor,
  codeGap,
  codeItems,
  languageOf,
  paintCode,
  paintGap,
  watchSnippets,
} from "./code.ts";
import { Courses } from "./courses.ts";
import { courseMap } from "./course-map.ts";
import { $, h, icon, math } from "./dom.ts";
import type { Child } from "./dom.ts";
import { Figures } from "./figures.ts";
import { Flora } from "./flora.ts";
import { Gaps } from "./gaps.ts";
import type { Try } from "./gaps.ts";
import { Journey } from "./journey.ts";
import { Languages } from "./languages.ts";
import { Lesson } from "./lesson.ts";
import { Listen } from "./listen.ts";
import { Marks } from "./marks.ts";
import { Memory } from "./memory.ts";
import { Objection } from "./objection.ts";
import type { Answer } from "./objection.ts";
import { openPythonNotebook } from "./notebook.ts";
import { Flight } from "./flight.ts";
import type { Place } from "./flight.ts";
import { Pip } from "./pip.ts";
import { Rating } from "./rating.ts";
import { Pieces } from "./pieces.ts";
import type { Plan } from "./pieces.ts";
import { Placement } from "./placement.ts";
import { Plugins } from "./plugins.ts";
import { Progress } from "./progress.ts";
import { device, Records } from "./records.ts";
import * as Trail from "./trail.ts";
import { Project } from "./project.ts";
import { Recall } from "./recall.ts";
import { Replan } from "./replan.ts";
import { Sources } from "./sources.ts";
import { Sure } from "./sure.ts";
import { courseTutor, studyPage } from "./studio.ts";
import { CodeTask } from "./task.ts";
import { Theme } from "./theme.ts";
import { since } from "./since.ts";
import { Tools } from "./tools.ts";
import type { Mounted, Row } from "./tools.ts";
import { Toolsmith } from "./toolsmith.ts";
import { Tutor } from "./tutor.ts";
import { Visuals } from "./visuals.ts";
import { Ways } from "./ways.ts";
import { Words, tr } from "./words.ts";
import { Workspace } from "./workspace.ts";
import { Writer } from "./writer.ts";
import type {
  Check,
  ChoiceCheck,
  CodeCheck,
  Course,
  DoStep,
  ExplainCheck,
  GapCheck,
  Grade,
  LessonData,
  NumberCheck,
  OrderCheck,
  PlacementQuestion,
  SortCheck,
  Step,
  ToolCheck,
} from "./types.ts";

type Act = () => unknown;
type MenuItem = [label: string, run: () => unknown];
// What was given as an answer: the number of an option, a text, an order, or the
// bin of every item.
type Grading = ReturnType<typeof Lesson.grade>;
type Verdict = Partial<Awaited<ReturnType<typeof Tutor.judge>>> & {
  failed?: string;
};
type Outcome = Awaited<ReturnType<typeof CodeTask.run>>;
type TestRow = ReturnType<typeof CodeTask.view>["examples"][number];
// How a question ended.
interface Finished {
  result: "right" | "fixed" | "wrong" | "unsure" | "guess" | "seen" | "said";
  tries?: number;
  hinted?: boolean;
  // They said that they are sure, before they answered.
  sure?: boolean;
  answer?: Answer;
  // The runs of a coding task that did not pass.
  trail?: Try[];
  verdict?: Verdict | null;
  // The learner grades a free answer, this one is suggested.
  suggested?: number;
  rate?: boolean;
  grade?: Grade;
  // The drafts of other devices that went into it.
  saw?: Record<string, number>;
  // Called when Pip has read the answer. The learner may have gone on by then.
  arrived?: () => void;
}
// What one stone of the line shows: a question, or a few things to read.
interface Beat {
  steps: Step[];
  // How often a missed question has come back.
  again?: number;
  done?: boolean;
  result?: "right" | "missed" | null;
  answer?: Finished;
  // The number of its record.
  kept?: number;
  // The hardest question, asked early.
  test?: boolean;
  // Where the bookmark points while this beat is not part of the lesson.
  place?: number;
  // A smaller step from Pip.
  extra?: boolean;
  // In a recall, the lesson the question belongs to.
  from?: { course: Pick<Course, "id" | "name">; lesson: LessonData };
  card?: number | string;
  // This question has been asked before. A new one may take its place.
  worn?: boolean;
  // A skipped idea was missed, so its lesson is back in the course.
  back?: boolean;
  // Says when it comes back.
  when?: HTMLElement;
  // When each grade would bring it back.
  plan?: string[];
  // The course before this answer was counted, should Pip find that it was right or the
  // learner change the rating, and when that was.
  before?: Course;
  time?: number;
  // How easy the learner said it was. "rerate" takes another word for it.
  grade?: Grade;
  rerate?: (g: Grade) => void;
  // What was thought wrongly on the way to the answer.
  misses?: Trail.Miss[];
  did?: (() => void) | null;
}
// A question that comes again: where in the lesson, which step, and how often.
type Extra = [at: number, index: number, again: number];
interface Miss {
  prompt: string;
  thought?: string;
  why?: string;
}
type Testing = ReturnType<typeof Placement.open>;
// The lesson, recall or test that is being played.
interface Run {
  mode: "learn" | "recall" | "read" | "find";
  at: number;
  // Where the reader came back to. The page only scrolls after that.
  start: number;
  // Questions answered at the first try, out of those asked.
  right: number;
  asked: number;
  wrong: Miss[];
  results: {
    course: string;
    lesson: LessonData;
    grade: Grade;
    back?: boolean;
    sure?: boolean;
  }[];
  beats: Beat[];
  // When it was opened, and which gaps Pip has explained since.
  began: number;
  told: Set<string>;
  // A recall has neither of the two, its beats say where they come from.
  course?: string;
  lesson?: LessonData;
  // Only in a lesson: all its steps, its own beats and what comes again.
  steps?: Step[];
  base?: Beat[];
  more?: Extra[];
  // Pip is still writing this lesson. The beats are what can be read so far.
  writing?: {
    path: string;
    round: number;
    steps: number;
    // Where a step is on the page, in case the check changes it.
    page: Map<Step, HTMLElement>;
    note?: HTMLElement;
  };
  // A recall that somebody asked for, not one that is due.
  practice?: boolean;
  redo?: boolean;
  then?: string;
  from?: string;
  resumeTo?: boolean;
  // While reading: the step that somebody searched for.
  spot?: number;
  // After a recall: the new lesson and the course to go back to.
  next?: { course: string; lesson: string };
  back?: string;
  // In a lesson, what was left out for the hardest question. In a search for
  // the starting point, the test itself.
  test?: { rest: Beat[] } | Testing | null;
  // Only these lessons are asked about.
  only?: string[];
  fast?: boolean;
  skips?: number;
  slow?: number;
  grade?: Grade;
  // The lesson is over. This counts it once more, with another grade.
  recount?: () => void;
  peeked?: boolean;
  shown?: HTMLElement[];
  // The keys of the open question.
  key?: ((n: number) => unknown) | null;
  focus?: Act;
  hint?: Act | null;
  tested?: Outcome | null;
  work?: (() => string) | null;
  // In a practice tool: itself, and what has a name in it.
  tool?: Mounted;
  things?: (() => string[]) | null;
  // What is kept of a lesson, also for the other devices.
  trail?: {
    records: ReturnType<typeof Records.open>;
    round: number;
    // How many answers there are, and the misses before the open question.
    n: number;
    missed: number;
    // The open question: takes over what another device has written.
    draft?: {
      mark: Trail.Mark;
      put: (d: Heard) => void;
      mine: () => boolean;
      typed: number;
      // The number of what was written here.
      n: () => number;
      // Something came in while they were typing.
      later?: ReturnType<typeof setTimeout>;
      flush: () => void;
    } | null;
  } | null;
  // Which conditions of a task in a practice tool held at the last check.
  rows?: Row[] | null;
}
// A lesson that is open, and a search for the starting point.
// A draft of another device, with its number there.
interface Heard {
  by: string;
  n: number;
  text: string;
}
type Studying = Run & { course: string; lesson: LessonData };
type Finding = Run & { course: string; test: Testing };

const page = $("#lesson"),
  deck = h("div#deck", { hidden: true }),
  bar = h("div.column"),
  column = h("div.column"),
  head = h("div.lessonHead"),
  list = h("div.steps", { "aria-live": "polite" });
column.append(head, list);
const calculator = Calculator.pad({
  // A result goes straight into the open question if that asks for a number.
  field: () =>
    [
      ...list.querySelectorAll<HTMLInputElement>(".entry input:not(:disabled)"),
    ].at(-1),
  changed(open: boolean) {
    page.classList.toggle("calculating", open);
    $("#calc")?.setAttribute("aria-expanded", String(open));
  },
});
deck.append(calculator.el, bar);
page.append(column, deck);
let run: Run | null = null;
// Code in a sentence has the colours of the language that its lesson is about, also in
// what Pip says about it.
const spoken = new WeakMap<LessonData, string>(),
  tongue = () => {
    const t = run?.lesson || run?.beats[run.at]?.from?.lesson;
    if (!t) return "";
    if (!spoken.has(t)) {
      const lang = languageOf(Lesson.steps(t));
      spoken.set(t, lang && Languages.id(lang));
    }
    return spoken.get(t)!;
  };
watchSnippets(list, tongue);
watchSnippets($("#dock"), tongue);
const kinds = {
  choice: "Choose one",
  number: "Work it out",
  order: "Put these in order",
  sort: "Sort these",
  gap: "Fill the gap",
  explain: "In your own words",
  code: "Write it yourself",
  tool: "Make it work",
  spot: "Find it in the picture",
  label: "What is what?",
};
// Enter checks the answer. This must not return false: the browser would then
// throw away every other key, and nobody could type.
function enter(e: KeyboardEvent) {
  if (e.key !== "Enter" || e.isComposing) return;
  e.preventDefault();
  e.stopPropagation();
  primary?.();
}
const shuffled = (n: number) => {
  const order = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
};

// --- the line of stones in the header --------------------------------------
const line = $<HTMLCanvasElement>("#hopline"),
  pen = line.getContext("2d")!;
let hop = 0,
  joy = 1,
  from = 0,
  frame: number;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
function stones() {
  if (!run || line.hidden) return;
  const w = line.clientWidth,
    height = line.clientHeight,
    ratio = Math.min(3, devicePixelRatio || 1);
  // No room yet, for example before the title is replaced. Drawn on resize.
  if (w < 60) return;
  if (line.width !== Math.round(w * ratio)) {
    line.width = Math.round(w * ratio);
    line.height = Math.round(height * ratio);
  }
  const css = getComputedStyle(document.documentElement),
    tone = (name: string) => css.getPropertyValue(name).trim(),
    n = run!.beats.length,
    gap = Math.min(54, (w - 44) / Math.max(1, n - 1)),
    left = (w - gap * (n - 1)) / 2,
    y = height - 11;
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  pen.clearRect(0, 0, w, height);
  run!.beats.forEach((beat, i) => {
    const ask = beat.steps.some((s) => s.type === "check"),
      r = Math.min(ask ? 9 : 6, gap * 0.36);
    pen.beginPath();
    pen.ellipse(left + i * gap, y, r, r * 0.68, 0, 0, Math.PI * 2);
    pen.fillStyle =
      beat.result === "missed"
        ? // Not knowing something is no mistake. Only a wrong answer is.
          tone(
            ["unsure", "said", "seen"].includes(beat.answer?.result || "")
              ? "--amber"
              : "--berry",
          )
        : beat.done
          ? tone(ask ? "--moss" : "--violet")
          : tone("--line");
    pen.fill();
  });
  const t = hop,
    x = left + (from + (run!.at - from) * t) * gap;
  if (n)
    Flora.lemma(
      pen,
      x,
      y -
        1 -
        Math.sin(Math.PI * t) * 13 -
        Math.abs(Math.sin(2 * Math.PI * joy)) * 9 * (1 - joy / 2),
      0.36,
      {
        squash: t > 0 && t < 1 ? -0.12 : 0,
        turn: 1,
      },
    );
}
function advance(before: number) {
  cancelAnimationFrame(frame);
  from = before;
  const start = performance.now(),
    still =
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      before === run!.at;
  (function tick(now) {
    hop = still ? 1 : Math.min(1, (now - start) / 420);
    stones();
    if (hop < 1) frame = requestAnimationFrame(tick);
  })(start);
  line.setAttribute(
    "aria-label",
    tr`Step ${run!.at + 1} of ${run!.beats.length}`,
  );
}
// A right answer is worth a moment: leaves fly from where it was given and
// Lemma jumps for joy. It shows what somebody did and never asks for more.
function cheer(el: HTMLElement | null, big = true) {
  navigator.vibrate?.(big ? [12, 40, 18] : 10);
  if (still() || !el?.isConnected) return;
  const at = el.getBoundingClientRect(),
    layer = h("div.cheer", { "aria-hidden": "true" }),
    tones = ["--moss", "--amber", "--violet", "--berry"],
    count = big ? 26 : 12;
  layer.style.left = at.left + Math.min(at.width / 2, 40) + "px";
  layer.style.top = at.top + at.height / 2 + "px";
  document.body.append(layer);
  const flights = Array.from({ length: count }, (_, i) => {
    const leaf = h("i"),
      angle = -Math.PI * (0.08 + (0.84 * (i + Math.random())) / count),
      far = (big ? 90 : 55) * (0.6 + Math.random() * 0.8),
      x = -Math.cos(angle) * far * 1.5,
      y = Math.sin(angle) * far,
      turn = (Math.random() - 0.5) * 720;
    leaf.style.background = `var(${tones[i % tones.length]})`;
    layer.append(leaf);
    return leaf.animate(
      [
        { transform: "translate(0,0) scale(.3)", opacity: 1 },
        {
          transform: `translate(${x}px,${y}px) rotate(${turn / 2}deg)`,
          opacity: 1,
          offset: 0.4,
          easing: "ease-in",
        },
        {
          transform: `translate(${x * 1.25}px,${y + 130}px) rotate(${turn}deg)`,
          opacity: 0,
        },
      ],
      {
        duration: 900 + Math.random() * 500,
        easing: "cubic-bezier(.15,.8,.4,1)",
        fill: "both",
      },
    ).finished;
  });
  Promise.allSettled(flights).then(() => layer.remove());
  const start = performance.now();
  (function jump(now) {
    joy = Math.min(1, Math.max(0, (now - start) / 700));
    stones();
    if (joy < 1) requestAnimationFrame(jump);
  })(start);
}
// The words change, so they do not wear out. A row of first tries is named,
// but nothing is said when it ends.
function praise() {
  const words = ["That’s right", "Exactly", "Spot on", "You’ve got it"],
    asked = run!.beats
      .slice(0, run!.at)
      .filter((b) => b.result && !(b.steps.at(-1) as Check).guess),
    row = asked.length - asked.findLastIndex((b) => b.result !== "right");
  return (
    tr(words[asked.length % words.length]) +
    (row >= 3 ? tr` · ${row} in a row` : "")
  );
}
new ResizeObserver(stones).observe(line);
Theme.onChange(stones);

// --- beats -----------------------------------------------------------------
// A picture belongs to the sentence that introduces it, so both appear together.
function beats(steps: Step[]) {
  const out: Beat[] = [];
  for (const s of steps) {
    const last = out.at(-1);
    if (
      last &&
      last.steps.length === 1 &&
      last.steps[0].type === "text" &&
      (s.type === "figure" || s.type === "try")
    )
      last.steps.push(s);
    else out.push({ steps: [s] });
  }
  return out;
}
const placeKey = (c: string, id: string) =>
  "lemmahop-place:" + Progress.scope() + ":" + c + ":" + id;
// The page can hold more than the lesson: a test, or smaller steps from Pip.
// The bookmark always counts in the lesson itself.
const markOf = (beat?: Beat | null): Trail.Mark | null => {
  if (!beat) return null;
  const own = beat.place === undefined ? beat : run!.base![beat.place],
    step = own ? run!.steps!.indexOf(own.steps[0]) : -1;
  return step < 0 ? null : [step, own.again || 0];
};
function bookmark(on = true) {
  const t = run?.trail;
  if (!t || run!.writing) return;
  const at = on ? markOf(run!.beats[run!.at]) : ([0, 0] as Trail.Mark);
  if (!at) return;
  const known = t.records.rows().some((r) => r.id.startsWith("p."));
  // Who only looked in has not begun.
  if (on && !known && !run!.beats[run!.at].answer && !run!.at) return;
  const place: Trail.Place = {
    round: t.round + (on ? 0 : 1),
    at,
    ...(on && run!.slow ? { slow: run!.slow } : {}),
    ...(on && run!.fast ? { fast: true } : {}),
    ...(on && run!.peeked ? { peeked: true } : {}),
  };
  t.records.put([{ id: Trail.id.place(device), data: JSON.stringify(place) }]);
  if (!on) leave();
}
function leave() {
  run?.trail?.draft?.flush();
  run?.trail?.records.close();
  if (run) run.trail = null;
}
// Every answer is a record of its own, so the grade is right after a restart too.
function keep(beat: Beat, s: Check, r: Finished) {
  const t = run?.trail;
  if (!t || beat.extra) return;
  const step = run!.steps!.indexOf(s),
    mark = step >= 0 ? ([step, beat.again || 0] as Trail.Mark) : markOf(beat);
  if (!mark) return;
  // They stay with the answer when it is written once more, with another grade.
  if (run!.wrong.length > t.missed) beat.misses = run!.wrong.slice(t.missed);
  const counts =
      !s.guess &&
      !["said", "seen"].includes(r.result) &&
      !beat.again &&
      !s.play &&
      (!beat.test || r.result === "right"),
    // A test that went wrong leaves no trace. The question comes again.
    went: Trail.Went | null =
      beat.test && r.result !== "right"
        ? null
        : {
            n: (beat.kept ??= t.n++),
            kind: s.kind,
            result: r.result,
            mark: beat.result || null,
            counts,
            first: counts && r.result === "right",
            ...(beat.test ? { test: true } : {}),
            ...(r.answer !== undefined ? { answer: r.answer } : {}),
            ...(r.tries ? { tries: r.tries } : {}),
            ...(r.hinted ? { hinted: true } : {}),
            ...(r.grade ? { grade: r.grade } : {}),
            ...(r.saw && Object.keys(r.saw).length ? { saw: r.saw } : {}),
            ...(beat.misses ? { wrong: beat.misses } : {}),
          };
  if (went)
    t.records.put([
      {
        id: Trail.id.answer(t.round, mark),
        data: JSON.stringify(went),
      },
    ]);
}
// Before there were records, the bookmark was a number, and what was missed came with it.
function oldPlace(c: string, id: string, steps: Step[]) {
  const key = placeKey(c, id);
  try {
    const old = JSON.parse(localStorage.getItem(key)!),
      at = old?.at ?? (Number(old) || 0);
    if (!at) return [];
    const base = beats(steps),
      line: Trail.Mark[] = base.map((b) => [steps.indexOf(b.steps[0]), 0]),
      rows: Trail.Row[] = [];
    ((old?.more || []) as Extra[]).forEach(([at, index, again], n) => {
      if (steps[index]?.type !== "check") return;
      line.splice(at, 0, [index, again]);
      rows.push({
        id: Trail.id.answer(0, [index, again - 1]),
        data: JSON.stringify({
          n,
          kind: (steps[index] as Check).kind,
          result: "wrong",
          mark: "missed",
        } satisfies Trail.Went),
      });
    });
    return [
      ...rows,
      {
        id: Trail.id.place(device),
        data: JSON.stringify({
          round: 0,
          at: line[Math.min(at, line.length - 1)],
        } satisfies Trail.Place),
      },
    ];
  } catch {
    return [];
  }
}
const look = (r: Run) =>
  Trail.walk(
    r.trail!.records.rows(),
    beats(r.steps!).map((b) => r.steps!.indexOf(b.steps[0])),
    r.steps!.map((s) => (s.type === "check" ? s.kind : undefined)),
    isFinal(beats(r.steps!).at(-1)),
  );
// Nobody wants the text to change under their hands. Once they pause, the last save says
// what is there.
const QUIET = 1500;
function hand(draft: NonNullable<Run["trail"]>["draft"] & {}, d: Heard) {
  const wait = draft.typed + QUIET - Date.now();
  if (wait <= 0) return draft.put(d);
  clearTimeout(draft.later);
  draft.later = setTimeout(caughtUp, wait + 20);
}
// Listens to the lesson on this and every other device.
function follow(fresh?: boolean) {
  const mine = run!,
    { course, lesson } = mine as Studying,
    records = Records.open(course, lesson.id, {
      changed: () => run === mine && caughtUp(),
      typing(d) {
        const t = mine.trail;
        if (run !== mine || !t?.draft || d?.round !== t.round) return;
        if (String(d.mark) !== String(t.draft.mark)) return;
        if (typeof d.text === "string" && Number.isInteger(d.n))
          hand(t.draft, d);
      },
    });
  mine.trail = { records, round: 0, n: 0, missed: 0 };
  if (!records.rows().length)
    records.put(oldPlace(course, lesson.id, mine.steps!));
  localStorage.removeItem(placeKey(course, lesson.id));
  const past = look(mine);
  mine.trail.round = past.round;
  if (fresh && (past.begun || past.answers.size)) {
    mine.trail.round++;
    records.put([
      {
        id: Trail.id.place(device),
        data: JSON.stringify({
          round: mine.trail.round,
          at: [0, 0],
        } satisfies Trail.Place),
      },
    ]);
    return look(mine);
  }
  return past;
}
// Puts what was answered before into the lesson, here or on another device.
function restore(past: Trail.Trail) {
  const r = run!,
    first = r.base!;
  r.base = past.line.map(
    ([step, again]) =>
      (again ? null : first.find((b) => b.steps[0] === r.steps![step])) || {
        steps: [r.steps![step]],
        again,
      },
  );
  r.more = past.line.flatMap(([step, again], i): Extra[] =>
    again ? [[i, step, again]] : [],
  );
  for (const [i, mark] of past.line.entries()) {
    const went = past.answers.get(String(mark)),
      beat = r.base[i];
    if (!went) continue;
    beat.kept = went.n;
    beat.result = went.mark;
    beat.misses = went.wrong;
    beat.answer = {
      result: went.result,
      answer: went.answer,
      tries: went.tries,
      hinted: went.hinted,
    };
    if (went.counts) r.asked++;
    if (went.first) r.right++;
    r.wrong.push(...(went.wrong || []));
    if (went.grade) r.grade = went.grade;
  }
  r.trail!.n = Math.max(0, ...[...past.answers.values()].map((w) => w.n + 1));
  r.trail!.missed = r.wrong.length;
  r.slow = past.slow || undefined;
  r.fast = past.fast || undefined;
  r.peeked = past.peeked || undefined;
  r.beats = [...r.base];
  r.start = r.at = past.at;
}
// Another device has gone on in this lesson. This one comes along, unless somebody has
// begun to do something here.
let offer: HTMLElement | null = null;
function elsewhere(says: string, label: string, act: Act) {
  offer?.remove();
  offer = h(
    "div.column.elsewhere",
    { role: "status" },
    h("span", says),
    h(
      "button.link",
      {
        onclick() {
          offer?.remove();
          offer = null;
          act();
        },
      },
      label,
    ),
  );
  deck.insertBefore(offer, bar);
}
function caughtUp() {
  const mine = run!,
    t = mine?.trail;
  if (!t || mine.writing || App.view() !== "lesson") return;
  const { course, lesson } = mine as Studying,
    past = look(mine),
    go = () => {
      if (run !== mine) return;
      t.draft = null;
      App.go("lesson", {
        course,
        lesson: lesson.id,
        then: mine.then,
        from: mine.from,
      });
    },
    // What was begun here was finished there.
    used = () => {
      if (!t.draft) return false;
      const id = Trail.id.answer(t.round, t.draft.mark),
        row = t.records.rows().find((r) => r.id === id),
        went: Trail.Went | null = row ? JSON.parse(row.data) : null;
      return (went?.saw?.[device] || 0) >= t.draft.n() && !!went;
    },
    engaged = () =>
      (!!t.draft?.mine() && !used()) ||
      !!mine.test ||
      !!helping ||
      Pip.isOpen();
  if (past.round > t.round) {
    // The course itself says that it is done, and that can take a moment longer.
    const over = () => {
      if (run !== mine || mine.trail !== t) return;
      if (!Courses.done(Courses.get(course)!, lesson.id)) return go();
      App.toast("You finished this lesson on another device.");
      App.go("course", { id: course, at: lesson.id });
    };
    const end = () =>
      engaged()
        ? elsewhere("This lesson went on without you.", "Go there", over)
        : over();
    if (Courses.done(Courses.get(course)!, lesson.id)) return end();
    setTimeout(end, 4000);
    return;
  }
  const beat = mine.beats[mine.at],
    mark = markOf(beat),
    here = mark ? Trail.find(past.line, mark) : -1,
    ahead =
      past.at > here ||
      (past.at === here &&
        !beat?.answer &&
        !beat?.test &&
        past.answers.has(String(mark)));
  if (ahead)
    return engaged()
      ? elsewhere(
          "You are further on another device.",
          "Continue from there",
          go,
        )
      : go();
  if (!t.draft || beat?.answer) return;
  const { now, other } = Trail.drafts(
    t.records.rows(),
    t.round,
    t.draft.mark,
    device,
  );
  if (other)
    elsewhere(
      "You wrote something else on another device.",
      "Use that text",
      () => t.draft?.put(other),
    );
  else if (now && now.by !== device) hand(t.draft, now);
}

function insert([at, index, again]: Extra) {
  const beat: Beat = { steps: [run!.steps![index]], again };
  run!.base!.splice(at, 0, beat);
  return beat;
}
const isFinal = (beat: Beat | undefined) =>
  beat?.steps[0].kind === "explain" && !beat.again;
// Ask again before the final question, when the explanation is no longer fresh.
function later(s: Step, again: number) {
  const before = (all: Beat[]) =>
      isFinal(all.at(-1)) && all.at(-1) !== run!.beats[run!.at]
        ? all.length - 1
        : all.length,
    extra: Extra = [before(run!.base!), run!.steps!.indexOf(s), again];
  if (extra[1] < 0) return;
  run!.beats.splice(before(run!.beats), 0, insert(extra));
  run!.more!.push(extra);
}

// --- harder and easier -------------------------------------------------------
// More questions are not better. Whoever knows it already proves it with the
// hardest question and the one from memory. Whoever is lost gets a smaller
// step first. Both can be asked for at any time.
let row: HTMLElement | null = null,
  helping: AbortController | null = null;
function letGo() {
  Flight.home();
  helping?.abort();
  helping = null;
}
const counts = (beat: Beat) =>
  beat.steps[0].type === "check" && !beat.steps[0].guess;
// Where the page goes on: at this beat, or after it once it is answered.
const open = () =>
  run!.at + (run!.beats[run!.at]?.answer || run!.beats[run!.at]?.done ? 1 : 0);
function ahead() {
  const cut = open(),
    rest = run!.beats.slice(cut),
    final = rest.at(-1);
  if (run!.test || run!.fast || !isFinal(final)) return null;
  const hard = rest.findLast(
      (b) => counts(b) && b.steps[0].kind !== "explain" && !b.again,
    ),
    // What was missed before still comes back.
    kept = rest.filter((b) => b.again && b !== rest[0]),
    skips = rest.length - 1 - kept.length - (hard ? 1 : 0);
  return skips > 0 && hard !== rest[0]
    ? { cut, rest, hard, kept, final, skips }
    : null;
}
const streak = (result: Beat["result"]) => {
  const asked = run!.beats
    .slice(0, run!.at + 1)
    .filter((b) => b.result && !(b.steps.at(-1) as Check).guess);
  return asked.length - 1 - asked.findLastIndex((b) => b.result !== result);
};
function pace() {
  row?.remove();
  row = null;
  const beat = run!.beats[run!.at];
  if (run!.writing) return;
  if (run!.mode !== "learn" || !beat || beat.test || isFinal(beat)) return;
  const jump = ahead(),
    easy = jump && beat.answer && streak("right") >= 2 && jump.skips > 1,
    missed = beat.answer && beat.result === "missed";
  row = h(
    "div.pace" + (easy || missed ? ".offer" : ""),
    { role: "group", "aria-label": "Pace" },
    easy && h("span", tr`${streak("right")} right in a row. `),
    !easy &&
      h(
        "button.quiet",
        { id: "tooHard", onclick: smaller, title: "Too hard (−)" },
        missed ? "Try a smaller step first" : "Too hard",
      ),
    jump &&
      !missed &&
      h(
        "button.quiet",
        { id: "tooEasy", onclick: prove, title: "Too easy (+)" },
        easy ? "Jump to the hardest question" : "Too easy",
      ),
  );
  list.append(row);
}
// Take away what is on the page for a step that comes again later.
function unshow() {
  if (open() === run!.at) for (const el of run!.shown || []) el.remove();
  else run!.beats[run!.at].done = true;
}
function prove() {
  const jump = ahead();
  if (!jump) return;
  letGo();
  unshow();
  const { cut, rest, hard, kept, final, skips } = jump;
  run!.skips = skips;
  if (hard) {
    run!.test = { rest };
    run!.beats = [
      ...run!.beats.slice(0, cut),
      { steps: hard.steps, test: true, place: run!.base!.indexOf(rest[0]) },
      ...kept,
      final!,
    ];
  } else {
    run!.fast = true;
    run!.beats = [...run!.beats.slice(0, cut), ...kept, final!];
  }
  const before = run!.at;
  run!.at = cut;
  advance(Math.min(before, cut));
  showBeat();
}
// Right: the rest is known. Wrong: the lesson goes on where it was, and the
// question comes again at its own place, so it is not explained yet.
function proved(beat: Beat, right: boolean) {
  const { rest } = run!.test as { rest: Beat[] };
  run!.test = null;
  if (right) run!.fast = true;
  else run!.beats = [...run!.beats.slice(0, run!.at + 1), ...rest];
}
async function smaller() {
  const at = open(),
    next = run!.beats[at],
    mine = run,
    place = row!;
  if (!next || helping) return;
  run!.slow = (run!.slow || 0) + 1;
  const say = (...what: (Node | string)[]) => place.replaceChildren(...what);
  if (!Tutor.ready()) {
    run!.hint?.();
    return say(
      h("span", "Pip can write a smaller step for this. "),
      h(
        "button.quiet",
        {
          onclick: () =>
            courseTutor.configure(() => {
              if (run === mine && place.isConnected) pace();
            }),
        },
        "Connect an AI",
      ),
    );
  }
  const stop = (helping = new AbortController());
  say(
    h("span.thinking", h("i"), h("i"), h("i")),
    h("span", { role: "status" }, " Pip looks for a smaller step. "),
    h(
      "button.quiet",
      {
        onclick() {
          letGo();
          pace();
        },
      },
      "Never mind",
    ),
  );
  try {
    const made = await Writer.smaller(
      Courses.get(run!.course!)!,
      run!.lesson!,
      {
        seen: run!.beats.slice(0, at).flatMap((b) => b.steps),
        next: next.steps,
        wrong: run!.wrong.slice(-3),
      },
      { signal: stop.signal },
    );
    if (run !== mine || stop.signal.aborted || !place.isConnected) return;
    unshow();
    const home = next.place ?? run!.base!.indexOf(next),
      extras: Beat[] = beats(made.steps).map((b) => ({
        ...b,
        place: home,
        extra: true,
      }));
    run!.beats.splice(at, 0, ...extras);
    // A second reader solves the question while the learner still reads.
    made.checked.then((good) => {
      if (good || run !== mine) return;
      const i = run!.beats.findIndex(
        (b, n) => n > run!.at && b.extra && counts(b) && extras.includes(b),
      );
      if (i > 0) {
        run!.beats.splice(i, 1);
        advance(run!.at);
      }
    });
    const before = run!.at;
    run!.at = at;
    advance(Math.min(before, at));
    showBeat();
  } catch (error) {
    if (run !== mine || stop.signal.aborted || !place.isConnected) return;
    pace();
    row?.prepend(h("span", Tutor.explainError(error) + " "));
  } finally {
    if (helping === stop) helping = null;
  }
}

// --- the bar at the bottom ---------------------------------------------------
let primary: Act | null = null;
interface Controls {
  label: string;
  act?: Act | null;
  hint?: Act | null;
  unsure?: Act | null;
  extra?: Child;
  busy?: boolean;
  key?: string;
}
function controls({
  label,
  act,
  hint,
  unsure,
  extra,
  busy,
  key = "↵",
}: Controls) {
  primary = act && !busy ? act : null;
  const main = h(
    "button.primary",
    { onclick: () => primary?.(), disabled: !act || busy },
    label,
    " ",
    h("kbd", key),
  );
  bar.replaceChildren(
    ...([
      // Help would only hide what somebody does not know yet.
      run?.mode !== "find" &&
        h(
          "button.quiet#askPip",
          { onclick: () => Pip.open(), title: "Ask Pip (A)" },
          face("pip"),
          h("span.label", " Ask Pip"),
        ),
      h(
        "button.quiet#calc",
        {
          onclick: () => calculator.toggle(),
          title: "Calculator (C)",
          "aria-label": "Calculator",
          "aria-expanded": String(calculator.isOpen()),
        },
        icon("calculator"),
      ),
      ...listening(),
      h("span.space"),
      hint &&
        h("button", { onclick: hint, title: "Hint (H)", id: "hint" }, "Hint"),
      unsure &&
        h("button.quiet", { onclick: unsure, id: "unsure" }, "I don’t know"),
      extra,
      label && main,
    ].filter(Boolean) as Node[]),
  );
}
// Reads aloud. In a lesson it stays on and reads whatever comes next. On a page that
// was read before it goes through all of it once.
function listening() {
  const page = run?.mode === "read",
    active = page ? Listen.busy() : Listen.on(),
    now = () =>
      Listen.read(
        page
          ? ([...list.children] as HTMLElement[])
          : ([...list.querySelectorAll(".step.enter")].slice(
              -(run?.shown?.length || 1),
            ) as HTMLElement[]),
        { follow: page },
      );
  return [
    h(
      "button.quiet#listen",
      {
        hidden: !Listen.possible() || run?.mode === "find",
        title: "Read aloud (L)",
        "aria-label": "Read aloud",
        "aria-pressed": String(active),
        onclick() {
          if (page ? !Listen.busy() : Listen.toggle()) {
            const missing = now();
            if (missing) {
              if (!page) Listen.toggle();
              App.toast(
                tr`Your system has no voice that speaks ${new Intl.DisplayNames([Words.language], { type: "language" }).of(missing)!}. You can add one in its settings.`,
              );
            }
          } else Listen.stop();
          relisten();
        },
      },
      icon("listen"),
    ),
    h(
      "button.quiet#pace",
      {
        hidden: !active || !Listen.possible(),
        title: "Reading speed",
        "aria-label": tr`Reading speed ${Words.number(Listen.speed())}`,
        onclick() {
          Listen.faster();
          now();
          relisten();
        },
      },
      Words.number(Listen.speed()) + "×",
    ),
  ];
}
function relisten() {
  const old = [$("#listen"), $("#pace")];
  if (!old[0]) return;
  const had = old.findIndex((el) => el === document.activeElement),
    fresh = listening();
  old.forEach((el, i) => el.replaceWith(fresh[i]));
  if (had >= 0) fresh[had].focus({ preventScroll: true });
}
Listen.onVoices(relisten);
Listen.onChange(relisten);
// What appears is read: a new step, the next line of an example, an answer.
new MutationObserver((changes) => {
  if (!Listen.on() || run?.mode === "read" || App.view() !== "lesson") return;
  const fresh = changes
    .flatMap((c) => [...c.addedNodes])
    .filter(
      (el): el is HTMLElement =>
        el instanceof HTMLElement &&
        el.isConnected &&
        el.matches(".step.enter,.feedback,.example li"),
    );
  // The innermost ones belong to a step that is read anyway.
  const outer = fresh.filter(
    (el) => !fresh.some((x) => x !== el && x.contains(el)),
  );
  if (outer.length) Listen.read(outer);
}).observe(list, { childList: true, subtree: true });
const face = (name: keyof typeof Flora.face) => {
  const box = h("span");
  box.innerHTML = Flora.face[name];
  const pic = box.firstElementChild as SVGElement;
  pic.setAttribute("width", "30");
  pic.setAttribute("height", "30");
  pic.style.cssText = "width:30px;height:30px;vertical-align:middle";
  return pic;
};

// Only as wide as what is written there.
function boxOf(el?: Element | null) {
  const range = document.createRange();
  if (el) range.selectNodeContents(el);
  return { rects: el ? [...range.getClientRects()] : [] };
}
// Once the page has made room for what was just said.
const after = (run: () => unknown) =>
  requestAnimationFrame(() => requestAnimationFrame(run));

// --- checks ------------------------------------------------------------------
// Each kind returns { el, answer(), show(result), lock() }. `submit` is called
// by the control itself when choosing is already the answer.
interface Control {
  el: HTMLElement;
  // The first place that is wrong, after show().
  spot?: Place;
  // What has a name in a practice tool.
  things?(): string[];
  // Calls "send" once nobody is speaking any more.
  settled?(send: () => unknown): void;
  // Instead of the usual one, for a gap inside the question.
  prompt?: HTMLElement;
  answer?(): Answer;
  // Takes over a text. Whatever cannot is drawn anew.
  put?(text: string): void;
  ready?(): boolean;
  // Several lines, where Enter makes another one.
  long?(): boolean;
  // Nothing is there yet that anybody has done.
  empty?(): boolean;
  focus?(): unknown;
  key?(n: number): void;
  // How it was graded, "guess", or for code the line where it stopped.
  show(result: Grading | "guess" | number | null, answer?: Answer): void;
  lock(reveal?: boolean): void;
  // The practice tool that the task is done in.
  tool?: Mounted;
  // Calls it if the picture of the question cannot be shown.
  gone?(act: () => void): void;
}
type Maker<S extends Check> = (
  s: S,
  submit: (answer: Answer) => unknown,
  changed: () => void,
  old?: string | null,
  // What its lesson programs in, if the page does not know.
  lang?: string,
) => Control;
type Makers = {
  [K in Check["kind"]]: Maker<Extract<Check, { kind: K }>>;
};
const examplesOf = (s: CodeCheck) => {
  const examples = CodeTask.open(s),
    hidden = s.tests.length - examples.length;
  return h(
    "div.examples",
    examples.map((t) =>
      h("p", h("code", t.call), " gives ", h("code", t.want)),
    ),
    hidden > 0 &&
      h(
        "small",
        hidden === 1
          ? "One more test is hidden."
          : tr`${hidden} more tests are hidden.`,
      ),
  );
};
const typed: Maker<CodeCheck> = (s, submit, changed, old) => {
  const editor = codeEditor({
    value: old ?? s.starter + "\n",
    lang: Languages.id(s.lang),
    label: tr("Your code"),
    onChange: changed,
    onRun: () => submit(editor.text()),
  });
  const language = Languages.of(s)!;
  return {
    el: h(
      "div.codeTask",
      examplesOf(s),
      editor.dom,
      // Characters a phone keyboard hides on its second and third page.
      Ways.finger()
        ? h(
            "div.codeKeys",
            language.keys.map((c) =>
              h(
                "button",
                {
                  "aria-label": c === "\t" ? "Indent" : c,
                  onpointerdown: (e) => e.preventDefault(),
                  onclick: () => editor.type(c),
                },
                c === "\t" ? "⇥" : c,
              ),
            ),
          )
        : h(
            "small",
            VimKeys.on()
              ? "Shift + Enter or :w runs your code, :q leaves the editor."
              : "Shift + Enter runs your code.",
          ),
    ),
    answer: editor.text,
    put: editor.put,
    ready: () => true,
    // On a phone the keyboard would hide the task before it is read.
    focus: () =>
      matchMedia("(pointer: fine)").matches && editor.focus(language.gap),
    show: editor.mark,
    spot: () => boxOf(editor.dom.querySelector(".cm-trouble")),
    lock() {
      editor.lock();
      (this.el.lastElementChild as HTMLElement).hidden = true;
    },
  };
};
// A program can be typed or put together from its pieces. Both give the same text, so the
// tests, the tries and Pip know no difference.
function eitherWay(
  s: CodeCheck,
  plan: Plan,
  submit: (answer: Answer) => unknown,
  changed: () => void,
  old?: string | null,
): Control {
  const rowsOf = (text?: string | null) =>
      text && text.trim() !== s.starter.trim() ? Pieces.rows(plan, text) : null,
    pieces = (text?: string | null) => {
      const made = build(plan, {
        lang: Languages.id(s.lang),
        changed,
        start: rowsOf(text),
      });
      return {
        el: h("div.codeTask", examplesOf(s), made.el),
        answer: made.text,
        empty: made.empty,
        ready: made.ready,
        focus() {},
        show: (line) => made.show(Number(line) || 0),
        spot: () => boxOf(made.trouble()),
        lock: made.lock,
      } satisfies Control;
    };
  // What was typed waits while somebody looks at the pieces, and the other way round.
  let written = old || "",
    built = "",
    putting = Ways.tapping() && (!written || !!rowsOf(written)),
    now: Control = putting ? pieces(written) : typed(s, submit, changed, old);
  const turn = h("button.link", {
      type: "button",
      onclick() {
        const text = now.answer!() as string;
        if (!putting) written = text;
        else if (!now.empty!()) written = built = text;
        putting = !putting;
        Ways.tap(putting);
        now = putting
          ? pieces(rowsOf(written) ? written : built)
          : typed(s, submit, changed, written);
        draw();
        changed();
        now.focus?.();
      },
    }),
    el = h("div");
  function draw() {
    turn.textContent = tr(
      putting ? "Type it myself" : "Put it together from pieces",
    );
    el.replaceChildren(now.el, turn);
  }
  draw();
  return {
    el,
    answer: () => now.answer!(),
    empty: () => !!now.empty?.(),
    ready: () => now.ready!(),
    focus: () => now.focus?.(),
    show: (result, answer) => now.show(result, answer),
    spot: () => now.spot!(),
    lock(reveal) {
      now.lock(reveal);
      turn.hidden = true;
    },
  };
}
// The characters that the keyboard of a phone hides or does not have.
const keysFor = (
  input: HTMLInputElement,
  keys: string[],
  act: (key: string) => boolean = () => false,
) =>
  h(
    "div.codeKeys",
    keys
      .filter((key) => key !== "\t")
      .map((key) =>
        h(
          "button",
          {
            type: "button",
            "aria-label": key,
            // The field keeps the cursor.
            onpointerdown: (e) => e.preventDefault(),
            onclick() {
              if (input.disabled) return;
              if (!act(key))
                input.setRangeText(
                  key,
                  input.selectionStart ?? input.value.length,
                  input.selectionEnd ?? input.value.length,
                  "end",
                );
              input.dispatchEvent(new Event("input"));
            },
          },
          key,
        ),
      ),
  );
const inputs: Makers = {
  choice(s: ChoiceCheck, submit, changed, old) {
    const box = h("div.options", { role: "group" }),
      order = s.fixed ? [...s.options.keys()] : shuffled(s.options.length);
    const buttons = order.map((index, i) =>
      h(
        "button.option",
        { data: { index }, onclick: () => submit(index) },
        h("kbd.mark", String(i + 1)),
        math("span", s.options[index].text),
      ),
    );
    box.append(...buttons);
    if (old != null)
      buttons.find((b) => b.dataset.index === old)?.classList.add("picked");
    const by = (index: Answer | undefined) =>
      buttons.find((b) => Number(b.dataset.index) === index);
    return {
      el: box,
      key: (n: number) => buttons[n - 1]?.click(),
      show(result: Grading | "guess", answer) {
        const b = by(answer)!;
        if (result === "guess")
          for (const x of buttons) x.classList.toggle("picked", x === b);
        else {
          b.classList.toggle("right", !!result.right);
          b.classList.toggle("wrong", !result.right);
          b.querySelector(".mark")!.textContent = result.right ? "✓" : "✕";
          b.disabled = true;
        }
      },
      lock(reveal) {
        for (const b of buttons) {
          b.disabled = true;
          if (reveal && Number(b.dataset.index) === s.correct) {
            b.classList.add("right");
            b.querySelector(".mark")!.textContent = "✓";
          } else if (!b.matches(".right,.wrong,.picked"))
            b.classList.add("faded");
        }
      },
    };
  },
  number(s: NumberCheck, submit, changed, old) {
    const input = h("input", {
      value: old ?? "",
      type: "text",
      inputMode: "decimal",
      autocomplete: "off",
      "aria-label": "Your answer",
      placeholder: s.guess ? "Your guess" : "e.g. 0.25 or 1/4",
      oninput: changed,
    });
    input.onkeydown = enter;
    return {
      el: h(
        "div.entry",
        input,
        s.unit && math("span.unit", s.unit),
        // The number keys of an iPhone have none of these.
        Ways.finger() &&
          keysFor(input, ["−", "/", "%"], (key) => {
            // A minus belongs in front, wherever the cursor is.
            if (key !== "−") return false;
            input.value = /^\s*[-−]/.test(input.value)
              ? input.value.replace(/^\s*[-−]\s*/, "")
              : "-" + input.value;
            return true;
          }),
      ),
      answer: () => input.value.trim(),
      put: (text) => (input.value = text),
      ready: () => input.value.trim() !== "",
      focus: () => input.focus({ preventScroll: true }),
      show() {},
      lock(reveal) {
        input.disabled = true;
        if (reveal) input.value = Lesson.written(s.answer);
      },
    };
  },
  gap(s: GapCheck, submit, changed, old) {
    const input = h("input", {
      value: old ?? "",
      type: "text",
      autocomplete: "off",
      autocapitalize: "off",
      spellcheck: false,
      "aria-label": s.code ? "Missing code" : "Missing word",
      oninput() {
        fit();
        changed();
      },
    });
    // In code it is as wide as what is typed, or the line would fall apart.
    const fit = () => {
      if (s.code)
        input.style.width =
          "calc(" + Math.max(3, input.value.length) + "ch + 22px)";
    };
    fit();
    input.onkeydown = enter;
    // With a finger a word is picked, as long as nobody has typed another one.
    const words = [s.accept[0], ...(s.decoys || [])],
      order = shuffled(words.length),
      below = h("div.ways");
    let picking =
      Ways.tapping() &&
      !!s.decoys?.length &&
      (!input.value || words.includes(input.value));
    const pick = (word: string) => {
        input.value = input.value === word ? "" : word;
        fit();
        ways();
        changed();
      },
      turn = () => {
        picking = !picking;
        Ways.tap(picking);
        if (picking && !words.includes(input.value)) input.value = "";
        fit();
        ways();
        changed();
        if (!picking) input.focus({ preventScroll: true });
      };
    // What stands below the sentence.
    function ways() {
      input.readOnly = picking;
      below.hidden = input.disabled || !Ways.finger();
      if (below.hidden) return below.replaceChildren();
      below.replaceChildren(
        picking
          ? h(
              "div.chips",
              { role: "group", "aria-label": "Words" },
              order.map((i) =>
                h(
                  "button",
                  {
                    type: "button",
                    "aria-pressed": String(input.value === words[i]),
                    onclick: () => pick(words[i]),
                  },
                  s.code ? h("code", words[i]) : math("span", words[i]),
                ),
              ),
            )
          : s.code
            ? keysFor(input, Languages.of(s)?.keys || [])
            : "",
        s.decoys?.length
          ? h(
              "button.link",
              { type: "button", onclick: turn },
              picking ? "Type it myself" : "Show words to pick",
            )
          : "",
      );
    }
    ways();
    let [before, after = ""] = s.prompt.split("___");
    // Inside a piece of code both halves are code.
    if (before.split("`").length % 2 === 0) {
      before = (before + "`").replace(/``$/, "");
      after = ("`" + after).replace(/^``/, "");
    }
    return {
      ...(s.code
        ? { el: h("div", paintGap(h("pre.codeGap"), s, input), below) }
        : {
            prompt: h(
              "div.prompt.gapLine",
              math("span", before),
              input,
              math("span", after),
            ),
            el: below,
          }),
      answer: () => input.value,
      put(text) {
        input.value = text;
        if (text && !words.includes(text)) picking = false;
        fit();
        ways();
      },
      ready: () => input.value.trim() !== "",
      // On a phone the keyboard would come up for nothing.
      focus: () => picking || input.focus({ preventScroll: true }),
      show() {},
      lock(reveal) {
        input.disabled = true;
        if (reveal) input.value = s.accept[0];
        fit();
        ways();
      },
    };
  },
  order(s: OrderCheck, submit, changed, old) {
    let order: number[] = old ? JSON.parse(old) : shuffled(s.items.length);
    if (!old && order.every((v, i) => v === i)) order.reverse();
    const ul = h("ol.orderList"),
      code = codeItems(s.items);
    const rows = new Map(
      s.items.map((text, i) => [
        i,
        h(
          "li",
          code ? h("code.text", code[i]) : math("span.text", text),
          h(
            "button.quiet",
            { "aria-label": "Move up", onclick: () => move(i, -1) },
            icon("up"),
          ),
          h(
            "button.quiet",
            { "aria-label": "Move down", onclick: () => move(i, 1) },
            icon("down"),
          ),
        ),
      ]),
    );
    const draw = () => ul.append(...order.map((i) => rows.get(i)!));
    function move(item: number, by: number) {
      const at = order.indexOf(item),
        to = at + by;
      if (to < 0 || to >= order.length) return;
      const row = rows.get(item)!,
        other = rows.get(order[to])!;
      [order[at], order[to]] = [order[to], order[at]];
      // Only the neighbour moves, so the row keeps the pointer and the focus.
      if (by < 0) row.after(other);
      else row.before(other);
      changed();
    }
    for (const [i, row] of rows) {
      row.onpointerdown = (e) => {
        if ((e.target as Element).closest("button") || row.dataset.locked)
          return;
        row.setPointerCapture(e.pointerId);
        row.classList.add("held");
      };
      row.onpointermove = (e) => {
        if (!row.classList.contains("held")) return;
        // A quick drag can pass several rows at once.
        for (const by of [-1, 1])
          for (;;) {
            const other = rows.get(order[order.indexOf(i) + by]);
            if (!other) break;
            const r = other.getBoundingClientRect(),
              middle = r.top + r.height / 2;
            if (by < 0 ? e.clientY >= middle : e.clientY <= middle) break;
            move(i, by);
          }
      };
      row.onpointerup = row.onpointercancel = () =>
        row.classList.remove("held");
    }
    draw();
    return {
      el: ul,
      answer: () => [...order],
      ready: () => true,
      spot: () => boxOf(ul.querySelector("li.wrong .text")),
      show(result: Grading) {
        for (const [at, i] of order.entries()) {
          const bad = !result.right && result.wrong!.includes(at);
          rows.get(i)!.classList.toggle("wrong", bad);
          rows.get(i)!.classList.toggle("right", !bad);
        }
      },
      lock(reveal) {
        if (reveal) {
          order = s.items.map((_, i) => i);
          draw();
        }
        for (const row of rows.values()) {
          row.dataset.locked = "yes";
          row.classList.remove("wrong");
          row.classList.add("right");
          for (const b of row.querySelectorAll("button")) b.disabled = true;
        }
      },
    };
  },
  sort(s: SortCheck, submit, changed, old) {
    const picks: (number | null)[] = old
        ? JSON.parse(old)
        : s.items.map(() => null),
      rows = shuffled(s.items.length).map((i) => {
        const seg = h(
          "div.segments",
          s.bins.map((name, b) =>
            h(
              "button",
              {
                "aria-pressed": String(picks[i] === b),
                onclick(e) {
                  picks[i] = b;
                  for (const x of seg.children)
                    x.setAttribute(
                      "aria-pressed",
                      String(x === e.currentTarget),
                    );
                  row.classList.remove("wrong", "right");
                  changed();
                },
              },
              math("span", name),
            ),
          ),
        );
        const row = h(
          "div.sortItem",
          { data: { item: i } },
          math("span", s.items[i].text),
          seg,
        );
        return row;
      });
    const by = (i: number) => rows.find((r) => Number(r.dataset.item) === i)!;
    return {
      spot: () =>
        boxOf(rows.find((r) => r.matches(".wrong"))?.firstElementChild),
      el: h("div.sortItems", rows),
      answer: () => [...picks],
      ready: () => picks.every((p) => p !== null),
      show(result: Grading) {
        s.items.forEach((_, i) => {
          const bad = !result.right && result.wrong!.includes(i);
          by(i).classList.toggle("wrong", bad);
          by(i).classList.toggle("right", !bad);
        });
      },
      lock(reveal) {
        s.items.forEach((x, i) => {
          const row = by(i);
          row.classList.remove("wrong");
          row.classList.add("right");
          [...row.querySelectorAll("button")].forEach((b, n) => {
            if (reveal) b.setAttribute("aria-pressed", String(n === x.bin));
            b.disabled = true;
          });
        });
      },
    };
  },
  code(s: CodeCheck, submit, changed, old) {
    const plan = Ways.finger() && Pieces.of(s);
    return plan
      ? eitherWay(s, plan, submit, changed, old)
      : typed(s, submit, changed, old);
  },
  spot: (s, submit, changed, old) => Marks.spot(s, changed, old),
  label: (s, submit, changed, old) => Marks.label(s, changed, old),
  tool(s: ToolCheck, submit, changed, old) {
    let state: unknown,
      says = "",
      things: string[] = [],
      timer: number | undefined;
    try {
      state = old ? JSON.parse(old) : undefined;
    } catch {}
    const look = () =>
        Promise.all([tool.describe(), tool.things()]).then(
          (all) => ([says, things] = all),
          () => {},
        ),
      tool = Tools.mount({
        tool: s.tool,
        setup: s.setup,
        now: state,
        // It reports every step of a movement.
        change() {
          Flight.home();
          clearTimeout(timer);
          timer = setTimeout(() => {
            changed();
            look();
          }, 250);
        },
        submit: () => primary?.(),
        failed: () => box.dispatchEvent(new Event("failed")),
      }),
      box = h("div.toolTask", tool.el);
    look();
    return {
      el: box,
      tool,
      // For Pip, in words.
      answer: () => says,
      things: () => things,
      ready: () => true,
      show() {},
      lock(reveal) {
        clearTimeout(timer);
        const last = reveal ? s.solved : tool.state();
        if (tool.works()) tool.show(last, true).catch(() => {});
      },
    };
  },
  explain(s: ExplainCheck, submit, changed, old, lang) {
    const area = h("textarea", {
      rows: 4,
      maxLength: 4000,
      placeholder: "A few words are enough. Say it as you would to a friend.",
      "aria-label": "Your answer",
      oninput: changed,
    });
    const field = answerField({
        area,
        lang: lang ?? tongue(),
        old: old ?? "",
        changed,
        send: () => primary?.(),
      }),
      box = h("div.answerBox", area),
      mic = Pip.microphone?.(area, box, () => s.prompt),
      // Talking to a phone is easier than typing on it, but not everywhere.
      aloud = h("div.ways");
    function ways() {
      const quiet = !!mic && Ways.quiet(),
        judged = Lesson.judged(s),
        link = (label: string, act: () => void) =>
          h("button.link", { type: "button", onclick: act }, label);
      box.classList.toggle("aloud", !!mic && !quiet);
      box.classList.toggle("hushed", quiet);
      aloud.replaceChildren(
        quiet
          ? link("I can speak again", () => {
              Ways.hush(false);
              ways();
            })
          : mic
            ? link("I can’t speak right now", () => {
                Ways.hush(true);
                App.toast(tr("For an hour nothing asks you to speak."));
                ways();
                if (judged && !field.value()) turn();
                else area.focus({ preventScroll: true });
              })
            : "",
        judged && (quiet || !mic) ? link("Answer by tapping", turn) : "",
      );
    }
    // The question itself takes another form, so its box has to do that.
    const turn = () => box.dispatchEvent(new Event("turn", { bubbles: true }));
    if (Ways.finger()) {
      box.append(aloud);
      ways();
    }
    // Beside the button to speak.
    box.append(field.el);
    return {
      el: box,
      answer: field.value,
      long: field.long,
      settled: mic?.settled,
      put: field.put,
      ready: () => true,
      // The keyboard would cover the question and the button to speak.
      focus: () => box.matches(".aloud") || area.focus({ preventScroll: true }),
      show() {},
      // Now it is there to be compared, so it takes only the room it needs.
      lock() {
        area.disabled = true;
        field.lock();
        area.hidden = !area.value.trim() && !field.el.hidden;
        box.classList.add("said");
        area.style.transition = "none";
        area.style.height = "0";
        area.style.height = area.scrollHeight + 4 + "px";
      },
    };
  },
};
// What was typed or built survives closing the app, and so do the tries that failed. In
// a lesson it also goes to the other devices. Doing a lesson once more stays on this one.
const draftKey = () => "lemmahop-code:" + Progress.scope() + ":" + run!.course;
interface Draft {
  // For a practice tool its state as JSON.
  code: string;
  trail: Try[];
  // Its number, and which drafts of other devices went into it.
  n?: number;
  saw?: Record<string, number>;
}
const kept = (s: Check) =>
  ["code", "tool"].includes(s.kind) && run?.mode === "learn";
const packed = (answer: Answer | undefined) =>
  answer === undefined
    ? ""
    : typeof answer === "object"
      ? JSON.stringify(answer)
      : String(answer);
const markFor = (s: Check): Trail.Mark | null => {
  const step = run?.trail ? run.steps!.indexOf(s) : -1;
  return step < 0 ? null : [step, run!.beats[run!.at]?.again || 0];
};
function drafted(s: Check): Draft | null {
  const mark = markFor(s),
    t = run?.trail;
  if (t && mark) {
    const { now } = Trail.drafts(t.records.rows(), t.round, mark, device);
    if (now) return { code: now.text, trail: (now.trail as Try[]) || [] };
  }
  if (!kept(s)) return null;
  try {
    const old = JSON.parse(localStorage.getItem(draftKey()) || "null");
    return old?.prompt === s.prompt && typeof old.code === "string"
      ? { code: old.code, trail: old.trail || [] }
      : null;
  } catch {
    return null;
  }
}
function draft(s: Check, now: Draft | null) {
  const mark = markFor(s),
    t = run?.trail;
  if (t && mark) {
    const rows = t.records.rows(),
      id = Trail.id.draft(t.round, mark, device),
      had = rows.some((r) => r.id === id),
      { next, saw } = Trail.drafts(rows, t.round, mark, device);
    for (const [by, n] of Object.entries(now?.saw || {}))
      saw[by] = Math.max(saw[by] || 0, n);
    localStorage.removeItem(draftKey());
    // Any takes a lot, but the state of a practice tool can be anything.
    if ((!now && !had) || (now && now.code.length > 100000)) return;
    return t.records.put([
      {
        id,
        data: JSON.stringify({
          n: Math.max(now?.n || 0, now ? 1 : next),
          text: now?.code || "",
          saw,
          ...(now?.trail.length ? { trail: now.trail } : {}),
        } satisfies Trail.Draft),
      },
    ]);
  }
  if (!kept(s)) return;
  try {
    if (!now) localStorage.removeItem(draftKey());
    else
      localStorage.setItem(
        draftKey(),
        JSON.stringify({
          prompt: s.prompt,
          code: now.code.slice(0, 32000),
          trail: now.trail,
        }),
      );
  } catch {}
}
const testRow = (right: boolean, content: Child) =>
  h(
    "li",
    { data: { hit: right ? "yes" : "no" } },
    h(
      "span.mark",
      { "aria-label": right ? "works" : "does not work" },
      right ? "✓" : "✕",
    ),
    h("span", content),
  );
// Which examples work, which do not, and where Python stopped.
function outcome(s: CodeCheck, r: Outcome) {
  const parts: HTMLElement[] = [];
  if (r.error)
    parts.push(
      h(
        "div.feedback.wrong",
        { role: "status" },
        h("span.mark", { "aria-hidden": "true" }, "✕"),
        h(
          "div",
          h(
            "strong",
            (r.error.kind === "Compiler"
              ? tr("The compiler stopped")
              : tr`${Languages.of(s)!.name} stopped`) +
              (r.error.line ? tr` in line ${r.error.line}` : ""),
          ),
          h("p", CodeTask.explain(r.error, s)),
          // Rust explains its errors well, and reading them is part of learning it.
          r.error.full
            ? h("pre.trouble", r.error.full)
            : r.error.text &&
                h(
                  "code.trouble",
                  (r.error.kind === "Compiler" ? "" : r.error.kind + ": ") +
                    r.error.text,
                ),
        ),
      ),
    );
  else {
    const v = CodeTask.view(s, r),
      inside = v.examples.includes(v.first!),
      row = testRow,
      test = (t: TestRow) => {
        const x = t.result!;
        const note = x.right
          ? ""
          : x.none
            ? x.error
              ? "is not written yet."
              : tr`gives nothing back, but should give ${x.want}. Is there a return?`
            : x.error
              ? tr`stops. ${CodeTask.explain(x.error, s)} (${[x.error.kind === "panic" ? x.error.text : x.error.kind, x.error.line && tr`line ${x.error.line}`].filter(Boolean).join(", ")})`
              : tr`gives ${x.got}, but should give ${x.want}`;
        return row(x.right, [
          h("code", t.test.call),
          note && " " + note,
          t === v.first && t.test.why && h("small", Blocks.prose(t.test.why)),
        ]);
      };
    parts.push(
      h(
        "ul.tests",
        { "aria-label": "Tests" },
        v.examples.filter((x) => x.result).map(test),
        v.hidden > 0 &&
          row(
            v.right === v.hidden,
            v.right === v.hidden
              ? v.hidden === 1
                ? "The hidden test passes"
                : tr`All ${v.hidden} hidden tests pass`
              : (v.hidden === 1
                  ? tr("The hidden test does not pass")
                  : tr`${v.right} of ${v.hidden} hidden tests pass`) +
                  // One case at a time. The rest stays something to find out.
                  (inside || !v.first
                    ? ""
                    : tr(". This is the first that does not:")),
          ),
        v.first && !inside && test(v.first),
      ),
    );
  }
  if (r.printed?.trim())
    parts.push(
      h(
        "div.printed",
        h("small", "Your program printed"),
        h("pre", r.printed.trimEnd()),
      ),
    );
  return parts;
}
function feedback(
  kind: "right" | "wrong" | "plain",
  title: string,
  text?: string,
) {
  const mark = { right: "✓", wrong: "✕", plain: "→" }[kind];
  return h(
    "div.feedback." + kind,
    { role: "status" },
    h("span.mark", { "aria-hidden": "true" }, mark),
    h("div", title && h("strong", title), text && Blocks.prose(tr(text))),
  );
}

// An answer inside a sentence. A sign such as * would be read as markup there.
const short = (s: Check) =>
  s.kind === "gap" &&
  (s.code || /[^\p{L}\p{N}\s.,'’-]/u.test(Lesson.solution(s)))
    ? "`" + Lesson.solution(s) + "`"
    : Lesson.solution(s);
// One question from first look to final feedback. Calls finish({result, ...}).
interface Asking {
  recall: boolean;
  again?: number;
  // The question from memory at the end of a lesson.
  last?: boolean;
  // Said above the question.
  kind?: string;
  test?: boolean;
  // How long the idea rests in days, with a bet and without.
  bet?: { good: number; easy: number } | null;
  finish: (r: Finished) => void;
  // It was answered before, here or on another device.
  past?: Finished;
  // Where they can say that a wrong answer was right. "win" ends an open question.
  object?: (
    answer: Answer,
    open: () => boolean,
    win: (says: string) => void,
    outcome?: string,
  ) => HTMLElement;
}
// The page calls start once the box is on it.
interface CheckBox extends HTMLDivElement {
  start: () => void;
}
function check(
  given: Check,
  { recall, again, last, kind, test, bet, finish, object, past }: Asking,
) {
  let s: Check = given.kind === "gap" ? { ...given, ...codeGap(given) } : given;
  const box = h("div.check") as CheckBox,
    notes = h("div"),
    doubt = h("div.doubt"),
    wager = h("div.wager"),
    old = past
      ? { code: packed(past.answer), trail: [] }
      : drafted(given) || null,
    make = (text?: string | null): Control =>
      (inputs[s.kind] as Maker<Check>)(s, submit, update, text || null);
  // Whoever can neither speak nor type judges statements instead of explaining. What was
  // answered in that form, here or on another device, is shown in it again.
  const judged = given.kind === "explain" ? Lesson.judged(given) : null,
    form = (text?: string | null) => {
      if (judged) s = Lesson.judging(judged, text) ? judged : given;
    },
    task = h("p.judge", "Judge every statement."),
    back = h(
      "button.link",
      { type: "button", onclick: () => turn() },
      "Say it in my own words",
    );
  form(old?.code);
  if (judged && !past && !old?.code && Ways.finger() && Ways.quiet())
    s = judged;
  let item: Control = make(old?.code),
    words = "";
  const dress = () => {
    task.hidden = s !== judged;
    back.hidden = s !== judged || !!past;
  };
  dress();
  box.addEventListener("turn", turn);
  function turn() {
    if (!judged || over || busy) return;
    if (s !== judged) words = written();
    else Ways.hush(false);
    s = s === judged ? given : judged;
    swap(s === judged ? "" : words);
    notes.replaceChildren();
    dress();
    update();
    item.focus?.();
  }
  function swap(text: string) {
    const next = make(text);
    item.el.replaceWith(next.el);
    item = next;
    run!.tool = item.tool;
    run!.things = item.things || null;
  }
  let tries = 0,
    trail = old?.trail || [],
    hinted = false,
    sure = false,
    over = false,
    busy = false,
    putting = false,
    later: ReturnType<typeof setTimeout> | undefined;
  const written = () => {
      const state = item.tool?.state();
      return s.kind === "tool"
        ? state
          ? JSON.stringify(state)
          : ""
        : s.kind === "choice"
          ? ""
          : s === judged &&
              (item.answer!() as unknown[]).every((x) => x === null)
            ? ""
            : packed(item.answer?.());
    },
    first = written();
  // What is there without anybody having done something.
  let start = first,
    known = old?.code || first,
    own = false,
    number = 0;
  const saw: Record<string, number> = {};
  // Higher than every draft that is known here.
  function count() {
    const t = run?.trail,
      mark = markFor(given);
    if (t && mark)
      number = Math.max(
        number,
        Trail.drafts(t.records.rows(), t.round, mark, device).next - 1,
        ...Object.values(saw),
      );
    return ++number;
  }
  function wrote() {
    const text = written();
    if (over || putting || text === known) return;
    known = text;
    own = true;
    const t = run?.trail,
      mark = markFor(given);
    if (!t || !mark) return draft(given, { code: text, trail });
    if (t.draft) t.draft.typed = Date.now();
    count();
    if (s.kind !== "tool")
      t.records.typing({
        round: t.round,
        mark,
        by: device,
        n: number,
        text,
      });
    clearTimeout(later);
    // Every save stays in the history of Any, so one when they pause is enough.
    later = setTimeout(saveDraft, 1000);
  }
  function saveDraft() {
    clearTimeout(later);
    later = undefined;
    if (!over) draft(given, { code: known, trail, n: number, saw });
  }
  // Another device has written this.
  function put({ by, n, text }: Heard) {
    if (over || busy || !box.isConnected || (saw[by] || 0) > n) return;
    saw[by] = n;
    if (text === written()) return;
    putting = true;
    clearTimeout(later);
    const before = s;
    if (text) form(text);
    if (item.put && text && s === before) item.put(text);
    else {
      swap(text);
      dress();
    }
    known = text;
    own = false;
    putting = false;
    update();
  }
  const prompt = item.prompt || h("div.prompt", Blocks.prose(s.prompt));
  new MutationObserver(() => requestAnimationFrame(() => clear(notes))).observe(
    notes,
    { childList: true },
  );
  box.append(
    h(
      "small.kind",
      kind
        ? kind
        : s.guess
          ? "Take a guess"
          : again
            ? "One more look"
            : recall || last
              ? "From memory"
              : kinds[s.kind],
    ),
    ...(s.figure &&
    (again ||
      recall ||
      s.point ||
      !run?.lesson ||
      !Figures.above(Lesson.steps(run.lesson), s))
      ? [Marks.above(s)].filter((x) => !!x)
      : []),
    prompt,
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
    ...(judged ? [task] : []),
    item.el,
    ...(judged ? [back] : []),
    ...(bet ? [wager] : []),
    notes,
    doubt,
  );
  const stake = () =>
    wager.replaceChildren(
      h(
        "button.quiet#sure",
        {
          "aria-pressed": String(sure),
          title: "I’m sure (S)",
          onclick() {
            if (over || busy) return;
            sure = !sure;
            stake();
            wager.querySelector("button")!.focus({ preventScroll: true });
          },
        },
        "I’m sure",
      ),
      h(
        "small",
        { role: "status" },
        sure
          ? tr`Right: it comes back ${Memory.distance(bet!.easy)}, not ${Memory.distance(bet!.good)}. Wrong: one extra recall.`
          : "",
      ),
    );
  if (bet) stake();
  // One objection at a time. While Pip checks it, they can go on trying.
  function wrong(answer: Answer, outcome?: string) {
    if (!object || doubt.querySelector("[aria-busy=true]")) return;
    doubt.replaceChildren(
      object(
        answer,
        () => !over,
        (says) => {
          if (over) return;
          item.show({ right: true, why: "" }, answer);
          item.lock(false);
          notes.replaceChildren(feedback("right", "You were right", says));
          box.classList.add("won");
          cheer(notes.querySelector<HTMLElement>(".mark"));
          done("right", { answer });
        },
        outcome,
      ),
    );
  }
  const hint = () => {
    if (hinted || !s.hint) return;
    hinted = true;
    // With a hint there is nothing left to bet on.
    sure = false;
    wager.remove();
    notes.append(feedback("plain", "Hint", s.hint));
    update();
  };
  function unsure() {
    if (over) return;
    if (s.kind === "explain") return reveal("");
    over = true;
    if (test) {
      item.lock(false);
      notes.replaceChildren(feedback("plain", "", "The lesson gets there."));
      return done("unsure");
    }
    item.lock(true);
    if (s.kind === "code") {
      if (run!.tested) missed(run!.tested);
      notes.replaceChildren(
        feedback("plain", "Here is how it works", s.why),
        solved(),
      );
      return done("unsure");
    }
    if (s.kind === "tool") {
      if (run!.rows) unmet(run!.rows);
      notes.replaceChildren(feedback("plain", "This is one solution", s.why));
      return done("unsure");
    }
    notes.replaceChildren(
      feedback(
        "plain",
        "Here is how it works",
        [
          s.kind === "number" || s.kind === "gap"
            ? tr`The answer is **${short(s)}**.`
            : "",
          s.why,
        ]
          .filter(Boolean)
          .join(" "),
      ),
    );
    done("unsure");
  }
  function done(result: Finished["result"], more: Partial<Finished> = {}) {
    over = true;
    back.hidden = true;
    clearTimeout(later);
    // What was handed in is kept as an answer.
    draft(given, null);
    if (run?.trail) run.trail.draft = null;
    wager.remove();
    finish({ result, tries, hinted, sure, trail, saw, ...more });
  }
  function submit(answer: Answer) {
    if (over || busy) return;
    if (s.guess) {
      item.show("guess", answer);
      item.lock(false);
      notes.replaceChildren(
        feedback(
          "plain",
          "",
          s.kind === "number"
            ? "Keep that number in mind."
            : "Keep your guess in mind. The answer comes next.",
        ),
      );
      return done("guess");
    }
    if (s.kind === "explain") return judge(answer as string);
    if (s.kind === "code") return execute(answer as string);
    if (s.kind === "tool") return examine(s);
    const result = Lesson.grade(s, answer);
    if (result.invalid) {
      notes.replaceChildren(feedback("plain", "", result.why));
      return;
    }
    tries++;
    item.show(result, answer);
    if (result.right) {
      item.lock(false);
      const good = feedback(
        "right",
        tries === 1 ? praise() : "Now it fits",
        s.why,
      );
      notes.replaceChildren(good);
      box.classList.add("won");
      cheer(good.querySelector<HTMLElement>(".mark"), tries === 1);
      return done(tries === 1 ? "right" : "fixed", { answer });
    }
    if (test) {
      item.lock(false);
      notes.replaceChildren(
        feedback("wrong", "Not yet", result.why),
        feedback(
          "plain",
          "",
          "This question comes again at the end of the lesson.",
        ),
      );
      return done("wrong", { answer });
    }
    report(s === judged ? s : given, answer, result);
    wrong(answer);
    if (recall || tries >= (s.kind === "choice" ? s.options.length - 1 : 3)) {
      item.lock(true);
      const solution = ["number", "gap"].includes(s.kind)
        ? tr`The answer is **${short(s)}**. `
        : "";
      notes.replaceChildren(
        feedback("wrong", "Not this time", result.why),
        feedback("plain", "", solution + (s.why || "")),
      );
      return done("wrong", { answer });
    }
    notes.replaceChildren(
      feedback("wrong", result.close ? "Close" : "Not quite", result.why),
    );
    update();
    point();
  }
  // Pip sits down beside the first thing that is wrong, where that has a place.
  function point(place = item.spot) {
    if (place) after(() => box.isConnected && Flight.to(place, true));
  }
  // Code runs against the examples. Trying is part of programming, so there is
  // no limit in a lesson, and a slip of the pen is never a wrong answer.
  async function execute(code: string) {
    busy = true;
    item.show(0);
    update();
    notes.replaceChildren(
      feedback(
        "plain",
        "",
        tr`${CodeTask.where(s as CodeCheck) === "cloud" ? CloudRun.name : Languages.of(s as CodeCheck)!.name} runs your code.`,
      ),
    );
    const r = await CodeTask.run(s as CodeCheck, code);
    if (over || !box.isConnected) return;
    busy = false;
    // The service may be back in a minute, so the task stays open.
    if (r.sorry) {
      notes.replaceChildren(feedback("plain", "", r.sorry));
      return update();
    }
    if (r.unavailable) return unavailable();
    run!.tested = r;
    if (!CodeTask.own(r.error)) tries++;
    if (!r.passed) {
      trail = Gaps.note(trail, s as CodeCheck, code, r);
      draft(given, { code, trail, n: count(), saw });
    }
    const parts = outcome(s as CodeCheck, r);
    if (!r.passed && !r.error)
      wrong(code, parts.map((el) => el.textContent).join("\n"));
    if (r.passed) {
      item.lock();
      const good = feedback(
        "right",
        tries === 1 ? praise() : "Now it works",
        s.why,
      );
      notes.replaceChildren(good, ...parts, solved("One way to write it"));
      box.classList.add("won");
      cheer(good.querySelector<HTMLElement>(".mark"), tries === 1);
      return done(tries === 1 || test ? "right" : "fixed", { answer: code });
    }
    item.show(
      r.error?.line || r.results.find((x) => x.error)?.error!.line || 0,
    );
    if ((recall || test) && tries >= 3) {
      item.lock();
      if (test)
        parts.push(
          feedback(
            "plain",
            "",
            "This task comes again at the end of the lesson.",
          ),
        );
      else {
        missed(r);
        parts.push(feedback("plain", "", s.why), solved());
      }
      notes.replaceChildren(...parts);
      return done("wrong", { answer: code });
    }
    notes.replaceChildren(...parts);
    update();
    point();
  }
  // The tool says which conditions hold. Trying is what it is there for, so there is
  // no limit in a lesson either.
  async function examine(s: ToolCheck) {
    busy = true;
    update();
    let rows: Row[];
    try {
      rows = await item.tool!.judge(s.goal);
    } catch {
      busy = false;
      if (!over && box.isConnected) absent();
      return;
    }
    if (over || !box.isConnected) return;
    busy = false;
    tries++;
    run!.rows = rows;
    const all = h(
        "ul.tests",
        { "aria-label": "What the task asks for" },
        rows.map((r) => testRow(r.ok, math("span", r.text))),
      ),
      answer = item.answer!();
    if (rows.every((r) => r.ok)) {
      item.lock(false);
      const good = feedback(
        "right",
        tries === 1 ? praise() : "Now it works",
        s.why,
      );
      notes.replaceChildren(good, all);
      box.classList.add("won");
      cheer(good.querySelector<HTMLElement>(".mark"), tries === 1);
      return done(tries === 1 || test ? "right" : "fixed", { answer });
    }
    if ((recall || test) && tries >= 3) {
      item.lock(!test);
      if (!test) unmet(rows);
      notes.replaceChildren(
        all,
        test
          ? feedback(
              "plain",
              "",
              "This task comes again at the end of the lesson.",
            )
          : feedback("plain", "This is one solution", s.why),
      );
      return done("wrong", { answer });
    }
    notes.replaceChildren(all);
    update();
    const at = rows.find((r) => !r.ok && r.at)?.at;
    if (at) point(() => item.tool!.where(at));
  }
  function unmet(rows: Row[]) {
    const first = rows.find((r) => !r.ok);
    run!.wrong.push({
      prompt: s.prompt,
      thought: first?.text || (item.answer!() as string),
      why: s.why,
    });
  }
  // The tool is on another device, or it does not start here.
  function absent() {
    if (over) return;
    item.lock(false);
    notes.replaceChildren(
      feedback(
        "plain",
        "This exercise needs a practice tool",
        [Lesson.solution(s), s.why].filter(Boolean).join("\n\n"),
      ),
    );
    done("seen");
  }
  // Nobody can find anything in a picture that is not here.
  function unseen() {
    if (over) return;
    item.lock(false);
    notes.replaceChildren(
      feedback(
        "plain",
        "This question needs its picture",
        [Lesson.solution(s).replace(/\n/g, "\n\n"), s.why]
          .filter(Boolean)
          .join("\n\n"),
      ),
    );
    done("seen");
  }
  // Without the packages of a task there is still something to read.
  function unavailable() {
    item.lock();
    const uses = ((s as CodeCheck).uses || []).join(", "),
      { name } = Languages.of(s as CodeCheck) || {
        name: (s as CodeCheck).lang,
      },
      plugin = Plugins.needed(s as CodeCheck);
    notes.replaceChildren(
      ...([
        feedback(
          "plain",
          tr`${name} cannot run this here`,
          tr`${uses ? tr`This task needs ${uses}. ` : ""}Compare your code with the solution.`,
        ),
        // The task was written on another computer, or before it was removed.
        plugin &&
          Plugins.off(plugin) &&
          h(
            "button",
            { style: "margin-top:12px", onclick: () => plugin.open!() },
            plugin.invite,
          ),
        solved(),
      ].filter(Boolean) as Node[]),
    );
    done("seen");
  }
  const solved = (title = "A solution") =>
    h(
      "details.solution",
      { open: title === "A solution" },
      h("summary", title),
      h(
        "pre.codeFigure",
        paintCode(h("code"), (s as CodeCheck).solution, (s as CodeCheck).lang),
      ),
    );
  function missed(r: Outcome) {
    const first = r.error ? null : CodeTask.view(s as CodeCheck, r).first,
      bad = first?.result;
    run!.wrong.push({
      prompt: s.prompt,
      thought: r.error
        ? r.error.kind
        : first
          ? tr`${first.test.call} gave ${bad!.got || bad!.error?.kind}`
          : "The program ended too early",
      why: first?.test.why || s.why,
    });
  }
  // Free text. The tutor compares it with the key points. Without a tutor the
  // learner does that, which is good practice as well.
  async function judge(answer: string) {
    const pip = !!answer && Tutor.ready(),
      { r, show } = reveal(answer, pip);
    if (!pip) return;
    let verdict: Verdict;
    try {
      verdict = await Tutor.judge(s as ExplainCheck, answer, show);
    } catch (error) {
      verdict = { failed: Tutor.explainError(error) };
    }
    show(verdict);
    const { words } = verdict;
    if (words && box.isConnected) point(Flight.words(() => [item.el], words));
    if (verdict.grade! >= 3) box.classList.add("won");
    r.verdict = verdict;
    r.suggested = verdict.grade || 0;
    r.arrived?.();
  }
  // The complete answer is there at once. Comparing is worth more than waiting,
  // and what Pip says about it comes in below.
  function reveal(answer: string, reading = false) {
    const r: Finished = {
        result: "said",
        answer,
        suggested: answer ? 0 : 1,
        saw,
        rate: true,
      },
      marks = (s as ExplainCheck).points.map(() => h("span.mark", "•")),
      pip = h("div.pipSays", { role: "status" });
    const show = (part: Verdict) => {
      part.points?.forEach((hit, i) => {
        if (!marks[i]) return;
        marks[i].textContent = hit ? "✓" : "○";
        marks[i].setAttribute("aria-label", tr(hit ? "covered" : "missing"));
        marks[i].parentElement!.dataset.hit = hit ? "yes" : "no";
      });
      if (part.feedback)
        pip.replaceChildren(
          feedback(part.grade! >= 3 ? "right" : "plain", "", part.feedback),
        );
      if (part.failed)
        pip.replaceChildren(
          h("div.notice", tr`${part.failed} Compare it yourself this time.`),
        );
    };
    if (over) return { r, show };
    over = true;
    item.lock(true);
    if (reading)
      pip.append(
        h(
          "div.feedback.plain",
          face("pip"),
          h(
            "div",
            h("span.thinking", h("i"), h("i"), h("i")),
            h("small", "Pip reads your answer. Compare it yourself meanwhile."),
          ),
        ),
      );
    notes.replaceChildren(
      h(
        "div.feedback.plain",
        h("span.mark", "→"),
        h(
          "div",
          h("strong", "A complete answer"),
          Blocks.prose((s as ExplainCheck).answer),
          h("small", answer ? "What it needs" : "Key points"),
          h(
            "ul.points",
            (s as ExplainCheck).points.map((p, i) =>
              h("li", marks[i], math("span", p)),
            ),
          ),
        ),
      ),
      ...(reading ? [pip] : []),
    );
    finish(r);
    return { r, show };
  }
  function update() {
    if (over) return;
    const open = s.kind === "explain";
    wrote();
    controls({
      label:
        s.kind === "choice"
          ? ""
          : s.guess
            ? "Lock it in"
            : open
              ? "Compare"
              : s.kind === "code"
                ? "Run"
                : "Check",
      act:
        s.kind === "choice"
          ? null
          : item.ready!() || open
            ? () => {
                const send = () => submit(item.answer!());
                if (item.settled) item.settled(send);
                else send();
              }
            : null,
      hint: !s.guess && s.hint && !hinted && !test ? hint : null,
      unsure: s.guess ? null : unsure,
      busy,
      ...(["code", "tool"].includes(s.kind)
        ? { key: "⇧ ↵" }
        : item.long?.()
          ? { key: strong() }
          : {}),
    });
  }
  run!.key = (n) => !over && item.key?.(n);
  run!.focus = () => !over && item.focus?.();
  run!.hint = () => !over && !test && hint();
  run!.tested = null;
  run!.rows = null;
  run!.tool = item.tool;
  run!.things = item.things || null;
  run!.work = ["code", "tool"].includes(s.kind)
    ? () => item.answer!() as string
    : null;
  // How it ended, without the tries that led there.
  function settle(r: Finished) {
    over = true;
    const good = ["right", "fixed"].includes(r.result),
      guess = r.result === "guess";
    if (guess && r.answer !== undefined && s.kind === "choice")
      item.show("guess", r.answer);
    if (
      good &&
      r.answer !== undefined &&
      ["choice", "order", "sort", "label", "spot"].includes(s.kind)
    )
      item.show(Lesson.grade(s, r.answer), r.answer);
    item.lock(!good && !guess);
    if (good) box.classList.add("won");
    notes.replaceChildren(
      ...(guess
        ? []
        : [
            feedback(
              good ? "right" : "plain",
              good
                ? r.result === "right"
                  ? "That’s right"
                  : "Now it works"
                : "Here is how it works",
              [
                !good && ["number", "gap"].includes(s.kind)
                  ? tr`The answer is **${short(s)}**.`
                  : "",
                s.why,
              ]
                .filter(Boolean)
                .join(" "),
            ),
          ]),
      ...(s.kind === "code"
        ? [solved(good ? "One way to write it" : "A solution")]
        : []),
    );
    if (r.result === "wrong" && r.answer !== undefined) wrong(r.answer);
  }
  box.start = () => {
    if (past) return settle(past);
    const t = run!.trail,
      mark = markFor(given);
    if (t && mark)
      t.draft = {
        mark,
        put,
        mine: () => (own && !!known && known !== start) || tries > 0 || busy,
        typed: 0,
        n: () => number,
        flush: () => later && saveDraft(),
      };
    if (item.tool) {
      if (!item.tool.works()) return absent();
      start = written();
      known ||= start;
      item.el.addEventListener("failed", absent);
    }
    item.gone?.(unseen);
    if (over) return;
    if (!CodeTask.possible(s)) {
      if (!CodeTask.asks(s as CodeCheck)) return unavailable();
      const ask = Plugins.ask(Plugins.needed(s as CodeCheck)!, {
        yes() {
          notes.replaceChildren();
          box.start();
        },
        no: unavailable,
        later: "Only compare with the solution",
      });
      notes.replaceChildren(ask);
      // The page has scrolled to the task before this question made it longer.
      requestAnimationFrame(() => ask.scrollIntoView({ block: "nearest" }));
      return controls({ label: "", act: null, unsure });
    }
    update();
    item.focus?.();
  };
  return box;
}
// The bar at the bottom must not hide what was just said about an answer, nor the
// offer below it. A long text starts at the top and is not pushed out there.
function clear(notes: HTMLElement) {
  if (!notes.childElementCount || !notes.isConnected) return;
  const last = row?.isConnected ? row : notes.closest(".step") || notes,
    hidden =
      last.getBoundingClientRect().bottom -
      deck.getBoundingClientRect().top -
      4,
    room = notes.getBoundingClientRect().top - 92;
  if (Math.min(hidden, room) > 0)
    window.scrollBy({
      top: Math.min(hidden, room),
      behavior: still() ? "auto" : "smooth",
    });
}
const report = (s: Check, answer: Answer, result: Grading) => {
  // Missed on purpose, because the lesson asked for it.
  if (s.play) return;
  run!.wrong.push({
    prompt: Lesson.asked(s, "___"),
    thought: [Lesson.said(s, answer)].flat().join(", "),
    why: result.why,
  });
};

// --- showing steps ------------------------------------------------------------
function reach(el: HTMLElement, focus = true) {
  el.tabIndex = -1;
  if (focus) el.focus({ preventScroll: true });
  const top = el.getBoundingClientRect().top + scrollY - 92,
    still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top, behavior: still ? "auto" : "smooth" });
}
function wrap(s: Step, content: Node | null) {
  const el = h("div.step." + s.type, content);
  if (s.type === "text" && run!.lesson)
    courseMap.linkConcepts(content as HTMLElement, run!.lesson);
  return el;
}
const onward = () =>
  goesOn() ? "Continue" : run!.mode === "recall" ? "Finish" : "Finish lesson";
const goesOn = () => run!.at + 1 < run!.beats.length || !!run!.writing;
function showBeat() {
  const beat = run!.beats[run!.at];
  if (!beat) return run!.writing ? keepUp(true) : finish();
  renew(beat);
  const first: HTMLElement[] = [];
  // What is uncovered or shown one by one before the lesson goes on.
  let example: ReturnType<typeof Blocks.example> | undefined,
    tour: ReturnType<typeof Marks.tour> | null = null;
  for (const s of beat.steps) {
    if (s.type === "check") {
      run!.shown = [];
      return showCheck(beat, s);
    }
    if (s.type === "do") return showDeed(beat, s);
    const content =
        s.type === "example"
          ? (example = Blocks.example(s, 1))
          : Blocks.render(s),
      el = wrap(s, content);
    el.classList.add("enter");
    list.append(el);
    first.push(el);
    if (s.type === "figure") tour = el.querySelector(".tour");
    run!.writing?.page.set(s, el);
  }
  const next = () => {
    if (example?.left()) {
      example.more();
      label();
      example.lastElementChild!.lastElementChild!.scrollIntoView({
        block: "center",
        behavior: "smooth",
      });
      return;
    }
    if (tour?.left()) return tour.more();
    step();
  };
  const label = () =>
    controls({
      label: example?.left()
        ? "Next line"
        : tour?.left()
          ? "Next place"
          : goesOn()
            ? "Continue"
            : "Finish",
      act: next,
    });
  tour?.addEventListener("stop", () => run?.shown === first && label());
  label();
  run!.shown = first;
  pace();
  if (run!.at > run!.start || beat.extra) reach(first[0]);
  bookmark();
}
// Pip may have written a new question while the ones before it were answered.
function renew(beat: Beat) {
  const c = beat.worn && Courses.get(beat.from!.course.id),
    next = c && Recall.next(c, beat.from!.lesson);
  if (next && next.unseen)
    Object.assign(beat, { steps: [next.step], card: next.card, worn: false });
}
// Something to try in the app itself. The page notices when it happened, and
// whoever does not want to goes on without it.
function showDeed(beat: Beat, s: DoStep) {
  const task = Blocks.prose(s.text),
    notes = h("div"),
    box = h(
      "div.check",
      h("small.kind", "Your turn"),
      h("div.prompt", task),
      notes,
    ),
    el = h("div.step.enter", box);
  courseMap.linkConcepts(task, run!.lesson!);
  list.append(el);
  run!.shown = [el];
  controls({
    label: "",
    extra: h("button.quiet", { id: "skipDeed", onclick: step }, "Skip this"),
  });
  pace();
  reach(el, false);
  bookmark();
  beat.did = () => {
    beat.did = null;
    tried = "";
    const good = feedback("right", "", s.done);
    notes.replaceChildren(good);
    box.classList.add("won");
    cheer(good.querySelector<HTMLElement>(".mark"));
    controls({ label: "Continue", act: step });
  };
  // It can lead away from the lesson. Then the page is a new one on the way back.
  if (
    tried === deed(s) ||
    (s.kind === "leave" && run!.at === run!.start && run!.at)
  )
    beat.did();
}
let tried = "";
const deed = (s: DoStep) => run!.lesson!.id + "/" + s.kind;
function did(kind: DoStep["kind"]) {
  const beat = (run?.mode === "learn" && run!.beats[run!.at]) as
      Beat | undefined,
    s = beat?.steps?.[0];
  if (s?.type !== "do" || s.kind !== kind || !beat!.did) return;
  if (App.view() === "lesson") beat!.did();
  else tried = deed(s);
}
function step() {
  const before = run!.at;
  letGo();
  run!.beats[run!.at].done = true;
  run!.at++;
  advance(before);
  showBeat();
}
function showCheck(beat: Beat, s: Check) {
  const lastRecall =
      run!.mode === "learn" &&
      run!.at === run!.beats.length - 1 &&
      s.kind === "explain",
    recall = run!.mode === "recall";
  if (recall) list.replaceChildren();
  list.classList.toggle("closed", lastRecall && !beat.again);
  if (lastRecall)
    for (const el of list.children) (el as HTMLElement).hidden = true;
  const el = h("div.step.enter");
  if (recall && beat.from)
    el.append(
      h("small.kind", beat.from.lesson.name + " · " + beat.from.course.name),
    );
  const box = check(s, {
    recall,
    again: beat.again,
    last: lastRecall,
    test: beat.test,
    // Free answers are graded by the learner, who can say there how easy it was.
    bet:
      recall && !beat.again && s.kind !== "explain" && beat.from
        ? Sure.stake(Courses.get(beat.from.course.id)!, beat.from.lesson.id)
        : null,
    past: beat.answer,
    kind: beat.test
      ? "The hardest question"
      : beat.extra
        ? "A smaller step"
        : undefined,
    finish: (r) => answered(beat, s, r, box, el),
    object:
      ["learn", "recall"].includes(run!.mode) &&
      !beat.test &&
      Objection.possible(s)
        ? objection(beat, s)
        : undefined,
  });
  // The name of the idea can be the answer, so a recall shows it afterwards.
  const origin = el.querySelector<HTMLElement>(":scope > .kind");
  if (origin) origin.hidden = true;
  el.append(box);
  if (beat.test)
    el.append(
      h(
        "p.peek",
        { style: "margin-top:12px" },
        h(
          "small",
          tr`Get it right and you skip ${run!.skips} ${run!.skips === 1 ? "step" : "steps"}.`,
        ),
      ),
    );
  list.append(el);
  run!.shown = [el];
  pace();
  if (lastRecall) {
    const peek = h(
      "button.link",
      {
        onclick() {
          run!.peeked = true;
          for (const x of list.children) (x as HTMLElement).hidden = false;
          peek.remove();
        },
      },
      "Show the lesson again",
    );
    el.append(
      h(
        "p.peek",
        { style: "margin-top:12px" },
        h("small", "The lesson is hidden so that you answer from memory. "),
        peek,
      ),
    );
  }
  if (run!.at > run!.start || recall || beat.test || beat.extra)
    reach(el, false);
  box.start();
  if (beat.answer) controls({ label: onward(), act: step });
  bookmark();
}
function answered(
  beat: Beat,
  s: Check,
  r: Finished,
  box: HTMLElement,
  el: HTMLElement,
) {
  beat.result = ["right", "guess"].includes(r.result)
    ? "right"
    : ["said", "seen"].includes(r.result)
      ? null
      : // What works in the end was worked out, not missed.
        ["code", "tool"].includes(s.kind) && r.result === "fixed"
        ? "right"
        : "missed";
  beat.answer = r;
  if (!r.rate) keep(beat, s, r);
  if (run!.trail) run!.trail.missed = run!.wrong.length;
  if (s.kind === "code" && (!beat.test || r.result === "right"))
    learnFrom(beat, s, r, box);
  for (const x of list.children) (x as HTMLElement).hidden = false;
  const origin = el.querySelector<HTMLElement>(":scope > .kind");
  if (origin) origin.hidden = false;
  el.querySelector(".peek")?.remove();
  if (beat.test) {
    const right = r.result === "right";
    // Not knowing it before the lesson is no mistake.
    if (!right) beat.result = null;
    if (right) {
      run!.asked++;
      run!.right++;
    }
    proved(beat, right);
    advance(run!.at);
    return controls({
      label: right ? "Continue" : "Back to the lesson",
      act: step,
    });
  }
  if (
    !s.guess &&
    !["said", "seen"].includes(r.result) &&
    !beat.again &&
    !beat.extra &&
    !s.play
  ) {
    run!.asked++;
    if (r.result === "right") run!.right++;
  }
  const label = onward();
  if (r.rate) return rate(beat, s, r, box, label);
  if (run!.mode === "recall") {
    const grade =
      r.result === "right" && !r.hinted
        ? Sure.grade(
            Courses.get(beat.from!.course.id)!,
            beat.from!.lesson.id,
            !!r.sure,
          )
        : beat.result === "right" || r.result === "seen"
          ? Memory.HARD
          : Memory.AGAIN;
    if (!beat.again) remember(beat, grade, r);
    if (grade === Memory.AGAIN && !beat.again && !beat.back)
      run!.beats.push(secondTry(beat));
    beat.when = h(
      "small",
      { style: "display:block;margin-top:14px" },
      beat.back
        ? "You skipped this one. Its lesson is back in your course."
        : upNext(beat),
    );
    box.append(beat.when);
  } else if (beat.result === "missed" && (beat.again || 0) < 2) {
    later(s, (beat.again || 0) + 1);
  }
  advance(run!.at);
  controls({ label, act: step });
  pace();
}
// Code that works in the end is a success. What did not work before shows what is
// missing, so Pip reads it, explains it here and remembers it for the next lessons.
function learnFrom(beat: Beat, s: CodeCheck, r: Finished, box: HTMLElement) {
  if (!r.trail?.length || !Tutor.ready()) return;
  const mine = run!,
    { at } = mine,
    course = beat.from?.course.id || mine.course!,
    note = (...what: Child[]) =>
      h("div.feedback.plain", face("pip"), h("div", what)),
    says = h(
      "div.pipSays",
      { role: "status" },
      note(
        h("span.thinking", h("i"), h("i"), h("i")),
        h("small", "Pip looks at your tries. You can go on meanwhile."),
      ),
    );
  box.append(says);
  Gaps.look({
    course,
    lesson: beat.from?.lesson.id || mine.lesson!.id,
    step: s,
    tries: r.trail,
    code: ["right", "fixed"].includes(r.result) ? (r.answer as string) : "",
  }).then(
    (found) => {
      if (!found.length)
        return says.replaceChildren(
          note(h("small", "Only slips. They happen to everybody.")),
        );
      const c = Courses.get(course);
      says.replaceChildren(
        ...found.map((id) => {
          const el = note(
            Blocks.prose(c?.gaps?.[id]?.right || ""),
            h("small", "Pip keeps this in mind for your next lessons. "),
            h(
              "button.link",
              {
                onclick() {
                  Gaps.clear(course, id);
                  el.replaceWith(note(h("small", "Then Pip forgets it.")));
                },
              },
              "It was only a slip",
            ),
          );
          return el;
        }),
      );
      // Whoever has gone on reads it at the end of the lesson.
      if (run === mine && mine.at === at)
        for (const id of found) mine.told.add(id);
    },
    // It is something extra. The lesson does not need it.
    () => says.remove(),
  );
}
const upNext = (beat: Beat): Child[] => [
  beat.again ? "" : tr`Next recall ${Memory.distance(days(beat))}. `,
  readLink(beat),
];
const readLink = (beat: Beat) =>
  h(
    "button.link",
    { onclick: () => peek(beat.from!.course.id, beat.from!.lesson.id) },
    "Read the lesson",
  );
const days = (beat: Beat) => {
  const m = Memory.get(
    Courses.get(beat.from!.course.id)!,
    beat.from!.lesson.id,
  )!;
  return Math.max(
    1,
    Math.round((m.due - Memory.morning(Date.now(), 0)) / Memory.DAY),
  );
};
const GRADES = ["Forgot", "Shaky", "Got it", "Easy"];
// The four grades to choose from, with the time until the next recall.
const grades = (plan: string[], pick: (g: Grade) => void) =>
  GRADES.map((name, i) =>
    h(
      "button",
      { onclick: () => pick((i + 1) as Grade) },
      h("span", name),
      h("small", plan[i]),
    ),
  );
const choose = (buttons: HTMLElement[], g = 0) =>
  buttons.forEach((b, i) => b.classList.toggle("suggested", i + 1 === g));
// The page has moved on since. Here the learner can still change what they said.
function said(beat: Beat) {
  const el = h("div.rated"),
    name = beat.from?.lesson.name;
  function closed() {
    el.replaceChildren(
      h(
        "small",
        name ? [math("span", tr`“${name}”: `)] : "",
        h("strong", GRADES[beat.grade! - 1]),
        " · ",
        h("button.link", { onclick: open }, "Change"),
      ),
    );
  }
  function open() {
    const buttons = grades(beat.plan!, (g) => {
      beat.rerate!(g);
      closed();
      el.querySelector("button")?.focus({ preventScroll: true });
    });
    choose(buttons, beat.grade);
    el.replaceChildren(
      h(
        "small",
        name ? math("span", tr`“${name}”: `) : "",
        tr("How well did it come to you?"),
      ),
      h(
        "div.grades",
        { role: "group", "aria-label": "How well did you remember it?" },
        buttons,
      ),
    );
    buttons[beat.grade! - 1].focus({ preventScroll: true });
  }
  closed();
  return el;
}
// The learner decides how it went. The tutor only suggests.
function rate(
  beat: Beat,
  s: Check,
  r: Finished,
  box: HTMLElement,
  label: string,
) {
  const mine = run!,
    where = beat.from
      ? { course: beat.from.course.id, id: beat.from.lesson.id }
      : { course: run!.course!, id: run!.lesson!.id },
    plan = Memory.preview(Courses.get(where.course)!, where.id).map((days) =>
      mine.mode === "learn" && mine.redo ? "" : Memory.distance(days),
    ),
    buttons = grades(plan, (g) => (beat.grade ? beat.rerate!(g) : pick(g)));
  const row = h(
    "div.grades",
    { role: "group", "aria-label": "How well did you remember it?" },
    buttons,
  );
  box.append(
    h(
      "p",
      { style: "margin-top:18px;font-weight:600" },
      "How well did it come to you?",
    ),
    row,
  );
  run!.key = (n) => buttons[n - 1]?.click();
  run!.hint = null;
  function pick(g: Grade) {
    if (beat.grade) return;
    settle(g);
    if (g >= 3) cheer(buttons[g - 1]);
    if (mine.mode === "recall") {
      if (!beat.again) remember(beat, g, r);
      if (g === Memory.AGAIN && !beat.again && !beat.back)
        mine.beats.push(secondTry(beat));
    }
    if (r.verdict?.misconception)
      run!.wrong.push({
        prompt: s.prompt,
        thought: r.answer as string,
        why: r.verdict.misconception,
      });
    beat.plan = plan;
    keep(beat, s, r);
    if (mine.trail) mine.trail.missed = mine.wrong.length;
    step();
    // In a lesson the grades are still in view above, and at the end they come again.
    if (mine.mode === "recall" && !beat.again && mine.beats[mine.at])
      list.append(said(beat));
  }
  function settle(g: Grade) {
    beat.grade = r.grade = g;
    beat.result = g >= 3 ? "right" : "missed";
    choose(buttons, g);
    if (mine.mode === "learn")
      mine.grade = mine.beats.findLast((b) => b.grade)!.grade;
  }
  beat.rerate = (g) => {
    if (g === beat.grade) return;
    settle(g);
    if (run === mine) keep(beat, s, r);
    if (mine.mode === "learn") mine.recount?.();
    else if (!beat.again) again(mine, beat, g, r);
  };
  // The learner decides, with or without waiting for Pip.
  function suggest() {
    const g = r.suggested as Grade | 0;
    choose(buttons, g);
    controls({
      label: g ? GRADES[g - 1] : "",
      act: g ? () => pick(g) : null,
    });
  }
  const mode = run!.mode;
  r.arrived = () => {
    if (!beat.grade) return box.isConnected && suggest();
    // Too late for this lesson, but not for the next ones.
    if (r.verdict?.misconception && mode === "learn")
      Courses.update(where.course, (c) =>
        Journey.record(
          c,
          where.id,
          false,
          "quiz",
          undefined,
          r.verdict!.misconception,
        ),
      );
  };
  suggest();
}
const secondTry = ({ from, steps }: Beat): Beat => ({
  steps: [
    Recall.again(
      Courses.get(from!.course.id)!,
      from!.lesson,
      steps[0] as Check,
    ),
  ],
  from,
  again: 1,
});
// "I think I was right". Pip reads it once more, while the learner goes on.
interface Protest {
  course: string;
  lesson: LessonData;
  step: Check;
  answer: Answer;
  outcome?: string;
  // They are still trying. Then "win" ends the question.
  open?: () => boolean;
  win?: (says: string) => void;
  // The question is still in view.
  here: () => boolean;
  acquit: () => void;
}
const objection =
  (beat: Beat, s: Check): NonNullable<Asking["object"]> =>
  (answer, open, win, outcome) => {
    const mine = run!,
      lesson = beat.from?.lesson || mine.lesson!,
      place = {
        course: beat.from?.course.id || mine.course!,
        id: lesson.id,
      };
    return protest({
      course: place.course,
      lesson,
      step: s,
      answer,
      outcome,
      open,
      win,
      here: () =>
        run === mine && mine.beats[mine.at] === beat && App.view() === "lesson",
      acquit: () => acquit(mine, beat, s, place),
    });
  };
function protest({
  course,
  lesson,
  step: s,
  answer,
  outcome,
  open = () => false,
  win,
  here: inView,
  acquit,
}: Protest) {
  const el = h("div.objection"),
    reason = h("textarea", {
      rows: 2,
      "aria-label": "What speaks for your answer? (optional)",
      placeholder: "What speaks for your answer? (optional)",
    }),
    link = (label = "I think I was right") =>
      h("button.link", { onclick: ask }, label);
  function ask() {
    el.replaceChildren(
      reason,
      h(
        "div.actions",
        h("button", { onclick: check }, "Let Pip check"),
        h(
          "button.quiet",
          { onclick: () => el.replaceChildren(link()) },
          "Cancel",
        ),
      ),
    );
    reason.focus();
  }
  async function check() {
    el.setAttribute("aria-busy", "true");
    el.replaceChildren(
      h(
        "div.feedback.plain",
        { role: "status" },
        face("pip"),
        h(
          "div",
          h("span.thinking", h("i"), h("i"), h("i")),
          h(
            "small",
            "Pip solves the question once more. You can go on meanwhile.",
          ),
        ),
      ),
    );
    const pip = (...what: Child[]) =>
      el.replaceChildren(
        h(
          "div.feedback.plain",
          { role: "status" },
          face("pip"),
          h("div", what),
        ),
      );
    try {
      const { right, says, step } = await Objection.rule({
        lesson,
        step: s,
        answer,
        reason: reason.value.trim(),
        open: open(),
        outcome,
      });
      if (!Courses.get(course)) return;
      if (step)
        Courses.update(course, (c) => Objection.correct(c, lesson.id, s, step));
      const changed = step && h("small", " ", tr("The question is corrected."));
      const here = inView();
      if (!right) {
        if (!here) App.toast(tr`“${lesson.name}”: ${says}`);
        return pip(Blocks.prose(says), changed);
      }
      if (here && win && open()) {
        el.remove();
        win(says);
        acquit();
      } else {
        acquit();
        pip(
          h("strong", "You were right"),
          Blocks.prose(says),
          h("small", "It counts as right now."),
          changed,
        );
      }
      if (!here)
        App.toast(
          tr`You were right about “${lesson.name}”. It counts as right now.`,
        );
    } catch (e: any) {
      pip(h("small", Tutor.explainError(e)), " ", link("Try again"));
    } finally {
      el.removeAttribute("aria-busy");
    }
  }
  el.append(link());
  return el;
}
// Everything that followed from the wrong mark is taken back.
function acquit(
  mine: Run,
  beat: Beat,
  s: Check,
  place: { course: string; id: string },
) {
  const about = (w: Miss) =>
      [Lesson.asked(s, "___"), s.prompt].includes(w.prompt),
    notes = mine.wrong.filter(about).map((w) => w.why || "");
  mine.wrong = mine.wrong.filter((w) => !about(w));
  if (beat.answer && beat.answer.result !== "right") {
    if (mine.mode === "learn" && !beat.again && !beat.extra) mine.right++;
    beat.answer.result = "right";
  }
  beat.result = "right";
  delete beat.misses;
  if (run === mine && beat.answer) keep(beat, s, beat.answer);
  if (mine.trail) mine.trail.missed = mine.wrong.length;
  const moot = dropAgain(mine, beat, s);
  if (beat.from) {
    const { before } = beat;
    if (before)
      Courses.update(place.course, (c) =>
        Objection.acquit(c, before, place.id, beat.card),
      );
    for (const r of mine.results)
      if (r.lesson.id === place.id && !r.back) r.grade = Memory.GOOD;
    if (!beat.back) beat.when?.replaceChildren(h("span", upNext(beat)));
  } else if (Courses.done(Courses.get(place.course)!, place.id))
    Courses.update(place.course, (c) => Objection.forget(c, place.id, notes));
  if (run !== mine || App.view() !== "lesson") return;
  // They may be looking at it again just now.
  if (moot) return passOver(mine);
  bookmark();
  advance(mine.at);
  if (mine.beats[mine.at] !== beat || !beat.answer) return;
  controls({ label: onward(), act: step });
}
function passOver(mine: Run) {
  for (const el of mine.shown || []) el.remove();
  advance(mine.at);
  showBeat();
}
// It does not have to come again. Tells whether it is asked again just now.
function dropAgain(mine: Run, beat: Beat, s: Step) {
  const gone = (b: Beat) =>
    !!b.again &&
    !b.answer &&
    b !== beat &&
    (beat.from ? b.from === beat.from : b.steps[0] === s);
  const now = mine.beats[mine.at],
    moot = !!now && gone(now);
  mine.beats = mine.beats.filter((b, i) => i < mine.at || !gone(b));
  for (let k; ;) {
    k = mine.more?.findIndex(([at]) => gone(mine.base![at])) ?? -1;
    if (k < 0) break;
    const [at] = mine.more![k];
    mine.base!.splice(at, 1);
    // The others move up. Their places are counted in this order.
    mine.more = mine
      .more!.filter((_, i) => i !== k)
      .map(([a, ...rest]) => [a > at ? a - 1 : a, ...rest]);
  }
  return moot;
}
function remember(beat: Beat, grade: Grade, r: Finished) {
  beat.before = Courses.get(beat.from!.course.id);
  beat.time = Date.now();
  count(run!, beat, grade, r);
  run!.results.push({
    course: beat.from!.course.id,
    lesson: beat.from!.lesson,
    grade,
    back: beat.back,
    sure: r.sure,
  });
}
// Another grade for a recall that is counted already, as if it had been the first one.
function again(mine: Run, beat: Beat, grade: Grade, r: Finished) {
  const { course, lesson } = beat.from!,
    row = mine.results.find(
      (x) => x.course === course.id && x.lesson.id === lesson.id,
    );
  if (!Courses.get(course.id)) return;
  Courses.update(course.id, (c) =>
    Rating.undo(c, beat.before!, lesson.id, beat.time!),
  );
  beat.back = false;
  count(mine, beat, grade, r);
  if (row) Object.assign(row, { grade, back: beat.back });
  const moot = dropAgain(mine, beat, beat.steps[0]);
  if (run !== mine || App.view() !== "lesson") return;
  if (mine.recount) return mine.recount();
  if (
    grade === Memory.AGAIN &&
    !beat.back &&
    !mine.beats.some((b) => b.again && b.from === beat.from)
  )
    mine.beats.push(secondTry(beat));
  if (moot) return passOver(mine);
  advance(mine.at);
}
function count(mine: Run, beat: Beat, grade: Grade, r: Finished) {
  const { course, lesson } = beat.from!,
    right = grade > Memory.AGAIN,
    miss = mine.wrong.at(-1);
  Courses.update(course.id, (c) =>
    Journey.record(
      // Knowing it twice on one day says nothing about next month.
      mine.practice && right && Memory.today(c, lesson.id)
        ? c
        : Memory.rate(c, lesson.id, grade, beat.time),
      lesson.id,
      right,
      "recall",
      undefined,
      right
        ? undefined
        : r.verdict?.misconception ||
            (miss?.prompt === Lesson.asked(beat.steps[0] as Check, "___")
              ? miss!.why
              : undefined),
      {
        time: beat.time!,
        g: grade,
        q: beat.card,
        ...(r.sure ? { u: 1 as const } : {}),
      },
    ),
  );
  // A skipped idea has to prove itself once. If it is gone, the lesson returns.
  if (Courses.get(course.id)!.skipped?.[lesson.id]) {
    if (!right) {
      beat.back = true;
      Courses.update(course.id, (c) => Placement.restore(c, lesson.id));
    } else if (grade >= Memory.GOOD)
      Courses.update(course.id, (c) => Placement.confirm(c, lesson.id));
  }
}

// --- endings ------------------------------------------------------------------
function finish() {
  list.classList.remove("closed");
  if (run!.mode === "recall") return finishRecall();
  const mine = run as Studying,
    { course, lesson } = mine,
    share = mine.asked ? mine.right / mine.asked : 1,
    was = Courses.get(course)!,
    time = Date.now();
  // The final question counts most. Many misses on the way make it less certain.
  function graded() {
    const grade = mine.grade || (share > 0.6 ? Memory.GOOD : Memory.HARD);
    return mine.peeked || share < 0.5
      ? (Math.min(grade, Memory.HARD) as Grade)
      : grade;
  }
  const before = Courses.done(was, lesson.id),
    counts = !(before && mine.redo);
  Courses.update(course, (c) => {
    let next = counts ? Memory.rate(c, lesson.id, graded(), time) : c;
    if (!before) next = { ...next, done: [...next.done, lesson.id] };
    const wrong = [
      ...new Map(run!.wrong.map((w) => [w.prompt, w])).values(),
    ].slice(0, 3);
    for (const w of wrong)
      next = Journey.record(next, lesson.id, false, "quiz", undefined, w.why);
    return Journey.record(
      next,
      lesson.id,
      true,
      before ? "retry" : "quiz",
      undefined,
      undefined,
      {
        ...(run!.asked ? { n: run!.asked, k: run!.right } : {}),
        // The next lessons are written for this pace.
        ...(run!.slow ? { p: -1 } : run!.fast ? { p: 1 } : {}),
      },
    );
  });
  bookmark(false);
  const certified = Certificate.settle(course).given;
  const c = Courses.get(course)!,
    planted = () => {
      const when = Memory.distance(
        Math.max(
          1,
          Math.round(
            (Memory.get(Courses.get(course)!, lesson.id)!.due -
              Memory.morning(time, 0)) /
              Memory.DAY,
          ),
        ),
      );
      return before
        ? tr`Refreshed. The next recall is ${when}.`
        : tr`Planted. It needs a short recall ${when}, or it fades.`;
    },
    due = h("p", { role: "status" }, planted()),
    rated = mine.beats.findLast((b) => b.grade),
    upcoming: { id: string; name: string } | undefined =
      Courses.next(c) || Writer.coming(c),
    place = Courses.find(c, lesson.id),
    last = place && place.area.lessons.every((t) => Courses.done(c, t.id));
  const canvas = h("canvas", {
      width: 520,
      height: 440,
      role: "img",
      "aria-label": tr`A new plant for ${lesson.name}`,
    }),
    grow = () => paintPlant(canvas, lesson.id, before);
  const again = run!.wrong.length
    ? h(
        "details.recap",
        h(
          "summary",
          tr`Worth remembering · ${new Set(run!.wrong.map((w) => w.prompt)).size}`,
        ),
        [...new Map(run!.wrong.map((w) => [w.prompt, w])).values()].map((w) =>
          h(
            "div.feedback.plain",
            h("span.mark", "→"),
            h(
              "div",
              Blocks.prose(w.prompt.replace("___", "…")),
              h("small", Blocks.prose(w.why || "")),
            ),
          ),
        ),
      )
    : null;
  // The lesson about goals ends with a real one. It should not go to waste.
  const wish =
    (run!.steps!.at(-1) as Check | undefined)?.goal &&
    (run!.beats.at(-1)!.answer?.answer as string | undefined)?.slice(0, 400);
  const heading = math("h2", lesson.name);
  const end = h(
    "div.step.finish.enter",
    canvas,
    heading,
    due,
    counts && rated && said(rated),
    run!.asked > 0 &&
      h(
        "small",
        run!.right === run!.asked
          ? run!.asked === 1
            ? "Right at the first try"
            : tr`All ${run!.asked} questions right at the first try`
          : tr`${run!.right} of ${run!.asked} right at the first try`,
      ),
    run!.fast &&
      !run!.slow &&
      upcoming &&
      Tutor.ready() &&
      h(
        "p",
        h("small", "Do you know the next ones as well? "),
        h(
          "button.link",
          { onclick: () => App.go("lesson", { find: course }) },
          "Skip what I know",
        ),
      ),
    certified &&
      h(
        "p",
        h("strong", "That was the last lesson. "),
        "You completed the whole course.",
      ),
    wish &&
      h(
        "div.sealBox",
        h("strong", "That is a goal Pip can plan with"),
        math("p", wish),
        h(
          "button",
          { onclick: () => App.go("create", { goal: wish, plan: true }) },
          "Plan this course",
        ),
      ),
    last &&
      h(
        "div.actions",
        h(
          "button",
          { onclick: () => Pip.teach(course, place!.area.source) },
          tr`Explain “${place!.area.name}” to Lemma`,
        ),
        Case.whole(c, place!.area) &&
          h(
            "button",
            {
              onclick: () =>
                App.go("case", { course, path: place!.area.source }),
            },
            "Solve a case with it",
          ),
        !upcoming &&
          !Project.of(c) &&
          h(
            "button",
            { onclick: () => App.go("project", { course }) },
            "Make something with it",
          ),
      ),
    again,
    Sources.folded(lesson.sources),
  );
  list.append(end);
  grow();
  if (counts)
    mine.recount = () => {
      if (!Courses.get(course)) return;
      Courses.update(course, (c) =>
        Memory.rate(
          Rating.memory(c, was, lesson.id),
          lesson.id,
          graded(),
          time,
        ),
      );
      due.replaceChildren(planted());
      if (run !== mine) return;
      grow();
      advance(mine.at);
    };
  const go = run!.then,
    soon = h("small");
  // A lesson that is added below comes before the one that was next.
  function onwards(next = upcoming) {
    controls({
      label: certified
        ? "See your certificate"
        : next
          ? "Next lesson"
          : "Back to the map",
      act: () =>
        certified
          ? Certificate.open(course)
          : next
            ? App.go("lesson", { course, lesson: next.id })
            : App.go("course", { id: course, celebrate: lesson.id }),
      extra:
        (next || certified || go === "today") &&
        h(
          "button",
          {
            onclick: () =>
              App.go(go === "today" ? "today" : "course", {
                id: course,
                celebrate: lesson.id,
              }),
          },
          go === "today" ? "Done for today" : "Map",
        ),
    });
    soon.replaceChildren(
      ...(next ? [tr("Next: "), math("span", next.name)] : []),
    );
    soon.hidden = !next;
  }
  onwards();
  end.append(soon);
  if (Replan.able(c) && !certified)
    end.append(
      h(
        "button.link",
        { onclick: () => Pip.open({ tell: course }) },
        "Tell Pip how the course fits you",
      ),
    );
  end.append(
    Gaps.card({
      course,
      since: run!.began,
      shown: run!.told,
      read: (id) => peek(course, id),
      next: onwards,
    }),
  );
  // The rest of the plan can learn from how this went.
  if (
    Replan.consider(course) ||
    Replan.busy(course) ||
    Replan.proposal(Courses.get(course))
  )
    end.append(Replan.card(course));
  run!.key = run!.hint = null;
  reach(end);
  window.dispatchEvent(
    new CustomEvent("lessonFinished", {
      detail: { course, lesson: lesson.id },
    }),
  );
}
function paintPlant(canvas: HTMLCanvasElement, id: string, before: boolean) {
  const g = canvas.getContext("2d")!,
    still = matchMedia("(prefers-reduced-motion: reduce)").matches,
    start = performance.now(),
    stage = Math.max(
      1,
      Memory.stage(Memory.get(Courses.get(run!.course!)!, id)),
    );
  (function tick(now) {
    const t = still ? 1 : Math.min(1, (now - start) / 1300),
      grow = before ? 1 : 1 - Math.pow(1 - Math.min(1, t * 1.6), 3);
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, 260, 220);
    Flora.halo(g, 130, 110, 104, "#b9a2ff", 0.16);
    Flora.stone(g, 118, 176, 42, Theme.light(), 1);
    g.save();
    g.translate(112, 168);
    g.scale(1.5 * grow + 0.001, 1.5 * grow + 0.001);
    Flora.plant(g, id, stage, false, Theme.light());
    g.restore();
    const jump =
      Math.max(0, Math.sin((t - 0.35) * Math.PI * 2.2)) * (t < 1 ? 26 : 0);
    Flora.lemma(g, 196, 190 - jump, 0.86, {
      happy: true,
      turn: -1,
      squash: jump > 4 ? -0.1 : 0,
    });
    if (t < 1 && canvas.isConnected) requestAnimationFrame(tick);
  })(start);
}
const betting = (n: number, right: number) =>
  n === 1
    ? right
      ? "You were sure once, and you were right."
      : "You were sure once, and it was wrong. Good to know."
    : right === n
      ? tr`You were sure ${n} times and always right.`
      : tr`You were right ${right} of the ${n} times you were sure.`;
// What came of a recall. It changes when the learner corrects a rating.
function paintResult(canvas: HTMLCanvasElement, result: HTMLElement) {
  const kept = run!.results.filter((r) => r.grade > 1).length;
  const rows = run!.results.map((r) => {
    if (r.back)
      return h(
        "button.lessonRow",
        {
          onclick: () => App.go("course", { id: r.course, at: r.lesson.id }),
        },
        h("span.dot", { data: { state: "ahead" } }),
        math("span", r.lesson.name),
        h("small", "lesson is back"),
      );
    const c = Courses.get(r.course)!,
      m = Memory.get(c, r.lesson.id)!,
      when = Math.max(
        1,
        Math.round((m.due - Memory.morning(Date.now(), 0)) / Memory.DAY),
      );
    return h(
      "button.lessonRow",
      { onclick: () => peek(r.course, r.lesson.id) },
      h("span.dot", { data: { state: r.grade > 1 ? "known" : "due" } }),
      math("span", r.lesson.name),
      h("small", Memory.distance(when)),
    );
  });
  const top = Sure.best(
      run!.results.filter((r) => !r.back),
      run!.began,
    ),
    record =
      top &&
      math(
        "span",
        tr`“${top.row.lesson.name}” was still there after ${top.days} days. That is your longest so far.`,
      ),
    bets = run!.results.filter((r) => r.sure),
    won = bets.filter((r) => r.grade >= Memory.GOOD).length;
  result.replaceChildren(
    ...([
      h(
        "h2",
        kept === run!.results.length
          ? "All of it is still there"
          : kept
            ? tr`${kept} of ${run!.results.length} still there`
            : "Good that you checked",
      ),
      h(
        "p",
        kept === run!.results.length
          ? run!.practice
            ? "You can practise again whenever you want. Other questions come then."
            : "Each of these can now rest longer."
          : "What you missed comes back tomorrow. That’s normal, and remembering it then helps you keep it.",
      ),
      record && h("p.lasted", record),
      bets.length > 0 && h("small", betting(bets.length, won)),
      h("div.nextList", rows),
    ].filter(Boolean) as Node[]),
  );
  const g = canvas.getContext("2d")!;
  g.setTransform(2, 0, 0, 2, 0, 0);
  g.clearRect(0, 0, 260, 130);
  const planted = run!.results.filter((r) => !r.back);
  planted.slice(0, 7).forEach((r, i, all) => {
    const m = Memory.get(Courses.get(r.course)!, r.lesson.id);
    g.save();
    g.translate(130 + (i - (all.length - 1) / 2) * 34, 112);
    g.scale(0.62, 0.62);
    Flora.plant(g, r.lesson.id, Memory.stage(m), false, Theme.light());
    g.restore();
  });
}
function finishRecall() {
  list.replaceChildren();
  const mine = run!,
    rated = mine.beats.filter((b) => b.grade && !b.again),
    then =
      mine.next &&
      Courses.get(mine.next.course) &&
      Courses.find(Courses.get(mine.next.course)!, mine.next.lesson);
  const canvas = h("canvas", {
      width: 520,
      height: 260,
      style: "height:130px",
    }),
    result = h("div", { style: "display:contents" });
  paintResult(canvas, result);
  mine.recount = () => {
    paintResult(canvas, result);
    advance(mine.at);
  };
  const end = h(
    "div.step.finish.enter",
    canvas,
    result,
    rated.length > 0 &&
      h(
        "details.ratings",
        h("summary", "Change how easy it was"),
        rated.map(said),
      ),
  );
  list.append(end);
  for (const id of new Set(run!.results.map((r) => r.course)))
    if (Certificate.settle(id).sealed)
      end.append(
        h(
          "div.sealBox",
          math("strong", tr`“${Courses.get(id)!.name}” earned its seal`),
          h("p", "A month later you still know it."),
          h(
            "button",
            { onclick: () => Certificate.open(id) },
            "See your certificate",
          ),
        ),
      );
  for (const id of new Set(run!.results.map((r) => r.course)))
    end.append(
      Gaps.card({
        course: id,
        since: run!.began,
        shown: run!.told,
        read: (lesson) => peek(id, lesson),
        next() {},
      }),
    );
  controls({
    label: then ? "On to the new lesson" : "Done",
    act: () =>
      then
        ? App.go("lesson", { ...run!.next, then: "today" })
        : App.go(run!.back ? "course" : "today", { id: run!.back }),
    extra:
      then &&
      h("button", { onclick: () => App.go("today") }, "Enough for today"),
  });
  if (then) end.append(h("small", "Next: ", math("span", then.lesson.name)));
  run!.key = run!.hint = null;
  reach(end);
}

// --- where to start -------------------------------------------------------------
function findStart() {
  const c = Courses.get(run!.course!)!,
    test = Placement.open(c.id, run!.only),
    { only } = test.state;
  run!.test = test;
  const left = Placement.rows(c).filter((t) => !t.done).length;
  list.append(
    only
      ? h(
          "div.step.enter#findStart",
          h("h1", "Show that you know it"),
          h(
            "p",
            only.length === 1
              ? "One hard question. Solve it, and you skip the lesson."
              : tr`Up to ${only.length} hard questions, one for each lesson. You skip what you solve.`,
          ),
          h(
            "p",
            "If you don’t know something, just say so. Then the lesson stays in your course.",
          ),
        )
      : h(
          "div.step.enter#findStart",
          h("h1", "Let’s find your starting point"),
          h(
            "p",
            tr`Up to ${Placement.MOST} questions, and they begin hard on purpose. Nobody is meant to solve all of them.`,
          ),
          h(
            "p",
            tr`What you can already do is skipped, so you don’t have to sit through all ${left} lessons. If you don’t know something, say so. That helps more than a guess.`,
          ),
        ),
  );
  if (test.state.asked.length) return nextQuestion();
  whenReady(() =>
    controls({ label: "Show the first question", act: nextQuestion }),
  );
}
// No question that could still arrive would be asked.
const enough = (test: Testing) =>
  !Placement.pick(
    test.state,
    test.state.list.map((t) => ({
      lesson: t.n,
      uses: [] as number[],
    })) as PlacementQuestion[],
  );
// Runs `then` as soon as there is a question or it is clear that none will come.
function whenReady(then: Act) {
  const { test } = run as Finding,
    mine = run;
  test.onchange = null;
  if (
    Placement.pick(test.state, test.questions, test.writing) ||
    !test.writing ||
    enough(test)
  ) {
    if (!test.questions.length) return cannotFind();
    return then();
  }
  controls({ label: "Pip is thinking of a question …", busy: true });
  test.onchange = () => run === mine && whenReady(then);
}
function cannotFind() {
  const { test, course } = run as Finding;
  list.append(
    h(
      "div.notice",
      tr`${test.error || "No question turned out well enough."} You can try again or simply ${test.state.only ? "take the lessons" : "start with the first lesson"}.`,
    ),
  );
  controls({
    label: "Try again",
    act() {
      Placement.prepare(test);
      list.replaceChildren();
      findStart();
    },
    extra: h(
      "button",
      {
        onclick() {
          Placement.close(course);
          App.go("course", { id: course });
        },
      },
      "To the course",
    ),
  });
}
function nextQuestion() {
  const { test } = run as Finding;
  whenReady(() => {
    const q = Placement.pick(test.state, test.questions, test.writing);
    if (!q) return startingPoint();
    list.replaceChildren();
    const before = run!.at;
    if (run!.beats.length) {
      run!.beats[run!.at].done = true;
      run!.at++;
    }
    const beat: Beat = { steps: [q.step] };
    run!.beats.push(beat);
    advance(before);
    const el = h("div.step.enter"),
      box = check(q.step, {
        recall: true,
        kind: tr`Question ${test.state.asked.length + 1}`,
        finish: (r) => sorted(q, beat, r, box),
      });
    el.append(box);
    list.append(el);
    reach(el, false);
    box.start();
  });
}
function sorted(
  q: PlacementQuestion,
  beat: Beat,
  r: Finished,
  box: HTMLElement,
) {
  const { test } = run as Finding,
    right = r.result === "right",
    before = Placement.skippable(test.state).length;
  beat.result = right ? "right" : "missed";
  beat.answer = r;
  test.state = Placement.answer(test.state, q, right, {
    why: right ? undefined : run!.wrong.at(-1)?.why,
  });
  run!.wrong = [];
  const lesson = test.state.list[q.lesson - 1],
    more = Placement.skippable(test.state).length - before;
  box.append(
    h(
      "small",
      { style: "display:block;margin-top:14px" },
      right
        ? more > 0
          ? tr`That points to ${more === 1 ? "one lesson" : tr`${more} lessons`} you can skip.`
          : ""
        : ["Then this stays in your course: ", math("span", lesson.name)],
    ),
  );
  advance(run!.at);
  const over =
    enough(test) ||
    (!test.writing && !Placement.pick(test.state, test.questions));
  controls({
    label: !over
      ? "Next question"
      : test.state.only
        ? "See what you skip"
        : "See where you start",
    act: nextQuestion,
    extra:
      !over && h("button.quiet", { onclick: startingPoint }, "That’s enough"),
  });
}
function startingPoint() {
  const { test, course } = run as Finding,
    { list: all, asked } = test.state,
    skip = new Set(Placement.skippable(test.state).map((t) => t.id)),
    offered = all.filter((t) => skip.has(t.id)),
    open = all.filter((t) => !t.done);
  test.onchange = null;
  // No more questions are needed, so none are written.
  test.control?.abort();
  const title = h("h1"),
    about = h("p");
  function draw() {
    const first = open.find((t) => !skip.has(t.id));
    title.replaceChildren(
      tr(
        !first
          ? "You know all of this already"
          : test.state.only
            ? "You go on with "
            : "You start with ",
      ),
      first ? math("span", "“" + first.name + "”") : "",
    );
    about.textContent = tr(
      !offered.length
        ? test.state.only
          ? "Good to know. The lessons stay, and they address what you just missed."
          : "Good to know. The course begins with the basics, and the lessons address what you just missed."
        : tr`You skip ${skip.size} of ${open.length} lessons, because you solved ${asked.filter((a) => a.right).length === 1 ? "a question that needs" : "questions that need"} them.`,
    );
  }
  const rows = offered.map((t) => {
    const button = h("button.quiet"),
      dot = h("span.dot"),
      paint = () => {
        const on = skip.has(t.id);
        dot.dataset.state = on ? "known" : "ahead";
        button.textContent = tr(on ? "Keep it" : "Skip it");
        button.setAttribute(
          "aria-label",
          on ? tr`Keep the lesson ${t.name}` : tr`Skip the lesson ${t.name}`,
        );
      };
    button.onclick = () => {
      if (!skip.delete(t.id)) skip.add(t.id);
      paint();
      draw();
    };
    paint();
    return h("div.lessonRow.skipRow", dot, math("span", t.name), button);
  });
  draw();
  const end = h(
    "div.step.enter#startingPoint",
    title,
    about,
    rows.length > 0 &&
      h(
        "small",
        { style: "display:block;margin-top:8px" },
        "Each skipped idea comes back as a short recall within the next days. If you miss it then, its lesson returns.",
      ),
    rows.length > 0 && h("div.nextList", rows),
  );
  list.replaceChildren(end);
  if (run!.beats.length) run!.beats[run!.at].done = true;
  advance(run!.at);
  controls({
    label: test.state.only ? "Go on" : "Start here",
    act() {
      const ids = [...skip];
      Courses.update(course, (c) => Placement.apply(c, test.state, ids));
      Writer.drop(course, ids);
      Placement.close(course);
      const c = Courses.get(course)!,
        first = Placement.rows(c).find((t) => !t.done);
      if (first?.written) App.go("lesson", { course, lesson: first.id });
      else App.go("course", { id: course, at: first?.id });
    },
  });
  run!.key = run!.hint = null;
  reach(end);
}

// --- the reference page ---------------------------------------------------------
// The place somebody searched for is marked, and the page opens there.
function marked(i: number, el: HTMLElement) {
  if (i !== run!.spot) return el;
  run!.spot = undefined;
  el.classList.add("found");
  const card = el.querySelector("details");
  if (card) card.open = true;
  // The page goes to its beginning first.
  setTimeout(() => el.scrollIntoView({ block: "center" }));
  return el;
}
function readPage() {
  const c = Courses.get(run!.course!)!,
    t = run!.lesson!,
    m = Memory.get(c, t.id);
  list.replaceChildren(
    ...Lesson.steps(t).flatMap((s, i) => {
      if ((s as Check).guess) return [];
      if (s.type !== "check") return marked(i, wrap(s, Blocks.render(s)));
      const answer =
        s.kind === "explain"
          ? s.answer
          : (s.kind === "code"
              ? Lesson.solution(s)
              : Lesson.solution(s).replace(/\n/g, "\n\n")) +
            "\n\n" +
            (s.why || "");
      return marked(
        i,
        h(
          "div.step",
          h(
            "details.check",
            h("summary", Blocks.prose(Lesson.asked(s))),
            h(
              "div",
              { style: "margin-top:14px" },
              Marks.solved(s),
              Blocks.prose(answer),
            ),
          ),
        ),
      );
    }),
  );
  extras(c, t);
  const state = Courses.status(c, t);
  controls({
    label: state === "ahead" ? "Start the lesson" : "Recall it now",
    act: () =>
      state === "ahead"
        ? App.go("lesson", { course: c.id, lesson: t.id, fresh: true })
        : recallOne(c, t),
    extra:
      state !== "ahead" &&
      h(
        "button",
        {
          onclick: () =>
            App.go("lesson", { course: c.id, lesson: t.id, redo: true }),
        },
        "Do the lesson again",
      ),
  });
  if (m && state !== "ahead")
    head.append(
      h(
        "p",
        { style: "margin-top:8px" },
        h(
          "small",
          tr`You would remember this with about ${Words.percent(Memory.recall(m))} probability. Next recall ${Memory.distance(Math.round((m.due - Memory.morning(Date.now(), 0)) / Memory.DAY))}.`,
        ),
      ),
    );
}
function extras(c: Course, t: LessonData) {
  const box = h("div.step");
  Visuals.media?.(box, t, c);
  if (t.reference)
    box.append(
      h("small", { style: "display:block" }, tr`Source · ${t.reference}`),
    );
  const looked = Sources.folded(t.sources);
  if (looked) box.append(looked);
  if (box.childElementCount) list.append(box);
}
const recallOne = (c: Course, t: LessonData) =>
  App.go("lesson", { recall: [{ course: c.id, lesson: t.id }], back: c.id });
// Read a lesson in the middle of something else and return to the same place.
let paused: {
  run: Run | null;
  nodes: Element[];
  top: number;
  bar: Element[];
  primary: Act | null;
} | null = null;
function peek(course: string, lesson: string) {
  paused = {
    run,
    nodes: [...list.children],
    top: scrollY,
    bar: [...bar.children],
    primary,
  };
  App.go("lesson", { course, lesson, read: true, resume: true });
}
function resume() {
  const p = paused!;
  paused = null;
  run = p.run;
  App.go("lesson", undefined);
  header();
  list.replaceChildren(...p.nodes);
  bar.replaceChildren(...p.bar);
  primary = p.primary;
  advance(run!.at);
  window.scrollTo(0, p.top);
  caughtUp();
}

// --- entry ----------------------------------------------------------------------
function header() {
  head.replaceChildren();
  if (run!.mode === "recall" || run!.mode === "find") return;
  const c = Courses.get(run!.course!)!,
    writing = run!.writing,
    place = Courses.find(c, run!.lesson!.id)!;
  const more = h(
    "button.quiet.icon",
    { "aria-label": "More for this lesson", title: "More" },
    icon("more"),
  );
  more.onclick = () => App.menu(more, tools(c, run!.lesson!));
  head.append(
    h(
      "div.row",
      { style: "align-items:flex-start" },
      h(
        "div",
        math("small", writing?.path || place.area.name),
        math("h1", run!.lesson!.name),
        writing
          ? math("small", run!.lesson!.can || "")
          : h(
              "small",
              // Studying in order to teach is what makes teaching useful later.
              tr`About ${Lesson.minutes(run!.lesson!)} minutes${run!.mode === "learn" ? " · You will explain this to Lemma" : ""}`,
            ),
      ),
      !writing && more,
    ),
  );
}
function tools(c: Course, t: LessonData): MenuItem[] {
  // The notebook speaks Python only.
  const other = Lesson.steps(t).some(
    (s) =>
      (s as CodeCheck).lang && Languages.id((s as CodeCheck).lang) !== "python",
  );
  return [
    ...(other
      ? []
      : ([
          ["Try it in a Python notebook", () => openPythonNotebook(t, c.id)],
        ] satisfies MenuItem[])),
    [
      "Draw and talk on the whiteboard",
      () =>
        studyPage(
          t.name,
          t.body!.join("\n\n"),
          undefined,
          t.question || t.recall,
          t,
        ),
    ],
    [
      "Dig deeper into this",
      () => App.go("create", { course: c.id, branch: t.id }),
    ],
    ["Explain this lesson differently", () => Pip.rewrite(c.id, t.id)],
    ...(Replan.able(c)
      ? ([
          ["Tell Pip how the course fits you", () => Pip.open({ tell: c.id })],
        ] satisfies MenuItem[])
      : []),
    ...(Workspace.shareable?.()
      ? ([
          ["Share as a page in Any", () => Workspace.share(c, t)],
        ] satisfies MenuItem[])
      : []),
    ...(run!.mode === "learn"
      ? ([
          [
            "Start over",
            () => App.go("lesson", { course: c.id, lesson: t.id, fresh: true }),
          ],
        ] satisfies MenuItem[])
      : []),
  ];
}
const base = (mode: Run["mode"]): Run => ({
  mode,
  at: 0,
  start: 0,
  right: 0,
  asked: 0,
  wrong: [],
  results: [],
  beats: [],
  began: Date.now(),
  told: new Set(),
});
function show(data: any) {
  if (!data) {
    // Another device may have gone on while something else was on the screen.
    queueMicrotask(caughtUp);
    return place();
  }
  // A look into another lesson comes back to this one.
  if (!data.resume) leave();
  offer?.remove();
  offer = null;
  if (!data.resume) paused = null;
  Pip.close?.();
  letGo();
  list.replaceChildren();
  list.classList.remove("closed");
  if (data.find) {
    Courses.select(data.find);
    run = { ...base("find"), course: data.find, only: data.only };
    line.hidden = deck.hidden = false;
    header();
    findStart();
    return place();
  }
  if (data.recall) {
    run = {
      ...base("recall"),
      next: data.then,
      back: data.back,
      practice: data.practice,
    };
    for (const { course, lesson } of data.recall) {
      const c = Courses.get(course),
        found = c && Courses.find(c, lesson);
      if (!found) continue;
      const { step, card, unseen } =
        data.fresh?.[lesson] ||
        Recall.next(
          c!,
          found.lesson,
          run!.beats.at(-1)?.steps[0] as Check | undefined,
        ) ||
        {};
      if (step)
        run!.beats.push({
          steps: [step],
          card,
          worn: unseen === false,
          from: { course: { id: c!.id, name: c!.name }, lesson: found.lesson },
        });
    }
    if (!run!.beats.length) return void queueMicrotask(() => App.go("today"));
  } else {
    Courses.select(data.course);
    const c = Courses.get(data.course)!,
      found = Courses.find(c, data.lesson);
    if (!found) return join(c, data.lesson);
    const t = found.lesson,
      read = data.read || (Courses.done(c, t.id) && !data.redo && !data.fresh);
    run = {
      ...base(read ? "read" : "learn"),
      course: c.id,
      lesson: t,
      redo: data.redo,
      then: data.then,
      from: data.from,
      resumeTo: data.resume,
      spot: read ? data.at : undefined,
    };
    if (!read) {
      run!.steps = Lesson.steps(t);
      run!.base = beats(run!.steps);
      CodeTask.warm(run!.steps!);
      run!.more = [];
      if (data.redo) run!.beats = [...run!.base!];
      // Come back to the same step. What was read before stays above it.
      else restore(follow(data.fresh));
      if (!c.started?.includes(t.id) && !c.done.includes(t.id))
        Courses.update(c.id, (x) => ({
          ...x,
          started: [...(x.started || []), t.id],
        }));
    }
  }
  line.hidden = run!.mode === "read";
  deck.hidden = false;
  header();
  if (run!.mode === "read") readPage();
  else {
    for (const beat of run!.beats.slice(0, run!.at)) {
      beat.done = true;
      for (const s of beat.steps)
        if (!(s as Check).guess)
          list.append(
            s.type === "check"
              ? h(
                  "div.step",
                  h(
                    "details.check",
                    h("summary", Blocks.prose(Lesson.asked(s))),
                    h(
                      "div",
                      { style: "margin-top:14px" },
                      Blocks.prose(s.why || (s as ExplainCheck).answer || ""),
                    ),
                  ),
                )
              : wrap(s, Blocks.render(s)),
          );
    }
    showBeat();
    advance(run!.at);
    if (run!.at)
      requestAnimationFrame(() =>
        reach(list.children[list.children.length - 1] as HTMLElement, false),
      );
  }
  return place();
}

// --- a lesson that is still being written ---------------------------------------
// Its first steps are complete long before the rest is written and checked. The
// learner begins with them instead of looking at a waiting sign.
function join(c: Course, id: string) {
  const path = c.plan?.paths.find((p) => p.lessons.some((t) => t.id === id)),
    planned = path?.lessons.find((t) => t.id === id);
  if (!planned) {
    queueMicrotask(() => App.go("course", { id: c.id }));
    return {};
  }
  run = {
    ...base("learn"),
    course: c.id,
    lesson: { id, name: planned.name, can: planned.can, steps: [] },
    steps: [],
    base: [],
    more: [],
    writing: { path: path!.name, round: 0, steps: 0, page: new Map() },
  };
  line.hidden = deck.hidden = false;
  header();
  if (Writer.status(c.id, id).state === "planned")
    void Writer.write(c.id, id).catch(() => {});
  keepUp(true);
  return place();
}
function keepUp(here = App.view() === "lesson") {
  const w = run?.writing,
    c = w && Courses.get(run!.course!);
  if (!w || !c) return;
  const id = run!.lesson!.id,
    found = Courses.find(c, id);
  if (found) return land(found.lesson, here);
  const s = Writer.status(c.id, id),
    ready = s.opening || [];
  // While nothing was read, a new attempt simply takes the place of the old one.
  if (ready.length && !run!.beats.length) w.round = s.round!;
  if (s.round === w.round && ready.length > w.steps) {
    const waited = run!.at >= run!.beats.length;
    run!.beats.push(...beats(ready.slice(w.steps)));
    w.steps = ready.length;
    if (waited && here) {
      w.note?.remove();
      showBeat();
    }
    advance(run!.at);
  }
  if (here && run!.at >= run!.beats.length) wait(s);
}
function wait(s: ReturnType<typeof Writer.status>) {
  const w = run!.writing!,
    stopped = s.state !== "writing" && !!s.note;
  w.note ??= h("div.step.enter.soon", { role: "status" });
  w.note.replaceChildren(
    face("pip"),
    h(
      "p",
      !stopped && h("span.thinking", h("i"), h("i"), h("i")),
      h("strong", s.note || "Writing"),
      !stopped && !!s.steps && s.note === "Writing" && tr` · step ${s.steps}`,
      !stopped && s.since && [" · ", since(s.since)],
    ),
    ...(stopped
      ? [s.kept && h("small", "What is finished already is kept.")].filter(
          (x) => !!x,
        )
      : [
          h(
            "small",
            Toolsmith.site(run!.course!)
              ? "Pip programs something to practise with for this lesson and tests it. That can take a quarter of an hour. Later lessons can use it as well."
              : run!.beats.length
                ? "You have read what is finished. Pip checks the rest, so that no wrong question reaches you."
                : "The first steps appear here as soon as they are finished.",
          ),
        ]),
  );
  if (!w.note.isConnected) {
    list.append(w.note);
    if (run!.at) reach(w.note, false);
  }
  controls(
    stopped
      ? {
          label: "Try again",
          act: () =>
            void Writer.retry(run!.course!, run!.lesson!.id).catch(() => {}),
        }
      : { label: "Continue", act: null, busy: true },
  );
}
// The whole lesson is there. It goes on where the learner is.
function land(t: LessonData, here: boolean) {
  const w = run!.writing!,
    course = run!.course!,
    waited = run!.at >= run!.beats.length,
    { round, steps: now = [] } = Writer.opening(t.id) || {};
  if (run!.beats.length && round !== w.round) {
    run!.writing = undefined;
    if (!here) return;
    App.toast(
      "Pip had to write this lesson again. It starts from the beginning.",
    );
    return App.go("lesson", { course, lesson: t.id, fresh: true });
  }
  run!.writing = undefined;
  w.note?.remove();
  const seen = run!.beats.slice(0, run!.at + 1),
    old = seen.flatMap((b) => b.steps);
  old.forEach((s, i) => {
    const el = w.page.get(s),
      next = now[i];
    if (!el || JSON.stringify(next) === JSON.stringify(s)) return;
    el.replaceChildren(
      ...(next ? [Blocks.render(next)!] : []),
      h(
        "small.corrected",
        next
          ? "Pip checked this step and corrected it."
          : "Pip checked this step and took it out, because it was not right.",
      ),
    );
  });
  run!.lesson = t;
  run!.steps = Lesson.steps(t);
  run!.base = beats(run!.steps);
  CodeTask.warm(run!.steps);
  // The first beat with something new, after the steps that are left of the old.
  let n = 0;
  const kept = now.slice(0, old.length).filter(Boolean).length,
    next = run!.base.findIndex((b) => (n += b.steps.length) > kept);
  seen.forEach((b, i) => (b.place = Math.min(i, next)));
  run!.beats = [...seen, ...run!.base.slice(next)];
  if (!Courses.get(course)!.started?.includes(t.id))
    Courses.update(course, (x) => ({
      ...x,
      started: [...(x.started || []), t.id],
    }));
  header();
  follow();
  for (const b of seen) if (b.answer) keep(b, b.steps[0] as Check, b.answer);
  if (!here) return bookmark();
  if (waited) showBeat();
  else {
    pace();
    bookmark();
  }
  advance(run!.at);
}
document.addEventListener(
  "visibilitychange",
  () => document.hidden && run?.trail?.draft?.flush(),
);
window.addEventListener("writing", () => keepUp());
Courses.onChange(() => keepUp());

function place() {
  if (!run) return {};
  line.hidden = run!.mode === "read";
  if (run!.mode === "find")
    return { back: () => App.go("course", { id: run!.course }) };
  if (run!.mode === "recall")
    return {
      title: "Recall",
      back: () =>
        run!.back ? App.go("course", { id: run!.back }) : App.go("today"),
    };
  return {
    // The stones need the room, so the name of the course only shows while reading.
    title: run!.mode === "read" ? Courses.get(run!.course!)?.name : "",
    back: () =>
      paused
        ? resume()
        : run!.from
          ? App.go(run!.from)
          : App.go("course", { id: run!.course, at: run!.lesson!.id }),
  };
}
function keys(e: KeyboardEvent) {
  if (e.key === "Escape") return false;
  const button = (e.target as Element).closest?.(
    "button,summary,a,input[type=range]",
  );
  if ((e.key === "Enter" || e.key === " ") && !button) {
    e.preventDefault();
    primary?.();
  } else if (/^[1-5]$/.test(e.key)) run?.key?.(Number(e.key));
  else if (e.key.toLowerCase() === "h") run?.hint?.();
  else if (e.key === "+" && row) $("#tooEasy")?.click();
  else if (/^[-−]$/.test(e.key) && row) $("#tooHard")?.click();
  else if (e.key.toLowerCase() === "a" && run?.mode !== "find") {
    e.preventDefault();
    Pip.open();
  } else if (e.key.toLowerCase() === "s" && $("#sure")) {
    e.preventDefault();
    $("#sure").click();
  } else if (e.key.toLowerCase() === "l" && $("#listen")?.hidden === false) {
    e.preventDefault();
    $("#listen").click();
  } else if (e.key.toLowerCase() === "c") {
    e.preventDefault();
    calculator.toggle();
  } else return false;
  return true;
}
App.register("lesson", {
  show,
  keys,
  hide() {
    line.hidden = true;
    deck.hidden = true;
    run?.trail?.draft?.flush();
    Listen.stop();
    // Python takes a lot of memory.
    CodeTask.release();
    Pip.close?.();
  },
});
// What the tutor may know about the page. An open question travels with its
// answer, so the tutor can help without giving it away.
function context() {
  if (!run || run!.mode === "find" || App.view() !== "lesson") return null;
  const beat = run!.beats[run!.at],
    open = beat?.steps.find(
      (s): s is Check => s.type === "check" && !s.guess && !beat.answer,
    );
  const c = Courses.get(run!.course || beat?.from?.course.id),
    gaps = c ? Gaps.fresh(c) : [];
  const seen = (
    run!.mode === "read"
      ? Lesson.steps(run!.lesson!)
      : run!.beats.slice(0, run!.at + 1).flatMap((b) => b.steps)
  ).filter((s) => s !== open);
  return {
    mode: run!.mode,
    course: run!.course || beat?.from?.course.id,
    lesson: run!.lesson || beat?.from?.lesson,
    seen,
    // What they said to the questions so far.
    answers: new Map(
      (run!.mode === "read" ? [] : run!.beats.slice(0, run!.at + 1)).flatMap(
        (b): [Step, { said: unknown; went: string }][] => {
          const s = b.steps[0],
            r = b.answer;
          if (!r || s.type !== "check" || s.guess) return [];
          const went = {
            right: "right at the first try",
            fixed: "right after " + (r.tries || 2) + " tries",
            wrong: "not solved",
            unsure: "did not know it",
          }[r.result as string];
          return [[s, { said: Lesson.said(s, r.answer), went: went || "" }]];
        },
      ),
    ),
    open:
      open?.kind === "code"
        ? {
            ...open,
            tests: open.tests.map((t) =>
              CodeTask.open(open).includes(t) ? t : { ...t, hidden: true },
            ),
          }
        : open?.kind === "tool"
          ? // One solution in words is shorter than the data of it.
            { ...open, solved: undefined }
          : open,
    work:
      open?.kind === "tool" && run!.work
        ? {
            what_is_there: run!.work(),
            things: run!.things?.(),
            conditions: run!.rows?.map((r) => ({
              holds: r.ok,
              the_app_says: r.text,
            })),
          }
        : open?.kind === "code" && run!.work
          ? {
              code: run!.work(),
              result: run!.tested
                ? CodeTask.brief(open, run!.tested)
                : undefined,
            }
          : undefined,
    wrong: [
      ...gaps.map((g) => ({ prompt: g.idea, why: g.wrong })),
      ...run!.wrong.slice(-4),
    ],
    last:
      beat?.answer?.answer !== undefined
        ? {
            step: beat.steps[0],
            said: beat.answer.answer,
            result: beat.answer.result,
          }
        : null,
  };
}
// Where these words stand in the lesson: in the open question first, above all in what
// the learner made there, then in the steps from the last one up.
const spot = (quote: string): Place => {
  const inText = Flight.words(
    () => [
      ...[...list.querySelectorAll(".check")].reverse().slice(0, 1),
      ...[...list.children].reverse(),
      $("#content"),
    ],
    quote,
  );
  return async () => {
    const { tool } = run || {};
    if (tool?.works() && tool.el.isConnected) {
      const part = await tool.where(quote);
      if (part.rects.length) return part;
    }
    return inText();
  };
};
export const Player = {
  // For the mock exam: the place for an answer, and what is said about it.
  control: (
    s: Check,
    submit: (answer: Answer) => unknown,
    changed: () => void,
    old?: string | null,
    lang?: string,
  ) => (inputs[s.kind] as Maker<Check>)(s, submit, changed, old, lang),
  codeGap,
  kinds,
  outcome,
  cheer,
  protest,
  short,
  context,
  spot,
  did,
  // Back from a talk with Pip, the cursor waits in the open question.
  resume: () => run?.focus?.(),
  peek,
  running: () => !!run && run!.mode !== "read" && App.view() === "lesson",
};
