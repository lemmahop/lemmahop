// How a coding task runs in a language other than Python. Each language puts the
// learner's code first, so the line numbers of its messages stay right, adds the
// tests behind it and reads the results. All of them return what Python returns:
// { error, results: [{ right, got, want, none, error }], printed }.
window.Languages = (() => {
  const clip = (s, n = 160) => (s.length <= n ? s : s.slice(0, n - 10) + " …");
  const lines = (code) => code.trimEnd().split("\n").length;

  // --- JavaScript, in a page of its own without network and storage ------------------------
  // Runs in the worker behind the learner's code, so it may only use its own names.
  function judge(clip) {
    const show = (x, deep = 0) => {
      if (typeof x === "string") return deep ? JSON.stringify(x) : x;
      if (typeof x === "function")
        return "function" + (x.name ? " " + x.name : "");
      if (typeof x === "bigint") return x + "n";
      if (Object.is(x, -0)) return "0";
      if (x === null || typeof x !== "object") return String(x);
      if (x instanceof Error) return x.name + ": " + x.message;
      if (deep > 4) return "…";
      const list = (all) => all.map((v) => show(v, deep + 1)).join(", ");
      if (Array.isArray(x) || ArrayBuffer.isView(x))
        return "[" + list([...x]) + "]";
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
    const same = (a, b) => {
      if (Object.is(a, b) || a === b) return true;
      if (typeof a === "number" && typeof b === "number")
        return (
          Math.abs(a - b) <= 1e-6 * Math.max(Math.abs(a), Math.abs(b)) + 1e-9
        );
      if (!a || !b || typeof a !== "object" || typeof b !== "object")
        return false;
      if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
      if (a instanceof Date) return +a === +b;
      if (a instanceof Map || a instanceof Set)
        return a.size === b.size && same([...a], [...b]);
      const keys = Object.keys(a);
      return (
        keys.length === Object.keys(b).length &&
        keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]))
      );
    };
    const trouble = (e) => ({
      kind: String(e?.name || "Error"),
      text: String(e?.message ?? e).slice(0, 300),
      stack: String(e?.stack || ""),
    });
    self.lemmahop = {
      log: (...all) =>
        postMessage({ log: all.map((x) => show(x)).join(" ") + "\n" }),
      async run(own) {
        for (const [i, t] of own.entries()) {
          postMessage({ at: i });
          const row = { right: false };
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
        url = (text) =>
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
              line = Math.max(0, (error.line || 0) - 2);
            }
          port.postMessage({ crash: crash || "Error: It did not start", line });
        };
      } catch (e) {
        port.postMessage({ crash: String(e), line: 0 });
      }
    };
  }
  // The first line of the learner's code in a stack of either browser engine.
  const place = (stack, most) =>
    [...String(stack).matchAll(/blob:[^\s)]*?:(\d+):\d+/g)]
      .map((m) => Number(m[1]))
      .find((n) => n >= 1 && n <= most) || 0;
  function page(code, tests, { limit, signal }) {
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
          .map(
            (t) => `{ call: () => (${t.call}\n), want: () => (${t.want}\n) }`,
          )
          .join(",\n") +
        "]);",
      frame = document.createElement("iframe"),
      { port1, port2 } = new MessageChannel();
    frame.sandbox = "allow-scripts";
    frame.hidden = true;
    frame.srcdoc = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; connect-src 'none'"><script>(${broker.toString()})();</script>`;
    return new Promise((resolve) => {
      const reply = { error: null, results: [], printed: "" };
      let timer,
        begun = false;
      const end = (more) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", stop);
        port1.close();
        frame.remove();
        resolve({ ...reply, ...more });
      };
      const stop = () => end({ stopped: true });
      const fix = (e) => ({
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
        frame.contentWindow.postMessage(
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

  // --- Rust, on a server --------------------------------------------------------------------
  // Values are compared by how Rust prints them, so any type with Debug works.
  function harness(code, tests, mark) {
    const test = (t) =>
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
  function near(a, b) {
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
  function complaint(text, most) {
    const at = text.search(/^error/m);
    if (at < 0) return null;
    const block = text.slice(at).split(/\n\s*\n/)[0],
      [, code = "", said] = /^error(?:\[(\w+)\])?: (.*)/.exec(block) || [
        0,
        "",
        block,
      ],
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
  function read(r, mark, tests, most) {
    if (!r.built) {
      const error = complaint(r.compiler, most);
      if (error) return { error, results: [], printed: "" };
      throw Object.assign(Error("No result"), {
        plain: "The compiler gave no result. Try it again.",
      });
    }
    const results = [],
      printed = [];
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
  async function cloud(code, tests, { signal }) {
    const mark = [...crypto.getRandomValues(new Uint8Array(6))]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const reply = await CloudRun.run("rust", harness(code, tests, mark), {
      signal,
    });
    return read(reply, mark, tests, lines(code));
  }

  // --- the languages --------------------------------------------------------------------------
  const all = {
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
    rust: {
      name: "Rust",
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
  const names = {
    js: "javascript",
    rs: "rust",
    py: "python",
    python3: "python",
  };
  const id = (lang) => {
    const s = String(lang || "python").toLowerCase();
    return names[s] || s;
  };
  const of = (step) => all[id(step?.lang)];
  function explain(error, language) {
    if (error.outside)
      return "The tests cannot use your code. Keep the name of the function, what it takes and what it returns.";
    return (
      language.words?.[error.code] ||
      language.words?.[error.kind] ||
      (error.kind === "Compiler"
        ? "Rust cannot compile this yet. Its message says where to look."
        : "")
    );
  }
  return { all, id, of, explain, near, harness, read, complaint };
})();
