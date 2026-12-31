// The start page: today's plan as a brook to cross, then the courses.
import { App, type MenuItem } from "./app.ts";
import { Brook } from "./brook.ts";
import { Certificate } from "./certificate.ts";
import { Case } from "./case.ts";
import { Courses } from "./courses.ts";
import { Cover } from "./cover.ts";
import { Create } from "./create.ts";
import { $, h, icon, math, type Child } from "./dom.ts";
import { languageChoice } from "./language.ts";
import { Memory } from "./memory.ts";
import { Session, type DayPlan } from "./session.ts";
import { since } from "./since.ts";
import { Talks } from "./talks.ts";
import { Theme } from "./theme.ts";
import { Updates } from "./updates.ts";
import { Words, tr } from "./words.ts";
import { Workspace } from "./workspace.ts";
import { Writer } from "./writer.ts";
import { persist, state } from "./state.ts";
import type { Course, Pace } from "./types.ts";

const page = h("div.page"),
  root = $("#today");
root.append(page);
const minutesKey = "lemmahop-minutes",
  goalKey = "lemmahop-days",
  setting = (key: string, fallback: number) => {
    try {
      return Number(localStorage.getItem(key)) || fallback;
    } catch {
      return fallback;
    }
  },
  // From this account, or what this device knew before it was synced.
  pace = () =>
    state.pace || {
      days: setting(goalKey, 4),
      minutes: setting(minutesKey, 10),
    },
  aim = (change: Partial<Pace>) => {
    state.pace = { ...pace(), ...change, time: Date.now() };
    persist();
    keep(goalKey, state.pace.days);
    keep(minutesKey, state.pace.minutes);
  },
  keep = (key: string, value: string | number) => {
    try {
      localStorage.setItem(key, String(value));
    } catch {}
  };

// --- the plan of the day ------------------------------------------------------------
const canvas = h("canvas", { role: "img" }),
  text = h("div.heroText"),
  speaks = h("label.speaks", "Language", languageChoice()),
  hero = h("div.hero", canvas, text, speaks);
let brook: ReturnType<typeof Brook.create>,
  seen: number | null = null;
const count = (n: number, one: string, many?: string) =>
  n + " " + tr(n === 1 ? one : many || one + "s");
function start(plan: Pick<DayPlan, "recalls"> & Partial<DayPlan>) {
  if (plan.recalls.length)
    App.go("lesson", {
      recall: plan.recalls.map(({ course, lesson }) => ({ course, lesson })),
      then: plan.lesson,
    });
  else App.go("lesson", { ...(plan.lesson || plan.more), then: "today" });
}
function headline(plan: DayPlan, courses: Course[]) {
  const n = plan.recalls.length,
    target = plan.lesson || plan.more,
    c = target && Courses.get(target.course),
    t = c && Courses.find(c, target.lesson)!.lesson,
    writing = !t && courses.find((c) => c.plan && Writer.missing(c).length);
  const box = [];
  const open = (id: string) => () => App.go("course", { id });
  if (plan.finished) {
    const up = Session.upcoming(courses);
    const riddle = Case.waiting(courses);
    box.push(
      h("h1", "Done for today"),
      h(
        "p",
        [
          plan.done.recalls ? count(plan.done.recalls, "recall") : "",
          plan.done.lessons ? count(plan.done.lessons, "new lesson") : "",
        ]
          .filter(Boolean)
          .join(tr(" and ")) +
          "." +
          (up
            ? tr` The next ${up.count === 1 ? "recall is" : tr`${up.count} recalls are`} due ${Memory.distance(up.days)}.`
            : ""),
      ),
      h(
        "div.actions",
        t &&
          h(
            "button.primary",
            { onclick: () => start(plan) },
            "One more lesson",
          ),
        plan.waiting > 0 &&
          h(
            "button",
            {
              onclick: () =>
                start({
                  recalls: Session.mix(Session.choose(Session.due(courses), 8)),
                }),
            },
            tr`More recalls · ${plan.waiting}`,
          ),
        riddle &&
          h(
            "button",
            { onclick: () => App.go("case", riddle) },
            tr`Solve a case: ${riddle.name}`,
          ),
      ),
    );
  } else if (n && plan.lesson) {
    box.push(
      h("h1", tr`${count(n, "recall")}, then a new lesson`),
      h(
        "p",
        n === 1
          ? "One idea is about to fade. Then: "
          : "These ideas are about to fade. Then: ",
        math("span", t!.name),
        ".",
      ),
      h(
        "div.actions",
        h("button.primary", { onclick: () => start(plan) }, "Start"),
        h("small", tr`About ${plan.minutes} minutes`),
      ),
    );
  } else if (n) {
    box.push(
      h(
        "h1",
        tr`${count(n, "recall")} before ${n === 1 ? "it fades" : "they fade"}`,
      ),
      h("p", "Answer from memory. You remember it longer that way."),
      h(
        "div.actions",
        h("button.primary", { onclick: () => start(plan) }, "Start"),
        h("small", tr`About ${count(plan.minutes, "minute")}`),
      ),
    );
  } else if (t) {
    const first = !courses.some((c) => c.done.length);
    box.push(
      math("h1", t.name),
      h(
        "p",
        first
          ? tr`Your first lesson takes about ${plan.minutes} minutes. You learn by answering, and what you learned comes back before you forget it.`
          : tr`The next lesson in ${c.name}.`,
      ),
      h(
        "div.actions",
        h(
          "button.primary",
          { onclick: () => start(plan) },
          c.started?.includes(t.id)
            ? "Continue"
            : first
              ? "Start your first lesson"
              : "Start the lesson",
        ),
        !first && h("small", tr`About ${plan.minutes} minutes`),
      ),
    );
  } else if (writing) {
    box.push(
      h("h1", "Pip is writing your next lesson"),
      h("p", tr`${writing.name}. You can look at the map in the meantime.`),
      h(
        "div.actions",
        h("button.primary", { onclick: open(writing.id) }, "Open the map"),
      ),
    );
  } else
    box.push(
      h(
        "h1",
        courses.length
          ? "Everything is learned"
          : "What do you want to understand?",
      ),
      h(
        "p",
        courses.length
          ? "Recalls appear here when they are due. Until then you could start something new."
          : "Pip plans a course for you and teaches it in short lessons.",
      ),
      h(
        "div.actions",
        h("button.primary", { onclick: () => App.go("create") }, "New course"),
      ),
    );
  // Whoever cannot read this page finds the languages without a menu.
  speaks.hidden = courses.some((c) => c.done.length);
  text.replaceChildren(...box);
}

