// The landing page uses the lake, the rabbit and the memory model of the app itself.
import { Brook } from "../app/brook.ts";
import { Flora } from "../app/flora.ts";
import { Memory } from "../app/memory.ts";

const german = document.documentElement.lang === "de",
  t = (en: string, de: string) => (german ? de : en),
  $ = <E extends Element = HTMLElement>(selector: string) =>
    document.querySelector<E>(selector)!,
  make = <T extends keyof HTMLElementTagNameMap>(
    tag: T,
    text: string,
    name = "",
  ) => {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = name;
    return node;
  };

// A lesson in three stones: guess, understand, recall. The first question is already on the page.
interface Step {
  kind?: string;
  ask?: string;
  // The text of an option and what to say when somebody chooses it.
  options?: [text: string, why: string][];
  right?: number;
  answer?: string;
}
const steps: Step[] = [
    {
      options: [
        [
          t(
            "Tom, he saw everything twice",
            "Tom, er hat alles zweimal gesehen",
          ),
          t(
            "It feels that way, because the second time everything looks familiar. But a week later it was the other way round: in a well-known experiment people who recalled still knew 56 % of a text, and people who reread it 42 %.",
            "So fühlt es sich an, weil beim zweiten Mal alles vertraut aussieht. Aber nach einer Woche war es andersherum: In einem bekannten Experiment wussten die, die sich erinnert hatten, noch 56 % eines Textes und die, die ihn noch einmal gelesen hatten, 42 %.",
          ),
        ],
        [
          t("Nora, she had to remember it", "Nora, sie musste sich erinnern"),
          t(
            "Yes. In a well-known experiment people who recalled a text still knew 56 % of it a week later, and people who reread it 42 %.",
            "Ja. In einem bekannten Experiment wussten die, die sich an einen Text erinnert hatten, nach einer Woche noch 56 % und die, die ihn noch einmal gelesen hatten, 42 %.",
          ),
        ],
        [
          t("Both the same", "Beide gleich viel"),
          t(
            "The time was the same, the result was not: in a well-known experiment people who recalled a text still knew 56 % of it a week later, and people who reread it 42 %.",
            "Die Zeit war gleich, das Ergebnis nicht: In einem bekannten Experiment wussten die, die sich an einen Text erinnert hatten, nach einer Woche noch 56 % und die, die ihn noch einmal gelesen hatten, 42 %.",
          ),
        ],
      ],
      right: 1,
    },
    {
      kind: t("Now use it.", "Jetzt wende es an."),
      ask: t(
        "Today you learned how a vaccine works. When does a short question about it help you most?",
        "Heute hast du gelernt, wie eine Impfung wirkt. Wann hilft dir eine kurze Frage dazu am meisten?",
      ),
      options: [
        [
          t("Five more times today", "Heute noch fünfmal"),
          t(
            "Today you still know it anyway. The question helps when you have to search for the answer a little.",
            "Heute weißt du es ohnehin noch. Die Frage hilft, wenn du ein wenig nach der Antwort suchen musst.",
          ),
        ],
        [
          t(
            "In a few days, when it starts to fade",
            "In ein paar Tagen, wenn es zu verblassen beginnt",
          ),
          t(
            "Right. It takes a little effort then, and after that you can wait much longer until the next time.",
            "Genau. Dann kostet es ein wenig Mühe, und danach kannst du bis zum nächsten Mal viel länger warten.",
          ),
        ],
        [
          t(
            "In a year, before the next shot",
            "In einem Jahr, vor der nächsten Impfung",
          ),
          t(
            "By then it is probably gone, and you would learn it anew. Earlier, a few seconds are enough.",
            "Bis dahin ist es wahrscheinlich weg, und du lernst es neu. Früher genügen ein paar Sekunden.",
          ),
        ],
      ],
      right: 1,
    },
    {
      kind: t("And now from memory.", "Und jetzt aus dem Kopf."),
      ask: t(
        "Say it to yourself: what did Nora do after reading, and why does it work?",
        "Sag es dir selbst: Was hat Nora nach dem Lesen getan, und warum wirkt das?",
      ),
      answer: t(
        "She closed the book and wrote down what she still knew. Getting something out of your memory makes it last.",
        "Sie hat das Buch zugeklappt und aufgeschrieben, was sie noch wusste. Etwas aus dem Gedächtnis zu holen, macht es haltbar.",
      ),
    },
  ],
  play = $("#play"),
  light = matchMedia("(prefers-color-scheme: light)"),
  lake = Brook.create($<HTMLCanvasElement>("#lake"));
let done = 0;
const show = (from?: number) =>
  lake.show(
    {
      items: [{ kind: "lesson" }, { kind: "lesson" }, { kind: "recall" }],
      done,
      theme: light.matches ? "day" : "dusk",
    },
    from,
  );
light.addEventListener("change", () => show());
show(0);

