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
      "Lemmahop: understand anything, still know it next month",
      "Lemmahop: lern, was du willst, und weiß es nächsten Monat noch",
    ),
    about = t(
      "Say what you want to learn. Lemmahop turns it into five-minute lessons that make you think, and brings every idea back just before you forget it. Free and open source.",
      "Sag, was du lernen willst. Lemmahop macht daraus Fünf-Minuten-Lektionen, bei denen du selbst denkst, und bringt jede Idee zurück, kurz bevor du sie vergisst. Kostenlos und quelloffen.",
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
    <a href="#how">${t("How you learn", "So lernst du")}</a>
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
    <h1>${t("Understand anything. Still know it next month.", "Lern, was du willst. Und weiß es nächsten Monat noch.")}</h1>
    <p>${t(
      "Say what you want to learn. An AI tutor turns it into five-minute lessons that make you think, and brings every idea back just before you forget it.",
      "Sag, was du lernen willst. Ein KI-Tutor macht daraus Fünf-Minuten-Lektionen, bei denen du selbst denkst, und bringt jede Idee zurück, kurz bevor du sie vergisst.",
    )}</p>
    <p class="actions">
      <a class="primary" id="get" href="#download">Download</a>
      <a class="second" data-app href="${app}">${t("Try it in the browser", "Im Browser ausprobieren")}</a>
    </p>
  </div>
  <section class="play" id="play" aria-label="${t("A lesson in one minute", "Eine Lektion in einer Minute")}" aria-live="polite">
    <p class="kind">${t("Try it. First a guess.", "Probier es. Erst eine Vermutung.")}</p>
    <p class="ask">${t("Tom reads a chapter twice. Nora reads it once, closes the book and writes down what she still knows. Who remembers more a week later?", "Tom liest ein Kapitel zweimal. Nora liest es einmal, klappt das Buch zu und schreibt auf, was sie noch weiß. Wer weiß nach einer Woche mehr?")}</p>
    <noscript>${t("Nora. Getting it out of your head makes a memory last. The app is full of questions like this one.", "Nora. Etwas aus dem Kopf zu holen, macht die Erinnerung haltbar. Die App ist voller solcher Fragen.")}</noscript>
  </section>
</div>
</div>

<main id="main">
<section class="band path" id="how">
  <div class="words">
    <h2>${t("Your goal becomes a path", "Aus deinem Ziel wird ein Weg")}</h2>
    <p>${t(
      "Type “How do vaccines work?”, or drop in the slides and exercise sheets of your course. Pip, your tutor, breaks the goal into small skills that build on each other.",
      "Tipp „Wie wirken Impfungen?“ oder leg die Folien und Übungsblätter deines Kurses ab. Pip, dein Tutor, zerlegt das Ziel in kleine Fähigkeiten, die aufeinander aufbauen.",
    )}</p>
    <ul>
      <li><strong>${t("Skip what you know.", "Überspring, was du kannst.")}</strong> ${t("A few hard questions find the place where it gets new for you.", "Ein paar schwere Fragen finden die Stelle, ab der es für dich neu wird.")}</li>
      <li><strong>${t("The path moves with you.", "Der Weg passt sich an.")}</strong> ${t("Too easy? Too hard? One tap, and the next lessons are written differently.", "Zu leicht? Zu schwer? Ein Tippen, und die nächsten Lektionen werden anders geschrieben.")}</li>
      <li><strong>${t("With a date, if you have one.", "Mit Termin, wenn du einen hast.")}</strong> ${t("You see what you would still know on the day of the exam.", "Du siehst, was du am Tag der Prüfung noch wüsstest.")}</li>
    </ul>
  </div>
  <figure>${picture("map", 1200, 860, t("A course as a map: islands of lessons joined by stepping stones, from “Your body’s guards” to “Read a vaccine study”.", "Ein Kurs als Karte: Inseln mit Lektionen, verbunden durch Trittsteine, von „Die Wächter deines Körpers“ bis „Eine Impfstudie lesen“."))}</figure>
</section>

<section class="band doing">
  <figure>${picture("code", 1100, 1222, t("A lesson in which you write a Python function. Three of four hidden tests pass, and the first one that fails is shown.", "Eine Lektion, in der du eine Python-Funktion schreibst. Drei von vier versteckten Tests laufen durch, der erste, der scheitert, wird gezeigt."))}</figure>
  <div class="words">
    <h2>${t("You learn it by doing it", "Du lernst es, indem du es tust")}</h2>
    <p>${t(
      "A lesson never talks for long. You guess, move a slider and watch what happens, calculate, sort, draw or write code. A wrong answer gets a reply to exactly that mistake.",
      "Eine Lektion redet nie lange. Du vermutest, schiebst einen Regler und siehst, was passiert, rechnest, sortierst, zeichnest oder schreibst Code. Auf eine falsche Antwort bekommst du eine Antwort zu genau diesem Fehler.",
    )}</p>
    <ul>
      <li>${t("Python, JavaScript and Rust run right in the lesson, against hidden tests.", "Python, JavaScript und Rust laufen direkt in der Lektion, gegen versteckte Tests.")}</li>
      <li>${t("Stuck? Pip sees what you see and gives you the next thought.", "Festgefahren? Pip sieht, was du siehst, und gibt dir den nächsten Gedanken.")}</li>
      <li>${t("At the end you make something of your own with it.", "Am Ende machst du damit etwas Eigenes.")}</li>
    </ul>
  </div>
</section>

<section class="fade">
  <div class="band">
    <h2>${t("It comes back before it fades", "Es kommt zurück, bevor es verblasst")}</h2>
    <p>${t(
      "Forgetting is normal. What counts is the moment: a short question just before an idea is gone makes it last much longer than the time before. Lemmahop finds that moment for every single idea.",
      "Vergessen gehört dazu. Es kommt auf den Moment an: Eine kurze Frage, kurz bevor eine Idee weg ist, hält sie viel länger fest als beim Mal davor. Lemmahop findet diesen Moment für jede einzelne Idee.",
    )}</p>
    <div id="curve">
      <label for="recalls">${t("Short recalls", "Kurze Wiederholungen")} <output id="count">0</output></label>
      <input type="range" id="recalls" min="0" max="3" step="1" value="0">
      <svg role="img" aria-label="${t("How likely you still know one idea during four months", "Wie wahrscheinlich du eine Idee in vier Monaten noch weißt")}"></svg>
      <p id="outcome" aria-live="polite"></p>
    </div>
    <small>${t("Computed with FSRS, the memory model that plans your recalls in the app, for one idea of medium difficulty.", "Berechnet mit FSRS, dem Gedächtnismodell, das in der App deine Wiederholungen plant, für eine Idee mittlerer Schwierigkeit.")}</small>
  </div>
</section>

<section class="teach">
  <div class="band">
    <div class="words">
      <h2>${t("Then you explain it to Lemma", "Dann erklärst du es Lemma")}</h2>
      <p>${t(
        "Lemma is a rabbit who knows nothing about it and is curious about everything. Whoever can explain an idea so that Lemma gets it has understood it. If something is wrong, you find out here and not in the exam.",
        "Lemma ist ein Hase, der nichts davon weiß und auf alles neugierig ist. Wer eine Idee so erklären kann, dass Lemma sie versteht, hat sie verstanden. Wenn etwas nicht stimmt, merkst du es hier und nicht in der Prüfung.",
      )}</p>
      <p>${t("At the end of a course there is a certificate that shows what you can do.", "Am Ende eines Kurses gibt es ein Zertifikat, das zeigt, was du kannst.")}</p>
    </div>
    <div class="talk" aria-label="${t("An example conversation", "Ein Beispielgespräch")}">
      <p class="you">${t("A vaccine shows your body what the virus looks like, without the disease.", "Eine Impfung zeigt deinem Körper, wie das Virus aussieht, ohne die Krankheit.")}</p>
      <p class="lemma"><span data-face="lemma"></span>${t("Oh! But if the virus never really came, how does the body still know it a year later?", "Oh! Aber wenn das Virus nie richtig da war, woher kennt der Körper es ein Jahr später noch?")}</p>
      <p class="you">${t("Some cells stay and remember it. They are ready when the real one comes.", "Einige Zellen bleiben und merken es sich. Sie sind bereit, wenn das echte kommt.")}</p>
      <p class="lemma"><span data-face="lemma"></span>${t("So the shot is a fire drill for the body!", "Dann ist die Spritze eine Feuerübung für den Körper!")}</p>
    </div>
  </div>
</section>

<section class="band research" id="research">
  <h2>${t("Why it works better than listening", "Warum das besser wirkt als Zuhören")}</h2>
  <ul>
    <li><h3>${t("Recalling beats rereading", "Erinnern schlägt Wiederlesen")}</h3>
      <p>${t("Classroom studies compared both many times. Whoever answers from memory does better in later tests than whoever reads the same thing again. After a week it was 56 % against 42 % in the experiment above.", "Studien im Unterricht haben beides oft verglichen. Wer aus dem Gedächtnis antwortet, ist in späteren Tests besser als jemand, der dasselbe noch einmal liest. Im Versuch von oben waren es nach einer Woche 56 % gegen 42 %.")}</p>
      ${study("Yang and others, 2021".replace("and others", t("and others", "und andere")), "https://gwern.net/doc/psychology/spaced-repetition/2021-yang.pdf")}, ${study("Roediger & Karpicke, 2006", "https://doi.org/10.1111/j.1467-9280.2006.01693.x")}</li>
    <li><h3>${t("Spread out beats all at once", "Verteilt schlägt alles auf einmal")}</h3>
      <p>${t("More than 1,300 people learned odd facts. The longer they had to remember them, the longer the best pause before the review.", "Mehr als 1.300 Menschen lernten kuriose Fakten. Je länger sie sie behalten sollten, desto länger war die beste Pause vor der Wiederholung.")}</p>
      ${study("Cepeda and others, 2008".replace("and others", t("and others", "und andere")), "https://www.yorku.ca/ncepeda/publications/CVRWP2008.pdf")}</li>
    <li><h3>${t("Guess first, then find out", "Erst vermuten, dann herausfinden")}</h3>
      <p>${t("A guess before the explanation helps you remember exactly that point later, even if it was wrong.", "Eine Vermutung vor der Erklärung hilft dir, genau diesen Punkt später noch zu wissen, auch wenn sie falsch war.")}</p>
      ${study("St. Hilaire, Chan & Ahn, 2024", "https://doi.org/10.3758/s13423-023-02353-8")}</li>
    <li><h3>${t("Feeling sure is not knowing", "Sicher fühlen ist nicht wissen")}</h3>
      <p>${t("In physics courses students felt they learned more from a good lecture. The test showed the opposite: those who solved problems themselves had learned more.", "In Physikkursen glaubten Studierende, bei einer guten Vorlesung mehr zu lernen. Der Test zeigte das Gegenteil: Wer selbst Aufgaben löste, hatte mehr gelernt.")}</p>
      ${study("Deslauriers and others, 2019".replace("and others", t("and others", "und andere")), "https://doi.org/10.1073/pnas.1821936116")}</li>
  </ul>
  <p class="limits">${t(
    `Nobody has measured yet how much people learn with Lemmahop itself. <a href="${source}/blob/main/docs/research.md">All sources, and where their results end</a>`,
    `Wie viel Menschen mit Lemmahop selbst lernen, hat noch niemand gemessen. <a href="${source}/blob/main/docs/research.md">Alle Quellen, und wo ihre Ergebnisse enden</a> (Englisch)`,
  )}</p>
</section>

<section class="band chat">
  <h2>${t("Why not just ask a chat?", "Warum nicht einfach einen Chat fragen?")}</h2>
  <p>${t(
    "A chat explains well and then forgets about you. Lemmahop uses the same AI, but it plans the way, makes you try it yourself and checks next week whether it stayed.",
    "Ein Chat erklärt gut und vergisst dich danach. Lemmahop nutzt dieselbe KI, plant aber den Weg, lässt dich selbst probieren und prüft nächste Woche, ob es geblieben ist.",
  )}</p>
  <dl>
    <div><dt>${t("Your own AI", "Deine eigene KI")}</dt><dd>${t("Use the ChatGPT plan you already have, pay as you go, or run a model on your computer. Claude Code and your own key work too. The three courses inside need no AI at all.", "Nimm das ChatGPT-Abo, das du schon hast, zahl nach Verbrauch oder lass ein Modell auf deinem Computer laufen. Claude Code und dein eigener Schlüssel gehen auch. Die drei enthaltenen Kurse brauchen gar keine KI.")}</dd></div>
    <div><dt>${t("Your data", "Deine Daten")}</dt><dd>${t("No account and no ads. Your courses stay on your computer. If you like, they sync encrypted between your computers.", "Kein Konto und keine Werbung. Deine Kurse bleiben auf deinem Computer. Wenn du willst, gleichen deine Computer sie verschlüsselt ab.")}</dd></div>
    <div><dt>${t("Your pace", "Dein Tempo")}</dt><dd>${t("Ten minutes are enough. There is no streak that can break and nobody you have to beat.", "Zehn Minuten genügen. Es gibt keine Serie, die reißen kann, und niemanden, den du schlagen musst.")}</dd></div>
  </dl>
</section>

<section class="get" id="download">
  <div class="band">
    <h2>${t("Start with five minutes", "Fang mit fünf Minuten an")}</h2>
    <p>${t("Free and open source (AGPL 3.0). The app updates itself when you say so.", "Kostenlos und quelloffen (AGPL 3.0). Die App aktualisiert sich, wenn du es sagst.")}</p>
    <ul class="systems">
      <li data-system="windows"><h3>Windows</h3><a class="primary" href="${file("Windows.exe")}">${t("Download for Windows", "Für Windows herunterladen")}</a>
        <p>${t("Windows does not know the app yet: choose “More info”, then “Run anyway”.", "Windows kennt die App noch nicht: Wähl „Weitere Informationen“ und dann „Trotzdem ausführen“.")}</p></li>
      <li data-system="mac"><h3>macOS</h3><a class="primary" href="${file("macOS.dmg")}">${t("Download for Mac", "Für den Mac herunterladen")}</a>
        <p>${t("For Apple and Intel. Open it once, then allow it under System Settings, Privacy & Security.", "Für Apple und Intel. Öffne sie einmal und erlaube sie dann in den Systemeinstellungen unter Datenschutz & Sicherheit.")}</p></li>
      <li data-system="linux"><h3>Linux</h3><a class="primary" href="${file("Linux-x86_64.AppImage")}">${t("Download the AppImage", "AppImage herunterladen")}</a>
        <p>${t("Or", "Oder")} <a href="${file("Linux-x86_64.deb")}">deb</a>, <a href="${file("Linux-x86_64.rpm")}">rpm</a>. ARM: <a href="${file("Linux-arm64.AppImage")}">AppImage</a>, <a href="${file("Linux-arm64.deb")}">deb</a>, <a href="${file("Linux-arm64.rpm")}">rpm</a>.</p></li>
    </ul>
    <p>${t(
      `Only want to look? <a data-app href="${app}">The browser version</a> starts with a short course about the app. Pip works there with an API key.`,
      `Nur mal schauen? <a data-app href="${app}">Die Version im Browser</a> beginnt mit einem kurzen Kurs über die App. Pip arbeitet dort mit einem API-Schlüssel.`,
    )}</p>
  </div>
  <footer class="band">
    <a href="${source}">${t("Source code", "Quellcode")}</a>
    <a href="${source}/releases">${t("All versions", "Alle Versionen")}</a>
    <a href="${source}/issues">${t("Report a problem", "Problem melden")}</a>
    <a href="${source}/blob/main/LICENSE">${t("Licence", "Lizenz")}</a>
    <a href="${app}build/THIRD_PARTY.txt">${t("Licences of others", "Lizenzen anderer")}</a>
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
