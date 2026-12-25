// The structure of the landing page and its English words. Every other language is a
// list in site/words/, as in the app.
import de from "./words/de.mjs";
import es from "./words/es.mjs";
import fr from "./words/fr.mjs";
import tr from "./words/tr.mjs";

export const sayings = { en: null, de, es, fr, tr };
export const LANGUAGES = Object.keys(sayings);
export const LEGAL = ["en", "de"];
// English is the page itself, every other language has a folder in it.
export const folder = (language) =>
  language === LANGUAGES[0] ? "" : language + "/";
// Every language with its name in its own words.
export const called = (language) => {
  const name = new Intl.DisplayNames([language], { type: "language" });
  return name.of(language).replace(/^./u, (x) => x.toLocaleUpperCase(language));
};

// Which language somebody wants who opens the first address, the one without a language
// in it. The same rule as in app/words.ts, and the browser version next to this page
// shares what is saved. The other addresses never lead away: people pass them on, and
// search engines have to find them.
export function wanted({ languages, saved, from, base, browser }) {
  const [first, ...others] = languages;
  // Whoever comes here from the page in another language has just chosen this one.
  if (others.some((l) => from.startsWith(base + l + "/"))) return first;
  if (languages.includes(saved)) return saved;
  if (from.startsWith(base)) return first;
  return (
    browser
      .map((l) => l.slice(0, 2).toLowerCase())
      .find((l) => languages.includes(l)) || first
  );
}
// Runs before anything is painted, so nobody sees the wrong language first.
const LEAD = `<script>{
let saved = "";
try { saved = localStorage.getItem("lemmahop-language") } catch {}
const language = (${wanted})({
  languages: ${JSON.stringify(LANGUAGES)},
  saved,
  from: document.referrer,
  base: new URL(".", location).href,
  browser: navigator.languages,
});
if (language !== "${LANGUAGES[0]}")
  location.replace(language + "/" + location.search + location.hash);
}</script>`;

