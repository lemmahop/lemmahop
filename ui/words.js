// The language of the app. English is written in the code. Every other language is a
// file in ui/words/ that lists the English text with its translation, so a missing
// line shows up in English and breaks nothing.
//
// h() translates plain text by itself. Text with values in it says tr`…`, and its
// line in the list has {} for each value, or {1} {2} if their order changes.
window.Words = (() => {
  const KEY = "lemmahop-language",
    lists = { en: null };
  // A new installation speaks the language of the computer, if there is a list for
  // it. Whoever used the app before there was a choice keeps English.
  let own = "",
    wanted = [];
  try {
    own = localStorage.getItem(KEY) || "";
    if (!own && !localStorage.length)
      wanted = navigator.languages.map((l) => l.slice(0, 2).toLowerCase());
  } catch {}
  let list = null;
  function keep() {
    try {
      localStorage.setItem(KEY, own);
    } catch {}
  }
  const add = (language, words) => {
    lists[language] = words;
    if (!own && wanted.find((l) => l in lists || l === "en") === language) {
      own = language;
      keep();
    }
    if (language === own) list = words;
  };
  const called = (language, by) =>
    new Intl.DisplayNames([by], { type: "language" }).of(language);
  // The list, with every language in its own words.
  const choice = (more) => {
    const select = h(
      "select",
      { "aria-label": "Language", ...more },
      Object.keys(lists).map((l) => new Option(called(l, l), l)),
    );
    select.value = language();
    // Every page is drawn anew. Nothing is lost, because all of it is saved.
    select.onchange = () => {
      own = select.value;
      keep();
      location.reload();
    };
    return select;
  };
  const language = () => (own in lists ? own : "en");
  function word(text) {
    const plain = text.trim(),
      other = plain && Object.hasOwn(list, plain) ? list[plain] : "";
    return other ? text.replace(plain, () => other) : text;
  }
  const one = (x) => (list && typeof x === "string" ? word(x) : x);
  function tr(text, ...values) {
    if (!Array.isArray(text)) return one(text);
    const all = values.map(one),
      form = list?.[text.join("{}").trim()];
    if (!form)
      return text.reduce((s, part, i) => s + String(all[i - 1] ?? "") + part);
    let at = 0;
    return (
      text[0].match(/^\s*/)[0] +
      form.replace(/\{(\d?)\}/g, (_, n) =>
        String(all[n ? n - 1 : at++] ?? ""),
      ) +
      text.at(-1).match(/\s*$/)[0]
    );
  }
  // Text that stands in HTML: the page itself and a few dialogs.
  const NAMES = ["title", "placeholder", "aria-label", "alt"];
  function page(root) {
    if (!list) return root;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node; (node = walk.nextNode());)
      if (!/^(SCRIPT|STYLE)$/.test(node.parentNode.tagName)) {
        const flat = node.data.replace(/\s+/g, " ");
        if (word(flat) !== flat) node.data = word(flat);
      }
    for (const el of root.querySelectorAll("[" + NAMES.join("],[") + "]"))
      for (const name of NAMES)
        if (el.hasAttribute(name))
          el.setAttribute(name, one(el.getAttribute(name)));
    return root;
  }
  window.tr = tr;
  return {
    add,
    page,
    choice,
    names: NAMES,
    get language() {
      return language();
    },
    // Dates look as they do in the language of the app.
    // 1,591.5 in English and 1591,5 in German, where 1.591 could also mean 1,591.
    number: (n, options) =>
      language() === "en"
        ? n.toLocaleString("en-US", options)
        : n.toLocaleString(language(), { useGrouping: "min2", ...options }),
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
})();