// Some lessons take a quarter of an hour. Here one sees that it goes on.
const works = h("div.works");
function working(courses: Course[]) {
  works.replaceChildren(
    ...courses.flatMap((c) => {
      const next = Writer.coming(c),
        now = next && Writer.status(c.id, next.id);
      return now?.since
        ? [
            h(
              "p.working",
              h("span.thinking", h("i"), h("i"), h("i")),
              h(
                "span",
                math("strong", next!.name),
                " · ",
                now.note,
                !!now.steps && tr` · step ${now.steps}`,
                " · ",
                since(now.since),
              ),
            ),
          ]
        : [];
    }),
  );
  works.hidden = !works.childElementCount;
}

// --- asking for something new ---------------------------------------------------------
const wish: HTMLTextAreaElement = h("textarea", {
    rows: 1,
    maxLength: 400,
    placeholder: "For example: how vaccines train the immune system",
    "aria-label": "What do you want to understand?",
    enterKeyHint: "go",
    onkeydown(e: KeyboardEvent) {
      if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      ask.requestSubmit();
    },
    oninput: () => grow(),
  }),
  // As high as what is in it, or as the example. A phone would cut both off.
  room = h("div.grow", wish),
  grow = () => (room.dataset.text = wish.value || wish.placeholder),
  pick = h("input", {
    type: "file",
    multiple: true,
    hidden: true,
    accept: ".pdf,.txt,.md,.vtt,.srt,.json3,.ipynb,.html,.htm,.tex,.rst",
  }),
  ask = h(
    "form",
    room,
    h(
      "button.quiet.icon",
      {
        type: "button",
        "aria-label": "Add slides, notes or a book",
        title: "Add slides, notes or a book",
        onclick: () => pick.click(),
      },
      icon("file"),
    ),
    h("button.primary", { type: "submit" }, "Plan a course"),
  );
grow();
const askBox = h(
  "div.askBox",
  h("h2", "What do you want to understand?"),
  ask,
  h(
    "small",
    "A question, a topic, or material from your course. ",
    h(
      "button.link",
      { onclick: () => App.go("create", { ways: true }) },
      "Import a whole course folder or a video",
    ),
  ),
  pick,
);
ask.onsubmit = (e) => {
  e.preventDefault();
  const goal = wish.value.trim();
  wish.value = "";
  grow();
  App.go("create", { goal, plan: !!goal });
};
pick.onchange = () => {
  const files = [...pick.files!];
  pick.value = "";
  const goal = wish.value.trim();
  wish.value = "";
  grow();
  if (files.length) App.go("create", { goal, files });
};
for (const type of ["dragover", "dragleave", "drop"] as const)
  askBox.addEventListener(type, (e) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    askBox.classList.toggle("drop", type === "dragover");
    if (type === "drop")
      App.go("create", {
        goal: wish.value.trim(),
        files: [...e.dataTransfer.files],
      });
  });

