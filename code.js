// The Python editor of the practice lab, and the same colours for code that is
// only shown. Colours are classes, so every colour scheme styles them in CSS.
import { EditorState, StateEffect, StateField, Prec } from "@codemirror/state";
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
  indentWithTab,
} from "@codemirror/commands";
import {
  bracketMatching,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from "@codemirror/autocomplete";
import { python, pythonLanguage } from "@codemirror/lang-python";
import { classHighlighter, highlightCode } from "@lezer/highlight";

// The line where Python stopped, until the next edit or run.
const setTrouble = StateEffect.define();
const trouble = StateField.define({
  create: () => Decoration.none,
  update(marks, tr) {
    if (tr.docChanged) marks = Decoration.none;
    for (const e of tr.effects)
      if (e.is(setTrouble))
        marks =
          e.value >= 1 && e.value <= tr.state.doc.lines
            ? Decoration.set(
                Decoration.line({ class: "cm-trouble" }).range(
                  tr.state.doc.line(e.value).from,
                ),
              )
            : Decoration.none;
    return marks;
  },
  provide: (field) => EditorView.decorations.from(field),
});

window.codeEditor = ({ value, label, onChange, onRun }) => {
  const run = () => {
    onRun();
    return true;
  };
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
        python(),
        syntaxHighlighting(classHighlighter),
        indentUnit.of("    "),
        EditorState.tabSize.of(4),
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
        EditorView.updateListener.of((u) => {
          if (u.docChanged) onChange(u.state.doc.toString());
        }),
      ],
    }),
  });
  return {
    dom: view.dom,
    focus: () => view.focus(),
    mark: (line) => view.dispatch({ effects: setTrouble.of(line) }),
    destroy: () => view.destroy(),
  };
};

// Lessons may show pseudocode or another language. Only code that reads as
// Python gets colours, everything else stays plain.
window.paintCode = (box, text) => {
  const tree = pythonLanguage.parser.parse(text);
  let clean = true;
  tree.iterate({ enter: (node) => void (clean &&= !node.type.isError) });
  if (!clean) {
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
