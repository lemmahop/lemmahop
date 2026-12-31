// A coding task without a keyboard: its solution in pieces that somebody puts together
// again. The tests of the task judge what comes out, so another order that works is right
// as well. Works for every task that has a solution, without asking a tutor.
import { Languages } from "./languages.ts";
import type { CodeCheck } from "./types.ts";

// One line of the program. Those of the starter code stand there already.
export interface Line {
  indent: string;
  fixed?: string;
  // How many pieces it has in the solution.
  size: number;
}
export interface Plan {
  lines: Line[];
  // All pieces, first those of the solution in their order, then some that are too many.
  pieces: string[];
  // Which pieces make which line in the solution.
  right: number[][];
  // How two neighbours were written in the solution, "a\nb" to " " or "".
  joints: Map<string, string>;
}
// More are hard to look through on a phone.
const MOST = 13,
  // From here on a line is a piece, and the order is the task.
  MANY = 5;
interface Token {
  text: string;
  // With a space before it.
  apart: boolean;
}
const NUMBER = String.raw`\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?\w*`,
  NAME = String.raw`[\p{L}_$][\p{L}\p{N}_$]*`,
  SIGNS = String.raw`===|!==|\*\*=|\/\/=|\.\.\.|\.\.=|<<=|>>=|=>|->|::|:=|==|!=|<=|>=|&&|\|\||\+\+|--|\+=|-=|\*=|\/=|%=|\*\*|\/\/|<<|>>|\?\?|\?\.|\.\.|\S`,
  DOUBLE = String.raw`"(?:\\.|[^"\\])*"`,
  SINGLE = String.raw`'(?:\\.|[^'\\])*'`;
const rules: Record<string, RegExp> = {
  python: RegExp(
    `\\s+|#.*|[a-zA-Z]{0,2}(?:${DOUBLE}|${SINGLE})|${NUMBER}|${NAME}|${SIGNS}`,
    "gu",
  ),
  javascript: RegExp(
    `\\s+|\\/\\/.*|${DOUBLE}|${SINGLE}|\`(?:\\\\.|[^\`\\\\])*\`|${NUMBER}|${NAME}|${SIGNS}`,
    "gu",
  ),
  // 'a' is a letter and 'a without an end a lifetime. A name with ! is a macro.
  rust: RegExp(
    `\\s+|\\/\\/.*|b?${DOUBLE}|'(?:\\\\[^']+|[^'\\\\])'|'${NAME}|${NUMBER}|${NAME}(?:!(?=[(\\[{]))?|${SIGNS}`,
    "gu",
  ),
};
const comment = (text: string, lang: string) =>
  text.startsWith(lang === "python" ? "#" : "//");
function tokens(line: string, lang: string): Token[] {
  const out: Token[] = [];
  let apart = false;
  for (const [text] of line.matchAll(rules[lang])) {
    if (!text.trim()) {
      apart = out.length > 0;
      continue;
    }
    // In Python // divides, elsewhere the rest of the line is for people.
    if (comment(text, lang)) break;
    out.push({ text, apart });
    apart = false;
  }
  return out;
}
const opens = (t: string) => /[([{]$/.test(t),
  closes = (t: string) => /^[)\]}]/.test(t);