// --- courses ----------------------------------------------------------------------------
function card(c: Course) {
  const all = Courses.lessons(c),
    left = Writer.missing(c).length,
    total = all.length + left,
    due = Courses.due(c).length,
    canvas = h("canvas", { "aria-hidden": "true" }),
    more = h(
      "button.quiet.icon.more",
      { "aria-label": tr`Options for ${c.name}` },
      icon("more"),
    );
  more.onclick = () =>
    App.menu(more, [
      ["Rename", () => rename(c)],
      ["Goal and pace", () => goal(c)],
      ...(Certificate.has(c)
        ? [["Certificate", () => Certificate.open(c.id)] as MenuItem]
        : []),
      ["Delete", () => remove(c), true],
    ]);
  const next = Courses.next(c),
    won = Certificate.complete(c) && { sealed: !!c.certificate?.seal },
    time = won && Certificate.completed(c),
    line = !total
      ? "No lessons yet"
      : won
        ? (time
            ? tr`Completed on ${Certificate.day(time)}`
            : tr`Completed · ${count(total, "lesson")}`) +
          (won.sealed ? tr(", still remembered a month later") : "")
        : c.done.length
          ? tr`${Math.min(c.done.length, total)} of ${total} lessons`
          : count(total, "lesson");
  const el = h(
    "article.courseCard" + (won ? ".won" : ""),
    canvas,
    // The words below say the same.
    !won &&
      c.done.length > 0 &&
      total > 0 &&
      h(
        "div.far",
        { "aria-hidden": "true" },
        h("i", {
          style: `width:${Math.min(100, (c.done.length / total) * 100)}%`,
        }),
      ),
    due > 0 && h("span.chip.due", tr`${due} due`),
    Writer.busy(c.id) && !due && h("span.chip.next", "Writing…"),
    h(
      "button.open",
      { onclick: () => App.go("course", { id: c.id }) },
      h("strong", c.name),
      h(
        "span",
        line,
        next && c.done.length
          ? h("span", " · Next: ", math("span", next.name))
          : "",
      ),
    ),
    won &&
      h(
        "button.quiet.award",
        {
          "aria-label": tr("Certificate") + " · " + c.name,
          onclick: () => Certificate.open(c.id),
        },
        "Certificate",
      ),
    more,
  );
  return Object.assign(el, {
    paint: () => Cover.paint(canvas, c, Theme.light(), won),
  });
}
const newCard = () =>
  h(
    "article.courseCard.new",
    h(
      "button",
      { onclick: () => App.go("create") },
      icon("plus"),
      " New course",
    ),
  );
