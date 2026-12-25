// A scratchpad for lessons. Every line is a small calculation with its result
// beside it, and later lines can use earlier ones. Nothing is passed to eval.
import { App } from "./app.ts";
import { $, h, icon } from "./dom.ts";
import { Formula } from "./formula.ts";
import { Words, tr } from "./words.ts";

// A number with its currency (c), and whether it is a percentage (p).
interface Value {
  v: number;
  c?: string;
  p?: boolean;
}
interface Token {
  end?: boolean;
  value?: number;
  name?: string;
  word?: string;
  op?: string;
}
interface Line {
  shown?: string;
  plain?: string;
  problem?: string;
}

const money: Record<string, string> = {
  eur: "€",
  euro: "€",
  euros: "€",
  usd: "$",
  dollars: "$",
};
const has = (o: object, k: string) => Object.hasOwn(o, k);
// 20% of 50, 20 % von 50, 20 % de 50, and what the results above are called. All of
// them work in every language.
const isTimes = (t: Token) => /^(of|von|de|x)$/.test(t.word || ""),
  SUM = ["sum", "total", "summe", "suma", "somme", "toplam"],
  AVERAGE = ["average", "durchschnitt", "promedio", "moyenne", "ortalama"];

// 1,200 and 1,200.50 and 1.200,50 and 0,5 are what people type.
function read(raw: string) {
  const [digits, exponent] = raw.toLowerCase().split("e"),
    comma = digits.lastIndexOf(","),
    dot = digits.lastIndexOf(".");
  let plain;
  if (comma >= 0 && dot >= 0)
    plain =
      comma > dot
        ? digits.replaceAll(".", "").replace(",", ".")
        : digits.replaceAll(",", "");
  else if (/^[1-9]\d{0,2}(,\d{3})+$/.test(digits))
    plain = digits.replaceAll(",", "");
  else if (/^[1-9]\d{0,2}(\.\d{3}){2,}$/.test(digits))
    plain = digits.replaceAll(".", "");
  else plain = digits.replace(",", ".");
  const n = Number(plain + (exponent ? "e" + exponent : ""));
  if (Number.isNaN(n)) throw Error(tr`Cannot read “${raw}”`);
  return n;
}

