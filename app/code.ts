// The editor of the practice lab and of coding tasks, and the same colours for code
// that is only shown. Colours are classes, so every colour scheme styles them in CSS.
import {
  Compartment,
  EditorState,
  StateEffect,
  StateField,
  Prec,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentMore,
  indentWithTab,
} from "@codemirror/commands";
import {
  bracketMatching,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import type { LanguageSupport } from "@codemirror/language";
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from "@codemirror/autocomplete";
import { python, pythonLanguage } from "@codemirror/lang-python";
import { javascript, javascriptLanguage } from "@codemirror/lang-javascript";
import { rust, rustLanguage } from "@codemirror/lang-rust";
import { classHighlighter, highlightCode } from "@lezer/highlight";

interface Grammar {
  editor: () => LanguageSupport;
  parser: typeof pythonLanguage.parser;
  indent: number;
}
const languages: Record<string, Grammar> = {
  python: { editor: python, parser: pythonLanguage.parser, indent: 4 },
  javascript: {
    editor: javascript,
    parser: javascriptLanguage.parser,
    indent: 2,
  },
  rust: { editor: rust, parser: rustLanguage.parser, indent: 4 },
};
// The line where the program stopped, until the next edit or run.
const setTrouble = StateEffect.define<number | null>();
const trouble = StateField.define({
  create: () => Decoration.none,
  update(marks, tr) {
    if (tr.docChanged) marks = Decoration.none;
    for (const e of tr.effects)
      if (e.is(setTrouble))
        marks =
          e.value! >= 1 && e.value! <= tr.state.doc.lines
            ? Decoration.set(
                Decoration.line({ class: "cm-trouble" }).range(
                  tr.state.doc.line(e.value!).from,
                ),
              )
            : Decoration.none;
    return marks;
  },
  provide: (field) => EditorView.decorations.from(field),
});

interface EditorOptions {
  value: string;
  label: string;
  lang?: string;
  onChange: (text: string) => unknown;
  onRun: () => unknown;
}
export const codeEditor = ({
  value,
  label,
  lang,
  onChange,
  onRun,
}: EditorOptions) => {
  const language = languages[lang!] || languages.python;
  const run = () => {
    onRun();
    return true;
  };
  const lock = new Compartment();
  const view = new EditorView({
    state: EditorState.create({
      doc: value,
      extensions: [
        Prec.highest(
          keymap.of([
            { key: "Shift-Enter", run },
            { key: "Mod-Enter", run },
          ]),
        ),
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        history(),
        drawSelection(),
        language.editor(),
        syntaxHighlighting(classHighlighter),
        indentUnit.of(" ".repeat(language.indent)),
        EditorState.tabSize.of(language.indent),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        autocompletion({ icons: false }),
        keymap.of([
          ...closeBracketsKeymap,
          ...completionKeymap,
          ...historyKeymap,
          ...defaultKeymap,
          indentWithTab,
        ]),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ "aria-label": label }),
        trouble,
        lock.of([]),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) onChange(u.state.doc.toString());
        }),
      ],
    }),
  });
  return {
    dom: view.dom,
    // With a text, that text is selected, so typing replaces it.
    focus(text?: string) {
      const from = text ? view.state.doc.toString().indexOf(text) : -1;
      if (from >= 0)
        view.dispatch({
          selection: { anchor: from, head: from + text!.length },
        });
      view.contentDOM.focus({ preventScroll: true });
    },
    type(text: string) {
      view.focus();
      if (text === "\t") return indentMore(view);
      view.dispatch(view.state.replaceSelection(text), {
        userEvent: "input.type",
        scrollIntoView: true,
      });
    },
    text: () => view.state.doc.toString(),
    lock: () =>
      view.dispatch({
        effects: lock.reconfigure([
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
        ]),
      }),
    mark: (line: number | null) =>
      view.dispatch({ effects: setTrouble.of(line) }),
    destroy: () => view.destroy(),
  };
};

// Lessons may show pseudocode or a language nobody named. Only code that reads as
// one of these gets colours, everything else stays plain.
function read(text: string, lang?: string) {
  for (const { parser } of languages[lang!]
    ? [languages[lang!]]
    : Object.values(languages)) {
    const tree = parser.parse(text);
    let clean = true;
    tree.iterate({ enter: (node) => void (clean &&= !node.type.isError) });
    if (clean) return tree;
  }
  return null;
}
export const paintCode = (box: HTMLElement, text: string, lang?: string) => {
  const tree = read(text, lang);
  if (!tree) {
    box.textContent = text;
    return box;
  }
  box.replaceChildren();
  highlightCode(
    text,
    tree,
    classHighlighter,
    (part, classes) => {
      if (!classes) return box.append(part);
      const span = document.createElement("span");
      span.className = classes;
      span.textContent = part;
      box.append(span);
    },
    () => box.append("\n"),
  );
  return box;
};
