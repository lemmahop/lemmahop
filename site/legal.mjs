// Imprint and privacy policy in English and German. It has to stay true: whoever
// adds a service to the app or to this page adds it here as well.
export function legal({ language, root, site, source, operator: o }) {
  const german = language === "de",
    t = (en, de) => (german ? de : en),
    title = t("Imprint and privacy", "Impressum und Datenschutz"),
    link = (url, text) => `<a href="${url}">${text}</a>`,
    item = (name, text) => `<li><strong>${name}</strong> ${text}</li>`;
  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Lemmahop</title>
<link rel="icon" href="${root}app/lemmahop.png">
<link rel="alternate" hreflang="en" href="${site}imprint/">
<link rel="alternate" hreflang="de" href="${site}de/imprint/">
<link rel="stylesheet" href="${root}site.css">
</head>
<body>
<a class="skip" href="#main">${t("Skip to the content", "Zum Inhalt")}</a>
<header>
  <a class="brand" href="${root}${german ? "de/" : ""}"><img src="${root}app/lemmahop.png" width="36" height="36" alt="">Lemmahop</a>
  <nav aria-label="${t("Page", "Seite")}">
    <a href="#imprint">${t("Imprint", "Impressum")}</a>
    <a href="#privacy">${t("Privacy", "Datenschutz")}</a>
    ${
      german
        ? `<a href="../../imprint/" lang="en" hreflang="en">English</a>`
        : `<a href="../de/imprint/" lang="de" hreflang="de">Deutsch</a>`
    }
  </nav>
</header>
<main id="main" class="band legal">
<h1>${title}</h1>

<h2 id="imprint">${t("Imprint", "Impressum")}</h2>
<p>${t("Information required by § 5 of the German Digital Services Act (DDG)", "Angaben gemäß § 5 DDG")}</p>
<address>${o.name}<br>${o.street}<br>${o.place}${t("<br>Germany", "")}</address>
<table>
<tr><th scope="row">${t("Represented by", "Vertreten durch")}</th><td>${o.person}</td></tr>
<tr><th scope="row">${t("Phone", "Telefon")}</th><td>${link("tel:" + o.phone.replaceAll(" ", ""), o.phone)}</td></tr>
<tr><th scope="row">${t("Email", "E-Mail")}</th><td>${link("mailto:" + o.mail, o.mail)}</td></tr>
<tr><th scope="row">${t("Commercial register", "Handelsregister")}</th><td>${o.court}, ${o.number}</td></tr>
<tr><th scope="row">${t("VAT number", "Umsatzsteuer-ID")}</th><td>${o.vat}</td></tr>
</table>

<h2 id="privacy">${t("Privacy", "Datenschutz")}</h2>
<p class="short">${t(
    "In short: what you learn stays on your device. There is no account with us, no advertising, no cookies, and we do not count visitors. Something leaves your device only when you use a service for it, such as the AI you connect.",
    "Kurz gesagt: Was du lernst, bleibt auf deinem Gerät. Es gibt kein Konto bei uns, keine Werbung, keine Cookies, und wir zählen keine Besuche. Etwas verlässt dein Gerät nur, wenn du einen Dienst dafür nutzt, zum Beispiel die KI, die du verbindest.",
  )}</p>
<p>${t(
    `Responsible for this website is ${o.name}, with the address and contact details above.`,
    `Verantwortlich für diese Website ist die ${o.name} mit der Anschrift und den Kontaktdaten oben.`,
  )}</p>

<h3>${t("This website", "Diese Website")}</h3>
<p>${t(
    `The website and the downloads are hosted by GitHub (GitHub B.V. in the Netherlands and GitHub, Inc. in the USA). When you open a page, GitHub stores your internet address to keep its service secure. We cannot see these records. How long GitHub keeps them is up to its ${link("https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement", "privacy statement")}. Nobody can visit a website without a host, and that is our legitimate interest in this (Art. 6(1)(f) GDPR). GitHub takes part in the EU-U.S. Data Privacy Framework.`,
    `Die Website und die Downloads liegen bei GitHub (GitHub B.V. in den Niederlanden und GitHub, Inc. in den USA). Wenn du eine Seite öffnest, speichert GitHub deine Internetadresse, um den Dienst sicher zu halten. Wir können diese Aufzeichnungen nicht sehen. Wie lange GitHub sie behält, steht in der ${link("https://docs.github.com/de/site-policy/privacy-policies/github-general-privacy-statement", "Datenschutzerklärung von GitHub")}. Ohne einen Anbieter, der sie ausliefert, gibt es keine Website. Das ist unser berechtigtes Interesse daran (Art. 6 Abs. 1 lit. f DSGVO). GitHub nimmt am EU-US-Datenschutzrahmen teil.`,
  )}</p>
<p>${t(
    "Fonts, pictures and scripts come from the same place. The page loads nothing from anybody else. It opens in the language of your browser. If you choose another one, your browser remembers that, and we do not learn about it.",
    "Schriften, Bilder und Skripte kommen vom selben Ort. Die Seite lädt nichts von anderen. Sie öffnet sich in der Sprache deines Browsers. Wählst du eine andere, merkt sich das dein Browser, und wir erfahren nichts davon.",
  )}</p>

<h3>${t("Lemmahop in the browser", "Lemmahop im Browser")}</h3>
<p>${t(
    "Your courses, answers, notes and settings are stored in your browser, because the app cannot work without them (§ 25(2) no. 2 of the German TDDDG). An API key is forgotten when you close the page. We receive none of this. To delete it, delete the data of this website in your browser.",
    "Deine Kurse, Antworten, Notizen und Einstellungen speichert dein Browser, weil die App ohne sie nicht funktioniert (§ 25 Abs. 2 Nr. 2 TDDDG). Einen API-Schlüssel vergisst sie, wenn du die Seite schließt. Wir bekommen nichts davon. Zum Löschen entfernst du in deinem Browser die Daten dieser Website.",
  )}</p>

<h3>${t("Lemmahop on your computer", "Lemmahop auf deinem Computer")}</h3>
<p>${t(
    `The installed app stores everything on your computer, and API keys in the keyring of your system. Every four hours it asks GitHub whether there is a new version. You can switch that off under <strong>Settings → Updates</strong>.`,
    `Die installierte App speichert alles auf deinem Computer, und API-Schlüssel im Schlüsselbund deines Systems. Alle vier Stunden fragt sie GitHub, ob es eine neue Version gibt. Das schaltest du unter <strong>Einstellungen → Updates</strong> ab.`,
  )}</p>

<h3>${t("Services you can choose", "Dienste, die du dazunehmen kannst")}</h3>
<p>${t(
    "Your device talks to these directly, only when you use them, and under their own privacy policies. All of them see your internet address. We are not in between and get nothing from them.",
    "Mit ihnen spricht dein Gerät direkt, nur wenn du sie nutzt, und es gilt ihre eigene Datenschutzerklärung. Alle sehen deine Internetadresse. Wir sitzen nicht dazwischen und bekommen nichts von ihnen.",
  )}</p>
<ul>
${[
  item(
    t("The AI behind Pip.", "Die KI hinter Pip."),
    t(
      "The provider you connect, such as Anthropic, OpenAI or OpenRouter, gets your questions with the lesson they belong to, your answers, your goal and the material you add to a course. It may search the web to answer. This runs through your own account there.",
      "Der Anbieter, den du verbindest, zum Beispiel Anthropic, OpenAI oder OpenRouter, bekommt deine Fragen mit der Lektion, zu der sie gehören, deine Antworten, dein Ziel und das Material, das du einem Kurs gibst. Für die Antwort sucht er vielleicht im Web. Das läuft über dein eigenes Konto dort.",
    ),
  ),
  item(
    t("Voice.", "Sprache."),
    t(
      "Dictation can run on your computer. If you choose a web service for it, the recording goes there. Reading aloud uses the voices of your browser or system, and some browsers ask their maker's servers for them.",
      "Diktieren geht auf deinem Computer. Wählst du dafür einen Webdienst, geht die Aufnahme dorthin. Vorlesen nutzt die Stimmen deines Browsers oder Systems, und manche Browser holen sie von den Servern ihres Herstellers.",
    ),
  ),
  item(
    t("Compiler Explorer.", "Compiler Explorer."),
    t(
      "Runs your code in languages the app cannot run itself, such as Rust. It gets the code, and only after you have agreed.",
      "Führt deinen Code in Sprachen aus, die die App nicht selbst ausführen kann, zum Beispiel Rust. Der Dienst bekommt den Code, und erst, nachdem du zugestimmt hast.",
    ),
  ),
  item(
    t("Wikimedia Commons.", "Wikimedia Commons."),
    t(
      "If a lesson needs a photo or a symbol, the app looks for it there. The service gets a few words to search for and sees your internet address. You can switch this off for every course.",
      "Braucht eine Lektion ein Foto oder ein Symbol, sucht die App es dort. Der Dienst bekommt ein paar Suchwörter und sieht deine Internetadresse. Du kannst das für jeden Kurs ausschalten.",
    ),
  ),
  item(
    t("Websites with material.", "Websites mit Material."),
    t(
      "If you add a link, the app opens this page. If your goal depends on a document, such as the rules of a game, Pip looks for it, and the app fetches it from its website. That website sees your internet address and which page was opened.",
      "Fügst du einen Link hinzu, öffnet die App diese Seite. Hängt dein Ziel an einem Dokument, zum Beispiel an der Anleitung eines Spiels, sucht Pip es, und die App lädt es von seiner Website. Diese Website sieht deine Internetadresse und welche Seite geöffnet wurde.",
    ),
  ),
  item(
    "YouTube.",
    t(
      "Plays the lecture video behind a lesson, only after you select it.",
      "Spielt das Vorlesungsvideo zu einer Lektion ab, erst wenn du es auswählst.",
    ),
  ),
  item(
    "Any.",
    t(
      "If you sign in, the installed app saves your courses and notes in your Any account.",
      "Wenn du dich anmeldest, speichert die installierte App deine Kurse und Notizen in deinem Any-Konto.",
    ),
  ),
  item(
    t("Things to install.", "Zum Nachinstallieren."),
    t(
      "If you set up Claude, Codex, PyTorch or dictation from the app, it downloads them from their makers.",
      "Richtest du Claude, Codex, PyTorch oder das Diktieren aus der App heraus ein, lädt sie die Programme bei ihren Herstellern.",
    ),
  ),
].join("\n")}
</ul>

<h3>${t("When you write to us", "Wenn du uns schreibst")}</h3>
<p>${t(
    `We keep your message and your address to answer you and delete them when the matter is settled, unless a law makes us keep them longer. Answering is our legitimate interest (Art. 6(1)(f) GDPR). Our mailbox is at Google. If you report a problem from the app, it opens a draft on ${link(source + "/issues", "GitHub")}. Once you submit it there, everybody can read it, including the picture you add.`,
    `Wir behalten deine Nachricht und deine Adresse, um dir zu antworten, und löschen beides, wenn die Sache erledigt ist, außer ein Gesetz verlangt, dass wir es länger aufheben. Dir zu antworten ist unser berechtigtes Interesse (Art. 6 Abs. 1 lit. f DSGVO). Unser Postfach liegt bei Google. Meldest du in der App ein Problem, öffnet sie einen Entwurf auf ${link(source + "/issues", "GitHub")}. Sobald du ihn dort abschickst, kann ihn jeder lesen, auch das Bild, das du anfügst.`,
  )}</p>

<h3>${t("Your rights", "Deine Rechte")}</h3>
<p>${t(
    "You can ask us which data about you we have, and have it corrected, deleted, restricted or handed over in a common format. A short message is enough. You do not have to give us any data, and nothing here decides anything about you automatically.",
    "Du kannst von uns erfahren, welche Daten wir über dich haben, und sie berichtigen, löschen, einschränken oder in einem gängigen Format herausgeben lassen. Eine kurze Nachricht genügt. Du musst uns keine Daten geben, und nichts hier entscheidet automatisch über dich.",
  )}</p>
<p><strong>${t(
    "Where we rely on a legitimate interest, you can object at any time, for reasons that arise from your particular situation (Art. 21 GDPR).",
    "Wo wir uns auf ein berechtigtes Interesse stützen, kannst du jederzeit widersprechen, aus Gründen, die sich aus deiner besonderen Situation ergeben (Art. 21 DSGVO).",
  )}</strong></p>
<p>${t(
    `You can also complain to a data protection authority, for example the one where you live or the one responsible for us: ${link("https://www.ldi.nrw.de", "Landesbeauftragte für Datenschutz und Informationsfreiheit Nordrhein-Westfalen")}.`,
    `Du kannst dich auch bei einer Datenschutzbehörde beschweren, zum Beispiel bei der an deinem Wohnort oder bei der für uns zuständigen: ${link("https://www.ldi.nrw.de", "Landesbeauftragte für Datenschutz und Informationsfreiheit Nordrhein-Westfalen")}.`,
  )}</p>
<p class="when">${t("As of 24 December 2026. The German version is the binding one.", "Stand: 24. Dezember 2026")}</p>
</main>
</body>
</html>
`;
}
