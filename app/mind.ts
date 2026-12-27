// What you know: every learned idea with its chance of being recalled today,
// what an exam day would look like, and the mistakes worth another look.
import { App } from "./app.ts";
import { Blocks } from "./blocks.ts";
import { Courses } from "./courses.ts";
import { Exam } from "./exam.ts";
import { $, h, math } from "./dom.ts";
import { Flora } from "./flora.ts";
import { Gaps } from "./gaps.ts";
import { Memory } from "./memory.ts";
import { Player } from "./player.ts";
import { Search } from "./search.ts";
import { Session } from "./session.ts";
import { Sure } from "./sure.ts";
import { Theme } from "./theme.ts";
import { Words, tr } from "./words.ts";
import { Writer } from "./writer.ts";
import type { Course, Evidence, LessonData } from "./types.ts";

const root = $("#mind"),
  page = h("div.page");
root.append(page);
let query = "",
  only = "all";

// Knowing how well one knows something decides what one looks at again.
const judgement = (share: number) =>
  tr`When you say “I’m sure”, you are right ${Words.percent(share)} of the time.` +
  " " +
  tr(
    share >= 0.9
      ? "You can rely on that feeling."
      : share >= 0.7
        ? "Mostly you can rely on that feeling."
        : "A second look before you bet would pay off.",
  );
function ideas(now: number) {
  return Courses.all().flatMap((c) =>
    Courses.areas(c).flatMap((a) =>
      a.lessons
        .filter((t) => Courses.done(c, t.id))
        .map((t) => {
          const m = Memory.get(c, t.id);
          return {
            c,
            a,
            t,
            m,
            // Right after an answer everybody would know it. A day later says more.
            recall: Memory.recall(
              m,
              Math.max(now, (m?.last || 0) + Memory.DAY),
            ),
            due: Memory.due(m, now),
            stage: Memory.stage(m),
          };
        }),
    ),
  );
}
// Two futures for an exam day: stopping now, and answering every recall that
// comes due until then.
function outlook(c: Course, now: number) {
  const at = +new Date(c.target!.deadline + "T10:00"),
    lessons = [...Courses.lessons(c), ...Writer.missing(c).map((x) => x.row)];
  if (!(at > now) || !lessons.length) return null;
  const stop = Memory.forecast(c, lessons, at);
  let keep = 0;
  for (const t of lessons) {
    let m = Courses.done(c, t.id) && Memory.get(c, t.id);
    if (!m) continue;
    for (let i = 0; i < 40 && Math.max(m.due, now) < at; i++)
      m = Memory.advance(
        m,
        Memory.GOOD,
        Math.max(m.due, now) + 3600000,
        Memory.target(c),
      );
    keep += Memory.recall(m, at);
  }
  const days = Math.max(
      1,
      Math.round((Memory.morning(at, 0) - Memory.morning(now, 0)) / Memory.DAY),
    ),
    open = lessons.filter((t) => !Courses.done(c, t.id)).length;
  return {
    days,
    open,
    stop: stop.share,
    keep: keep / lessons.length,
    pace: open ? open / Math.max(1, days - 3) : 0,
  };
}
type Idea = ReturnType<typeof ideas>[number];
function garden(rows: Idea[]) {
  // Young plants are small. An empty sky above them says nothing.
  const tall = Math.max(...rows.map((x) => x.stage), 1),
    canvas = h("canvas.garden", {
      style:
        rows.length > 9 ? "" : `height:${[84, 84, 104, 128, 156, 180][tall]}px`,
      role: "img",
      "aria-label": tr`${rows.length} plants, one for each idea`,
    });
  requestAnimationFrame(() => {
    const w = canvas.clientWidth,
      height = canvas.clientHeight,
      ratio = Math.min(2, devicePixelRatio || 1),
      g = canvas.getContext("2d")!,
      theme = Theme.light();
    if (!w) return;
    canvas.width = w * ratio;
    canvas.height = height * ratio;
    g.scale(ratio, ratio);
    const shown = [...rows]
        .sort((a, b) => a.stage - b.stage)
        .slice(-48)
        .sort((a, b) => a.c.id.localeCompare(b.c.id)),
      lines = shown.length > 24 ? 3 : shown.length > 9 ? 2 : 1,
      per = Math.ceil(shown.length / lines),
      size = lines === 1 ? 1.05 : lines === 2 ? 0.8 : 0.62;
    for (let r = 0; r < lines; r++) {
      const y =
        height - 18 - (lines - 1 - r) * ((height - 70) / Math.max(1, lines));
      g.fillStyle = theme === "day" ? "#cfe3cb" : "#1c3429";
      g.beginPath();
      g.ellipse(
        w / 2,
        y + 6,
        w * (0.47 - (lines - 1 - r) * 0.025),
        17,
        0,
        0,
        Math.PI * 2,
      );
      g.fill();
      shown.slice(r * per, (r + 1) * per).forEach((x, i, line) => {
        g.save();
        g.translate(
          w * 0.07 + ((i + 0.5) / line.length) * w * 0.86,
          y + (i % 2 ? 5 : 0),
        );
        g.scale(size, size);
        Flora.plant(g, x.t.id, x.stage, x.due, theme);
        g.restore();
      });
    }
  });
  return canvas;
}
// Wrong ideas that showed up and were not corrected since.
function slips(now: number) {
  const rows: { c: Course; t: LessonData; e: Evidence }[] = [];
  for (const c of Courses.all())
    for (const [id, list] of Object.entries(c.evidence || {})) {
      const at = list.findLastIndex(
        (e) => !e.result && e.confusion && !e.settled,
      );
      if (at < 0 || !Courses.find(c, id)) continue;
      const later = list
        .slice(at + 1)
        .some(
          (e) =>
            e.result && e.type === "recall" && e.time > list[at].time + 3600000,
        );
      if (!later && now - list[at].time < 60 * Memory.DAY)
        rows.push({ c, t: Courses.find(c, id)!.lesson, e: list[at] });
    }
  return rows.sort((a, b) => b.e.time - a.e.time).slice(0, 5);
}
const settle = (c: Course, id: string, time: number) =>
  Courses.update(c.id, (x) => ({
    ...x,
    evidence: {
      ...x.evidence,
      [id]: x.evidence![id].map((e) =>
        e.time === time ? { ...e, settled: true } : e,
      ),
    },
  }));

