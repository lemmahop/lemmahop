// A plan is a guess about somebody the planner has never met. After each path there
// are answers to look at, so Pip checks whether the rest still fits and suggests
// changes. Nothing changes without a tap, and only lessons that are not written yet.
import { Courses } from "./courses.ts";
import { h, math } from "./dom.ts";
import { Gaps } from "./gaps.ts";
import { Journey } from "./journey.ts";
import { Placement } from "./placement.ts";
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
  // course id → the paths before the last change, and after it
  changed = new Map<string, { before: PlannedPath[]; after: string }>();
const tell = () => window.dispatchEvent(new Event("replanning"));
const words = (s: unknown, max: number) =>
  String(s || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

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
function brief(c: Course) {
  const rows = Placement.rows(c),
    open = new Set(Writer.missing(c).map((x) => x.row.id)),
    gaps = Gaps.open(c).slice(0, 6);
  return {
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
      })),
  };
}

// --- changes ------------------------------------------------------------------------------
// Turns numbers into ids at once, because numbers move when the plan changes.
function read(reply: Reply, c: Course): PlanChange[] {
  const open = new Set(Writer.missing(c).map((x) => x.row.id)),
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
// A lesson may have been written while the suggestion waited. It then stays.
function fits(c: Course, x: PlanChange) {
  const open = new Set(Writer.missing(c).map((m) => m.row.id));
  return x.do === "add"
    ? !x.lesson || open.has(x.lesson)
    : open.has(x.lesson) && (x.do !== "merge" || open.has(x.with));
}
function apply(c: Course, changes: PlanChange[]): Course {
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

// --- asking ---------------------------------------------------------------------------------
async function check(id: string, reason = "asked") {
  if (running.has(id)) return;
  const c = Courses.get(id),
    scope = Progress.scope(),
    control = new AbortController();
  if (!c?.plan || !Tutor.ready()) return;
  running.set(id, control);
  failed.delete(id);
  tell();
  try {
    await CodeTask.looked;
    const reply = await Tutor.json(
      {
        ...Prompts.replan(brief(c)),
        kind: "write",
        signal: control.signal,
        title: "Looking at the plan of “" + c.name + "”",
      },
      (v) =>
        words(v?.seen, 10) && Array.isArray(v.changes)
          ? []
          : ['Return "seen" and the list "changes".'],
    );
    if (scope !== Progress.scope() || !Courses.get(id)) return;
    Courses.update(id, (now) => {
      const changes = read(reply, now),
        checked = { ...now.plan!.checked, [reason]: Date.now() };
      return settle(now, {
        checked,
        proposal: {
          time: Date.now(),
          seen: words(reply.seen, 400),
          changes,
        },
      });
    });
  } catch (e) {
    if ((e as { code?: string }).code !== "cancelled")
      failed.set(id, Tutor.explainError(e));
  } finally {
    running.delete(id);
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
  const changes = p.changes.filter((x) => fits(c, x));
  // It only had something to say about lessons that exist by now.
  return p.changes.length && !changes.length ? null : { ...p, changes };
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
      add: () => ["New: ", math("strong", x.name)],
      drop: () => ["Leave out ", name(x.lesson)],
      change: () => [name(x.lesson), " becomes ", math("strong", x.name)],
      merge: () => [
        name(x.lesson),
        " and ",
        name(x.with),
        " become one lesson: ",
        math("strong", x.name),
      ],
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
          " Pip checks whether the rest of the plan still fits you.",
        ),
      );
    if (failed.has(id))
      return box.replaceChildren(
        h("p", tr`Pip could not check the plan. ${failed.get(id)} `),
        h("button.link", { onclick: () => check(id) }, "Try again"),
      );
    // Until something else happens to the plan it can go back.
    const last = changed.get(id);
    if (!p && last?.after === JSON.stringify(c?.plan?.paths))
      return box.replaceChildren(
        h("p", "The plan is changed."),
        h(
          "button.link",
          {
            onclick() {
              changed.delete(id);
              Courses.update(id, (now) => ({
                ...now,
                plan: { ...now.plan!, paths: last.before },
              }));
              draw();
              // The map beside it shows the lessons as well.
              tell();
            },
          },
          "Undo",
        ),
      );
    if (!p) return void (box.hidden = true);
    const chosen = new Set(p.changes);
    const close = (more?: (c: Course) => Course) =>
      Courses.update(id, (now) => settle(more ? more(now) : now));
    if (!p.changes.length)
      return box.replaceChildren(
        h("h3", "Your plan still fits"),
        math("p", p.seen),
        h("button.link", { onclick: () => close() }, "All right"),
      );
    const accept = h(
      "button.primary",
      {
        onclick() {
          const before = Courses.get(id)!.plan!.paths,
            ids = p.changes
              .filter((x) => chosen.has(x))
              .flatMap((x) => [x.do !== "add" && x.lesson, (x as Shown).with])
              .filter(Boolean) as string[];
          Writer.drop(id, ids);
          close((now) => {
            const next = apply(now, [...chosen]);
            changed.set(id, {
              before,
              after: JSON.stringify(next.plan!.paths),
            });
            return next;
          });
          draw();
          box.querySelector("button")?.focus({ preventScroll: true });
          tell();
        },
      },
      "Change the plan",
    );
    box.replaceChildren(
      h("h3", "Pip suggests a change to your plan"),
      math("p", p.seen),
      h(
        "ul",
        p.changes.map((x) =>
          h(
            "li",
            h(
              "label",
              h("input", {
                type: "checkbox",
                checked: true,
                onchange(e) {
                  chosen[e.currentTarget.checked ? "add" : "delete"](x);
                  accept.disabled = !chosen.size;
                },
              }),
              h("span", line(c!, x), math("small", x.why)),
            ),
          ),
        ),
      ),
      h(
        "div.actions",
        accept,
        h("button.quiet", { onclick: () => close() }, "Keep it as it is"),
      ),
    );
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
