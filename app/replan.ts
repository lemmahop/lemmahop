// A plan is a guess about somebody the planner has never met. After each path there
// are answers to look at, so Pip checks whether the rest still fits and suggests
// changes. Nothing changes without a tap, and only lessons that are not written yet.
import { Courses } from "./courses.ts";
import { App } from "./app.ts";
import { h, math, woven } from "./dom.ts";
import type { Child } from "./dom.ts";
import { Gaps } from "./gaps.ts";
import { Journey } from "./journey.ts";
import { Placement } from "./placement.ts";
import { Player } from "./player.ts";
import { Progress } from "./progress.ts";
import { Prompts } from "./prompts.ts";
import { CodeTask } from "./task.ts";
import { Tutor } from "./tutor.ts";
import { tr } from "./words.ts";
import { Writer } from "./writer.ts";
import type {
  Course,
  LessonData,
  Plan,
  PlanChange,
  PlannedLesson,
  PlannedPath,
  Proposal,
  Reply,
} from "./types.ts";

// The box that shows the suggestion for one course.
interface Card {
  box: HTMLElement;
  id: string;
  draw: () => void;
  // What it showed last, to draw only when that changes.
  shown: string;
  // It was on the page once, so it may go when it is not any more.
  seen?: boolean;
}

const MOST = 4,
  running = new Map<string, AbortController>(), // course id → AbortController
  failed = new Map<string, string>(), // course id → text for the learner
  said = new Map<string, string>(), // course id → what the learner told Pip
  // course id → what the learner has unticked in the suggestion from that time
  refused = new Map<string, { time: number; keys: Set<string> }>(),
  // course id → the course before the last change, and the paths after it
  changed = new Map<string, { before: Course; after: string }>();
