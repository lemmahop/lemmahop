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
import type { ExampleLine, ExampleStep, GapCheck, Step } from "./types.ts";
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  closeCompletion,
  completionKeymap,
} from "@codemirror/autocomplete";
import { python, pythonLanguage } from "@codemirror/lang-python";
import { javascript, javascriptLanguage } from "@codemirror/lang-javascript";
import { rust, rustLanguage } from "@codemirror/lang-rust";
import { classHighlighter, highlightCode } from "@lezer/highlight";
import { Vim, vim } from "@replit/codemirror-vim";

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

// --- vim keys ----------------------------------------------------------------
// A habit of these hands at this keyboard, so it stays on the device.
const VIM = "lemmahop-vim",
  keys = new Compartment(),
  views = new Set<WeakRef<EditorView>>(),
  runs = new WeakMap<EditorView, () => unknown>();
let vimmed = false;
try {
  vimmed = localStorage.getItem(VIM) === "on";
} catch {}
// A keyboard that writes nice quotes for letters does the same in a program, where they
// mean nothing. What is typed becomes what a program needs. What is pasted stays.
const NICE: Record<string, string> = {
  "„": '"',
  "“": '"',
  "”": '"',
  "«": '"',
  "»": '"',
  "‚": "'",
  "‘": "'",
  "’": "'",
  "…": "...",
  "—": "--",
};
const straight = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !tr.isUserEvent("input.type")) return tr;
  const changes: { from: number; to: number; insert: string }[] = [];
  tr.changes.iterChanges((_from, _to, at, _end, inserted) => {
    [...inserted.toString().matchAll(/[„“”«»‚‘’…—]/g)].forEach((m) =>
      changes.push({
        from: at + m.index,
        to: at + m.index + 1,
        insert: NICE[m[0]],
      }),
    );
  });
  return changes.length ? [tr, { changes, sequential: true }] : tr;
});
const bindings = () => (vimmed ? vim({ status: true }) : []);
export const VimKeys = {
  on: () => vimmed,
  // Also for every editor that is open already.
  set(on: boolean) {
    vimmed = on;
    try {
      if (on) localStorage.setItem(VIM, "on");
      else localStorage.removeItem(VIM);
    } catch {}
    for (const ref of views) {
      const view = ref.deref();
      if (view && !view.state.readOnly)
        view.dispatch({ effects: keys.reconfigure(bindings()) });
    }
  },
};
// ":w" is how hands that know vim say "try this", and ":q" is the way out.
type InVim = { cm6: EditorView };
const write = ({ cm6 }: InVim) => void runs.get(cm6)?.(),
  quit = ({ cm6 }: InVim) => cm6.contentDOM.blur(),
  both = (cm: InVim) => {
    quit(cm);
    write(cm);
  };
Vim.defineEx("write", "w", write);
Vim.defineEx("quit", "q", quit);
Vim.defineEx("wq", "wq", both);
Vim.defineEx("xit", "x", both);

