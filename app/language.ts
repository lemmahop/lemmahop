// The list to choose a language from, in the settings and on the first page.
import { h } from "./dom.ts";
import { Words } from "./words.ts";

export function languageChoice(more = {}) {
  const select = h(
    "select",
    { "aria-label": "Language", ...more },
    Words.all().map(([language, name]) => new Option(name, language)),
  );
  select.value = Words.language;
  // Every page is drawn anew. Nothing is lost, because all of it is saved.
  select.onchange = () => {
    Words.choose(select.value);
    location.reload();
  };
  return select;
}