function rename(c: Course) {
  const field = h("input", {
      value: c.name,
      maxLength: 80,
      "aria-label": "Course name",
    }),
    dialog: HTMLDialogElement = h(
      "dialog",
      { "aria-label": "Rename the course" },
      h("h2", "Rename the course"),
      h(
        "form",
        {
          method: "dialog",
          onsubmit() {
            const name = field.value.trim();
            if (name && name !== c.name)
              Courses.update(c.id, (x) => ({ ...x, name }));
            show();
          },
        },
        field,
        h(
          "div.actions",
          { style: "margin-top:16px" },
          h("button.primary", "Save"),
          h(
            "button.quiet",
            { type: "button", onclick: () => dialog.close() },
            "Cancel",
          ),
        ),
      ),
    );
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  field.select();
}
// The answers here shape every lesson that is written from now on.
function goal(c: Course) {
  const t = c.target || {},
    f = {
      goal: h("textarea", {
        rows: 2,
        maxLength: 1000,
        value: t.goal || "",
        placeholder: "What do you want to be able to do?",
      }),
      background: h("textarea", {
        rows: 2,
        maxLength: 1000,
        value: t.background || "",
        placeholder: "School maths, some Python, …",
      }),
      manner: h("textarea", {
        rows: 3,
        maxLength: 1000,
        value: t.manner || "",
        placeholder: "More examples, less theory. Show me the syntax again.",
      }),
      deadline: h("input", { type: "date", value: t.deadline || "" }),
      recalls: h(
        "select",
        { "aria-describedby": "recallEffect", onchange: effect },
        [
          [0.85, "Fewer · remember about 85%"],
          [0.9, "Balanced · remember about 90%"],
          [0.95, "More · remember about 95%"],
        ].map(([value, text]) => h("option", { value }, text)),
      ),
    },
    result = h("small#recallEffect", { role: "status" });
  f.recalls.value = String(Memory.target(c));
  function effect() {
    const wanted = Number(f.recalls.value),
      due = Courses.due({ ...c, retention: wanted }).length;
    result.textContent = tr`An idea you never forget comes back ${Memory.firstYear(wanted)} times in its first year.${c.done.length ? tr` Due in this course now: ${due}.` : ""}`;
  }
  effect();
  const field = (label: string, ...el: Child[]) =>
    h("label.field", label, ...el);
  const dialog: HTMLDialogElement = h(
    "dialog",
    { "aria-label": "Goal and pace" },
    h("h2", c.name),
    h(
      "p",
      "Pip uses your goal for every lesson that is written from now on. Recalls change right away.",
    ),
    h(
      "form.plan",
      {
        method: "dialog",
        onsubmit() {
          Courses.update(c.id, (x) => ({
            ...x,
            ...(Number(f.recalls.value) === Memory.target(x)
              ? {}
              : { retention: Number(f.recalls.value) }),
            target: {
              ...x.target,
              goal: f.goal.value.trim(),
              background: f.background.value.trim(),
              manner: f.manner.value.trim(),
              deadline: f.deadline.value,
            },
          }));
          show();
        },
      },
      field("Goal", f.goal),
      field("What you already know", f.background),
      field("How Pip should teach you", f.manner),
      field("Exam or deadline (optional)", f.deadline),
      field("Recalls", f.recalls, result),
      h(
        "div.actions",
        h("button.primary", "Save"),
        h(
          "button.quiet",
          { type: "button", onclick: () => dialog.close() },
          "Cancel",
        ),
      ),
    ),
  );
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
async function remove(c: Course) {
  const known = c.done.length ? " and what you learned in it" : "";
  if (
    await App.confirm({
      title: tr`Delete “${c.name}”?`,
      text: tr`This removes the course${known}. It cannot be undone.`,
      action: "Delete",
      danger: true,
    })
  ) {
    Courses.remove(c.id);
    Talks.forget(c.id);
    show();
  }
}

// --- the week -----------------------------------------------------------------------------
function week(courses: Course[]) {
  const goal = pace().days,
    r = Session.rhythm(courses, goal),
    left = goal - r.days;
  const days = h(
      "select",
      {
        "aria-label": "Days per week",
        style: "width:auto",
        onchange(e) {
          aim({ days: Number(e.target.value) });
          show();
        },
      },
      [2, 3, 4, 5, 6, 7].map(
        (n) =>
          new Option(tr`${n} days a week`, String(n), n === goal, n === goal),
      ),
    ),
    time = h(
      "select",
      {
        "aria-label": "Minutes per day",
        style: "width:auto",
        onchange(e) {
          aim({ minutes: Number(e.target.value) });
          show();
        },
      },
      [5, 10, 15, 20, 30].map(
        (n) =>
          new Option(
            tr`about ${n} minutes`,
            String(n),
            n === pace().minutes,
            n === pace().minutes,
          ),
      ),
    );
  return h(
    "div.rhythm",
    h(
      "div",
      h("h2", r.weeks > 1 ? tr`${r.weeks} weeks in a row` : "This week"),
      h(
        "p",
        { style: "color:var(--dim)" },
        left > 0
          ? tr`${(r.days ? tr`Learned on ${count(r.days, "day")}. ` : "") + count(left, "more day")} to your goal.`
          : "You reached your goal for this week.",
      ),
    ),
    h(
      "ul.week",
      { "aria-label": "Days with learning" },
      r.week.map((d) =>
        h(
          "li" + (d.on ? ".on" : "") + (d.now ? ".now" : ""),
          {
            "aria-label":
              d.date.toLocaleDateString(Words.locale, { weekday: "long" }) +
              (d.on ? tr(", learned") : ""),
          },
          h("i"),
          d.date
            .toLocaleDateString(Words.locale, { weekday: "short" })
            .slice(0, 2),
        ),
      ),
    ),
    h("div.actions", days, time),
  );
}

function show() {
  const courses = Courses.all().filter(
      (c) => Courses.lessons(c).length || c.plan || c.pages.length || c.target,
    ),
    plan = Session.plan(courses, Date.now(), pace().minutes);
  headline(plan, courses);
  working(courses);
  // What is finished has a shelf of its own, the latest first. There it is out of the
  // way of what goes on. Its recalls still come with the plan of the day.
  const [won, open] = [true, false].map((x) =>
      courses.filter((c) => Certificate.complete(c) === x),
    ),
    shelf = won
      .sort((a, b) => Certificate.completed(b) - Certificate.completed(a))
      .map(card),
    going = open.map(card),
    cards = [...going, ...shelf],
    examples = Courses.examples(),
    done = plan.done.recalls + plan.done.lessons;
  page.replaceChildren(
    ...[
      hero,
      works,
      Updates.notice(),
      Workspace.notice(courses),
      Create.list(),
      askBox,
      h(
        "section",
        h("h2", { style: "margin-bottom:14px" }, "Your courses"),
        h("div.cards", going, newCard()),
      ),
      shelf.length > 0 &&
        h(
          "section",
          h("h2", { style: "margin-bottom:14px" }, "Finished"),
          h("div.cards.shelf", shelf),
        ),
      examples.length > 0 &&
        h(
          "section",
          h("h2", { style: "margin-bottom:10px" }, "Ready to start"),
          h(
            "div.nextList",
            examples.map((b) =>
              h(
                "button.lessonRow",
                {
                  onclick() {
                    Courses.open(b.id);
                    App.go("course", { id: b.id });
                  },
                },
                h("span.dot", { data: { state: "planned" } }),
                h(
                  "span",
                  h("strong", b.name),
                  h("br"),
                  h(
                    "small",
                    { style: "text-align:left" },
                    b.about || b.credit || "",
                  ),
                ),
                h(
                  "small",
                  count(b.areas.flatMap((a) => a.lessons).length, "lesson"),
                ),
              ),
            ),
          ),
        ),
      courses.some((c) => c.done.length) && week(courses),
    ].filter(Boolean),
  );
  requestAnimationFrame(() => {
    brook ??= Brook.create(canvas);
    // A narrow brook has room for a few stones, so it shows the next ones.
    const room = canvas.clientWidth < 600 ? 5 : 14,
      skip = Math.max(0, Math.min(done - 2, plan.items.length - room)),
      items = plan.items.slice(skip, skip + room);
    brook.show(
      {
        items,
        done: Math.min(done - skip, items.length),
        theme: Theme.light(),
        light: () => below(canvas, text),
      },
      seen !== null && seen < done ? Math.max(0, seen - skip) : undefined,
    );
    seen = done;
    canvas.setAttribute(
      "aria-label",
      tr(
        items.length
          ? tr`A brook with ${plan.items.length} stepping stones, one for each task today. ${done} crossed.`
          : "A brook at dusk",
      ),
    );
    for (const c of cards) c.paint();
  });
  return {};
}
// On a narrow page the words reach the sun or the moon. Then it stands below them.
function below(canvas: HTMLElement, words: HTMLElement) {
  const sky = canvas.getBoundingClientRect(),
    x = sky.left + sky.width * 0.78,
    range = document.createRange();
  let low = 0;
  for (const el of words.querySelectorAll("h1, h2, p, small, button")) {
    range.selectNodeContents(el);
    for (const r of [
      ...range.getClientRects(),
      el.getBoundingClientRect(),
    ].slice(0, el.matches("button") ? undefined : -1))
      if (r.left < x + 40 && r.right > x - 40) low = Math.max(low, r.bottom);
  }
  return low ? low - sky.top + 40 : undefined;
}
function keys(e: KeyboardEvent) {
  if (
    (e.key === "Enter" || e.key === " ") &&
    !(e.target as Element).closest("button,summary,a,select")
  ) {
    e.preventDefault();
    text.querySelector<HTMLElement>(".primary")?.click();
    return true;
  }
  return false;
}
App.register("today", { show, keys });
const redraw = () =>
  App.view() === "today" && !document.querySelector("dialog[open]") && show();
Theme.onChange(redraw);
let timer: number | undefined;
function refresh() {
  clearTimeout(timer);
  // Somebody is typing a question, or reads something on top of it. The page can wait.
  if (
    document.querySelector("dialog[open]") ||
    (page.contains(document.activeElement) &&
      ask.contains(document.activeElement))
  )
    timer = setTimeout(refresh, 1500);
  else App.keepFocus(page, redraw);
}
window.addEventListener("writing", () => {
  clearTimeout(timer);
  timer = setTimeout(refresh, 600);
});
window.addEventListener("newday", () => {
  seen = null;
  refresh();
});
