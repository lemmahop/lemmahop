# Lemmahop

Lemmahop turns a question, a topic or the material of your course into short lessons, and makes sure you still know them next month. A frontier model writes the lessons and tutors you.

![Today](docs/today.png)

- **Learn by answering.** A lesson takes about five minutes. It explains one idea in small steps, lets you move something and asks questions that need thought. Wrong answers get a reply to that particular mistake.
- **Keep it by recalling.** Every idea gets its own forgetting curve. _Today_ asks for what is about to fade and then shows one new lesson.
- **Prove it by teaching.** At the end of a path you explain it to Lemma, a rabbit who knows nothing about it. She asks about whatever you left out.

## Get it

**[Download for Windows, macOS or Linux](https://lemmahop.github.io/lemmahop/)**, or [try it in the browser](https://lemmahop.github.io/lemmahop/app/) first. It speaks English and German.

Three courses work right away. For your own courses and for Pip, the tutor, choose **Connect an AI** in the app: your ChatGPT plan, pay as you go through OpenRouter, or a model on your computer. Claude Code, Codex and your own API key work too. Finished lessons and recalls work without one and offline.

## Read on

- [Reference](docs/reference.md): everything the app can do, and how it is built
- [Research](docs/research.md): which findings shaped it, and where they end
- [Releases and updates](docs/releases.md), [add-ons](docs/addons.md), [languages](docs/languages.md)

## Build it

    nix develop
    pnpm install --frozen-lockfile
    pnpm build:ui
    pnpm dev

[Contributing](CONTRIBUTING.md) has the rest. The licence is the [AGPL](LICENSE), version 3 or later.
