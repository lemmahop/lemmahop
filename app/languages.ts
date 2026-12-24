// How a coding task runs in a language other than Python. Each language puts the
// learner's code first, so the line numbers of its messages stay right, adds the
// tests behind it and reads the results. All of them return what Python returns:
// { error, results: [{ right, got, want, none, error }], printed }.
// Python and JavaScript are part of the app. An add-on can bring more of them.
import { tr } from "./words.ts";
import type { Plugin } from "./plugins.ts";
import type { CodeTest } from "./types.ts";

// Why a program did not run or a test did not pass.
export interface Trouble {
  kind: string;
  text: string;
  line?: number;
  // What a compiler adds: its number for the error and the whole message.
  code?: string;
  full?: string;
  // The error is in the tests, so the code does not fit them.
  outside?: boolean;
}
export interface TestResult {
  right: boolean;
  got?: string;
  want?: string;
  // Gave nothing back.
  none?: boolean;
  error?: Trouble;
  // The expected value itself could not be worked out.
  broken?: Trouble;
}
export interface RunResult {
  error: Trouble | null;
  results: TestResult[];
  printed: string;
  stopped?: boolean;
}
export interface RunOptions {
  limit: number;
  signal?: AbortSignal;
}
export interface Language {
  name: string;
  // Another name for it, such as "rs".
  short?: string;
  indent?: number;
  // Stands where the learner has something to write.
  gap: string;
  functions: RegExp;
  // Characters a phone keyboard hides.
  keys: string[];
  // Python has neither of the two, task.ts runs it itself.
  where?: "page" | "cloud";
  run?: (
    code: string,
    tests: CodeTest[],
    options: RunOptions,
  ) => Promise<RunResult>;
  limit?: number;
  // Error names or numbers in plain language.
  words?: Record<string, string>;
  // The add-on that brought it.
  plugin?: Plugin;
}
// An error as it leaves the worker. The page turns the stack into a line.
interface Thrown {
  kind: string;
  text: string;
  stack: string;
}
interface WorkerRow extends Omit<TestResult, "error" | "broken"> {
  error?: Thrown;
  broken?: Thrown;
}
// What the worker gives the code of the learner.
interface Tools {
  log: (...all: unknown[]) => void;
  run: (own: { call: () => unknown; want: () => unknown }[]) => Promise<void>;
}

const clip = (s: string, n = 160) =>
  s.length <= n ? s : s.slice(0, n - 10) + " …";
const lines = (code: string) => code.trimEnd().split("\n").length;

