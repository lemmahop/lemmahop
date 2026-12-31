// Shows what two devices changed in different ways, one thing at a time, and asks what stays.
import { h, icon } from "./dom.ts";
import { tr } from "./words.ts";
import type { Told } from "./conflicts.ts";

export type Way = "keep" | "other" | "both";
export interface Question extends Told {
  // Whether what applies comes from this device.
  mine: boolean;
  settle(way: Way): void;
}
function open(list: Question[], later: () => void) {
  document.querySelector("dialog.versions")?.remove();
  const groups = list.map((q, n) => {
    const side = (way: Way, title: string, at: 0 | 1 | null) =>
      h(
        "label.version",
        h("input", {
          type: "radio",
          name: "choice" + n,
          value: way,
          checked: way === "keep",
        }),
        h("strong", title),
        at !== null &&
          q.parts.map((p) =>
            p[at]
              ? h("p", new Text(p[at]))
              : h("p", h("em", "Nothing is there")),
          ),
        at !== null && !q.parts.length && h("p", h("em", "Another version")),
      );
    const here = "On this device",
      there = "On the other device";
    return h(
      "fieldset",
      h("legend", new Text([q.course, q.what].filter(Boolean).join(" · "))),
      h(
        "div.versionPair",
        side("keep", q.mine ? here : there, 0),
        side("other", q.mine ? there : here, 1),
        q.both && side("both", "Keep both, one below the other", null),
      ),
    );
  });
  const dialog: HTMLDialogElement = h(
    "dialog.versions",
    { "aria-labelledby": "choicesTitle" },
    h(
      "div.dialogHead",
      h("h2#choicesTitle", "What should stay?"),
      h(
        "button.quiet.icon",
        { "aria-label": "Close", onclick: () => dialog.close() },
        icon("close"),
      ),
    ),
    h(
      "p",
      list.length > 1
        ? "These were changed on two devices in different ways. Everything else is together already, also everything you learned."
        : "This was changed on two devices in different ways. Everything else is together already, also everything you learned.",
    ),
    groups,
    h(
      "div.actions",
      h(
        "button.primary",
        {
          onclick() {
            const ways = groups.map(
              (g) => g.querySelector<HTMLInputElement>(":checked")!.value,
            );
            decided = true;
            dialog.close();
            list.forEach((q, i) => q.settle(ways[i] as Way));
          },
        },
        "Apply",
      ),
      h("button.quiet", { onclick: () => dialog.close() }, "Decide later"),
    ),
  );
  let decided = false;
  dialog.onclose = () => {
    dialog.remove();
    if (!decided) later();
  };
  document.body.append(dialog);
  dialog.showModal();
}
// The line at the bottom of the page.
function sum(list: Question[]) {
  const [q] = list;
  return list.length > 1
    ? tr`${list.length} things were changed on two devices in different ways.`
    : q.course
      ? tr`“${q.course}” was changed on two devices in different ways.`
      : tr`“${q.what}” was changed on two devices in different ways.`;
}
export const Choice = { open, sum };
