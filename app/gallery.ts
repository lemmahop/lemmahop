// The pictures and symbols of a course, for the learner: look at one, see where it is
// from, or ask Pip for more. Lessons get theirs by themselves, see library.ts.
import { App } from "./app.ts";
import { COMMONS } from "./commons.ts";
import { Courses } from "./courses.ts";
import { h } from "./dom.ts";
import { Lesson } from "./lesson.ts";
import { Library } from "./library.ts";
import { dialog, thinking, wish } from "./toolbox.ts";
import { Tutor } from "./tutor.ts";
import { tr } from "./words.ts";
import type { Course } from "./types.ts";

// Courses for which Pip is looking right now, and what went wrong the last time.
const busy = new Set<string>(),
  sorry = new Map<string, string>(),
  tell = () => window.dispatchEvent(new Event("writing"));

function open(courseId: string, id: string) {
  const c = Courses.get(courseId),
    p = c?.library?.find((x) => x.id === id);
  if (!c || !p) return;
  const names = Courses.lessons(c)
      .filter((t) =>
        [...Lesson.steps(t), ...(t.cards || [])].some(
          (s) => Library.of(s)?.picture === id,
        ),
      )
      .map((t) => t.name),
    tools = (c.tools || [])
      .filter((t) => (t.code + t.guide).includes(id))
      .map((t) => t.name),
    used = [...names, ...tools],
    box = dialog(
      p.name,
      h("div.figure", Library.show({ picture: id, shows: p.shows })),
      h("p", p.shows),
      used.length > 0 && h("small", tr`Used in: ${used.join(", ")}`),
      h(
        "div.toolMore",
        h(
          "button.link",
          {
            async onclick() {
              if (
                used.length &&
                !(await App.confirm({
                  title: tr`Remove “${p.name}”?`,
                  text: "Where it stands now, only the description of it will be left.",
                  action: "Remove",
                  danger: true,
                }))
              )
                return;
              Library.remove(courseId, id);
              box.close();
              tell();
            },
          },
          "Remove this picture",
        ),
      ),
    );
  box.onclose = () => box.remove();
}
async function run(courseId: string, text: string) {
  sorry.delete(courseId);
  busy.add(courseId);
  tell();
  try {
    const found = await Library.ask(courseId, text);
    if (!found.length)
      sorry.set(
        courseId,
        "Pip found nothing that fits. Describe it in other words, or say what it is for.",
      );
    else
      App.toast(
        found.length === 1
          ? tr`“${found[0].name}” is in your course.`
          : tr`${found.length} pictures are in your course.`,
        found.length === 1
          ? { label: "Look at it", run: () => open(courseId, found[0].id) }
          : undefined,
      );
  } catch (e: any) {
    if (e.code !== "cancelled") sorry.set(courseId, Tutor.explainError(e));
  } finally {
    busy.delete(courseId);
    tell();
  }
}
function ask(c: Course) {
  const box = dialog(
    "Pictures for this course",
    h(
      "p",
      "Say what you would like to see, a single photo or a whole set of symbols. Pip looks for it on Wikimedia Commons or draws it. Lessons and practice tools can use it afterwards.",
    ),
    wish(
      "For example: the usual symbols for resistor, capacitor, diode and transistor.",
      "Let Pip look",
      (text) => {
        box.close();
        run(c.id, text);
      },
    ),
  );
  box.onclose = () => box.remove();
}
function section(c: Course) {
  const all = c.library || [],
    failed = sorry.get(c.id);
  return h(
    "div.toolList",
    h("h3", "Pictures and symbols"),
    all.length > 0 &&
      h(
        "div.gallery",
        all.map((p) =>
          h(
            "button",
            {
              title: p.name,
              "aria-label": p.name,
              onclick: () => open(c.id, p.id),
            },
            Library.image(p, ""),
          ),
        ),
      ),
    busy.has(c.id) &&
      h("p.toolSite", thinking(), h("small", "Pip is looking for pictures")),
    failed && h("p.notice", { role: "status" }, failed),
    !all.length &&
      !busy.has(c.id) &&
      h(
        "p",
        h(
          "small",
          "If you need to know what something really looks like, Pip puts a photo or a symbol into the lesson.",
        ),
      ),
    !busy.has(c.id) &&
      all.length < Library.MOST &&
      h("button.link", { onclick: () => ask(c) }, "Ask Pip for pictures"),
    c.plan &&
      h(
        "label.toolSwitch",
        h("input", {
          type: "checkbox",
          checked: c.plan.pictures !== false,
          onchange(e) {
            const pictures = e.currentTarget.checked;
            Courses.update(c.id, (x) => ({
              ...x,
              plan: x.plan && { ...x.plan, pictures },
            }));
          },
        }),
        h(
          "small",
          tr`Pip may search ${COMMONS.name}. It gets a few words to search for and sees your internet address.`,
          " ",
          h(
            "a",
            { href: COMMONS.policy, target: "_blank", rel: "noreferrer" },
            "What it keeps",
          ),
        ),
      ),
  );
}
export const Gallery = { section, open };