// --- JavaScript, in a page of its own without network and storage ------------------------
// Runs in the worker behind the learner's code, so it may only use its own names.
function judge(clip: (s: string) => string) {
  // These keep their content where Object.keys() does not see it.
  const inside = (x: unknown) =>
    x instanceof ArrayBuffer
      ? new Uint8Array(x)
      : x instanceof DataView
        ? new Uint8Array(x.buffer, x.byteOffset, x.byteLength)
        : x instanceof RegExp
          ? String(x)
          : x;
  const show = (x: unknown, deep = 0): string => {
    if (typeof x === "string") return deep ? JSON.stringify(x) : x;
    if (typeof x === "function")
      return "function" + (x.name ? " " + x.name : "");
    if (typeof x === "bigint") return x + "n";
    if (Object.is(x, -0)) return "0";
    if (x === null || typeof x !== "object") return String(x);
    if (x instanceof Error) return x.name + ": " + x.message;
    if (inside(x) !== x) return show(inside(x));
    if (deep > 4) return "…";
    const list = (all: unknown[]) =>
      all.map((v) => show(v, deep + 1)).join(", ");
    if (Array.isArray(x) || ArrayBuffer.isView(x))
      return "[" + list([...(x as Iterable<unknown>)]) + "]";
    if (x instanceof Set) return "Set {" + list([...x]) + "}";
    if (x instanceof Map)
      return (
        "Map {" +
        [...x]
          .map(([k, v]) => show(k, 1) + " => " + show(v, deep + 1))
          .join(", ") +
        "}"
      );
    if (x instanceof Date) return String(x);
    return (
      "{" +
      Object.entries(x)
        .map(([k, v]) => k + ": " + show(v, deep + 1))
        .join(", ") +
      "}"
    );
  };
  // The values are whatever the code of the learner made.
  const same = (a: any, b: any): boolean => {
    if (Object.is(a, b) || a === b) return true;
    if (typeof a === "number" && typeof b === "number")
      return (
        Math.abs(a - b) <= 1e-6 * Math.max(Math.abs(a), Math.abs(b)) + 1e-9
      );
    if (!a || !b || typeof a !== "object" || typeof b !== "object")
      return false;
    if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
    if (inside(a) !== a) return same(inside(a), inside(b));
    if (a instanceof Date) return +a === +b;
    if (a instanceof Map || a instanceof Set)
      return a.size === b.size && same([...a], [...b]);
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]))
    );
  };
  const trouble = (e: any) => ({
    kind: String(e?.name || "Error"),
    text: String(e?.message ?? e).slice(0, 300),
    stack: String(e?.stack || ""),
  });
  (self as Window & typeof globalThis & { lemmahop?: Tools }).lemmahop = {
    log: (...all) =>
      postMessage({ log: all.map((x) => show(x)).join(" ") + "\n" }),
    async run(own) {
      for (const [i, t] of own.entries()) {
        postMessage({ at: i });
        const row: WorkerRow = { right: false };
        try {
          const want = await t.want();
          row.want = clip(show(want, 1));
          try {
            const got = await t.call();
            row.got = clip(show(got, 1));
            row.none = got === undefined && want !== undefined;
            row.right = same(got, want);
          } catch (e) {
            row.error = trouble(e);
          }
        } catch (e) {
          row.broken = trouble(e);
        }
        postMessage({ row });
      }
      postMessage({ done: true });
    },
  };
}
function broker() {
  window.onmessage = ({ data, ports, source }) => {
    if (source !== parent || !ports.length) return;
    window.onmessage = null;
    const port = ports[0],
      url = (text: string) =>
        URL.createObjectURL(new Blob([text], { type: "text/javascript" }));
    try {
      const worker = new Worker(
        url(data.script.replace("LEMMAHOP_TOOLS", url(data.tools))),
      );
      worker.onmessage = (e) => port.postMessage(e.data);
      worker.onerror = (e) => {
        e.preventDefault();
        let crash = e.message,
          line = e.lineno || 0;
        // WebKit keeps a typing error to itself. Reading the code once more
        // without running it shows the error and its line.
        if (!crash)
          try {
            new Function(data.script);
          } catch (error) {
            crash = String(error);
            line = Math.max(0, ((error as { line?: number }).line || 0) - 2);
          }
        port.postMessage({ crash: crash || "Error: It did not start", line });
      };
    } catch (e) {
      port.postMessage({ crash: String(e), line: 0 });
    }
  };
}
// The first line of the learner's code in a stack of either browser engine.
const place = (stack: string, most: number) =>
  [...String(stack).matchAll(/blob:[^\s)]*?:(\d+):\d+/g)]
    .map((m) => Number(m[1]))
    .find((n) => n >= 1 && n <= most) || 0;
