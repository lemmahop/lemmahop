# Releases and updates

Installed apps update themselves from GitHub. There are two channels, and everybody chooses one under **⚙ → Updates**.

|              | Releases                     | Previews                                |
| ------------ | ---------------------------- | --------------------------------------- |
| Made from    | a tag such as `v0.2.0`       | every push to `main`                    |
| Found under  | the newest release on GitHub | one pre-release that is always replaced |
| Version      | `0.2.0`                      | `0.2.1-preview.312`, the 312th commit   |
| Standard for | whoever installed a release  | whoever installed a preview             |

The app looks for a new version after the start and every four hours, which can be turned off. It only reads a small list from GitHub. The download begins with a click on **Update and restart**, and nothing is said during a lesson.

A version never goes back to an older one, because an older app might not understand newer data. Whoever changes from previews to releases keeps the preview until the next release is out.

## Set it up once

1. Run `.github/signing-key.sh`, in a fork with its name: `.github/signing-key.sh you/lemmahop`. It shows the repository and asks before it does anything. Then it makes the key that signs every update. The secret half goes to the secrets of the GitHub repository, the public half into `src-tauri/tauri.bundle.json`. Keep the secret half and its password in your password manager: installed apps accept nothing else, and GitHub never shows it again.
2. Commit `src-tauri/tauri.bundle.json` and push.

Previews are only built for a public repository. In a private one nobody could download them, and Windows and macOS minutes cost money there. **Actions → Release → Run workflow** builds one anyway.

## Make a release

    pnpm release

[release-it](https://github.com/release-it/release-it) reads the commits since the last release and suggests the version: a new number at the end for `fix` and `perf`, in the middle for `feat`, and at the front for a change marked with `!`. It shows the list, asks, sets the tag and pushes it to `lemmahop/lemmahop`. `pnpm release 0.2.0` or `pnpm release minor` chooses the version yourself, and `pnpm release --dry-run` only shows what would happen. A fork changes `pushRepo` in `.release-it.json`.

The workflow tests everything, builds all installers and publishes them together. The list of changes comes from the titles of the commits since the last release: `feat`, `fix` and `perf`, without the prefix. You can edit the text on GitHub afterwards. If one system fails, nothing is published. Repair it, then delete the tag and set it again.

## How it fits together

| File                                                                                           | Purpose                                                     |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| [`.release-it.json`](../.release-it.json)                                                      | Suggests the version, sets the tag and pushes it            |
| [`.github/workflows/release.yml`](../.github/workflows/release.yml)                            | Tests, builds and publishes                                 |
| [`.github/version.sh`](../.github/version.sh)                                                  | The version from the tag, or from the number of commits     |
| [`.github/manifest.mjs`](../.github/manifest.mjs)                                              | Names of the files and `latest.json`, which the apps read   |
| [`.github/publish.sh`](../.github/publish.sh)                                                  | Puts them on GitHub                                         |
| [`src-tauri/src/update.rs`](../src-tauri/src/update.rs), [`app/updates.ts`](../app/updates.ts) | The app looks, downloads, checks the signature and restarts |

The app learns at build time where it comes from (`LEMMAHOP_RELEASES`), so a fork updates from its own releases with its own key. The signature covers the file and its version number. A copy built from the source code has neither and says so.

- **Linux:** the AppImage replaces itself, also on NixOS with `programs.appimage.binfmt`. The deb and rpm packages ask for your password.
- **macOS:** the app is not signed with an Apple certificate. After an update macOS may ask again whether Lemmahop can use the keychain.
- **Windows:** the installer runs by itself and starts the app again.

## The landing page

`site/page.mjs` holds its text in English and German. `pnpm build:ui && pnpm run site` builds it into `site/out`, with the app for the browser in `app/`. `python3 site/pictures.py` takes the pictures from the real app, so run it after a visible change and look at them.

The imprint and the privacy policy are in `site/legal.mjs`, the names and numbers in `site/operator.mjs`. They are only built for the account named there, so a fork has to write its own. Whoever connects the app to another service adds it to the privacy policy.

[`.github/workflows/pages.yml`](../.github/workflows/pages.yml) publishes it after each change on `main`. For that, choose **Settings → Pages → Source: GitHub Actions** once. It waits until the repository is public. The download buttons lead to the newest release, so make the first release before you tell people about the page.