function calculate(text: string, names: Map<string, Value>) {
  const known = [...names.keys()].sort((a, b) => b.length - a.length);
  let at = 0,
    inCall = 0,
    token: Token = {};
  function next() {
    while (/\s/.test(text[at] || "")) at++;
    const rest = text.slice(at),
      take = (length: number, t: Token) => {
        at += length;
        token = t;
      };
    if (!rest) return take(0, { end: true });
    // Inside max(1, 2) a comma separates values.
    const number = (
      inCall
        ? /^(\d+(\.\d+)?|\.\d+)(e[+-]?\d+)?(?![\p{L}])/iu
        : /^(\d+([.,]\d+)*|[.,]\d+)(e[+-]?\d+)?(?![\p{L}])/iu
    ).exec(rest);
    if (number) return take(number[0].length, { value: read(number[0]) });
    const simple = (
      inCall ? /^(\d+(\.\d+)?|\.\d+)/ : /^(\d+([.,]\d+)*|[.,]\d+)/
    ).exec(rest);
    if (simple) return take(simple[0].length, { value: read(simple[0]) });
    const lower = rest.toLowerCase(),
      name = known.find(
        (n) =>
          lower.startsWith(n) && !/^[\p{L}\p{N}_]/u.test(rest.slice(n.length)),
      );
    if (name) return take(name.length, { name });
    const word = /^[\p{L}_][\p{L}\p{N}_]*/u.exec(rest);
    if (word) return take(word[0].length, { word: word[0].toLowerCase() });
    if (rest.startsWith("**")) return take(2, { op: "^" });
    const op: Record<string, string> = {
      "×": "*",
      "·": "*",
      "÷": "/",
      ":": "/",
      "−": "-",
      "–": "-",
    };
    take(1, { op: op[rest[0]] || rest[0] });
  }
  const is = (op: string) => token.op === op;
  const currency = () => (/^[€$£¥]$/.test(token.op!) ? token.op! : "");

  function atom(): Value {
    const t = token;
    if (t.end) throw Error("Not finished yet");
    if (currency()) {
      next();
      return { ...power(), c: t.op };
    }
    if (t.op === "(") {
      const outer = inCall;
      inCall = 0;
      next();
      const inner = sum();
      inCall = outer;
      if (!is(")")) throw Error("A bracket is still open");
      next();
      return { ...inner, p: false };
    }
    if (t.value !== undefined) {
      next();
      return { v: t.value };
    }
    if (t.name) {
      next();
      return names.get(t.name)!;
    }
    if (t.word) {
      if (has(Formula.functions, t.word) && /^\s*\(/.test(text.slice(at))) {
        next();
        inCall++;
        next();
        const list: Value[] = [];
        while (!is(")")) {
          list.push(sum());
          if (is(",") || is(";")) next();
          else if (!is(")")) throw Error("A bracket is still open");
        }
        inCall--;
        next();
        if (!list.length) throw Error(tr`${t.word} needs a value`);
        const keeps = /^(abs|floor|ceil|round|min|max)$/.test(t.word);
        return {
          v: Formula.functions[t.word](...list.map((x) => x.v)),
          c: keeps ? list.find((x) => x.c)?.c : "",
        };
      }
      if (has(Formula.constants, t.word)) {
        next();
        return { v: Formula.constants[t.word] };
      }
      throw Error(tr`“${t.word}” has no value yet`);
    }
    throw Error(tr`Unexpected “${t.op}”`);
  }
  // Turkish writes %20.
  function percent(): Value {
    if (!is("%")) return atom();
    next();
    if (token.value === undefined) throw Error(tr`Unexpected “${"%"}”`);
    return { v: atom().v / 100, p: true };
  }
  // 25 €, 20 % and 8 customers. A word after a value is only a label.
  function labelled(): Value {
    let x = percent();
    for (;;) {
      if (is("%")) x = { v: x.v / 100, p: true };
      else if (currency()) x = { ...x, c: token.op };
      else if (token.word && has(money, token.word))
        x = { ...x, c: money[token.word] };
      else if (
        !token.word ||
        isTimes(token) ||
        token.word === "mod" ||
        has(Formula.constants, token.word) ||
        (has(Formula.functions, token.word) && /^\s*\(/.test(text.slice(at)))
      )
        return x;
      next();
    }
  }
  function power(): Value {
    const base = labelled();
    if (!is("^")) return base;
    next();
    return { v: Math.pow(base.v, signed().v) };
  }
  function signed(): Value {
    if (is("-") || is("+")) {
      const minus = is("-");
      next();
      const x = signed();
      return minus ? { ...x, v: -x.v } : x;
    }
    return power();
  }
  function product(): Value {
    let a = signed();
    for (;;) {
      const times = is("*") || isTimes(token),
        op = times ? "*" : is("/") ? "/" : token.word === "mod" ? "mod" : "";
      if (op) next();
      // 2(3 + 4) and 3 price are products. Two bare numbers are a slip.
      else if (!(token.name || token.word || is("("))) return a;
      const b = signed();
      a =
        op === "/"
          ? { v: a.v / b.v, c: b.c ? "" : a.c }
          : op === "mod"
            ? { v: Formula.functions.mod(a.v, b.v), c: a.c }
            : { v: a.v * b.v, c: a.c || b.c };
    }
  }
  function sum(): Value {
    let a = product();
    while (is("+") || is("-")) {
      const sign = is("+") ? 1 : -1;
      next();
      const b = product();
      if (a.c && b.c && a.c !== b.c) throw Error("These are two currencies");
      // 100 + 19% is 119, as on a pocket calculator.
      a =
        b.p && !a.p
          ? { v: a.v * (1 + sign * b.v), c: a.c }
          : { v: a.v + sign * b.v, c: a.c || b.c, p: a.p && b.p };
    }
    return a;
  }
  next();
  const result = sum();
  if (!token.end)
    throw Error(
      token.value !== undefined
        ? "Something is missing between two numbers"
        : tr`Unexpected “${token.op || token.word || token.name}”`,
    );
  if (!Number.isFinite(result.v)) throw Error("This has no result");
  return result;
}

function show({ v, c, p }: Value) {
  let n = Number((p ? v * 100 : v).toPrecision(12));
  if (Object.is(n, -0)) n = 0;
  const size = Math.abs(n);
  const text =
    n && (size >= 1e15 || size < 1e-6)
      ? String(Number(size.toPrecision(6)))
      : Words.number(size, {
          minimumFractionDigits: c && size % 1 ? 2 : 0,
          maximumFractionDigits: size < 1 ? 10 : c ? 4 : 8,
        });
  return (n < 0 ? "-" : "") + (c || "") + text + (p ? "%" : "");
}
// What goes into an answer field: no currency and no thousands separators.
const plain = ({ v, p }: Value) =>
  String(Number((p ? v * 100 : v).toPrecision(12))) + (p ? "%" : "");

// One entry per line: { shown, plain } or { problem } or {} for text.
function sheet(text: string): Line[] {
  const names = new Map<string, Value>();
  let block: Value[] = [];
  return text.split("\n").map((raw) => {
    let line = raw.replace(/\/\/.*|#.*/, "").trim();
    if (!line) {
      if (!raw.trim()) block = [];
      return {};
    }
    line = line
      .replace(/^[^=:]*\p{L}[^=:]*:\s*(?=\S)/u, "")
      .replace(/\s*=\s*$/, "");
    const set = /^([\p{L}_][\p{L}\p{N}_ ]*?)\s*=\s*(.+)$/u.exec(line),
      scope = new Map(names);
    if (block.length) {
      const total = block.reduce((a, b) => ({
          v: a.v + b.v,
          c: a.c === b.c ? a.c : "",
          p: a.p && b.p,
        })),
        average = { ...total, v: total.v / block.length };
      const all: [string[], Value][] = [
        [SUM, total],
        [AVERAGE, average],
        [["prev"], block.at(-1)!],
      ];
      for (const [words, value] of all)
        for (const k of words) if (!scope.has(k)) scope.set(k, value);
    }
    try {
      const value = calculate(set ? set[2] : line, scope);
      if (set) names.set(set[1].toLowerCase(), value);
      // A total ends its block, so a later one does not count it twice.
      if ([...SUM, ...AVERAGE].includes((set ? set[2] : line).toLowerCase()))
        block = [value];
      else block.push(value);
      return { shown: show(value), plain: plain(value) };
    } catch (e) {
      // A heading or a note is no mistake.
      return /[\d=]/.test(line) ? { problem: (e as Error).message } : {};
    }
  });
}

// --- the pad above the bar of a lesson ------------------------------------------
function pad({
  field,
  changed,
}: {
  // The answer field of the current question, if it takes a number.
  field: () => HTMLInputElement | null | undefined;
  changed: (open: boolean) => void;
}) {
  const area = h("textarea", {
      rows: 3,
      wrap: "off",
      maxLength: 4000,
      spellcheck: false,
      autocapitalize: "off",
      autocomplete: "off",
      "aria-label": "Calculations, one per line",
      placeholder: "monthly = 3 * €40\nyearly = €90 / 12\nmonthly + yearly",
    }),
    results = h("div.results", { role: "group", "aria-label": "Results" }),
    paper = h("div.paper", area, results),
    box = h(
      "section.column#calculator",
      { hidden: true, "aria-label": "Calculator" },
      h(
        "header",
        h("strong", "Calculator"),
        h("small", "Names, 20% of 50, sum. Select a result to use it."),
        h(
          "button.quiet",
          {
            onclick() {
              area.value = "";
              draw();
              area.focus();
            },
          },
          "Clear",
        ),
        h(
          "button.quiet.icon",
          { "aria-label": "Close calculator", onclick: () => toggle(false) },
          icon("close"),
        ),
      ),
      paper,
    );
  function draw() {
    const rows = sheet(area.value);
    area.rows = Math.max(3, rows.length);
    results.replaceChildren(
      ...rows.map((r, i) =>
        r.shown
          ? h(
              "button",
              {
                onclick: () => use(r),
                "aria-label": tr`Use ${r.shown} from line ${i + 1}`,
              },
              r.shown,
            )
          : h("span", { title: r.problem || "" }, r.problem ? "?" : ""),
      ),
    );
  }
  async function use(r: Line) {
    const input = field();
    if (input) {
      input.value = r.plain!;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return input.focus({ preventScroll: true });
    }
    try {
      await navigator.clipboard.writeText(r.plain!);
      App.toast(tr`Copied ${r.plain}`);
    } catch {
      App.toast("Copying is not possible here.");
    }
  }
  function toggle(open: boolean = box.hidden) {
    box.hidden = !open;
    changed(open);
    if (open) area.focus({ preventScroll: true });
    else $("#calc")?.focus({ preventScroll: true });
  }
  area.oninput = draw;
  area.onkeydown = (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    toggle(false);
  };
  draw();
  return { el: box, toggle, isOpen: () => !box.hidden };
}
export const Calculator = { sheet, pad };
