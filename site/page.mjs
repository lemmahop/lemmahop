// The words and the structure of the landing page, English and German side by side.
export const LANGUAGES = ["en", "de"];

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

export function page({ language, repo, site, root, operator }) {
  const t = (en, de) => (language === "de" ? de : en),
    source = `https://github.com/${repo}`,
    file = (name) => `${source}/releases/latest/download/Lemmahop-${name}`,
    app = `${root}app/`,
    study = (authors, url) => `<a href="${url}">${authors}</a>`,
    picture = (name, width, height, alt) =>
      `<img src="${root}pictures/${name}.${language}.webp" width="${width}" height="${height}" loading="lazy" alt="${alt}">`,
    name = "Lemmahop",
    title = t(
      "Lemmahop: learn something and still know it next month",
      "Lemmahop: etwas lernen und es nächsten Monat noch wissen",
    ),
    about = t(
      "Tell Lemmahop what you want to learn, and an AI tutor writes you a course of five-minute lessons. Later it asks you about them again, before you forget. Free and open source.",
      "Sag Lemmahop, was du lernen willst, und ein KI-Tutor schreibt dir einen Kurs aus Fünf-Minuten-Lektionen. Später fragt dich die App wieder danach, bevor du es vergisst. Kostenlos und quelloffen.",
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
<link rel="alternate" hreflang="en" href="${site}">
<link rel="alternate" hreflang="de" href="${site}de/">
<link rel="alternate" hreflang="x-default" href="${site}">
<link rel="stylesheet" href="${root}site.css">
</head>
<body>
<a class="skip" href="#main">${t("Skip to the content", "Zum Inhalt")}</a>
<div class="hero">
<canvas id="lake" aria-hidden="true"></canvas>
<header>
  <a class="brand" href="${root}${language === "de" ? "de/" : ""}"><img src="${root}app/lemmahop.png" width="36" height="36" alt="">${name}</a>
  <nav aria-label="${t("Page", "Seite")}">
    <a href="#how">${t("How it works", "So geht’s")}</a>
    <a href="#research">${t("Research", "Forschung")}</a>
    <a href="#download">Download</a>
    ${
      language === "de"
        ? `<a href="../" lang="en" hreflang="en">English</a>`
        : `<a href="de/" lang="de" hreflang="de">Deutsch</a>`
    }
  </nav>
</header>
<div class="opening">
  <div class="promise">
    <h1>${t("Learn something and still know it next month", "Etwas lernen und es nächsten Monat noch wissen")}</h1>
    <p>${t(
      "Tell Lemmahop what you want to learn, and an AI tutor writes you a course of five-minute lessons. You mostly answer questions, and the app asks you again later, shortly before you’d have forgotten.",
      "Sag Lemmahop, was du lernen willst, und ein KI-Tutor schreibt dir einen Kurs aus Fünf-Minuten-Lektionen. Darin beantwortest du vor allem Fragen, und später fragt dich die App noch einmal, kurz bevor du es vergessen hättest.",
    )}</p>
    <p class="actions">
      <a class="primary" id="get" href="#download">Download</a>
      <a class="second" data-app href="${app}">${t("Try it in the browser", "Im Browser ausprobieren")}</a>
    </p>
  </div>
  <section class="play" id="play" aria-label="${t("A lesson in one minute", "Eine Lektion in einer Minute")}" aria-live="polite">
    <p class="kind">${t("Here’s a question to try. Just take a guess.", "Hier ist eine Frage zum Ausprobieren. Rate einfach mal.")}</p>
    <p class="ask">${t("Tom reads a chapter twice. Nora reads it once, closes the book and writes down what she remembers. Who knows more a week later?", "Tom liest ein Kapitel zweimal. Nora liest es einmal, klappt das Buch zu und schreibt auf, was sie noch weiß. Wer weiß nach einer Woche mehr?")}</p>
    <noscript>${t("It’s Nora. What you pull out of your own memory stays there longer. The app is full of questions like this one.", "Es ist Nora. Was man selbst aus dem Gedächtnis holt, bleibt länger da. In der App gibt es viele solche Fragen.")}</noscript>
  </section>
</div>
</div>

<main id="main">
<section class="band path" id="how">
  <div class="words">
    <h2>${t("Start with a question or your own slides", "Fang mit einer Frage oder deinen Folien an")}</h2>
    <p>${t(
      "Type something like “How do vaccines work?”, or drop in the slides and exercise sheets from your course. Pip, your tutor, turns it into small lessons that build on each other.",
      "Tipp zum Beispiel „Wie wirken Impfungen?“ ein, oder leg die Folien und Übungsblätter aus deinem Kurs ab. Pip, dein Tutor, macht daraus kleine Lektionen, die aufeinander aufbauen.",
    )}</p>
    <p>${t(
      "If you already know part of it, you can answer a few hard questions first and skip those lessons. When a lesson is too easy or too hard, you tell Pip with one tap, and the next ones are written to match.",
      "Wenn du einen Teil schon kannst, beantwortest du vorher ein paar schwere Fragen und überspringst diese Lektionen. Ist dir eine Lektion zu leicht oder zu schwer, tippst du das an, und Pip schreibt die nächsten passend dazu.",
    )}</p>
    <p>${t(
      "You can also enter the date of an exam and see how much you would still know on that day.",
      "Du kannst auch das Datum einer Prüfung eintragen. Dann siehst du, wie viel du an dem Tag noch wüsstest.",
    )}</p>
  </div>
  <figure>${picture("map", 1200, 860, t("A course as a map: islands of lessons joined by stepping stones, from “Your body’s guards” to “Read a vaccine study”.", "Ein Kurs als Karte: Inseln mit Lektionen, verbunden durch Trittsteine, von „Die Wächter deines Körpers“ bis „Eine Impfstudie lesen“."))}</figure>
</section>

<section class="band doing">
  <figure>${picture("code", 1100, 1222, t("A lesson in which you write a Python function. Three of four hidden tests pass, and the first one that fails is shown.", "Eine Lektion, in der du eine Python-Funktion schreibst. Drei von vier versteckten Tests laufen durch, und der erste, der scheitert, wird angezeigt."))}</figure>
  <div class="words">
    <h2>${t("In a lesson, you do most of the work", "In einer Lektion machst du das meiste selbst")}</h2>
    <p>${t(
      "The explanations are short. In between you guess, calculate, sort things, draw, write code, or move a slider and watch what changes. If you get something wrong, the reply is about the mistake you made.",
      "Die Erklärungen sind kurz. Dazwischen rätst, rechnest, sortierst oder zeichnest du, schreibst Code oder schiebst einen Regler und schaust, was sich ändert. Wenn du falsch liegst, geht die Antwort auf genau deinen Fehler ein.",
    )}</p>
    <ul>
      <li>${t("You can write Python, JavaScript and Rust right in the lesson, and hidden tests check your code.", "Python, JavaScript und Rust schreibst du direkt in der Lektion, und versteckte Tests prüfen deinen Code.")}</li>
      <li>${t("If you’re stuck, ask Pip. It sees the question you’re on and helps you with the next step.", "Wenn du feststeckst, frag Pip. Pip sieht, an welcher Frage du sitzt, und hilft dir beim nächsten Schritt.")}</li>
      <li>${t("At the end of a course you can use what you learned for a small project of your own.", "Am Ende eines Kurses kannst du mit dem Gelernten ein kleines eigenes Projekt machen.")}</li>
    </ul>
  </div>
</section>

<section class="fade">
  <div class="band">
    <h2>${t("You get asked again before you forget", "Bevor du es vergisst, wirst du noch mal gefragt")}</h2>
    <p>${t(
      "Everyone forgets things, that’s normal. But if someone asks you about an idea shortly before it’s gone, it stays with you much longer than the first time. Lemmahop works out when that is, separately for every idea in your course.",
      "Dass man Dinge vergisst, ist normal. Wenn dich aber kurz vorher jemand danach fragt, bleibt die Idee viel länger hängen als beim ersten Mal. Wann das ist, rechnet Lemmahop für jede Idee in deinem Kurs einzeln aus.",
    )}</p>
    <div id="curve">
      <label for="recalls">${t("Short reviews", "Kurze Wiederholungen")} <output id="count">0</output></label>
      <input type="range" id="recalls" min="0" max="3" step="1" value="0">
      <svg role="img" aria-label="${t("How likely you still know one idea during four months", "Wie wahrscheinlich du eine Idee in vier Monaten noch weißt")}"></svg>
      <p id="outcome" aria-live="polite"></p>
    </div>
    <small>${t("Calculated for one idea of medium difficulty, with the memory model that also plans your reviews in the app (FSRS).", "Berechnet für eine mittelschwere Idee mit dem Gedächtnismodell, das auch in der App deine Wiederholungen plant (FSRS).")}</small>
  </div>
</section>

<section class="teach">
  <div class="band">
    <div class="words">
      <h2>${t("At the end you explain it to a rabbit", "Am Ende erklärst du es einem Hasen")}</h2>
      <p>${t(
        "Her name is Lemma, she’s curious, and she knows nothing about your topic. If you can explain it so that she gets it, you’ve understood it yourself. She asks about whatever you leave out, so you notice the gaps before the exam.",
        "Der Hase heißt Lemma, ist neugierig und hat von deinem Thema keine Ahnung. Wenn du es so erklären kannst, dass Lemma mitkommt, hast du es selbst verstanden. Lässt du etwas aus, fragt Lemma nach, und du merkst noch vor der Prüfung, wo etwas fehlt.",
      )}</p>
      <p>${t("When you finish a course, you get a certificate that lists what you can do.", "Wenn du einen Kurs abschließt, bekommst du ein Zertifikat, auf dem steht, was du kannst.")}</p>
    </div>
    <div class="talk" aria-label="${t("An example conversation", "Ein Beispielgespräch")}">
      <p class="you">${t("A vaccine shows your body what the virus looks like without giving you the disease.", "Eine Impfung zeigt deinem Körper, wie das Virus aussieht, ohne dass du die Krankheit bekommst.")}</p>
      <p class="lemma"><span data-face="lemma"></span>${t("Oh! But if the virus was never really there, how does the body still recognise it a year later?", "Oh! Aber das Virus war doch nie richtig da. Woher kennt der Körper es dann ein Jahr später noch?")}</p>
      <p class="you">${t("Some cells stick around and remember it, so they’re ready when the real one comes.", "Manche Zellen bleiben da und merken es sich. Wenn dann das echte kommt, sind sie bereit.")}</p>
      <p class="lemma"><span data-face="lemma"></span>${t("So the shot is like a fire drill for the body!", "Ach so, die Spritze ist wie ein Probealarm für den Körper!")}</p>
    </div>
  </div>
</section>

<section class="band research" id="research">
  <h2>${t("What the research says", "Was die Forschung dazu sagt")}</h2>
  <ul>
    <li><h3>${t("Answering from memory", "Aus dem Gedächtnis antworten")}</h3>
      <p>${t("Many classroom studies have compared this with reading the same thing again, and people who answer from memory do better in later tests. In the experiment from the top of this page it was 56% against 42% after a week.", "Viele Studien im Unterricht haben das mit erneutem Lesen verglichen. Wer aus dem Gedächtnis antwortet, schneidet in späteren Tests besser ab. Im Experiment vom Anfang dieser Seite waren es nach einer Woche 56 % gegen 42 %.")}</p>
      ${study("Yang and others, 2021".replace("and others", t("and others", "und andere")), "https://gwern.net/doc/psychology/spaced-repetition/2021-yang.pdf")}, ${study("Roediger & Karpicke, 2006", "https://doi.org/10.1111/j.1467-9280.2006.01693.x")}</li>
    <li><h3>${t("Leaving time in between", "Mit Pausen wiederholen")}</h3>
      <p>${t("In one experiment, more than 1,300 people learned odd facts. The longer they had to remember them, the longer the best break before the review.", "In einem Experiment lernten mehr als 1.300 Menschen kuriose Fakten. Je länger sie sie behalten sollten, desto länger war auch die beste Pause bis zur Wiederholung.")}</p>
      ${study("Cepeda and others, 2008".replace("and others", t("and others", "und andere")), "https://www.yorku.ca/ncepeda/publications/CVRWP2008.pdf")}</li>
    <li><h3>${t("Guessing before you know", "Raten, bevor man es weiß")}</h3>
      <p>${t("If you guess before you get the explanation, you remember that point better later on. It works even when the guess was wrong.", "Wer vor der Erklärung rät, kann sich später besser an genau diesen Punkt erinnern. Das klappt auch, wenn die Vermutung falsch war.")}</p>
      ${study("St. Hilaire, Chan & Ahn, 2024", "https://doi.org/10.3758/s13423-023-02353-8")}</li>
    <li><h3>${t("How much you think you learned", "Wie viel man gelernt zu haben glaubt")}</h3>
      <p>${t("Students in physics courses felt they learned more from a good lecture. When they were tested, the ones who had solved problems themselves had learned more.", "Studierende in Physikkursen hatten das Gefühl, bei einer guten Vorlesung mehr zu lernen. Im Test hatten dann die mehr gelernt, die selbst Aufgaben gelöst hatten.")}</p>
      ${study("Deslauriers and others, 2019".replace("and others", t("and others", "und andere")), "https://doi.org/10.1073/pnas.1821936116")}</li>
  </ul>
  <p class="limits">${t(
    `These studies come from other settings. How much people learn with Lemmahop itself hasn’t been measured yet. <a href="${source}/blob/main/docs/research.md">All sources and their limits</a>`,
    `Diese Studien stammen aus anderen Zusammenhängen. Wie viel man mit Lemmahop selbst lernt, hat noch niemand gemessen. <a href="${source}/blob/main/docs/research.md">Alle Quellen und ihre Grenzen</a> (Englisch)`,
  )}</p>
</section>

<section class="band chat">
  <h2>${t("Why not just ask a chatbot?", "Warum nicht einfach einen Chatbot fragen?")}</h2>
  <p>${t(
    "You can, and it will explain things well. But it won’t plan a course for you on its own, make you try things yourself, or ask you next week whether you still know them. Lemmahop does that, with the same AI behind it.",
    "Kannst du machen, und er wird es dir gut erklären. Von sich aus plant er dir aber keinen Kurs, lässt dich nicht selbst probieren und fragt nächste Woche nicht nach, ob du es noch weißt. Das macht Lemmahop, mit derselben KI dahinter.",
  )}</p>
  <dl>
    <div><dt>${t("Which AI it uses", "Welche KI dahintersteckt")}</dt><dd>${t("You can use the ChatGPT plan you already have, pay as you go, or run a model on your own computer. Claude Code and your own API key work too. The three courses that come with the app don’t need an AI.", "Du kannst dein ChatGPT-Abo nehmen, nach Verbrauch zahlen oder ein Modell auf deinem eigenen Computer laufen lassen. Claude Code und ein eigener API-Schlüssel gehen auch. Die drei Kurse, die schon dabei sind, brauchen keine KI.")}</dd></div>
    <div><dt>${t("Where your courses are", "Wo deine Kurse liegen")}</dt><dd>${t("They stay on your computer, and you don’t need an account. There are no ads. If you use several computers, you can sync them, and the data is encrypted.", "Sie bleiben auf deinem Computer, und du brauchst kein Konto. Werbung gibt es nicht. Wenn du mehrere Computer hast, kannst du sie verschlüsselt abgleichen.")}</dd></div>
    <div><dt>${t("How much time it takes", "Wie viel Zeit du brauchst")}</dt><dd>${t("Ten minutes is enough, and nothing happens if you miss a day. There’s no streak to lose and no leaderboard.", "Zehn Minuten reichen, und wenn du mal einen Tag auslässt, passiert nichts. Es gibt keine Serie, die du verlieren könntest, und keine Rangliste.")}</dd></div>
  </dl>
</section>

<section class="get" id="download">
  <div class="band">
    <h2>${t("Download Lemmahop", "Lemmahop herunterladen")}</h2>
    <p>${t("It’s free and open source (AGPL 3.0). The app asks you before it installs an update.", "Lemmahop ist kostenlos und quelloffen (AGPL 3.0). Bevor die App ein Update installiert, fragt sie dich.")}</p>
    <ul class="systems">
      <li data-system="windows"><h3>Windows</h3><a class="primary" href="${file("Windows.exe")}">${t("Download for Windows", "Für Windows herunterladen")}</a>
        <p>${t("Windows doesn’t know the app yet and will probably warn you. Choose “More info” and then “Run anyway”.", "Windows kennt die App noch nicht und warnt dich wahrscheinlich. Klick auf „Weitere Informationen“ und dann auf „Trotzdem ausführen“.")}</p></li>
      <li data-system="mac"><h3>macOS</h3><a class="primary" href="${file("macOS.dmg")}">${t("Download for Mac", "Für den Mac herunterladen")}</a>
        <p>${t("Works on Apple and Intel Macs. Open it once, then allow it in the System Settings under Privacy & Security.", "Läuft auf Macs mit Apple- und Intel-Chip. Öffne die App einmal und erlaube sie dann in den Systemeinstellungen unter „Datenschutz & Sicherheit“.")}</p></li>
      <li data-system="linux"><h3>Linux</h3><a class="primary" href="${file("Linux-x86_64.AppImage")}">${t("Download the AppImage", "AppImage herunterladen")}</a>
        <p>${t("Or", "Oder")} <a href="${file("Linux-x86_64.deb")}">deb</a>, <a href="${file("Linux-x86_64.rpm")}">rpm</a>. ARM: <a href="${file("Linux-arm64.AppImage")}">AppImage</a>, <a href="${file("Linux-arm64.deb")}">deb</a>, <a href="${file("Linux-arm64.rpm")}">rpm</a>.</p></li>
    </ul>
    <p>${t(
      `If you only want to look around, <a data-app href="${app}">the browser version</a> starts with a short course about the app. Pip needs an API key there.`,
      `Wenn du dich nur umsehen willst: <a data-app href="${app}">Die Version im Browser</a> beginnt mit einem kurzen Kurs über die App. Pip braucht dort einen API-Schlüssel.`,
    )}</p>
  </div>
  <footer class="band">
    <a href="${source}">${t("Source code", "Quellcode")}</a>
    <a href="${source}/releases">${t("All versions", "Alle Versionen")}</a>
    <a href="${source}/issues">${t("Report a problem", "Problem melden")}</a>
    <a href="${source}/blob/main/LICENSE">${t("Licence", "Lizenz")}</a>
    <a href="${app}build/THIRD_PARTY.txt">${t("Third-party licences", "Lizenzen Dritter")}</a>
    ${
      operator
        ? `<a href="imprint/">${t("Imprint", "Impressum")}</a>
    <a href="imprint/#privacy">${t("Privacy", "Datenschutz")}</a>`
        : ""
    }
  </footer>
</section>
</main>
<script src="${root}site.js"></script>
</body>
</html>
`;
}