function page(code: string, tests: CodeTest[], { limit, signal }: RunOptions) {
  // Somebody may write "export" out of habit. The lines keep their numbers.
  const own = code.replace(
      /^export\s+(?:default\s+)?(?=(?:async\s+)?(?:function|class|const|let)\b)/gm,
      "",
    ),
    most = lines(own),
    script =
      `"use strict"; importScripts("LEMMAHOP_TOOLS"); const console = Object.fromEntries(["log", "info", "warn", "error", "debug", "table"].map((k) => [k, self.lemmahop.log])); ` +
      own +
      "\n;self.lemmahop.run([" +
      tests
        .map((t) => `{ call: () => (${t.call}\n), want: () => (${t.want}\n) }`)
        .join(",\n") +
      "]);",
    frame = document.createElement("iframe"),
    { port1, port2 } = new MessageChannel();
  frame.sandbox = "allow-scripts";
  frame.hidden = true;
  frame.srcdoc = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; connect-src 'none'"><script>(${broker.toString()})();</script>`;
  return new Promise<RunResult>((resolve) => {
    const reply: RunResult = { error: null, results: [], printed: "" };
    let timer: number | undefined,
      begun = false;
    const end = (more?: Partial<RunResult>) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      port1.close();
      frame.remove();
      resolve({ ...reply, ...more });
    };
    const stop = () => end({ stopped: true });
    const fix = (e: Thrown) => ({
      kind: e.kind,
      text: e.text,
      line: place(e.stack, most),
    });
    signal?.addEventListener("abort", stop);
    port1.onmessage = ({ data }) => {
      if (data?.at !== undefined) begun = true;
      else if (typeof data?.log === "string")
        reply.printed = (reply.printed + data.log).slice(-2000);
      else if (data?.row) {
        const { row } = data;
        for (const k of ["error", "broken"]) if (row[k]) row[k] = fix(row[k]);
        reply.results.push(row);
      } else if (data?.done) end();
      else if (typeof data?.crash === "string") {
        const [, kind, text] = /(?:Uncaught )?(\w*Error): ([\s\S]*)/.exec(
          data.crash,
        ) || [0, "Error", data.crash];
        end({
          error: {
            kind,
            text: text.slice(0, 300),
            line: Math.min(data.line, most),
          },
        });
      }
    };
    frame.onload = () => {
      frame.contentWindow!.postMessage(
        { script, tools: `(${judge.toString()})(${clip.toString()});` },
        "*",
        [port2],
      );
      timer = setTimeout(
        () =>
          // Which test did not come to an end? None, if the code itself did not.
          end(
            begun
              ? {
                  results: [
                    ...reply.results,
                    {
                      right: false,
                      error: { kind: "Timeout", text: "", line: 0 },
                    },
                  ],
                }
              : { error: { kind: "Timeout", text: "", line: 0 } },
          ),
        limit,
      );
    };
    document.body.append(frame);
  });
}

// --- the languages --------------------------------------------------------------------------
const all: Record<string, Language> = {
  python: {
    name: "Python",
    indent: 4,
    gap: "...",
    functions: /^\s*def (\w+)/gm,
    keys: ["\t", ":", "=", "(", ")", "[", "]", '"', "_"],
  },
  javascript: {
    name: "JavaScript",
    indent: 2,
    gap: "// ...",
    functions:
      /\bfunction (\w+)|\b(?:const|let) (\w+) = (?:async )?(?:\(|\w+ =>)/g,
    keys: ["\t", "{", "}", "(", ")", "[", "]", ";", "="],
    where: "page",
    run: page,
    limit: 5000,
    words: {
      SyntaxError:
        "JavaScript cannot read this line, or the one before it. Look for a missing bracket, comma or quote.",
      ReferenceError:
        "JavaScript does not know this name here. Check the spelling, and whether it is declared before this line.",
      TypeError:
        "This value cannot do that. Often it is undefined, or no function.",
      RangeError:
        "A number is outside of what is possible here, or a function calls itself and never stops.",
    },
  },
};
const names: Record<string, string> = {
  js: "javascript",
  py: "python",
  python3: "python",
};
const id = (lang?: string) => {
  const s = String(lang || "python").toLowerCase();
  return names[s] || Object.keys(all).find((k) => all[k].short === s) || s;
};
const of = (step: { lang?: string }) => all[id(step?.lang)];
function explain(error: Trouble, language: Language) {
  if (error.outside)
    return "The tests cannot use your code. Keep the name of the function, what it takes and what it returns.";
  return (
    language.words?.[error.code!] ||
    language.words?.[error.kind] ||
    (error.kind === "Compiler"
      ? tr`${language.name} cannot compile this yet. Its message says where to look.`
      : "")
  );
}
export const Languages = { all, id, of, explain, clip, lines };