interface EditorOptions {
  value: string;
  label: string;
  // A programming language, or "text" for words.
  lang?: string;
  onChange: (text: string) => unknown;
  // Text has nothing to run.
  onRun?: () => unknown;
}
export const codeEditor = ({
  value,
  label,
  lang,
  onChange,
  onRun,
}: EditorOptions) => {
  const language =
    lang === "text" ? null : languages[lang!] || languages.python;
  const run = () => {
    if (!onRun) return false;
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
            // Vim leaves the insert mode at the first Escape, also while a
            // suggestion is open.
            {
              key: "Escape",
              run: (view) => (vimmed && closeCompletion(view), false),
            },
          ]),
        ),
        // Before the other keys, because it takes some of them over.
        keys.of(bindings()),
        highlightActiveLine(),
        history(),
        drawSelection(),
        language
          ? [
              lineNumbers(),
              highlightActiveLineGutter(),
              language.editor(),
              syntaxHighlighting(classHighlighter),
              indentUnit.of(" ".repeat(language.indent)),
              EditorState.tabSize.of(language.indent),
              indentOnInput(),
              bracketMatching(),
              closeBrackets(),
              autocompletion({ icons: false }),
              straight,
              keymap.of([
                ...closeBracketsKeymap,
                ...completionKeymap,
                indentWithTab,
              ]),
            ]
          : EditorView.contentAttributes.of({ spellcheck: "true" }),
        keymap.of([...historyKeymap, ...defaultKeymap]),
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
  views.add(new WeakRef(view));
  for (const ref of views) if (!ref.deref()) views.delete(ref);
  if (onRun) runs.set(view, onRun);
  // In vim, Escape belongs to the editor. Elsewhere it closes what is open.
  view.dom.addEventListener("keydown", (e) => {
    if (!vimmed || e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
  });
  return {
    dom: view.dom,
    // With a text, that text is selected, so typing replaces it. In vim a
    // selection is a mode of its own, so there the cursor only stands on it.
    focus(text?: string) {
      const from = text ? view.state.doc.toString().indexOf(text) : -1;
      if (from >= 0)
        view.dispatch({
          selection: { anchor: from, head: from + (vimmed ? 0 : text!.length) },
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
    // What somebody has typed on another device.
    put: (text: string) =>
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: text },
      }),
    lock: () =>
      view.dispatch({
        effects: [
          lock.reconfigure([
            EditorState.readOnly.of(true),
            EditorView.editable.of(false),
          ]),
          // Nothing is typed any more, so no mode has to be shown.
          keys.reconfigure([]),
        ],
      }),
    mark: (line: number | null) =>
      view.dispatch({ effects: setTrouble.of(line) }),
    destroy: () => view.destroy(),
  };
};

// Lessons may show pseudocode or a language nobody named. Only code that reads as
// one of these gets colours, everything else stays plain. A program that is shown
// up to some line may lack its end.
function read(text: string, lang?: string) {
  const end = text.trimEnd().length;
  for (const { parser } of languages[lang!]
    ? [languages[lang!]]
    : Object.values(languages)) {
    const tree = parser.parse(text);
    let clean = true,
      whole = true;
    tree.iterate({
      enter: ({ type, from, to }) => {
        if (!type.isError) return;
        whole = false;
        clean &&= from === to && from >= end;
      },
    });
    if (clean) return { tree, whole };
  }
  return null;
}
// Every line of the text on its own. Something else can stand in place of one part.
interface Hole {
  from: number;
  to: number;
  node: Node;
}
function paintLines(text: string, lang?: string, hole?: Hole) {
  const lines = [document.createDocumentFragment()];
  let at = 0;
  const add = (part: string, classes: string) => {
    if (!part) return;
    if (!classes) return lines.at(-1)!.append(part);
    const span = document.createElement("span");
    span.className = classes;
    span.textContent = part;
    lines.at(-1)!.append(span);
  };
  const put = (part: string, classes: string) => {
    const from = at;
    at += part.length;
    if (!hole || at < hole.from || from > hole.to) return add(part, classes);
    add(part.slice(0, Math.max(0, hole.from - from)), classes);
    if (!hole.node.parentNode) lines.at(-1)!.append(hole.node);
    add(part.slice(Math.max(0, hole.to - from)), classes);
  };
  const next = () => {
    at++;
    lines.push(document.createDocumentFragment());
  };
  const found = read(text, lang);
  if (found) highlightCode(text, found.tree, classHighlighter, put, next);
  else
    for (const [i, line] of text.split("\n").entries()) {
      if (i) next();
      put(line, "");
    }
  return lines;
}
export const paintCode = (box: HTMLElement, text: string, lang?: string) => {
  box.replaceChildren(
    ...paintLines(text, lang).flatMap((line, i) => (i ? ["\n", line] : [line])),
  );
  return box;
};