export function page({ language, repo, site, root, operator, say }) {
  const t = (text, value = "") => {
      say?.(text);
      const list = sayings[language];
      if (list && !list.page[text]) throw Error(`${language}: ${text}`);
      return (list ? list.page[text] : text).replace("{}", () => value);
    },
    source = `https://github.com/${repo}`,
    file = (name) => `${source}/releases/latest/download/Lemmahop-${name}`,
    app = `${root}app/`,
    study = (authors, url) => `<a href="${url}">${authors}</a>`,
    picture = (name, width, height, alt) =>
      `<img src="${root}pictures/${name}.${language}.webp" width="${width}" height="${height}" loading="lazy" alt="${alt}">`,
    name = "Lemmahop",
    // The imprint is in English and German only, see legal.mjs.
    legal = LEGAL.includes(language) ? "imprint/" : root + "imprint/",
    title = t("Lemmahop: learn something and still know it next month"),
    about = t(
      "Tell Lemmahop what you want to learn, and an AI tutor writes you a course of five-minute lessons. Later it asks you about them again, before you forget. Free and open source.",
    );
  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${language === LANGUAGES[0] ? LEAD : ""}
<title>${title}</title>
<meta name="description" content="${about}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${about}">
<meta property="og:image" content="${site}pictures/card.${language}.jpg">
<link rel="icon" href="${root}app/lemmahop.png">
${LANGUAGES.map((l) => `<link rel="alternate" hreflang="${l}" href="${site}${folder(l)}">`).join("\n")}
<link rel="alternate" hreflang="x-default" href="${site}">
<link rel="stylesheet" href="${root}site.css">
</head>
<body>
<a class="skip" href="#main">${t("Skip to the content")}</a>
<div class="hero">
<canvas id="lake" aria-hidden="true"></canvas>
<header>
  <a class="brand" href="${root}${folder(language)}"><img src="${root}app/lemmahop.png" width="36" height="36" alt="">${name}</a>
  <nav aria-label="${t("Page")}">
    <a href="#how">${t("How it works")}</a>
    <a href="#research">${t("Research")}</a>
    <a href="#download">${t("Download")}</a>
  </nav>
  <nav class="languages" aria-label="${t("Language")}">
    <details>
      <summary>${called(language)}</summary>
      <div>${LANGUAGES.map(
        (l) =>
          `<a href="${root}${folder(l)}" lang="${l}" hreflang="${l}"${l === language ? ' aria-current="true"' : ""}>${called(l)}</a>`,
      ).join("")}</div>
    </details>
  </nav>
</header>
<div class="opening">
  <div class="promise">
    <h1>${t("Learn something and still know it next month")}</h1>
    <p>${t(
      "Tell Lemmahop what you want to learn, and an AI tutor writes you a course of five-minute lessons. You mostly answer questions, and the app asks you again later, shortly before you’d have forgotten.",
    )}</p>
    <p class="actions">
      <a class="primary" id="get" href="#download">${t("Download")}</a>
      <a class="second" data-app href="${app}">${t("Try it in the browser")}</a>
    </p>
  </div>
  <section class="play" id="play" aria-label="${t("A lesson in one minute")}" aria-live="polite">
    <p class="kind">${t("Here’s a question to try. Just take a guess.")}</p>
    <p class="ask">${t("Tom reads a chapter twice. Nora reads it once, closes the book and writes down what she remembers. Who knows more a week later?")}</p>
    <noscript>${t("It’s Nora. What you pull out of your own memory stays there longer. The app is full of questions like this one.")}</noscript>
  </section>
</div>
</div>

<main id="main">
<section class="band path" id="how">
  <div class="words">
    <h2>${t("Start with a question or your own slides")}</h2>
    <p>${t(
      "Type something like “How do vaccines work?”, or drop in the slides and exercise sheets from your course. Pip, your tutor, turns it into small lessons that build on each other.",
    )}</p>
    <p>${t(
      "If you already know part of it, you can answer a few hard questions first and skip those lessons. When a lesson is too easy or too hard, you tell Pip with one tap, and the next ones are written to match.",
    )}</p>
    <p>${t(
      "You can also enter the date of an exam and see how much you would still know on that day.",
    )}</p>
  </div>
  <figure>${picture("map", 1200, 860, t("A course as a map: islands of lessons joined by stepping stones, from “Your body’s guards” to “Read a vaccine study”."))}</figure>
</section>

<section class="band doing">
  <figure>${picture("code", 1100, 1222, t("A lesson in which you write a Python function. Three of four hidden tests pass, and the first one that fails is shown."))}</figure>
  <div class="words">
    <h2>${t("In a lesson, you do most of the work")}</h2>
    <p>${t(
      "The explanations are short. In between you guess, calculate, sort things, draw, write code, or move a slider and watch what changes. If you get something wrong, the reply is about the mistake you made.",
    )}</p>
    <ul>
      <li>${t("You can write Python, JavaScript and Rust right in the lesson, and hidden tests check your code.")}</li>
      <li>${t("If you’re stuck, ask Pip. It sees the question you’re on and helps you with the next step.")}</li>
      <li>${t("At the end of a course you can use what you learned for a small project of your own.")}</li>
    </ul>
  </div>
</section>

<section class="fade">
  <div class="band">
    <h2>${t("You get asked again before you forget")}</h2>
    <p>${t(
      "Everyone forgets things, that’s normal. But if someone asks you about an idea shortly before it’s gone, it stays with you much longer than the first time. Lemmahop works out when that is, separately for every idea in your course.",
    )}</p>
    <div id="curve">
      <label for="recalls">${t("Short reviews")} <output id="count">0</output></label>
      <input type="range" id="recalls" min="0" max="3" step="1" value="0">
      <svg role="img" aria-label="${t("How likely you still know one idea during four months")}"></svg>
      <p id="outcome" aria-live="polite"></p>
    </div>
    <small>${t("Calculated for one idea of medium difficulty, with the memory model that also plans your reviews in the app (FSRS).")}</small>
  </div>
</section>

<section class="teach">
  <div class="band">
    <div class="words">
      <h2>${t("At the end you explain it to a rabbit")}</h2>
      <p>${t(
        "Her name is Lemma, she’s curious, and she knows nothing about your topic. If you can explain it so that she gets it, you’ve understood it yourself. She asks about whatever you leave out, so you notice the gaps before the exam.",
      )}</p>
      <p>${t("When you finish a course, you get a certificate that lists what you can do.")}</p>
    </div>
    <div class="talk" aria-label="${t("An example conversation")}">
      <p class="you">${t("A vaccine shows your body what the virus looks like without giving you the disease.")}</p>
      <p class="lemma"><span data-face="lemma"></span>${t("Oh! But if the virus was never really there, how does the body still recognise it a year later?")}</p>
      <p class="you">${t("Some cells stick around and remember it, so they’re ready when the real one comes.")}</p>
      <p class="lemma"><span data-face="lemma"></span>${t("So the shot is like a fire drill for the body!")}</p>
    </div>
  </div>
</section>

<section class="band research" id="research">
  <h2>${t("What the research says")}</h2>
  <ul>
    <li><h3>${t("Answering from memory")}</h3>
      <p>${t("Many classroom studies have compared this with reading the same thing again, and people who answer from memory do better in later tests. In the experiment from the top of this page it was 56% against 42% after a week.")}</p>
      ${study("Yang and others, 2021".replace("and others", t("and others")), "https://gwern.net/doc/psychology/spaced-repetition/2021-yang.pdf")}, ${study("Roediger & Karpicke, 2006", "https://doi.org/10.1111/j.1467-9280.2006.01693.x")}</li>
    <li><h3>${t("Leaving time in between")}</h3>
      <p>${t("In one experiment, more than 1,300 people learned odd facts. The longer they had to remember them, the longer the best break before the review.")}</p>
      ${study("Cepeda and others, 2008".replace("and others", t("and others")), "https://www.yorku.ca/ncepeda/publications/CVRWP2008.pdf")}</li>
    <li><h3>${t("Guessing before you know")}</h3>
      <p>${t("If you guess before you get the explanation, you remember that point better later on. It works even when the guess was wrong.")}</p>
      ${study("St. Hilaire, Chan & Ahn, 2024", "https://doi.org/10.3758/s13423-023-02353-8")}</li>
    <li><h3>${t("How much you think you learned")}</h3>
      <p>${t("Students in physics courses felt they learned more from a good lecture. When they were tested, the ones who had solved problems themselves had learned more.")}</p>
      ${study("Deslauriers and others, 2019".replace("and others", t("and others")), "https://doi.org/10.1073/pnas.1821936116")}</li>
  </ul>
  <p class="limits">${t(
    'These studies come from other settings. How much people learn with Lemmahop itself hasn’t been measured yet. <a href="{}">All sources and their limits</a>',
    source + "/blob/main/docs/research.md",
  )}</p>
</section>

<section class="band chat">
  <h2>${t("Why not just ask a chatbot?")}</h2>
  <p>${t(
    "You can, and it will explain things well. But it won’t plan a course for you on its own, make you try things yourself, or ask you next week whether you still know them. Lemmahop does that, with the same AI behind it.",
  )}</p>
  <dl>
    <div><dt>${t("Which AI it uses")}</dt><dd>${t("You can use the ChatGPT plan you already have, pay as you go, or run a model on your own computer. Claude Code and your own API key work too. The three courses that come with the app don’t need an AI.")}</dd></div>
    <div><dt>${t("Where your courses are")}</dt><dd>${t("They stay on your computer, and you don’t need an account. There are no ads. If you use several computers, you can sync them, and the data is encrypted.")}</dd></div>
    <div><dt>${t("How much time it takes")}</dt><dd>${t("Ten minutes is enough, and nothing happens if you miss a day. There’s no streak to lose and no leaderboard.")}</dd></div>
  </dl>
</section>

<section class="get" id="download">
  <div class="band">
    <h2>${t("Download Lemmahop")}</h2>
    <p>${t("It’s free and open source (AGPL 3.0). The app asks you before it installs an update.")}</p>
    <ul class="systems">
      <li data-system="windows"><h3>Windows</h3><a class="primary" href="${file("Windows.exe")}">${t("Download for Windows")}</a>
        <p>${t("Windows doesn’t know the app yet and will probably warn you. Choose “More info” and then “Run anyway”.")}</p></li>
      <li data-system="mac"><h3>macOS</h3><a class="primary" href="${file("macOS.dmg")}">${t("Download for Mac")}</a>
        <p>${t("Works on Apple and Intel Macs. Open it once, then allow it in the System Settings under Privacy & Security.")}</p></li>
      <li data-system="linux"><h3>Linux</h3><a class="primary" href="${file("Linux-x86_64.AppImage")}">${t("Download the AppImage")}</a>
        <p>${t("Or")} <a href="${file("Linux-x86_64.deb")}">deb</a>, <a href="${file("Linux-x86_64.rpm")}">rpm</a>. ARM: <a href="${file("Linux-arm64.AppImage")}">AppImage</a>, <a href="${file("Linux-arm64.deb")}">deb</a>, <a href="${file("Linux-arm64.rpm")}">rpm</a>.</p></li>
    </ul>
    <p>${t(
      'If you only want to look around, <a data-app href="{}">the browser version</a> starts with a short course about the app. Pip needs an API key there.',
      app,
    )}</p>
  </div>
  <footer class="band">
    <a href="${source}">${t("Source code")}</a>
    <a href="${source}/releases">${t("All versions")}</a>
    <a href="${source}/issues">${t("Report a problem")}</a>
    <a href="${source}/blob/main/LICENSE">${t("Licence")}</a>
    <a href="${app}build/THIRD_PARTY.txt">${t("Third-party licences")}</a>
    ${
      operator
        ? `<a href="${legal}">${t("Imprint")}</a>
    <a href="${legal}#privacy">${t("Privacy")}</a>`
        : ""
    }
  </footer>
</section>
</main>
${language === LANGUAGES[0] ? "" : `<script type="application/json" id="words">${JSON.stringify(sayings[language].play).replaceAll("<", "\\u003c")}</script>`}
<script src="${root}site.js"></script>
</body>
</html>
`;
}
