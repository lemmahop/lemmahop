// Rust for coding tasks. It needs a compiler, which does not fit into the app, so a
// public service runs the code once the learner has agreed to that.
import { CloudRun } from "../cloud.ts";
import type { Ran } from "../cloud.ts";
import { Languages } from "../languages.ts";
import type { Language, TestResult, Trouble } from "../languages.ts";
import { Plugins } from "../plugins.ts";
import type { CodeTest } from "../types.ts";

const { clip, lines } = Languages;
// A fixed version, so a task that worked once works the same way next year.
const COMPILER = {
  lang: "rust",
  id: "r1900",
  options: "--test --edition=2021 -Awarnings",
  args: ["--test-threads=1", "--nocapture"],
};

// Values are compared by how Rust prints them, so any type with Debug works.
function harness(code: string, tests: CodeTest[], mark: string) {
  const test = (t: CodeTest) =>
    `|| { let want = { ${t.want}\n }; let got = { ${t.call}\n }; (format!("{:?}", got), format!("{:?}", want)) }`;
  return `${code.trimEnd()}

#[cfg(test)]
mod lemmahop_${mark} {
    use super::*;
    use std::{panic, sync::{mpsc, Mutex}, thread, time::Duration};
    static LAST: Mutex<(u32, String)> = Mutex::new((0, String::new()));
    fn hex(s: &str) -> String {
        s.chars().take(4000).collect::<String>().bytes().map(|b| format!("{:02x}", b)).collect()
    }
    #[test]
    fn check() {
        panic::set_hook(Box::new(|p| {
            let text = p.payload().downcast_ref::<&str>().map(|s| s.to_string())
                .or_else(|| p.payload().downcast_ref::<String>().cloned()).unwrap_or_default();
            *LAST.lock().unwrap() = (p.location().map_or(0, |l| l.line()), text);
        }));
        let all: [fn() -> (String, String); ${tests.length}] = [
            ${tests.map(test).join(",\n            ")}
        ];
        for test in all {
            println!("\\n@${mark} begin");
            let (tx, rx) = mpsc::channel();
            thread::spawn(move || { let _ = tx.send(panic::catch_unwind(test).ok()); });
            match rx.recv_timeout(Duration::from_secs(5)) {
                Ok(Some((got, want))) => println!("\\n@${mark} {} {} {}", got == want, hex(&got), hex(&want)),
                Ok(None) => { let last = LAST.lock().unwrap(); println!("\\n@${mark} panic {} {}", last.0, hex(&last.1)) }
                Err(_) => { println!("\\n@${mark} late"); std::process::exit(0) }
            }
        }
    }
}
`;
}
const unhex = (s = "") =>
  new TextDecoder().decode(
    Uint8Array.from(s.match(/../g) || [], (x) => parseInt(x, 16)),
  );
