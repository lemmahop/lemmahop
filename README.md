# Lemmahop

Give Lemmahop a question, a topic or the material from your course, and an AI tutor writes you a course of short lessons. Later the app asks you about them again, so that you still know them next month.

![Today](docs/today.png)

A lesson takes about five minutes. It explains one idea in small steps, often with something you can move around, and asks questions you have to think about. If you get one wrong, the reply is about that particular mistake.

The app keeps a forgetting curve for every idea. _Today_, the start page, asks about the ones you are about to forget and then shows you one new lesson. When you reach the end of a path, you explain it to Lemma, a rabbit who knows nothing about it and asks about whatever you left out.

## Get it

**[Download for Windows, macOS or Linux](https://lemmahop.github.io/lemmahop/)**, or [try it in the browser](https://lemmahop.github.io/lemmahop/app/) first. The app is available in English, German, Spanish, French and Turkish.

Three courses are included and work right away. For your own courses and for Pip, the tutor, choose **Connect an AI** in the app: your ChatGPT plan, pay as you go through OpenRouter, or a model on your computer. Claude Code, Codex and your own API key work too. Lessons that are already written and recalls also work offline and without an AI.

## Read on

- [Reference](docs/reference.md): everything the app can do, and how it is built
- [Research](docs/research.md): the studies behind the design, and their limits
- [Releases and updates](docs/releases.md), [add-ons](docs/addons.md), [languages](docs/languages.md)

## Build it

    nix develop
    pnpm install --frozen-lockfile
    pnpm build:ui
    pnpm dev

[Contributing](CONTRIBUTING.md) has the rest. The licence is the [AGPL](LICENSE), version 3 or later.
