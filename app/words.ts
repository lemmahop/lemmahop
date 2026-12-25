// The language of the app. English is written in the code. Every other language is a
// file in app/words/ that lists the English text with its translation, so a missing
// line shows up in English and breaks nothing.
//
// h() translates plain text by itself. Text with values in it says tr`…`, and its
// line in the list has {} for each value, or {1} {2} if their order changes.

const KEY = "lemmahop-language",
  lists: Record<string, Record<string, string> | null> = { en: null };
// A new installation speaks the language of the computer, if there is a list for
// it. Whoever used the app before there was a choice keeps English.
let own = "",
  wanted: string[] = [];
try {
  own = localStorage.getItem(KEY) || "";
  if (!own && !localStorage.length)
    wanted = navigator.languages.map((l) => l.slice(0, 2).toLowerCase());
} catch {}
let list: Record<string, string> | null = null;
function keep() {
  try {
    localStorage.setItem(KEY, own);
  } catch {}
}
const add = (language: string, words: Record<string, string>) => {
  lists[language] = words;
  // The lists come one after another, so a better match can still follow.
  const best = wanted.find((l) => l in lists);
  if (best && best !== "en" && best !== own) {
    own = best;
    keep();
  }
  list = lists[own] || null;
};
const called = (language: string, by: string) =>
  new Intl.DisplayNames([by], { type: "language" }).of(language)!;
// To compare text without regard to case. Turkish has a dotted İ and a dotless ı,
// and both become an ordinary i, because not everybody types them.
export const fold = (text: string) =>
  text
    .toLowerCase()
    .replace(/\u0307/g, "")
    .replace(/ı/g, "i");
const language = () => (own in lists ? own : "en");
function word(text: string) {
  const plain = text.trim(),
    other = plain && list && Object.hasOwn(list, plain) ? list[plain] : "";
  return other ? text.replace(plain, () => other) : text;
}
const one = <T>(x: T) => (list && typeof x === "string" ? (word(x) as T) : x);
export function tr(parts: TemplateStringsArray, ...values: unknown[]): string;
export function tr<T>(text: T): T;
export function tr(text: unknown, ...values: unknown[]): unknown {
  if (!Array.isArray(text)) return one(text);
  const all = values.map(one),
    form = list?.[text.join("{}").trim()];
  if (!form)
    return text.reduce((s, part, i) => s + String(all[i - 1] ?? "") + part);
  let at = 0;
  return (
    text[0].match(/^\s*/)[0] +
    form.replace(/\{(\d?)\}/g, (_, n: string) =>
      String(all[n ? Number(n) - 1 : at++] ?? ""),
    ) +
    text.at(-1).match(/\s*$/)[0]
  );
}
// Text that stands in HTML: the page itself and a few dialogs.
const NAMES = ["title", "placeholder", "aria-label", "alt"];
function page<T extends HTMLElement>(root: T) {
  if (!list) return root;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node; (node = walk.nextNode() as Text | null);)
    if (!/^(SCRIPT|STYLE)$/.test(node.parentElement!.tagName)) {
      const flat = node.data.replace(/\s+/g, " ");
      if (word(flat) !== flat) node.data = word(flat);
    }
  for (const el of root.querySelectorAll("[" + NAMES.join("],[") + "]"))
    for (const name of NAMES)
      if (el.hasAttribute(name))
        el.setAttribute(name, one(el.getAttribute(name)!));
  return root;
}
export const Words = {
  add,
  page,
  // Every language with its name in its own words.
  all: () =>
    Object.keys(lists).map((l) => [
      l,
      called(l, l).replace(/^./u, (x) => x.toLocaleUpperCase(l)),
    ]),
  choose(language: string) {
    own = language;
    keep();
  },
  names: NAMES,
  get language() {
    return language();
  },
  // Dates look as they do in the language of the app.
  // 1,591.5 in English and 1591,5 in German, where 1.591 could also mean 1,591.
  number: (n: number, options?: Intl.NumberFormatOptions) =>
    language() === "en"
      ? n.toLocaleString("en-US", options)
      : n.toLocaleString(language(), { useGrouping: "min2", ...options }),
  // 0.9 is 90% in English, 90 % in German and %90 in Turkish.
  percent: (share: number) =>
    share.toLocaleString(language(), { style: "percent" }),
  get locale() {
    return list ? language() : "en-GB";
  },
  // For the tutor. English needs no word, because it follows the learner anyway.
  get wish() {
    return list
      ? `\n\nThe learner uses the app in ${called(language(), "en")}. Write everything they read in this language, unless they wrote their goal or their question in another one. Material in another language stays the source, but you teach in theirs. Name technical terms as people in this field do in that language, and add the English term in brackets once if they will meet it in books. Names of JSON fields and fixed values stay as they are.`
      : "";
  },
};
