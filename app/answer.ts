// The field for an answer in own words. It can hold a program as well: that has an editor
// of its own below the text, with indentation, colours and straight quotes. Outside, both
// are one text with the program between ```, so nothing else has to know about it.
import { codeEditor } from "./code.ts";
import { h, icon } from "./dom.ts";
import { Ways } from "./ways.ts";
import { tr } from "./words.ts";

const FENCED = /^([\s\S]*?)\n*```(\w*)\n([\s\S]*?)\n?```\s*$/;
export const parted = (value: string) => {
  const m = FENCED.exec(value);
  return m
    ? { text: m[1], lang: m[2], code: m[3] }
    : { text: value, lang: "", code: null };
};
export const joined = (text: string, code: string | null, lang: string) =>
  code?.trim()
    ? [text.trim(), "```" + lang + "\n" + code.trimEnd() + "\n```"]
        .filter(Boolean)
        .join("\n\n")
    : text.trim();
// Enter sends a short answer. Whoever writes several lines wants a new one, so there it
// takes Ctrl or ⌘ as well. A phone has a button for it.
export const sends = (e: KeyboardEvent, long: boolean) =>
  e.key === "Enter" &&
  !e.isComposing &&
  (e.ctrlKey || e.metaKey || (!e.shiftKey && !long && !Ways.finger()));
export const strong = () =>
  /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘ ↵" : tr("Ctrl") + " ↵";

export function answerField({
  area,
  lang,
  old,
  changed,
  send,
}: {
  area: HTMLTextAreaElement;
  // What the lesson programs in, "" for no program.
  lang: string;
  old: string;
  changed: () => void;
  send: () => void;
}) {
  const box = h("div.inCode");
  let editor: ReturnType<typeof codeEditor> | null = null,
    own = lang;
  const long = () => !!editor || area.value.includes("\n");
  function open(code: string) {
    editor = codeEditor({
      value: code,
      lang: own,
      label: tr("Code in your answer"),
      onChange: changed,
      onRun: send,
    });
    draw();
  }
  function close() {
    editor?.destroy();
    editor = null;
    draw();
    changed();
    area.focus({ preventScroll: true });
  }
  function draw() {
    box.hidden = !lang && !editor;
    box.replaceChildren(
      ...(editor
        ? [
            editor.dom,
            h(
              "button.link",
              { type: "button", onclick: close },
              "Remove the code",
            ),
          ]
        : [
            h(
              "button.quiet",
              {
                type: "button",
                onclick() {
                  open("");
                  changed();
                  editor!.focus();
                },
              },
              icon("code"),
              " ",
              h("span", "Add code"),
            ),
          ]),
    );
  }
  function put(value: string) {
    const { text, lang: named, code } = parted(value);
    area.value = text;
    if (code === null) {
      editor?.destroy();
      editor = null;
    } else {
      own = named || lang;
      if (editor) editor.put(code);
      else open(code);
    }
    draw();
  }
  area.addEventListener("keydown", (e) => {
    if (!sends(e, long())) return;
    e.preventDefault();
    e.stopPropagation();
    send();
  });
  put(old);
  return {
    el: box,
    put,
    long,
    value: () => joined(area.value, editor?.text() ?? null, own),
    lock() {
      editor?.lock();
      box.querySelector("button")?.remove();
      box.hidden = !editor;
    },
  };
}
