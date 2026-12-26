# Writing an add-on

Most learners need nothing but the app. For some subjects it lacks something, such as a compiler or a Python with other packages, and an add-on can bring that. Pip gets one sentence about each add-on and suggests it with the plan of a course that needs it. Learners of other subjects are never asked.

An add-on is one file in `app/plugins/` that calls `Plugins.add()`, and one line in `app/main.ts` that imports the file. No other file knows its name. [`rust.ts`](../app/plugins/rust.ts) and [`pytorch.ts`](../app/plugins/pytorch.ts) are the ones that come with the app.

## A small one

This is a complete add-on. Learners write a search pattern, and the tests try it on short texts.

```ts
import { Languages } from "../languages.ts";
import { Plugins } from "../plugins.ts";

Plugins.add({
  id: "regex",
  name: "Regular expressions",
  about: "Write search patterns and try them on short texts.",
  runs: "regular expressions in the flavour of JavaScript",
  rules: `  - regex: "starter" and "solution" are one pattern between slashes, such as /\\d+/g. "call" is a JavaScript expression that uses it by the name pattern, such as "a1b22".match(pattern).`,
  state: () => "on",
  languages: {
    regex: {
      name: "Regular expression",
      gap: "/.../",
      functions: /(?!)/g,
      keys: ["/", "\\", "(", ")", "[", "]", "+", "*", "?"],
      where: "page",
      run: (code, tests, options) =>
        Languages.all.javascript.run(
          "const pattern = (" + code.trim() + "\n);",
          tests,
          options,
        ),
    },
  },
});
```

It needs no setup, so it is always `"on"` and has no `when` and no `open`.

## What an add-on says about itself

| Field                | Meaning                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `id`                 | Stays the same forever, because courses store it                                                                          |
| `name`, `about`      | For the learner. `about` is one sentence that says what they can do with it                                               |
| `state()`            | `"on"`, `"off"`, or `"none"` if this device cannot have it. An add-on with `"none"` is never mentioned                    |
| `when`               | For the planner: which goal needs it. “they learn to program in Rust” is good, “programming” would suggest it to too many |
| `runs`               | For the planner: what works in lessons once it is there                                                                   |
| `rules`              | For the writer of lessons: how a task has to look. Sent only while the add-on is on                                       |
| `open(after)`        | Shows its setup and calls `after` when that is closed                                                                     |
| `invite`             | The words on the button that opens the setup                                                                              |
| `with`, `without`    | What the lessons do after a yes and after a no                                                                            |
| `ask({ yes, no })`   | Optional. Returns the question as an element, if one click is the whole setup                                             |
| `declined()`         | Optional. True if the learner said no for good                                                                            |
| `status()`, `busy()` | Optional. One line about how it is doing, and whether a setup is running                                                  |
| `looked`             | Optional. A promise that resolves once `state()` is certain                                                               |
| `onChange(fn)`       | Optional. Calls `fn` whenever the state changes                                                                           |

## What it can bring

**A programming language** in `languages`. `run(code, tests, { limit, signal })` runs the code of the learner with every test and returns `{ error, results: [{ right, got, want, error }], printed }`. Put the code of the learner first, so that line numbers in messages stay right. `words` explains error names in plain language. If the language needs a compiler, `CloudRun.run()` sends the code to Compiler Explorer, and `...CloudRun.consent("Go")` adds the question for permission. `rust.ts` shows all of it.

**A Python with more packages** in `python`: `brings` lists what it could offer, `packages()` what lessons may use right now, and `kernel()` starts it. `pytorch.ts` shows it. The desktop app installs a fixed list of packages in `core/src/python.rs`, so another list needs a change there too.

New kinds of figures and exercises do not come from an add-on. For those the tutor builds [practice tools](reference.md#practice-tools).

## Before you send it

- Code that a model wrote runs without being asked. It must not reach the network, files or the page. Say so in the pull request, and say how you tried to break out.
- Ask before anything leaves the device, and name who gets it.
- Every generated task is solved by running it. If `run` cannot do that, the tasks are not safe to show.
- Add a test to `validation/languages.test.mjs` or a browser test in `validation/browser/`.

Add-ons are reviewed and ship with the app. It does not load any from elsewhere, because an add-on has the same rights as the app: your tutor account, your notes and your files.
