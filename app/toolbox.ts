// The practice tools of a course, for the learner: play with one, have it changed, or
// ask Pip for a new one. Lessons order theirs themselves, see toolsmith.ts.
import { App } from "./app.ts";
import { Courses } from "./courses.ts";
import { h, icon } from "./dom.ts";
import type { Child } from "./dom.ts";
import { Pip } from "./pip.ts";
import { courseTutor } from "./studio.ts";
import { Tools } from "./tools.ts";
import type { Mounted } from "./tools.ts";
import { Toolsmith } from "./toolsmith.ts";
import { Tutor } from "./tutor.ts";
import { tr } from "./words.ts";
import type { Course, CourseTool } from "./types.ts";

export const thinking = () => h("span.thinking", h("i"), h("i"), h("i"));
// What went wrong the last time somebody asked by hand, by course.
const sorry = new Map<string, string>();

// --- one of them -----------------------------------------------------------------------
export function wish(
  placeholder: string,
  label: string,
  send: (text: string) => void,
) {
  const area = h("textarea", {
      rows: 3,
      maxLength: 2000,
      placeholder,
      "aria-label": placeholder,
    }),
    box = h("div.answerBox", area);
  const mic = Pip.microphone(area, box),
    go = () => {
      const text = area.value.trim();
      if (!text) return area.focus();
      if (!Tutor.ready()) return courseTutor.configure(() => send(text));
      send(text);
    };
  return h(
    "form.toolWish",
    {
      onsubmit(e) {
        e.preventDefault();
        if (mic) mic.settled(go);
        else go();
      },
    },
    box,
    h("button.primary", label),
  );
}
export function dialog(title: string, ...content: Child[]) {
  const box: HTMLDialogElement = h(
    "dialog.toolDialog",
    { "aria-label": title },
    h(
      "div.row",
      h("h2", title),
      h(
        "button.quiet.icon",
        { "aria-label": "Close", onclick: () => box.close() },
        icon("close"),
      ),
    ),
    ...content,
  );
  document.body.append(box);
  box.showModal();
  return box;
}
function open(courseId: string, id: string) {
  const c = Courses.get(courseId),
    tool = c?.tools?.find((t) => t.id === id);
  if (!c || !tool) return;
  let at = 0,
    now: Mounted | null = null;
  const stage = h("div.figure"),
    play = () => {
      now?.close();
      now = Tools.mount({ tool: id, setup: tool.samples[at]?.setup || {} });
      stage.replaceChildren(now.el);
    },
    names = Toolsmith.lessons(c, id).map((t) => t.name),
    more = h("div.toolMore"),
    site = Toolsmith.site(courseId);
  if (site)
    more.append(h("p", thinking(), " ", site.note || "Pip is at work."));
  else
    more.append(
      h("h3", "Should it be different?"),
      wish(
        "For example: add a switch, or show the values in larger letters.",
        "Let Pip change it",
        (text) => {
          box.close();
          run(courseId, () => Toolsmith.change(courseId, tool, text));
        },
      ),
      h(
        "button.link",
        {
          async onclick() {
            if (
              !(await App.confirm({
                title: tr`Remove “${tool.name}”?`,
                text: names.length
                  ? "The lessons that use it stay, but you can only read the solution of its exercises."
                  : "No lesson uses it yet.",
                action: "Remove",
                danger: true,
              }))
            )
              return;
            Toolsmith.remove(courseId, id);
            box.close();
            window.dispatchEvent(new Event("writing"));
          },
        },
        "Remove this tool",
      ),
    );
  const box = dialog(
    tool.name,
    tool.about && h("p", tool.about),
    stage,
    tool.samples.length > 1 &&
      h(
        "div.actions",
        h(
          "button",
          {
            onclick() {
              at = (at + 1) % tool.samples.length;
              play();
            },
          },
          "Another example",
        ),
      ),
    names.length > 0 && h("small", tr`Used in: ${names.join(", ")}`),
    more,
  );
  box.onclose = () => {
    now?.close();
    box.remove();
  };
  play();
}
// Takes some minutes. The learner can go on meanwhile and hears when it is there.
// It returns whether that worked, or nothing if it was stopped.
async function run(
  courseId: string,
  work: () => Promise<CourseTool>,
): Promise<boolean | undefined> {
  sorry.delete(courseId);
  try {
    const tool = await work();
    App.toast(tr`“${tool.name}” is ready.`, {
      label: "Try it",
      run: () => open(courseId, tool.id),
    });
    return true;
  } catch (e: any) {
    if (e.code === "cancelled") return;
    sorry.set(
      courseId,
      e.code === "tool"
        ? "This one did not pass its tests. Try it again, or describe something smaller."
        : Tutor.explainError(e),
    );
    window.dispatchEvent(new Event("writing"));
    return false;
  }
}
// From the chat. "wish" is what the learner said about it.
const repair = (courseId: string, tool: CourseTool, wish: string) =>
  run(courseId, () => Toolsmith.change(courseId, tool, wish));
function ask(c: Course) {
  const box = dialog(
    "Something to practise with",
    h(
      "p",
      "Describe what you would like to do with your hands: connect, arrange, adjust, try out. Pip builds it, tests it, and lessons that are written from now on can use it too.",
    ),
    wish(
      "For example: a keyboard on which I can build chords and see their notes.",
      "Let Pip build it",
      (text) => {
        box.close();
        run(c.id, () =>
          Toolsmith.make(c.id, { name: "", about: "", must: text }),
        );
      },
    ),
    h("small", "This takes some minutes and counts towards your AI plan."),
  );
  box.onclose = () => box.remove();
}

// --- on the page of the course --------------------------------------------------------------
function section(c: Course) {
  const site = Toolsmith.site(c.id),
    tools = c.tools || [],
    failed = sorry.get(c.id);
  return h(
    "div.toolList",
    h("h3", "Practice tools"),
    tools.map((t) =>
      h(
        "button.lessonRow",
        { onclick: () => open(c.id, t.id) },
        icon("tool"),
        h("span", t.name),
        h("small", site?.change === t.id ? "being changed" : ""),
      ),
    ),
    site && !site.change && h("p.toolSite", thinking(), h("small", site.note)),
    failed && h("p.notice", { role: "status" }, failed),
    !tools.length &&
      !site &&
      h(
        "p",
        h(
          "small",
          "If a lesson is better understood by doing, Pip builds something for it that you can move, connect or adjust.",
        ),
      ),
    !site &&
      tools.length < Toolsmith.MOST &&
      h("button.link", { onclick: () => ask(c) }, "Ask Pip for a tool"),
    c.plan &&
      h(
        "label.toolSwitch",
        h("input", {
          type: "checkbox",
          checked: c.plan.tools !== false,
          onchange(e) {
            const tools = e.currentTarget.checked;
            Courses.update(c.id, (x) => ({
              ...x,
              plan: x.plan && { ...x.plan, tools },
            }));
          },
        }),
        h("small", "Pip may build tools for new lessons"),
      ),
  );
}
export const Toolbox = {
  section,
  open,
  repair,
  sorry: (id: string) => sorry.get(id),
};