function table(rows: Idea[]) {
  const box = h("div"),
    body = h("tbody"),
    note = h("p", { style: "color:var(--dim);padding:14px" });
  const draw = () => {
    const list = rows
      .filter((x) =>
        only === "due" ? x.due : only === "weak" ? x.recall < 0.85 : true,
      )
      .sort((a, b) => a.recall - b.recall);
    note.hidden = !!list.length;
    note.textContent = tr(
      only === "due" ? "Nothing is due right now." : "Nothing here.",
    );
    body.replaceChildren(
      ...list.slice(0, 200).map((x) => {
        const days = Math.round(
          (x.m!.due - Memory.morning(Date.now(), 0)) / Memory.DAY,
        );
        return h(
          "tr",
          h(
            "td",
            h(
              "button.link",
              {
                onclick: () =>
                  App.go("lesson", {
                    course: x.c.id,
                    lesson: x.t.id,
                    read: true,
                    from: "mind",
                  }),
              },
              math("span", x.t.name),
            ),
          ),
          h(
            "td",
            h(
              "div.gauge" + (x.recall < 0.85 ? ".low" : ""),
              { style: "--value:" + Math.round(x.recall * 100) + "%" },
              h("i"),
              Words.percent(x.recall),
            ),
          ),
          h("td", x.due ? h("span.chip.due", "due") : Memory.distance(days)),
          h("td", h("small", x.c.name)),
        );
      }),
    );
  };
  const filters = [
    ["all", "All"],
    ["due", "Due now"],
    ["weak", "Fading"],
  ].map(([key, label]) =>
    h(
      "button",
      {
        "aria-pressed": String(only === key),
        onclick(e) {
          only = key;
          for (const b of filters)
            b.setAttribute("aria-pressed", String(b === e.currentTarget));
          draw();
        },
      },
      label,
    ),
  );
  box.append(
    h("div.ideaTools", filters),
    h(
      "table.ideas",
      h(
        "thead",
        h(
          "tr",
          ["Idea", "Chance to recall it", "Next recall", "Course"].map((x) =>
            h("th", x),
          ),
        ),
      ),
      body,
    ),
    note,
  );
  draw();
  return box;
}
// The results take the place of the page while something stands in the field.
function finder(rest: HTMLElement) {
  const results = h("div#found", { "aria-live": "polite" }),
    input = h("input#search", {
      type: "search",
      placeholder: "Search lessons, talks, notes and material",
      "aria-label": "Search lessons, talks, notes and material",
      title: "Search (/)",
      value: query,
      oninput() {
        query = input.value;
        draw();
      },
    });
  const draw = () => {
    rest.hidden = !!query.trim();
    Search.show(results, query);
  };
  draw();
  return [input, results];
}
function show() {
  Player.did("mind");
  const now = Date.now(),
    rows = ideas(now);
  if (!rows.length) {
    page.replaceChildren(
      h("h1", "What you know"),
      h(
        "div.panel",
        { style: "margin-top:18px" },
        h(
          "p",
          "Every idea you learn becomes a plant here. It grows with each recall and shows when it needs one.",
        ),
        h(
          "div.actions",
          { style: "margin-top:16px" },
          h(
            "button.primary",
            { onclick: () => App.go("today") },
            "Start with a lesson",
          ),
        ),
      ),
    );
    return {};
  }
  const sum = rows.reduce((n, x) => n + x.recall, 0),
    due = rows.filter((x) => x.due),
    strong = rows.filter((x) => x.stage >= 4).length,
    wrong = slips(now),
    bets = Sure.record(Courses.all(), now),
    gaps = Courses.all()
      .flatMap((c) => Gaps.open(c, now).map((g) => ({ c, g })))
      .filter(({ g }) => !g.made)
      .sort((a, b) => b.g.seen - a.g.seen)
      .slice(0, 5),
    exams = Courses.all()
      .filter((c) => c.target?.deadline)
      .flatMap((c) => {
        const o = outlook(c, now);
        return o ? { c, o } : [];
      });
  const practice = Courses.all()
    .filter((c) => c.done.length && Exam.possible(c))
    .slice(0, 3);
  const plan = Session.mix(Session.choose(Session.due(Courses.all(), now), 12));
  const rest = h(
    "div",
    ...[
      h(
        "div.mindTop",
        h(
          "section.panel",
          h(
            "h2",
            tr`You would recall about ${Math.round(sum)} of ${rows.length} ideas today`,
          ),
          h(
            "p",
            tr`${strong ? tr`${strong}${strong === 1 ? " of them has" : " of them have"} lasted for a month or more. ` : ""}This is an estimate from your answers so far.`,
          ),
          bets.n >= 8 && h("p", judgement(bets.right / bets.n)),
          garden(rows),
          plan.length > 0 &&
            h(
              "button.primary",
              {
                onclick: () =>
                  App.go("lesson", {
                    recall: plan.map(({ course, lesson }) => ({
                      course,
                      lesson,
                    })),
                  }),
              },
              tr`Recall ${plan.length}${due.length > plan.length ? tr` of ${due.length}` : ""} now`,
            ),
          // Nothing is due, but somebody may have time.
          !plan.length &&
            practice.length > 0 &&
            h(
              "div.actions",
              { style: "margin-top:16px" },
              practice.map((c) =>
                h(
                  "button",
                  { onclick: () => App.go("exam", { course: c.id }) },
                  practice.length > 1
                    ? tr`Practise “${c.name}”`
                    : "Practise anyway",
                ),
              ),
            ),
        ),
        (exams.length > 0 || wrong.length > 0 || gaps.length > 0) &&
          h(
            "div.plan",
            exams.map(({ c, o }) =>
              h(
                "section.panel",
                h("h2", c.name),
                h("p", tr`${o.days}${o.days === 1 ? " day" : " days"} left`),
                h(
                  "div.barsFigure",
                  { style: "margin-top:14px" },
                  (
                    [
                      ["If you keep recalling", o.keep],
                      ["If you stop today", o.stop],
                    ] as const
                  ).map(([label, value]) =>
                    h(
                      "div",
                      h("span", label, h("b", Words.percent(value))),
                      h("i", {
                        style: "width:" + Math.max(1, value * 100) + "%",
                      }),
                    ),
                  ),
                ),
                h(
                  "small",
                  { style: "display:block;margin-top:12px" },
                  tr`Share of the whole course you would recall on that day.${o.open ? tr` ${o.open}${o.open === 1 ? " lesson is" : " lessons are"} left, about ${o.pace >= 1 ? tr`${Math.ceil(o.pace)} a day.` : tr`one every ${Math.round(1 / o.pace)} days.`}` : ""}`,
                ),
                Exam.possible(c) &&
                  h(
                    "button",
                    {
                      style: "margin-top:14px",
                      onclick: () => App.go("exam", { course: c.id }),
                    },
                    "Practise for it",
                  ),
              ),
            ),
            gaps.length > 0 &&
              h(
                "section.panel",
                h("h2", "What your code showed"),
                h(
                  "ul.slips",
                  gaps.map(({ c, g }) =>
                    h(
                      "li",
                      h("strong", g.idea),
                      Blocks.prose(g.right),
                      h(
                        "div.actions",
                        Gaps.actions(
                          c,
                          g,
                          (lesson) =>
                            App.go("lesson", {
                              course: c.id,
                              lesson,
                              read: true,
                              from: "mind",
                            }),
                          (lesson) =>
                            lesson
                              ? App.go("course", { id: c.id, at: lesson })
                              : show(),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            wrong.length > 0 &&
              h(
                "section.panel",
                h("h2", "Worth another look"),
                h(
                  "ul.slips",
                  wrong.map(({ c, t, e }) =>
                    h(
                      "li",
                      math("div", e.confusion),
                      h("small", math("span", t.name)),
                      h(
                        "div.actions",
                        h(
                          "button.link",
                          {
                            onclick: () =>
                              App.go("lesson", {
                                course: c.id,
                                lesson: t.id,
                                read: true,
                                from: "mind",
                              }),
                          },
                          "Read the lesson",
                        ),
                        h(
                          "button.link",
                          {
                            onclick() {
                              settle(c, t.id, e.time);
                              show();
                            },
                          },
                          "This is clear now",
                        ),
                      ),
                    ),
                  ),
                ),
              ),
          ),
      ),
      table(rows),
    ].filter(Boolean),
  );
  page.replaceChildren(h("h1", "What you know"), ...finder(rest), rest);
  return {};
}
App.register("mind", { show });
const redraw = () => App.view() === "mind" && show();
Theme.onChange(redraw);
window.addEventListener("newday", redraw);