// --- code in a sentence -----------------------------------------------------------
// Whoever wrote the text marked it with backticks. A piece such as "nums: &[i32]" is no program, but it is part of one. The first
// frame around it that makes a whole one says what its words are.
const types =
    /\b(?:[iu](?:8|16|32|64|128|size)|f32|f64|bool|char|str|Vec|String)\b/,
  frames: Record<string, [before: string, after: string][]> = {
    rust: [
      ["", ""],
      ["", " {}"],
      ["fn f(", ") {}"],
      ["fn f() -> ", " {}"],
      ["let x = ", ";"],
    ],
    python: [
      ["", ""],
      ["", "\n    pass"],
      ["", ":\n    pass"],
    ],
    javascript: [
      ["", ""],
      ["", " {}"],
    ],
  };
export function paintSnippet(box: HTMLElement, lang: string) {
  const text = box.textContent!,
    own = frames[lang] || [];
  for (const [before, after] of lang === "rust" && types.test(text)
    ? [["let x: ", ";"], ...own]
    : own) {
    const whole = before + text + after,
      found = read(whole, lang);
    if (!found?.whole) continue;
    let at = 0;
    box.replaceChildren();
    const put = (part: string, classes: string) => {
      const from = Math.max(0, before.length - at),
        to = before.length + text.length - at,
        kept = part.slice(from, Math.max(from, to));
      at += part.length;
      if (!kept) return;
      const span = document.createElement("span");
      span.className = classes;
      span.textContent = kept;
      box.append(classes ? span : kept);
    };
    highlightCode(whole, found.tree, classHighlighter, put, () =>
      put("\n", ""),
    );
    return;
  }
}
// What a lesson programs in, if it does.
export function languageOf(steps: Step[]) {
  for (const s of steps) {
    if ("lang" in s && s.lang) return s.lang;
    if (s.type === "example" ? s.steps.some((x) => x.code) : "code" in s)
      return "python";
    if (s.type === "check" && s.kind === "code") return "python";
  }
  return "";
}
// Colours every piece that appears in a part of the page. The language is the one of
// the lesson that is open.
export function watchSnippets(root: HTMLElement, lang: () => string) {
  new MutationObserver(() => {
    const own = lang();
    if (!own) return;
    for (const box of root.querySelectorAll<HTMLElement>(
      "code.snippet:not([data-lang])",
    )) {
      box.dataset.lang = own;
      paintSnippet(box, own);
    }
  }).observe(root, { childList: true, subtree: true });
}

// --- programs that are explained line by line ----------------------------------
// Prose does not read as a program, but "x = 3" and single words do. These signs
// are only in code.
const signs =
  /[;{}]\s*(?:\/\/.*)?$|\S\s+#\s|^\s*(?:def|class|for|while|if|return|import|from|with|let|const|function|fn)\b/m;
// Whether the lines of an example are one whole program. Nothing is said about a
// language the app does not know.
export const wholeProgram = (steps: ExampleLine[], lang?: string) =>
  (!!lang && !languages[lang]) ||
  !!read(steps.map((s) => s.code ?? "").join("\n"), lang)?.whole;
