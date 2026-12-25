# Add a language

The app is written in English. Every other language is one file in `app/words/` with the English text on the left and the translation on the right:

```ts
import { Words } from "../words.ts";

Words.add("de", {
  "New course": "Neuer Kurs",
  "Read {} of {}": "{} von {} gelesen",
});
```

A text without a line stays English, so a list can grow over time.

1. Copy `app/words/de.ts` to a file with the [two-letter code](https://en.wikipedia.org/wiki/List_of_ISO_639_language_codes) of your language, for example `app/words/it.ts`, and write that code into `Words.add`.
2. Translate the right side. `{}` stands for a value, such as a number or a name. If your language needs another order, write `{1}` and `{2}`. If it adds endings to words, build the sentence so that the value needs none.
3. Import the file in `app/translate.ts` below the others.
4. Translate the courses and the landing page, see below.
5. Run `pnpm build:ui`, `node --test validation/words.test.mjs validation/lesson.test.mjs validation/release.test.mjs` and `python3 validation/browser/languages_smoke.py`. They list texts that are missing, lines the app no longer uses, lines with the wrong number of values and buttons that are too narrow for their text.

The language then appears in the settings, and new installations on a computer with that language start in it. The tutor needs no translation. It is told which language the learner uses.

You found a line that nobody would say like that? Change the right side of it and open a pull request. For that you don't need to run anything.

## Bundled courses

The courses that come with the app exist once per language: `examples/learning/course.de.json` and `learning.de.json`, for example. A test compares the answers in all of them. The lessons keep their ids, so progress stays when somebody changes the language. In the course about the app, the names of buttons are the same as in `app/words/`. Without a translation the English course is shown.

## Landing page

`site/words/` has one list per language, with the page itself under `page` and its small lesson under `play`. Add the list to `sayings` in `site/page.mjs` and the example course to `site/pictures.py`, which takes the pictures. The installer for Windows has its own list in `src-tauri/tauri.bundle.json`.

## In the code

- `h()` translates plain text, titles and labels by itself. Code and everything drawn with `math()` stays as it is, because it is usually content of a lesson.
- A sentence with values is written as tr`…`, for example tr`Read ${done} of ${all}`. Never put a sentence together from parts, because other languages order them differently.
- Dates use `Words.locale`, numbers `Words.number()` and shares `Words.percent()`.
- Text is compared with `fold()`, which knows the Turkish İ and ı. `app/deadlines.ts` finds dates in exercise sheets and has the names of the months in every language.