function forward(label: string, act: () => void) {
  const button = make("button", label, "primary");
  button.type = "button";
  button.onclick = act;
  play.append(button);
  button.focus({ preventScroll: true });
}
function ask() {
  const step = steps[done];
  if (done) {
    play.replaceChildren(
      make("p", step.kind!, "kind"),
      make("p", step.ask!, "ask"),
    );
  } else play.querySelector("noscript")!.remove();
  const { answer } = step;
  if (answer) {
    forward(t("Show the answer", "Antwort zeigen"), () => {
      play.lastChild!.remove();
      play.append(make("p", answer, "why"));
      forward(t("I knew it", "Wusste ich"), finish);
    });
    return;
  }
  const choices = make("div", "", "choices"),
    buttons: HTMLButtonElement[] = step.options!.map(([text, why], i) => {
      const button = make("button", text);
      button.type = "button";
      button.onclick = () => {
        for (const b of buttons) b.disabled = true;
        buttons[step.right!].classList.add("right");
        if (i !== step.right) button.classList.add("wrong");
        play.append(make("p", why, "why"));
        done++;
        show();
        forward(t("Next", "Weiter"), ask);
      };
      return button;
    });
  choices.append(...buttons);
  play.append(choices);
}
function finish() {
  done = steps.length;
  show();
  play.replaceChildren(
    make("p", t("That was a lesson.", "Das war eine Lektion."), "kind"),
    make(
      "p",
      t(
        "You guessed, used it and recalled it. In the app the same question would come back in about two days, then after eleven days, then after more than six weeks.",
        "Du hast vermutet, es angewendet und dich erinnert. In der App käme dieselbe Frage in etwa zwei Tagen wieder, dann nach elf Tagen, dann nach mehr als sechs Wochen.",
      ),
      "ask",
    ),
    make(
      "p",
      t("What do you want to understand?", "Was möchtest du verstehen?"),
    ),
  );
  const link = make("a", t("Get Lemmahop", "Lemmahop holen"), "primary");
  link.href = "#download";
  play.append(link);
}
ask();

for (const place of document.querySelectorAll<HTMLElement>("[data-face]"))
  place.innerHTML = Flora.face[place.dataset.face as keyof typeof Flora.face];

// One idea during four months. Every recall comes when the app would ask.
const DAYS = 120,
  svg = $("#curve svg"),
  range = $<HTMLInputElement>("#recalls"),
  start = new Date(2026, 0, 5, 18).getTime();
function draw() {
  const recalls: number[] = [],
    line: [day: number, share: number][] = [];
  let m = Memory.advance(null, Memory.GOOD, start);
  for (let day = 0; day <= DAYS; day += 0.25) {
    const now = start + day * Memory.DAY;
    line.push([day, Memory.recall(m, now)]);
    if (recalls.length < Number(range.value) && now >= m.due) {
      m = Memory.advance(m, Memory.GOOD, now);
      recalls.push(day);
      line.push([day, 1]);
    }
  }
  const w = svg.clientWidth,
    h = svg.clientHeight,
    left = 48,
    bottom = h - 30,
    x = (day: number) => left + (day / DAYS) * (w - left - 12),
    y = (share: number) => bottom - share * (bottom - 26),
    end = line.at(-1)![1],
    points = line.map(([day, share]) => `${x(day)},${y(share)}`).join(" "),
    percent = (share: number) =>
      `${Math.round(share * 100)}${german ? " " : ""}%`;
  svg.innerHTML =
    [0, 0.5, 1]
      .map(
        (share) =>
          `<path d="M${left} ${y(share)}H${w - 12}" stroke="var(--dim)" stroke-opacity=".35"/><text x="0" y="${y(share) + 5}">${percent(share)}</text>`,
      )
      .join("") +
    [30, 60, 90, 120]
      .map(
        (day) =>
          `<text x="${x(day)}" y="${h - 6}" text-anchor="${day === DAYS ? "end" : "middle"}">${german ? `Tag ${day}` : `day ${day}`}</text>`,
      )
      .join("") +
    `<polygon points="${x(0)},${bottom} ${points} ${x(DAYS)},${bottom}" fill="var(--violet)" fill-opacity=".16"/>` +
    `<polyline points="${points}" fill="none" stroke="var(--violet)" stroke-width="3.5" stroke-linejoin="round"/>` +
    recalls
      .map(
        (day) =>
          `<circle cx="${x(day)}" cy="${y(1)}" r="7" fill="var(--panel)" stroke="var(--violet)" stroke-width="3.5"/>`,
      )
      .join("");
  $<HTMLOutputElement>("#count").value = range.value;
  const n = recalls.length;
  $("#outcome").textContent = n
    ? t(
        `With ${n} short ${n === 1 ? "recall" : "recalls"} you still know it after four months with a chance of ${percent(end)}. The last one was on day ${Math.round(recalls.at(-1)!)}.`,
        `Mit ${n} ${n === 1 ? "kurzen Wiederholung" : "kurzen Wiederholungen"} weißt du es nach vier Monaten noch mit einer Chance von ${percent(end)}. Die letzte war an Tag ${Math.round(recalls.at(-1)!)}.`,
      )
    : t(
        `Without a recall it is down to ${percent(end)} after four months. Move the slider.`,
        `Ohne Wiederholung sind es nach vier Monaten nur noch ${percent(end)}. Beweg den Regler.`,
      );
}
range.oninput = draw;
const resized = new ResizeObserver(draw);
resized.observe(svg);

// Remember a language somebody chooses, also for the browser version of the app.
for (const link of document.querySelectorAll<HTMLAnchorElement>(
  "nav [hreflang]",
))
  link.onclick = () => {
    try {
      localStorage.setItem("lemmahop-language", link.hreflang);
    } catch {}
  };

// Offer the right file first. There is no app for phones yet.
const agent = navigator.userAgent,
  phone =
    /Android|iPhone|iPad/.test(agent) ||
    (/Mac/.test(agent) && navigator.maxTouchPoints > 1),
  system = phone
    ? ""
    : /Windows/.test(agent)
      ? "windows"
      : /Mac/.test(agent)
        ? "mac"
        : /Linux/.test(agent)
          ? "linux"
          : "",
  mine = system && $(`[data-system=${system}]`);
if (mine) {
  mine.classList.add("mine");
  const link = mine.querySelector("a")!;
  $("#get").textContent = link.textContent;
  if (system !== "linux") $<HTMLAnchorElement>("#get").href = link.href;
} else if (phone) {
  $("#get").className = "second";
  $(".actions .second[data-app]").className = "primary";
  $(".actions").prepend($(".actions .primary"));
}