// The program in a worked example, or null if it is about something else. Lessons
// used to have code in the text of a line, with what it does as a comment behind it
// and often without its indentation.
export function programOf({
  steps,
  lang,
}: Pick<ExampleStep, "steps" | "lang">) {
  const named = steps.some((s) => s.code),
    pieces = steps.map((s) => (named ? s.code : s.text) ?? ""),
    text = pieces.join("\n"),
    found = read(text, lang);
  if (!named && !(found && signs.test(text))) return null;
  const rows = steps.map((s, i) => ({
    code: pieces[i],
    text: named ? s.text : undefined,
    ask: s.ask,
  }));
  if (found) {
    const starts: number[] = [];
    let at = 0;
    for (const piece of pieces) {
      starts.push(at);
      at += piece.length + 1;
    }
    // How many lines before this one opened a bracket that is still open.
    const depth = pieces.map(() => 0),
      open: number[] = [],
      line = (pos: number) => starts.findLastIndex((from) => from <= pos);
    let seen = -1;
    found.tree.iterate({
      enter: ({ name, from, to }) => {
        if (name === "⚠" || from === to) return;
        const i = line(from);
        if (/Comment$/.test(name)) {
          const row = rows[i],
            before = text.slice(starts[i], from);
          if (
            !row.text &&
            before.trim() &&
            to >= starts[i] + pieces[i].trimEnd().length &&
            !pieces[i].includes("\n")
          ) {
            row.code = before.trimEnd();
            row.text = text.slice(from, to).replace(/^(?:\/\/+|#+)\s*/, "");
          }
        }
        const opens = /^[({[]$/.test(name),
          closes = /^[)}\]]$/.test(name);
        // Brackets at the beginning of a line close before it.
        if (closes) {
          open.pop();
          if (!text.slice(starts[i], from).replace(/[)}\]\s]/g, ""))
            depth[i] = new Set(open).size;
        }
        for (; seen < i; seen++)
          if (seen + 1 < i || !closes) depth[seen + 1] = new Set(open).size;
        if (opens) open.push(i);
      },
    });
    const flat = !pieces.some((x) => /^[ \t]|\n[ \t]/.test(x));
    if (flat && !pieces.some((x) => x.includes("\n")))
      for (const [i, row] of rows.entries())
        row.code = " ".repeat(4 * depth[i]) + row.code;
  }
  const lines = paintLines(rows.map((r) => r.code).join("\n"), lang);
  return rows.map(({ code, ...rest }) => {
    const count = code.split("\n").length,
      own = lines.splice(0, count);
    return { ...rest, code, lines: code.trim() ? own : [] };
  });
}

// --- code in questions -----------------------------------------------------------
// A call has no sign at its end, but f(2) = 4 is mathematics.
const calls = /\b\w{2,}!?\(|::|\w\.\w+\(/,
  equation = /\)[^=\n]*(?<![=!<>])=(?!=)/;
const isCode = (text: string, lang?: string) =>
  (signs.test(text) || (calls.test(text) && !equation.test(text))) &&
  !!read(text, lang);
const answerTo = (s: GapCheck) => s.accept[0].trim().replace(/^`(.+)`$/, "$1");
// The line of code a gap is in, and the question without it. Lessons used to have
// both in one sentence.
export function codeGap(s: GapCheck): Pick<GapCheck, "prompt" | "code"> | null {
  if (s.code) return s;
  const at = s.prompt.indexOf("___"),
    quoted = /`([^`]*___[^`]*)`\s*[.:?!]?\s*$/.exec(s.prompt);
  if (quoted?.index)
    return { prompt: s.prompt.slice(0, quoted.index).trim(), code: quoted[1] };
  const starts = [...s.prompt.slice(0, at).matchAll(/[:.?!]\s+|\n\s*/g)];
  // The nearest place from which on the rest reads as code.
  for (const m of starts.reverse()) {
    const from = m.index + m[0].length,
      code = s.prompt.slice(from).trim();
    if (
      isCode(
        code.replace("___", () => answerTo(s)),
        s.lang,
      )
    )
      return { prompt: s.prompt.slice(0, from).trim(), code };
  }
  return null;
}
export function paintGap(box: HTMLElement, s: GapCheck, input: Node) {
  const from = s.code!.indexOf("___"),
    word = answerTo(s),
    lines = paintLines(
      s.code!.replace("___", () => word),
      s.lang,
      { from, to: from + word.length, node: input },
    );
  box.replaceChildren(...lines.flatMap((x, i) => (i ? ["\n", x] : [x])));
  return box;
}
// The lines of a program that have to be put in order, or null for anything else.
export function codeItems(items: string[]) {
  const quoted = items.every((x) => /^`[^`]+`$/.test(x.trim())),
    text = (quoted ? items.map((x) => x.trim().slice(1, -1)) : items).join(
      "\n",
    );
  return (quoted || isCode(text)) && !items.some((x) => x.includes("\n"))
    ? paintLines(text)
    : null;
}
