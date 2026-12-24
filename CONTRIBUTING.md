# Contributing

Something is confusing, wrong or missing? **⚙ → Report an issue** in the app opens a draft on GitHub, with a picture of the page if you add one. That helps as much as code.

## Change something

Set the project up as in the [README](README.md#start-from-the-source-code). The page is TypeScript without a framework. Its modules are in `app/`, and `app/types.ts` shows the data they share. `pnpm run watch` builds the page after every change, then reload the window.

    pnpm run check    # types and formatting, `pnpm exec prettier --write <file>` repairs the latter
    pnpm test         # everything: page, core and the browser tests

The browser tests need Python with Playwright and a `chromium` on the path, which `nix develop` brings along. They are in `validation/browser/`. One of them alone: `python3 validation/browser/pip_smoke.py`. They never ask a real AI, the answers are written into the tests.

Please talk about larger changes in an issue first. A good pull request does one thing, says why, and comes with a test that fails without it.

Commit titles follow [Conventional Commits](https://www.conventionalcommits.org), such as `feat(lesson): add a calculator` or `fix: keep both answers`. People read the features and fixes in the app before they update, so write them for learners.

## Your work and the licence

Lemmahop is published under the [AGPL, version 3 or later](LICENSE), and so is what you add. With a pull request you say that you may give this work away, and you allow Lukas Mertens, permanently and worldwide, to publish it under other licences as well, for example in an app store that does not accept the AGPL. You keep the copyright on your work and can use it elsewhere as you like.

## What helps most

- **Another language:** one file with translations, see [languages](docs/languages.md).
- **An add-on** for a subject that needs its own tools, see [add-ons](docs/addons.md).
- **Better lessons:** the instructions for the tutor are all in `app/prompts.ts`. `node validation/tutor-trials.mjs` compares two versions with your own Claude login.
- **Courses that need no AI:** the format is that of the files in `examples/`.

## What Lemmahop wants to be

- The learner does the thinking. Nothing makes a lesson easier by taking that away.
- Claims about learning have a source in [research](docs/research.md), and it says where the source ends.
- No points for their own sake, no streaks that break, no rankings.
- Text is short, friendly and without technical terms. It never blames the learner.
- Courses and answers stay on the computer of the learner. New requests to other servers need their consent.
