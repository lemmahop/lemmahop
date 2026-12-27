// One reminder a day, for whoever wants it. The page works out in advance what will be
// due on each of the next days and leaves it with the system, because at that time the
// app is usually closed.
import { App } from "./app.ts";
import { Courses } from "./courses.ts";
import { $, h } from "./dom.ts";
import { Session } from "./session.ts";
import { tr } from "./words.ts";
import type { Course } from "./types.ts";

interface Wish {
  on: boolean;
  // Such as 18:00.
  time: string;
}
export interface Reminder {
  from: number;
  to: number;
  title: string;
  text: string;
}
const KEY = "lemmahop-reminder",
  // Daily for a week. Whoever stays away longer hears from it once a week, then never.
  DAYS = [0, 1, 2, 3, 4, 5, 6, 7, 14, 21, 28],
  invoke = <T>(cmd: string, data?: Record<string, unknown>) =>
    window.__TAURI__!.core.invoke(cmd, data) as Promise<T>;

function wish(): Wish {
  try {
    const old = JSON.parse(localStorage.getItem(KEY) || "null");
    if (/^\d\d:\d\d$/.test(old?.time)) return { on: !!old.on, time: old.time };
  } catch {}
  return { on: false, time: "18:00" };
}
// What to say on which day. On a day without recalls it stays quiet, and also on one
// when something was learned already.
function calendar(courses: Course[], time: string, now = Date.now()) {
  const [hour, minute] = time.split(":").map(Number),
    was = Session.done(courses, now),
    out: Reminder[] = [];
  for (const n of DAYS) {
    // With the calendar, because a day can have 23 or 25 hours.
    const at = (day: number, h = 0, m = 0) => {
      const d = new Date(now);
      d.setDate(d.getDate() + day);
      return d.setHours(h, m, 0, 0);
    };
    if (!n && was.recalls + was.lessons) continue;
    const rows = Session.choose(
        Session.due(courses, Math.max(now, at(n, hour, minute))),
        Infinity,
      ),
      first = rows[0],
      c = first && courses.find((x) => x.id === first.course),
      name = c && Courses.find(c, first.lesson)?.lesson.name,
      // Nobody answers more than that in a day.
      minutes = Session.lasts(Math.min(rows.length, 15));
    if (!rows.length) continue;
    out.push({
      from: at(n),
      to: at(n + 1),
      title:
        rows.length === 1
          ? tr("One idea is waiting to be recalled")
          : tr`${rows.length} ideas are waiting to be recalled`,
      // A notification shows no formulas.
      text:
        name && !name.includes("$")
          ? tr`About ${minutes}${minutes === 1 ? " minute" : " minutes"}, beginning with “${name}”.`
          : tr`About ${minutes}${minutes === 1 ? " minute" : " minutes"}.`,
    });
  }
  return out;
}

// --- telling the system -------------------------------------------------------------------
let possible = false,
  timer: ReturnType<typeof setTimeout> | undefined,
  last = "";
async function send() {
  const { on, time } = wish();
  if (!on) return;
  const [hour, minute] = time.split(":").map(Number),
    plan = { hour, minute, days: calendar(Courses.all(), time) },
    text = JSON.stringify(plan);
  if (text === last) return;
  await invoke("reminder", { plan });
  last = text;
}
// Answers come one after the other. It is enough to tell the last one.
const later = () => {
  if (!possible || !wish().on) return;
  clearTimeout(timer);
  timer = setTimeout(() => send().catch(() => {}), 3000);
};
async function choose(next: Wish) {
  localStorage.setItem(KEY, JSON.stringify(next));
  last = "";
  clearTimeout(timer);
  await (next.on ? send() : invoke("reminder", { plan: null }));
}

// --- the dialog ---------------------------------------------------------------------------
function open(after?: () => unknown) {
  const old = wish(),
    on = h("input", { type: "checkbox", checked: old.on }),
    time = h("input", {
      type: "time",
      required: true,
      value: old.time,
      "aria-label": "Time of the reminder",
    }),
    note = h("p", { role: "status" }),
    row = h("label.reminderTime", "At", time),
    test = h("button", { type: "button" }, "Show me one now"),
    dialog: HTMLDialogElement = h(
      "dialog#reminder",
      { "aria-labelledby": "reminderTitle" },
      h("h2#reminderTitle", "Daily reminder"),
      h(
        "p",
        "A short message on this computer when ideas are due, also while Lemmahop is closed. It stays quiet when nothing is due, or when you have learned already that day.",
      ),
      h("label.switch", on, " Remind me once a day"),
      row,
      note,
      h(
        "div.actions",
        h("button.primary", { onclick: () => dialog.close() }, "Done"),
        test,
      ),
    );
  const draw = () => (row.hidden = !on.checked);
  const save = async () => {
    draw();
    note.textContent = "";
    if (!time.value) return;
    try {
      await choose({ on: on.checked, time: time.value });
    } catch (e) {
      on.checked = false;
      localStorage.setItem(
        KEY,
        JSON.stringify({ on: false, time: time.value }),
      );
      draw();
      note.textContent = tr`Your system did not accept the reminder: ${String(e)}`;
    }
  };
  on.onchange = time.onchange = save;
  test.onclick = async () => {
    try {
      await invoke("reminder_try", {
        title: tr("This is what a reminder looks like"),
        text: tr("It tells you how many ideas are due and how long they take."),
      });
      note.textContent = tr(
        "Sent. If you see nothing, look at the notification settings of your system.",
      );
    } catch (e) {
      note.textContent = tr`Your system did not accept the reminder: ${String(e)}`;
    }
  };
  dialog.onclose = () => {
    dialog.remove();
    after?.();
  };
  draw();
  document.body.append(dialog);
  dialog.showModal();
}
(async () => {
  if (!window.__TAURI__) return;
  possible = await invoke<boolean>("reminder_possible").catch(() => false);
  if (possible !== true) return void (possible = false);
  const button = $("#reminderSettings");
  button.hidden = false;
  button.onclick = () => {
    App.preferences(false);
    open(() => $("#gear").focus());
  };
  later();
  Courses.onChange(later);
  window.addEventListener("newday", later);
})();
export const Remind = { calendar, open, wish };