const tell = () => window.dispatchEvent(new Event("replanning"));
const words = (s: unknown, max: number) =>
  String(s || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

// --- what can change ---------------------------------------------------------------------
// Pip writes the lessons of this course on this device.
const able = (c: Course | undefined): c is Course =>
  !!c?.plan && Writer.mine(c) && Tutor.ready();
// Written ahead, but nobody has opened them yet. When the learner says what the
// course should be like, these can become a plan again.
const untouched = (c: Course) => {
  const planned = new Set(
    c.plan?.paths.flatMap((p) => p.lessons).map((t) => t.id),
  );
  return Courses.lessons(c).filter(
    (t) =>
      planned.has(t.id) &&
      !Courses.done(c, t.id) &&
      !c.skipped?.[t.id] &&
      !c.started?.includes(t.id) &&
      !c.evidence?.[t.id]?.length,
  );
};
const editable = (c: Course, told = false) =>
  new Set([
    ...Writer.missing(c).map((x) => x.row.id),
    ...(told ? untouched(c).map((t) => t.id) : []),
  ]);
// Takes written lessons out, so that they are written again.
function release(c: Course, ids: string[]): Course {
  const gone = new Set(
    untouched(c)
      .map((t) => t.id)
      .filter((id) => ids.includes(id)),
  );
  return gone.size
    ? {
        ...c,
        areas: c.areas
          ?.map((a) => ({
            ...a,
            lessons: a.lessons.filter((t) => !gone.has(t.id)),
          }))
          .filter((a) => a.lessons.length),
      }
    : c;
}

// --- when ------------------------------------------------------------------------------
// The last lessons with their results, newest first.
const recent = (c: Course) =>
  Object.values(c.evidence || {})
    .flat()
    .filter((e) => e.type === "quiz" && e.result)
    .sort((a, b) => b.time - a.time);
// Why now is a good moment: a path was finished, or three lessons in a row were too
// easy or too hard. Returns a key that is remembered, so every reason counts once.
function due(c: Course) {
  const plan = c?.plan;
  if (!plan || !Writer.mine(c) || plan.write === "paused" || plan.proposal)
    return "";
  if (Writer.missing(c).length < 2) return "";
  const last = recent(c),
    checked = plan.checked || {},
    learned = (t: LessonData | PlannedLesson) =>
      (c.evidence?.[t.id] || []).some((e) => e.type === "quiz");
  const path = plan.paths.findLast(
    (p) =>
      !checked[p.id] &&
      p.lessons.every((t) => Courses.done(c, t.id) || c.skipped?.[t.id]) &&
      p.lessons.filter(learned).length > 1,
  );
  if (path) return path.id;
  const run = last.slice(0, 3),
    since = Math.max(0, ...Object.values(checked));
  return run.length === 3 &&
    run[0].p &&
    run.every((e) => e.p === run[0].p && e.time > since)
    ? "pace"
    : "";
}

// --- what the tutor sees ------------------------------------------------------------------
function result(c: Course, id: string) {
  const events = c.evidence?.[id] || [],
    first = events.find((e) => e.n),
    feel = events.find((e) => e.p)?.p,
    recalls = events.filter((e) => e.type === "recall"),
    missed = [
      ...new Set(events.filter((e) => e.confusion).map((e) => e.confusion)),
    ].slice(-3);
  return {
    ...(c.skipped?.[id] ? { skipped: "knew it already" } : {}),
    ...(first ? { right_at_first_try: first.k + " of " + first.n } : {}),
    ...(feel ? { pace: feel > 0 ? "too easy" : "too hard" } : {}),
    ...(recalls.length
      ? {
          recalled_later:
            recalls.filter((e) => e.result).length + " of " + recalls.length,
        }
      : {}),
    ...(missed.length ? { missed_ideas: missed } : {}),
  };
}
// The learner wanted nothing but the material. Then there is nothing to add.
const strict = (c: Course) => !!c.plan?.paths.some((p) => p.strict);
function brief(c: Course, told?: string) {
  const rows = Placement.rows(c),
    open = editable(c, !!told),
    gaps = Gaps.open(c).slice(0, 6);
  return {
    they_say: told || undefined,
    how_to_teach_them: c.target?.manner || undefined,
    goal: c.target?.goal || c.plan?.about || c.name,
    already_knows: c.target?.background || undefined,
    only_given_material: strict(c) || undefined,
    deadline: c.target?.deadline || undefined,
    can_run: CodeTask.runs(),
    learned: rows
      .filter((t) => t.done)
      .slice(-24)
      .map((t) => ({ name: t.name, can: t.can, ...result(c, t.id) })),
    gaps_in_their_code: gaps.length
      ? gaps.map((g) => ({
          idea: g.idea,
          showed: g.wrong,
          times: g.times,
          ...(g.made || g.offer ? { has_its_own_lesson: true } : {}),
        }))
      : undefined,
    written_and_next: rows
      .filter((t) => !t.done && !open.has(t.id))
      .map((t) => ({ name: t.name, can: t.can })),
    planned: rows
      .filter((t) => open.has(t.id) && !t.done)
      .map((t) => ({
        lesson: t.n,
        path: t.path,
        name: t.name,
        can: t.can,
        ...(t.written ? { written: true } : {}),
      })),
  };
}

// --- changes ------------------------------------------------------------------------------
// Turns numbers into ids at once, because numbers move when the plan changes.
function read(reply: Reply, c: Course, told = false): PlanChange[] {
  const open = editable(c, told),
    rows = Placement.rows(c),
    at = (n: any) => rows[n - 1] && open.has(rows[n - 1].id) && rows[n - 1].id;
  const used = new Set<string>(),
    out: PlanChange[] = [];
  for (const x of Array.isArray(reply?.changes) ? reply.changes : []) {
    const name = words(x?.name, 90),
      can = words(x?.can, 240),
      why = words(x?.why, 200),
      lesson = at(x?.lesson),
      other = at(x?.with);
    if (!why || out.length >= MOST) continue;
    if (x.do === "add") {
      if (name && can && !strict(c))
        out.push({
          do: "add",
          ...(lesson ? { lesson } : {}),
          id: crypto.randomUUID(),
          name,
          can,
          needs: (Array.isArray(x.needs) ? x.needs : [])
            .map((n: unknown) => words(n, 90))
            .filter((n: string) =>
              rows.some((t) => Journey.key(t.name) === Journey.key(n)),
            )
            .slice(0, 3),
          why,
        });
      continue;
    }
    if (!lesson || used.has(lesson)) continue;
    if (x.do === "drop") out.push({ do: "drop", lesson, why });
    else if (x.do === "change" && name && can)
      out.push({ do: "change", lesson, name, can, why });
    else if (
      x.do === "merge" &&
      name &&
      can &&
      other &&
      other !== lesson &&
      !used.has(other)
    ) {
      out.push({ do: "merge", lesson, with: other, name, can, why });
      used.add(other);
    } else continue;
    used.add(lesson);
  }
  return out;
}
// What else follows from their own words, as ids.
function rest(reply: Reply, c: Course, changes: PlanChange[]) {
  const rows = Placement.rows(c),
    open = editable(c, true),
    taken = new Set(
      changes.flatMap((x) =>
        x.do === "add" ? [] : [x.lesson, x.do === "merge" ? x.with : ""],
      ),
    ),
    prove = [
      ...new Set(
        (Array.isArray(reply?.prove) ? reply.prove : [])
          .map((n: any) => rows[n - 1]?.id)
          .filter((id: string) => open.has(id) && !taken.has(id)),
      ),
    ].slice(0, 6) as string[];
  return {
    prove,
    // Also those with a question. Whoever misses it gets the lesson that fits.
    again: reply?.again
      ? untouched(c)
          .map((t) => t.id)
          .filter((id) => !taken.has(id))
      : [],
  };
}
// A lesson may have been written while the suggestion waited. It then stays,
// unless the learner has asked for the change.
function fits(c: Course, x: PlanChange, told = false) {
  const open = editable(c, told);
  return x.do === "add"
    ? !x.lesson || open.has(x.lesson)
    : open.has(x.lesson) && (x.do !== "merge" || open.has(x.with));
}
function apply(c: Course, changes: PlanChange[], again?: string[]): Course {
  if (again)
    c = release(c, [
      ...again,
      ...changes.flatMap((x) =>
        x.do === "add" ? [] : [x.lesson, x.do === "merge" ? x.with : ""],
      ),
    ]);
  let paths = c.plan!.paths;
  const renamed = new Map<string, string>(),
    row = (id: string) =>
      paths.flatMap((p) => p.lessons).find((t) => t.id === id),
    edit = (fn: (t: PlannedLesson) => PlannedLesson[]) =>
      (paths = paths.map((p) => ({ ...p, lessons: p.lessons.flatMap(fn) })));
  for (const x of changes) {
    if (!fits(c, x)) continue;
    const old = x.lesson && row(x.lesson);
    if (x.do === "add") {
      const { id, name, can, needs, why } = x,
        fresh = { id, name, can, needs, why };
      if (old) edit((t) => (t.id === old.id ? [fresh, t] : [t]));
      else
        paths = paths.map((p, i) =>
          i === paths.length - 1 ? { ...p, lessons: [...p.lessons, fresh] } : p,
        );
      continue;
    }
    if (!old) continue;
    if (x.do === "drop") {
      renamed.set(Journey.key(old.name), "");
      edit((t) => (t.id === old.id ? [] : [t]));
      continue;
    }
    const gone = x.do === "merge" ? row(x.with) : null;
    if (x.do === "merge" && !gone) continue;
    for (const t of [old, gone])
      if (t) renamed.set(Journey.key(t.name), x.name);
    edit((t) =>
      t.id === gone?.id
        ? []
        : t.id === old.id
          ? [
              {
                ...t,
                name: x.name,
                can: x.can,
                why: x.why,
                needs: [
                  ...new Set([...(t.needs || []), ...(gone?.needs || [])]),
                ],
                ...(t.from || gone?.from
                  ? {
                      from: [...(t.from || []), ...(gone?.from || [])].slice(
                        0,
                        14,
                      ),
                    }
                  : {}),
              },
            ]
          : [t],
    );
  }
  // Names of lessons are how others refer to them.
  edit((t) => [
    {
      ...t,
      needs: [
        ...new Set(
          (t.needs || [])
            .map((n) => renamed.get(Journey.key(n)) ?? n)
            .filter((n) => n && Journey.key(n) !== Journey.key(t.name)),
        ),
      ],
    },
  ]);
  return {
    ...c,
    plan: { ...c.plan!, paths: paths.filter((p) => p.lessons.length) },
  };
}
const settle = (c: Course, more: Partial<Plan> = {}): Course => {
  const { proposal, ...plan } = c.plan!;
  return { ...c, plan: { ...plan, ...more } };
};

// The course as it was, with everything that was learned since.
function back(now: Course, before: Course): Course {
  const had = new Set(
      before.plan!.paths.flatMap((p) => p.lessons).map((t) => t.id),
    ),
    added = new Set(
      now
        .plan!.paths.flatMap((p) => p.lessons)
        .map((t) => t.id)
        .filter((id) => !had.has(id) && !now.done.includes(id)),
    ),
    old = untouched(before).filter((t) => !now.done.includes(t.id));
  let next: Course = {
    ...now,
    areas: now.areas
      ?.map((a) => ({
        ...a,
        lessons: a.lessons.filter((t) => !added.has(t.id)),
      }))
      .filter((a) => a.lessons.length),
    plan: { ...now.plan!, paths: before.plan!.paths },
  };
  for (const lesson of old) {
    const path = next.plan!.paths.find((p) =>
      p.lessons.some((t) => t.id === lesson.id),
    );
    if (path) next = Writer.place(next, path, lesson);
  }
  return next;
}

// --- asking ---------------------------------------------------------------------------------
async function check(id: string, reason = "asked", told = said.get(id)) {
  // What the learner says goes before a look that began by itself.
  if (running.has(id)) {
    if (!told || told === said.get(id)) return;
    running.get(id)!.abort();
  }
  const c = Courses.get(id),
    scope = Progress.scope(),
    control = new AbortController();
  if (!c?.plan || !Tutor.ready()) return;
  running.set(id, control);
  if (told) said.set(id, told);
  failed.delete(id);
  tell();
  try {
    await CodeTask.looked;
    const reply = await Tutor.json(
      {
        ...Prompts.replan(brief(c, told), !!told),
        kind: "write",
        urgent: !!told,
        signal: control.signal,
        title: tr`Looking at the plan of “${c.name}”`,
      },
      (v) =>
        words(v?.seen, 10) && Array.isArray(v.changes)
          ? []
          : ['Return "seen" and the list "changes".'],
    );
    if (scope !== Progress.scope() || !Courses.get(id)) return;
    said.delete(id);
    // What is being written right now does not know yet what they said. Only
    // the lesson that is being read along stays.
    if (told)
      Writer.drop(
        id,
        Writer.missing(Courses.get(id)!)
          .map((x) => x.row.id)
          .filter((lesson) => lesson !== Player.context()?.lesson?.id),
      );
    Courses.update(id, (now) => {
      const changes = read(reply, now, !!told),
        checked = { ...now.plan!.checked, [reason]: Date.now() },
        manner = told && words(reply.manner, 700);
      return settle(
        manner ? { ...now, target: { ...now.target, manner } } : now,
        {
          checked,
          proposal: {
            time: Date.now(),
            seen: words(reply.seen, 400),
            changes,
            ...(told ? rest(reply, now, changes) : {}),
          },
        },
      );
    });
  } catch (e) {
    if ((e as { code?: string }).code !== "cancelled")
      failed.set(id, Tutor.explainError(e));
  } finally {
    if (running.get(id) === control) running.delete(id);
    tell();
  }
}
function consider(id: string) {
  const c = Courses.get(id),
    reason = Tutor.ready() ? due(c!) : "";
  if (reason) check(id, reason);
  return !!reason;
}
// The suggestion that waits for an answer, without what no longer fits.
function proposal(c: Course | undefined): Proposal | null {
  const p = c?.plan?.proposal;
  if (!p) return null;
  const told = !!p.again,
    open = editable(c, told),
    changes = p.changes.filter((x) => fits(c, x, told)),
    again = p.again?.filter((id) => untouched(c).some((t) => t.id === id)),
    prove = p.prove?.filter((id) => open.has(id));
  // It only had something to say about lessons that exist by now.
  return p.changes.length && !changes.length && !again?.length && !prove?.length
    ? null
    : { ...p, changes, again, prove };
}

// --- the card ---------------------------------------------------------------------------------
// Used after a lesson and beside the map. Draws itself again when something changes.
function card(id: string) {
  const box = h("section.replan", { "aria-live": "polite" });
  // Any of the changes. Which of these it has follows from "do".
  type Shown = {
    do: PlanChange["do"];
    lesson?: string;
    name?: string;
    with?: string;
  };
  const line = (c: Course, x: Shown) => {
    const name = (lesson?: string) =>
      math(
        "strong",
        c.plan!.paths.flatMap((p) => p.lessons).find((t) => t.id === lesson)
          ?.name || "",
      );
    return {
      add: () => woven("New: {}", math("strong", x.name)),
      drop: () => woven("Leave out {}", name(x.lesson)),
      change: () =>
        woven("{1} becomes {2}", name(x.lesson), math("strong", x.name)),
      merge: () =>
        woven(
          "{1} and {2} become one lesson: {3}",
          name(x.lesson),
          name(x.with),
          math("strong", x.name),
        ),
    }[x.do]();
  };
  function draw() {
    const c = Courses.get(id),
      p = proposal(c);
    box.hidden = false;
    if (running.has(id))
      return box.replaceChildren(
        h(
          "p",
          h("span.thinking", h("i"), h("i"), h("i")),
          said.has(id)
            ? " Pip thinks about what this changes in your course."
            : " Pip checks whether the rest of the plan still fits you.",
        ),
      );
    if (failed.has(id))
      return box.replaceChildren(
        h("p", tr`Pip could not check the plan. ${failed.get(id)} `),
        h("button.link", { onclick: () => check(id) }, "Try again"),
      );
    // Until something else happens to the plan it can go back.
    const last = changed.get(id),
      name = (lesson: string) =>
        math(
          "strong",
          Placement.rows(c!).find((t) => t.id === lesson)?.name || "",
        );
    const undo =
      last?.after === JSON.stringify(c?.plan?.paths)
        ? [
            h("p", "The plan is changed."),
            h(
              "button.link",
              {
                onclick() {
                  changed.delete(id);
                  Courses.update(id, (now) => back(now, last!.before));
                  draw();
                  // The map beside it shows the lessons as well.
                  tell();
                },
              },
              "Undo",
            ),
          ]
        : [];
    if (!p && undo.length) return box.replaceChildren(...undo);
    if (!p) return void (box.hidden = true);
    const told = !!p.again,
      again = p.again || [],
      prove = p.prove || [],
      key = (x: PlanChange) => (x.do === "add" ? x.id : x.lesson);
    // The page draws the card anew while Pip writes. What was unticked stays so.
    if (refused.get(id)?.time !== p.time)
      refused.set(id, { time: p.time, keys: new Set() });
    const no = refused.get(id)!.keys,
      chosen = () => p.changes.filter((x) => !no.has(key(x))),
      rewrite = () => again.length > 0 && !no.has("again");
    const close = (more?: (c: Course) => Course) =>
      Courses.update(id, (now) => settle(more ? more(now) : now));
    if (!p.changes.length && !again.length && !prove.length)
      return box.replaceChildren(
        h("h3", told ? "Pip keeps that in mind" : "Your plan still fits"),
        math("p", p.seen),
        h("button.link", { onclick: () => close() }, "All right"),
      );
    const accept = h(
      "button.primary",
      {
        onclick() {
          const before = Courses.get(id)!,
            ids = chosen()
              .flatMap((x) => [x.do !== "add" && x.lesson, (x as Shown).with])
              .filter(Boolean) as string[];
          Writer.drop(id, ids);
          Courses.update(id, (now) => {
            const next = apply(
              now,
              chosen(),
              told ? (rewrite() ? again : []) : undefined,
            );
            changed.set(id, {
              before,
              after: JSON.stringify(next.plan!.paths),
            });
            // The questions are still to be asked.
            return settle(
              next,
              prove.length
                ? { proposal: { ...p, changes: [], again: [] } }
                : undefined,
            );
          });
          draw();
          box.querySelector("button")?.focus({ preventScroll: true });
          tell();
        },
      },
      "Change the plan",
    );
    const can = () => (accept.disabled = !chosen().length && !rewrite()),
      row = (paint: Child, key: string) =>
        h(
          "li",
          h(
            "label",
            h("input", {
              type: "checkbox",
              checked: !no.has(key),
              onchange(e) {
                no[e.currentTarget.checked ? "delete" : "add"](key);
                can();
              },
            }),
            h("span", paint),
          ),
        ),
      all = (ids: string[]) =>
        ids.flatMap((lesson, i) => [
          i ? (i === ids.length - 1 ? tr(" and ") : ", ") : "",
          name(lesson),
        ]);
    const changes = p.changes.length + again.length > 0;
    can();
    box.replaceChildren(
      ...([
        ...undo,
        h(
          "h3",
          changes
            ? "Pip suggests a change to your plan"
            : "Show that you know it",
        ),
        // Said already, when only the questions are left.
        !undo.length && math("p", p.seen),
        changes &&
          h(
            "ul",
            p.changes.map((x) =>
              row([line(c!, x), math("small", x.why)], key(x)),
            ),
            again.length > 0 &&
              row(
                [
                  "Write again: ",
                  all(again),
                  h("small", "So that they fit what you said."),
                ],
                "again",
              ),
          ),
        changes &&
          h(
            "div.actions",
            accept,
            h(
              "button.quiet",
              {
                onclick: () =>
                  close((now) =>
                    prove.length
                      ? settle(now, {
                          proposal: { ...p, changes: [], again: [] },
                        })
                      : now,
                  ),
              },
              "Keep it as it is",
            ),
          ),
        prove.length > 0 &&
          h(
            "div.prove",
            h(
              "p",
              "You may know this already: ",
              all(prove),
              ". ",
              prove.length === 1
                ? "Solve a hard question and you skip it."
                : "Solve a hard question for each and you skip them.",
            ),
            h(
              "div.actions",
              h(
                "button",
                {
                  onclick() {
                    drop();
                    App.go("lesson", { find: id, only: prove });
                  },
                },
                "Challenge me",
              ),
              h(
                "button.quiet",
                { onclick: () => drop() },
                "No, I take the lessons",
              ),
            ),
          ),
      ].filter(Boolean) as Node[]),
    );
    // The questions are answered or not wanted. The rest of it stays.
    function drop() {
      Courses.update(id, (now) =>
        settle(now, changes ? { proposal: { ...p!, prove: [] } } : undefined),
      );
    }
  }
  draw();
  cards.add({ box, id, draw, shown: mark(id) });
  return box;
}
const cards = new Set<Card>(),
  mark = (id: string) =>
    JSON.stringify([Courses.get(id)?.plan?.proposal, running.has(id)]);
function refresh() {
  for (const x of cards) {
    if (x.box.isConnected) x.seen = true;
    else if (x.seen) cards.delete(x);
    const now = mark(x.id);
    if (now === x.shown) continue;
    x.shown = now;
    x.draw();
  }
}
window.addEventListener("replanning", refresh);
Courses.onChange(refresh);
export const Replan = {
  able,
  untouched,
  // What the learner says about the course, in their own words.
  tell: (id: string, words: string) => check(id, "told", words),
  due,
  check,
  consider,
  proposal,
  apply,
  read,
  brief,
  card,
  busy: (id: string) => running.has(id),
};
