# Lemmahop

Lemmahop turns a question, a topic or the material of your course into short lessons, and makes sure you still know them next month. A frontier model writes the lessons and tutors you. You bring your Claude or ChatGPT plan, an API key or a local model.

![Today](docs/today.png)

**Learn by answering.** Each lesson takes about five minutes. It opens with a guess, explains one idea in small steps, lets you move something and asks questions that need thought. Wrong answers get a reply to that particular mistake.

**Keep it by recalling.** Every idea gets its own forgetting curve. _Today_ asks for what is about to fade and then shows one new lesson. A few minutes are enough.

**Prove it by teaching.** At the end of a path you explain it to Lemma, a rabbit who knows nothing about it. She asks about whatever you left out, at most twice about the same thing. If something is wrong, Pip explains it. After a few messages you see which topics are still open.

## Get it

**[Download for Windows, macOS or Linux](https://lemmahop.github.io/lemmahop/)**, or [try it in the browser](https://lemmahop.github.io/lemmahop/app/) first. The app updates itself when you say so, from finished releases or from every change on `main`. [Releases and updates](docs/releases.md) says how.

Three courses work without any tutor. _Getting to know Lemmahop_ shows you the app while you use it, in five short lessons. _How learning works_ explains why it is built this way, and _Thinking in chances_ has ten lessons on risks, clues and predictions. The [research page](docs/research.md) lists which findings shaped the app and where they end.

### Connect an AI

Pip needs an AI model to plan courses, write lessons and answer questions. The desktop app looks for one by itself. If nobody is signed in, **Connect an AI** opens as soon as you need it:

- **Claude** or **ChatGPT**: uses the plan you already have. One button installs the free program of the provider if it is missing and opens the sign-in in your browser.
- **Pay as you go**: sign in to OpenRouter in your browser and set a limit. The key goes straight into your system keyring. You never copy it.
- **On this computer**: Ollama and LM Studio are found while they run.

At the end the app asks the model to say hello, so you know that it works. API keys, other servers, model names and voice are under **⚙ → Tutor and voice**. Finished lessons and recalls work without an AI and offline.

With **Automatic** Claude uses Opus to plan and write lessons, and Sonnet for conversation, grading and checking.

### Language

The app speaks English and German. It starts in the language of your computer, and you can change it on the first page or in the settings. Pip plans, writes and answers in that language too, or in the one you write in. [Another language](docs/languages.md) is one file with translations.

## Make a course

Type what you want to understand on the start page. Add what you already know, a deadline or material if you have some: files (PDF, text, captions, notebooks), a whole course folder, a YouTube or web link, or pasted text.

1. The tutor proposes a plan in a few seconds. Rename lessons, leave some out or say what should change.
2. Choose **Start learning**. The first lessons are written first, the rest follow while you learn. Unwritten lessons are sketched on the map.
3. Before you see a lesson, the app checks its format and a second model solves every question without seeing the answers. Mistakes go back for one repair. A question that stays in dispute is dropped. A check like this finds many errors, not all of them. If something looks wrong, ask Pip or have the lesson rewritten from its **⋯** menu.

A long book takes some minutes. You can leave the page or close the app meanwhile. Today shows how far Pip is, and what was read once is not read again.

With your own material, you decide whether lessons may go beyond it. Your material and goal go to the tutor you chose. Requests count against your plan or cost money.

### Skip what you know

After planning, choose “Skip what I know”, or start it later from the first lesson on the map. The app asks up to eight questions. They start hard, because solving one hard question can settle several lessons at once. After a miss they get clearly easier. In the end you see which lessons you can skip and why, and you can keep any of them.

A skipped idea comes back as a recall within the next days. If you miss it, its lesson returns.

### The plan learns from you

At the end of a path Pip compares your answers with the lessons that are still a plan. If an idea keeps going wrong, a lesson from a new side can come before the next one needs it. If things were too easy, two lessons can become one. You see each change with its reason and decide with a tap. Finished lessons never change, and **Undo** brings the old plan back. **Contents → Does it still fit me?** asks at any time.

### Make something with it

A course can end with a project of your own. Pip suggests three that fit your goal and what you learned, or plans your idea. You get a few milestones and an empty notebook or page, and the decisions are yours. **Show it to Pip** runs your notebook, reads the work and says which milestones are there, what is wrong and what to do next, without writing it for you. A finished project can stand on your certificate. You find it at the end of **Contents**, also before the course is finished.

## While learning

- **Enter** goes on, **1 to 5** picks an answer, **H** gives a hint, **?** shows all shortcuts.
- **A** opens Pip, the tutor. You can also select text and press **Alt + Enter**. While a question is open, Pip helps with hints and keeps the answer to itself. Pip asks back once at most, and **Got it, back to the question** ends the talk.
- In courses about programming you write Python, JavaScript or Rust right in the lesson. You see one example. **Shift + Enter** runs your code against that and several hidden tests, and all of them have to pass. When one fails, you see the first case that goes wrong, or the line where your code stopped and what that usually means. Pip sees your code when you ask and helps you to repair it, without writing it for you. Every generated task was solved by running it before you see it.
- Some subjects need an **add-on**. Pip suggests it with the plan of such a course: a compiler for Rust, or PyTorch for neural networks. The desktop app sets PyTorch up with one button. It gets its own folder, and its code can neither use the internet nor read your files. All add-ons are in the settings, and [you can write one](docs/addons.md).
- **Too easy** jumps to the hardest question of the lesson. Get it right and only the question from memory is left. Get it wrong and the lesson goes on where it was. After two right answers in a row the app offers this by itself.
- **Too hard** asks Pip for one or two smaller steps and an easy question, which come before the hard step. Both buttons also set the pace of the lessons that are written next.
- Dotted words show a short reminder and lead back to the lesson that explains them.
- The **⋯** menu of a lesson has a Python notebook, the whiteboard, a way to dig deeper into a side topic and a different explanation.
- **What you know** estimates how likely you are to recall each idea. With a deadline it also shows what would be left on that day.

## Start from the source code

With Nix, review the flake and run

    nix develop
    pnpm install --frozen-lockfile
    pnpm build:ui
    pnpm dev

To look around in a browser, serve the folder `ui` after the build and open http://127.0.0.1:8081. There is no Claude or Codex login in the browser, only API keys and local models.

    python3 -m http.server 8081 --bind 127.0.0.1 --directory ui

## How it is built

The window is Tauri, the core is Rust, and the page is TypeScript without a framework. esbuild puts the modules in `app/` together, and `ui/` is the folder that the window shows.

| File                                              | Purpose                                              |
| ------------------------------------------------- | ---------------------------------------------------- |
| `app/memory.ts`                                   | FSRS-6 memory model                                  |
| `app/certificate.ts`                              | Certificate and its seal                             |
| `app/calculator.ts`                               | Calculator scratchpad                                |
| `app/task.ts`, `app/languages.ts`                 | Runs and proves coding tasks in each language        |
| `app/plugins.ts`, `app/plugins/`                  | Add-ons for one subject, such as Rust and PyTorch    |
| `app/cloud.ts`                                    | Code on Compiler Explorer, once the learner agrees   |
| `core/src/python.rs`                              | Python on this computer, behind a fence              |
| `app/session.ts`                                  | What is worth doing today                            |
| `app/lesson.ts`, `app/blocks.ts`, `app/player.ts` | Lesson format, its checks and the page that plays it |
| `app/words.ts`, `app/words/`                      | The language of the app, one list for each           |
| `app/prompts.ts`                                  | Every instruction the app sends to a tutor           |
| `app/tutor.ts`, `core/src/tutor.rs`               | Requests, streaming, cancelling, error messages      |
| `app/writer.ts`                                   | From plan to checked lesson, resumable               |
| `app/replan.ts`                                   | Suggests changes to the plan from the results        |
| `app/project.ts`                                  | The project at the end of a course                   |
| `app/atlas.ts`, `app/flora.ts`, `app/brook.ts`    | The map and the drawings                             |
| `app/updates.ts`, `src-tauri/src/update.rs`       | New versions from GitHub                             |
| `app/types.ts`                                    | What a course, a lesson and a step look like         |
| `site/`                                           | The landing page, with the app in a folder below it  |
| `examples/`                                       | The bundled courses                                  |

`pnpm test` runs the unit, Rust and browser tests. `node validation/tutor-trials.mjs` compares the lesson writer with an older checkout through your Claude login.

The [reference](docs/reference.md) covers assignments, notebooks, voice, sync with Any, the keyring and the desktop build. [Contributing](CONTRIBUTING.md) says how to change something.

## Licence

Copyright © 2026 Lukas Mertens. Lemmahop is free software under the [GNU Affero General Public License](LICENSE), version 3 or any later version. You may use, change and share it. Whoever shares a changed version, or lets others use one over a network, has to share its source code under the same licence. There is no warranty.

The courses you make are yours. The licences of the parts that others wrote are in the app under **Settings → Updates**.
