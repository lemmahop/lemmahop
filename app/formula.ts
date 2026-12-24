// A calculator for lesson experiments. Tutors describe a curve as text, and this
// parser turns it into arithmetic. Nothing is ever passed to eval.

type Values = Record<string, number>;
// A part of a formula that is ready to be calculated.
type Part = (values: Values) => number;
interface Token {
  number?: number;
  name?: string;
  op?: string;
}
const constants: Values = { pi: Math.PI, e: Math.E };
const functions: Record<string, (...values: number[]) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  exp: Math.exp,
  ln: Math.log,
  log: Math.log,
  log2: Math.log2,
  log10: Math.log10,
  sqrt: Math.sqrt,
  abs: Math.abs,
  sign: Math.sign,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  min: Math.min,
  max: Math.max,
  pow: Math.pow,
  mod: (a, b) => a - b * Math.floor(a / b),
  sigmoid: (x: number) => 1 / (1 + Math.exp(-x)),
  relu: (x: number) => Math.max(0, x),
  step: (x: number) => (x >= 0 ? 1 : 0),
  if: (c, a, b) => (c ? a : b),
  fact: (n: number) => {
    if (n < 0 || n > 170 || n !== Math.floor(n)) return NaN;
    let r = 1;
    for (let i = 2; i <= n; i++) r *= i;
    return r;
  },
  choose: (n, k) => {
    if (k < 0 || k > n) return 0;
    let r = 1;
    for (let i = 1; i <= Math.min(k, n - k); i++) r = (r * (n - i + 1)) / i;
    return r;
  },
};
const binding: Values = {
  "<": 1,
  ">": 1,
  "<=": 1,
  ">=": 1,
  "==": 1,
  "+": 2,
  "-": 2,
  "*": 3,
  "/": 3,
  "%": 3,
  "^": 5,
};
const apply: Record<string, (a: number, b: number) => number> = {
  "<": (a, b) => Number(a < b),
  ">": (a, b) => Number(a > b),
  "<=": (a, b) => Number(a <= b),
  ">=": (a, b) => Number(a >= b),
  "==": (a, b) => Number(a === b),
  "+": (a, b) => a + b,
  "-": (a, b) => a - b,
  "*": (a, b) => a * b,
  "/": (a, b) => a / b,
  "%": (a, b) => a % b,
  "^": (a, b) => Math.pow(a, b),
};
function tokens(text: string) {
  const list: Token[] = [],
    rule =
      /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)|([a-z][a-z0-9_]*)|(<=|>=|==|\*\*|[-+*/%^(),<>]))/iy;
  let end = 0;
  while (end < text.trimEnd().length) {
    rule.lastIndex = end;
    const m = rule.exec(text);
    if (!m) throw Error("Unexpected “" + text.slice(end, end + 8) + "”");
    list.push(
      m[1]
        ? { number: Number(m[1]) }
        : m[2]
          ? { name: m[2].toLowerCase() }
          : { op: m[3] === "**" ? "^" : m[3] },
    );
    end = rule.lastIndex;
  }
  return list;
}
// Returns a function of an object of named values. Unknown names are an error
// while the lesson is checked, not when a learner moves the slider.
function compile(
  text: string,
  names: string[] = [],
): (values?: Record<string, number>) => number {
  if (typeof text !== "string" || !text.trim() || text.length > 300)
    throw Error("Enter a formula of up to 300 characters");
  const list = tokens(text),
    known = new Set(names.map((n) => n.toLowerCase()));
  let i = 0;
  const peek = (op: string) => list[i]?.op === op;
  function expect(op: string) {
    if (!peek(op)) throw Error("Expected “" + op + "”");
    i++;
  }
  function atom(): Part {
    const t = list[i++];
    if (!t) throw Error("Formula ends too early");
    if (t.number !== undefined) return () => t.number!;
    if (t.op === "(") {
      const inner = expression(0);
      expect(")");
      return inner;
    }
    if (t.op === "-" || t.op === "+") {
      const inner = expression(4);
      return t.op === "-" ? (v) => -inner(v) : inner;
    }
    if (t.name) {
      if (peek("(") && !known.has(t.name)) {
        const fn = Object.hasOwn(functions, t.name) && functions[t.name];
        if (!fn) throw Error("Unknown function “" + t.name + "”");
        i++;
        const args: Part[] = [];
        while (!peek(")")) {
          args.push(expression(0));
          if (peek(",")) i++;
          else if (!peek(")")) throw Error("Expected “)”");
        }
        i++;
        if (!args.length) throw Error(t.name + " needs a value");
        return (v) => fn(...args.map((a) => a(v)));
      }
      if (known.has(t.name)) return (v) => v[t.name!];
      if (Object.hasOwn(constants, t.name)) return () => constants[t.name!];
      throw Error("Unknown name “" + t.name + "”");
    }
    throw Error("Unexpected “" + t.op + "”");
  }
  function expression(limit: number): Part {
    let left = atom();
    for (;;) {
      const t = list[i];
      // 2x, 3(x+1) and x sin(x) are read as products.
      const implied = t && (t.number !== undefined || t.name || t.op === "(");
      const op = (implied ? "*" : t?.op)!,
        power = binding[op];
      if (!power || power <= limit) return left;
      if (!implied) i++;
      const right = expression(op === "^" ? power - 1 : power),
        a = left,
        f = apply[op];
      left = (v) => f(a(v), right(v));
    }
  }
  const run = expression(0);
  if (i < list.length) throw Error("Unexpected end of formula");
  return (values = {}) => {
    const lower: Values = {};
    for (const [k, v] of Object.entries(values)) lower[k.toLowerCase()] = v;
    return run(lower);
  };
}
export const Formula = { compile, functions, constants };