// Equal text, or the same text with numbers that differ by rounding.
function near(a: string, b: string) {
  if (a === b) return true;
  const number = /-?\d+(?:\.\d+)?(?:e-?\d+)?/g;
  if (a.includes('"') || a.replace(number, "#") !== b.replace(number, "#"))
    return false;
  const [x, y] = [a, b].map((s) => (s.match(number) || []).map(Number));
  return x.every(
    (n, i) =>
      n === y[i] ||
      (!(Number.isInteger(n) && Number.isInteger(y[i])) &&
        Math.abs(n - y[i]) <=
          1e-6 * Math.max(Math.abs(n), Math.abs(y[i])) + 1e-9),
  );
}
// The first message of the compiler. The rest often follows from it.
function complaint(text: string, most: number): Trouble | null {
  const at = text.search(/^error/m);
  if (at < 0) return null;
  const block = text.slice(at).split(/\n\s*\n/)[0],
    [, code = "", said] =
      /^error(?:\[(\w+)\])?: (.*)/.exec(block) || ([0, "", block] as const),
    line = Number(/--> line:(\d+)/.exec(block)?.[1] || 0),
    behind = line > most;
  return {
    kind: "Compiler",
    code,
    text: said.slice(0, 300),
    line: behind ? 0 : line,
    // An error in the tests means that they do not fit the code. A bracket that is
    // missing is noticed there as well, but has no number.
    ...(behind
      ? code && { outside: true }
      : { full: block.replace(/--> line:/g, "--> line ").slice(0, 1800) }),
  };
}
function read(r: Ran, mark: string, tests: CodeTest[], most: number) {
  if (!r.built) {
    const error = complaint(r.compiler, most);
    if (error) return { error, results: [], printed: "" };
    throw Object.assign(Error("No result"), {
      plain: "The compiler gave no result. Try it again.",
    });
  }
  const results: TestResult[] = [],
    printed: string[] = [];
  // Between the start of a test and its result only the learner's code prints.
  let inside = false;
  for (const line of r.out.split("\n")) {
    if (!line.startsWith("@" + mark)) {
      if (inside && line.trim()) printed.push(line);
      continue;
    }
    const [, what, a, b] = line.split(" ");
    inside = what === "begin";
    if (inside) continue;
    if (what === "late")
      results.push({
        right: false,
        error: { kind: "Timeout", text: "", line: 0 },
      });
    else if (what === "panic") {
      const text = unhex(b),
        n = Number(a);
      results.push({
        right: false,
        none: /^not yet implemented/.test(text),
        error: { kind: "panic", text, line: n <= most ? n : 0 },
      });
    } else {
      const [got, want] = [unhex(a), unhex(b)];
      results.push({
        right: what === "true" || near(got, want),
        got: clip(got),
        want: clip(want),
      });
    }
  }
  // The whole program ended in a test, for example because the stack was full.
  if (results.length < tests.length && !results.at(-1)?.error)
    results.push({
      right: false,
      error: {
        kind: /overflowed its stack/.test(r.trouble)
          ? "RecursionError"
          : r.late
            ? "Timeout"
            : "Crash",
        text: "",
        line: 0,
      },
    });
  return { error: null, results, printed: printed.join("\n").slice(-2000) };
}
async function cloud(
  code: string,
  tests: CodeTest[],
  { signal }: { signal?: AbortSignal },
) {
  const mark = [...crypto.getRandomValues(new Uint8Array(6))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const reply = await CloudRun.run(COMPILER, harness(code, tests, mark), {
    signal,
  });
  return read(reply, mark, tests, lines(code));
}

const languages: Record<string, Language> = {
  rust: {
    name: "Rust",
    short: "rs",
    indent: 4,
    gap: "todo!()",
    functions: /\bfn (\w+)/g,
    keys: ["\t", "{", "}", "(", ")", "[", "]", "&", ";"],
    where: "cloud",
    run: cloud,
    words: {
      E0308: "The type here is not the one Rust expects.",
      E0382:
        "This value was moved before and is gone. Borrow it with &, or clone it.",
      E0384: "A variable only changes if it is declared with let mut.",
      E0425: "Rust does not know this name here. Check the spelling.",
      E0499: "Two mutable borrows of the same value overlap.",
      E0502: "A value cannot change while something else still borrows it.",
      E0505: "This value is moved while something still borrows it.",
      E0515: "This would return a reference to something that ends here.",
      E0596: "To change this value it has to be mutable. Add mut.",
      E0597: "This value does not live as long as the reference to it.",
      panic: "The program stopped itself here.",
      RecursionError: "The function calls itself and never stops.",
      Crash: "The program ended in the middle of this test.",
    },
  },
};
Plugins.add({
  id: "rust",
  name: "Rust",
  about: "Write Rust in your lessons and run it against tests.",
  when: "they learn to program in Rust",
  runs: "small Rust programs with the standard library",
  rules: `  - rust: edition 2021 with the standard library, no main function. The starter has to compile, with todo!() as the gap. A solution may have up to 20 lines. "call" and "want" are compared by their Debug text, so both types need Debug, the result is no HashMap or HashSet, and "want" compiles on its own, such as Vec::<i32>::new(). To test a change in place, "call" is a block: { let mut v = vec![2, 1]; order(&mut v); v }.`,
  invite: "Run Rust in the cloud",
  with: "You write and run Rust in the lessons.",
  without: "The lessons ask about Rust code and do not run it.",
  languages,
  ...CloudRun.consent("Rust"),
});
export const RustTasks = { harness, read, near };