const join = (list: Token[]): Token => ({
  text: list.map((t, i) => (i && t.apart ? " " : "") + t.text).join(""),
  apart: list[0].apart,
});
// What nobody writes apart stays together: a name and its bracket, a dot and what follows,
// a sign that belongs to a number, a comma at the end.
function fine(all: Token[]): Token[] {
  const out: Token[] = [];
  for (const t of all) {
    const last = out.at(-1);
    if (
      last &&
      !t.apart &&
      (opens(last.text)
        ? closes(t.text)
        : closes(last.text)
          ? /^[,:;?]/.test(t.text)
          : !closes(t.text))
    )
      out[out.length - 1] = join([last, t]);
    else out.push({ ...t });
  }
  return out;
}
const SIGN = /^([-+*/%<>|&^]|[<>=!]=|[!=]==|\*\*|\/\/|&&|\|\||<<|>>)$/;
// Makes one piece out of the shortest part of the line that belongs together: a bracket
// with what is in it, or a sign with both of its sides.
function shorter(
  line: Token[],
): { at: number; end: number; long: number } | null {
  let best: { at: number; end: number; long: number } | null = null;
  const offer = (at: number, end: number) => {
    const long = join(line.slice(at, end + 1)).text.length;
    if (!best || long < best.long) best = { at, end, long };
  };
  line.forEach((t, i) => {
    if (opens(t.text)) {
      const end = line.findIndex(
        (x, j) => j > i && (opens(x.text) || closes(x.text)),
      );
      if (end > 0 && closes(line[end].text) && !opens(line[end].text))
        offer(i, end);
    }
    const [a, b] = [line[i - 1]?.text, line[i + 1]?.text];
    if (SIGN.test(t.text) && a && b && !opens(a) && !closes(a) && !opens(b))
      offer(i - 1, i + 1);
  });
  // Never the whole line by accident, as long as another one can be shortened.
  return best;
}
// The mistakes that everybody makes: one too far, the wrong way round.
const SLIPS: Record<string, string>[] = [
  { "<": "<=", "<=": "<", ">": ">=", ">=": ">" },
  { "==": "!=", "!=": "==", "===": "!==", "!==": "===" },
  { "+": "-", "-": "+", "+=": "-=", "-=": "+=" },
  { "&&": "||", "||": "&&", and: "or", or: "and", min: "max", max: "min" },
  { True: "False", False: "True", true: "false", false: "true" },
  { "0": "1", "1": "0" },
];
function slip(piece: string, lang: string, slips: Record<string, string>) {
  const all = tokens(piece, lang),
    at = all.findIndex(
      ({ text, apart }, i) =>
        Object.hasOwn(slips, text) &&
        // The brackets of a type are no comparison, and a sign in front is no sum.
        (/^[a-z]/i.test(text) ||
          all.length === 1 ||
          (apart && (/^\d/.test(text) || !!all[i + 1]?.apart)) ||
          (/^\d/.test(text) && opens(all[i - 1]?.text || ""))),
    );
  return at < 0
    ? ""
    : join(all.map((t, i) => (i === at ? { ...t, text: slips[t.text] } : t)))
        .text;
}
function of(s: Pick<CodeCheck, "lang" | "starter" | "solution">): Plan | null {
  const lang = Languages.id(s.lang),
    code = s.solution.trimEnd();
  // A text over several lines cannot be cut at their ends.
  if (!rules[lang] || /"""|'''|\/\*/.test(code)) return null;
  const starter = s.starter.split("\n").map((l) => l.trimEnd());
  const lines: Line[] = [],
    parts: Token[][] = [];
  let from = 0;
  for (const raw of code.split("\n")) {
    const text = raw.trimEnd(),
      there = text ? starter.indexOf(text, from) : -1;
    if (there >= 0 || !text) {
      if (there >= 0) from = there + 1;
      lines.push({ indent: "", fixed: text, size: 0 });
      continue;
    }
    if ((text.match(/`/g) || []).length % 2) return null;
    const all = tokens(text.trimStart(), lang);
    // Only a comment.
    if (!all.length) continue;
    lines.push({ indent: text.match(/^\s*/)![0], size: 0 });
    parts.push(fine(all));
  }
  const total = () => parts.reduce((n, x) => n + x.length, 0),
    whole = (i: number) => (parts[i] = [join(parts[i])]);
  if (parts.length >= MANY) parts.forEach((_, i) => whole(i));
  while (total() > MOST - 1) {
    const [next] = parts
      .map((line, i) => ({ i, part: shorter(line) }))
      .filter(({ i, part }) => part && part.end - part.at < parts[i].length - 1)
      .sort((a, b) => a.part!.long - b.part!.long);
    if (next) {
      const { at, end } = next.part!,
        line = parts[next.i];
      line.splice(at, end - at + 1, join(line.slice(at, end + 1)));
      continue;
    }
    const longest = parts.reduce(
      (a, x, i) => (x.length > parts[a].length ? i : a),
      0,
    );
    if (parts[longest].length < 2) break;
    whole(longest);
  }
  const pieces: string[] = [],
    right: number[][] = [],
    joints = new Map<string, string>();
  for (const line of parts) {
    right.push(line.map((t) => pieces.push(t.text) - 1));
    line.forEach((t, i) => {
      if (i) joints.set(line[i - 1].text + "\n" + t.text, t.apart ? " " : "");
    });
  }
  let n = 0;
  for (const line of lines)
    if (line.fixed === undefined) line.size = right[n++].length;
  const own = pieces.length;
  // Two that are too many, each from another piece.
  const used = new Set<string>();
  for (const slips of SLIPS)
    for (const piece of pieces.slice(0, own)) {
      if (pieces.length >= Math.min(MOST, own + 2)) break;
      const other = used.has(piece) ? "" : slip(piece, lang, slips);
      if (!other || pieces.includes(other)) continue;
      used.add(piece);
      pieces.push(other);
    }
  // Two pieces are no task. There somebody types.
  return own >= 2 && pieces.length >= 3
    ? { lines, pieces, right, joints }
    : null;
}
const loose = (a: string, b: string) =>
  opens(a) || closes(b) || /^[.,:;?]/.test(b) || /(\.|::)$/.test(a) ? "" : " ";
// The program with what stands in its open lines now.
function text(plan: Plan, rows: number[][]): string {
  let n = 0;
  return plan.lines
    .map((line) => {
      if (line.fixed !== undefined) return line.fixed;
      const row = rows[n++].map((i) => plan.pieces[i]);
      return row.length
        ? line.indent +
            row.reduce(
              (a, b, i) =>
                a +
                (i
                  ? (plan.joints.get(row[i - 1] + "\n" + b) ??
                    loose(row[i - 1], b))
                  : "") +
                b,
              "",
            )
        : "";
    })
    .join("\n");
}
// Which pieces make this program, or nothing if somebody has typed something else.
function rows(plan: Plan, code: string): number[][] | null {
  const all = code.trimEnd().split("\n"),
    bare = (x: string) => x.replace(/\s/g, ""),
    left = new Set(plan.pieces.keys()),
    out: number[][] = [];
  if (all.length > plan.lines.length) return null;
  // The longest one that fits may be wrong, so it can go back.
  function fit(rest: string): number[] | null {
    if (!rest) return [];
    const seen = new Set<string>();
    for (const i of [...left].sort(
      (a, b) => plan.pieces[b].length - plan.pieces[a].length || a - b,
    )) {
      const piece = bare(plan.pieces[i]);
      if (seen.has(piece) || !rest.startsWith(piece)) continue;
      seen.add(piece);
      left.delete(i);
      const more = fit(rest.slice(piece.length));
      if (more) return [i, ...more];
      left.add(i);
    }
    return null;
  }
  for (const [i, line] of plan.lines.entries()) {
    const now = (all[i] || "").trimEnd();
    if (line.fixed !== undefined) {
      if (now !== line.fixed) return null;
      continue;
    }
    const row = fit(bare(now));
    if (!row) return null;
    out.push(row);
  }
  return out;
}
export const Pieces = { of, text, rows };
