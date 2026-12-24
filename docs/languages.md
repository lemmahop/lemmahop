# Add a language

The app is written in English. Every other language is one file in `ui/words/` with the English text on the left and the translation on the right:

```js
Words.add("de", {
  "New course": "Neuer Kurs",
  "Read {} of {}": "{} von {} gelesen",
});
```

A text without a line stays English, so a list can grow over time.

1. Copy `ui/words/de.js` to a file with the [two-letter code](https://en.wikipedia.org/wiki/List_of_ISO_639_language_codes) of your language, for example `ui/words/fr.js`, and write that code into `Words.add`.
2. Translate the right side. `{}` stands for a value, such as a number or a name. If your language needs another order, write `{1}` and `{2}`.
3. Add the file to `ui/index.html` after `words/de.js`.
4. Run `node --test validation/words.test.mjs`. It lists texts that are missing, lines the app no longer uses and lines with the wrong number of values.

The language then appears in the settings, and new installations on a computer with that language start in it. The tutor needs no translation. It is told which language the learner uses.

## Bundled course

The courses that come with the app exist once per language: `examples/learning/course.de.json` and `learning.de.json`, for example. A test compares the answers in all of them. The lessons keep their ids, so progress stays when somebody changes the language. `bundle/board.js` picks the file. Without a translation the English course is shown.

## In the code

- `h()` translates plain text, titles and labels by itself. Code and everything drawn with `math()` stays as it is, because it is usually content of a lesson.
- A sentence with values is written as tr`…`, for example tr`Read ${done} of ${all}`. Never put a sentence together from parts, because other languages order them differently.
- Dates use `Words.locale`.
