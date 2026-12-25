# Contributing

If something is confusing, wrong or missing, choose **⚙ → Report an issue** in the app. It opens a draft on GitHub, and it helps as much as code does.

[Build the app](README.md#build-it) first. `pnpm run watch` then builds the page after every change. Before a pull request, run:

    pnpm run check    # types and formatting
    pnpm test         # everything else, never asks a real AI

- Do one thing per pull request, with a test that fails without it. Talk about larger changes in an issue first.
- Commit titles follow [Conventional Commits](https://www.conventionalcommits.org). Learners read the features and fixes before they update, so write them for learners.
- The [reference](docs/reference.md#how-it-is-built) shows where things are.

You publish your work under the [AGPL, version 3 or later](LICENSE), and you allow Lukas Mertens, permanently and worldwide, to publish it under other licences as well, for example in an app store that does not accept the AGPL. You keep the copyright on it.
