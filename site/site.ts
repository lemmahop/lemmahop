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
            "Tom, because he saw everything twice",
            "Tom, weil er alles zweimal gesehen hat",
          ),
          t(
            "It does feel like that, because everything looks familiar the second time. After a week it was the other way round, though. In a well-known experiment, people who had to remember a text still knew 56% of it. People who read it again knew 42%.",
            "Es fühlt sich so an, weil einem beim zweiten Mal alles bekannt vorkommt. Nach einer Woche war es aber andersherum. In einem bekannten Experiment wussten die Leute, die sich an einen Text erinnern mussten, noch 56 % davon. Wer ihn noch einmal gelesen hatte, wusste 42 %.",
          ),
        ],
        [
          t(
            "Nora, because she had to remember it",
            "Nora, weil sie sich erinnern musste",
          ),
          t(
            "Yes. In a well-known experiment, people who had to remember a text still knew 56% of it a week later. People who read it again knew 42%.",
            "Ja. In einem bekannten Experiment wussten die Leute, die sich an einen Text erinnern mussten, nach einer Woche noch 56 % davon. Wer ihn noch einmal gelesen hatte, wusste 42 %.",
          ),
        ],
        [
          t("Both about the same", "Beide ungefähr gleich viel"),
          t(
            "They spent the same time, but Nora got more out of it. In a well-known experiment, people who had to remember a text still knew 56% of it a week later. People who read it again knew 42%.",
            "Beide haben gleich viel Zeit gebraucht, aber bei Nora bleibt mehr hängen. In einem bekannten Experiment wussten die Leute, die sich an einen Text erinnern mussten, nach einer Woche noch 56 % davon. Wer ihn noch einmal gelesen hatte, wusste 42 %.",
          ),
        ],
      ],
      right: 1,
    },
    {
      kind: t("Now try using that.", "Jetzt wende das mal an."),
      ask: t(
        "Say you learned today how a vaccine works. When does it help you most to be asked about it again?",
        "Angenommen, du hast heute gelernt, wie eine Impfung wirkt. Wann hilft es dir am meisten, noch mal danach gefragt zu werden?",
      ),
      options: [
        [
          t("Five more times today", "Heute noch fünfmal"),
          t(
            "You still know it today anyway, so asking again doesn’t do much. It helps once you have to think for a moment.",
            "Heute weißt du es sowieso noch, da bringt es wenig. Es hilft erst, wenn du einen Moment überlegen musst.",
          ),
        ],
        [
          t(
            "In a few days, when I’m starting to forget it",
            "In ein paar Tagen, wenn ich es langsam vergesse",
          ),
          t(
            "Right. You have to think a little by then, and afterwards you can wait much longer until the next time.",
            "Genau. Dann musst du ein bisschen überlegen, und danach kannst du bis zum nächsten Mal viel länger warten.",
          ),
        ],
        [
          t(
            "In a year, before the next shot",
            "In einem Jahr, vor der nächsten Impfung",
          ),
          t(
            "By then you’ve probably forgotten it and have to learn it again. If you’re asked earlier, it only takes a few seconds.",
            "Bis dahin hast du es wahrscheinlich vergessen und musst es neu lernen. Wenn du früher gefragt wirst, dauert es nur ein paar Sekunden.",
          ),
        ],
      ],
      right: 1,
    },
    {
      kind: t("One more, from memory.", "Noch eine, aus dem Kopf."),
      ask: t(
        "What did Nora do after reading, and why did it help? Say it to yourself.",
        "Was hat Nora nach dem Lesen gemacht, und warum hat das geholfen? Sag es dir kurz selbst.",
      ),
      answer: t(
        "She closed the book and wrote down what she remembered. What you pull out of your own memory stays there longer.",
        "Sie hat das Buch zugeklappt und aufgeschrieben, was sie noch wusste. Was man selbst aus dem Gedächtnis holt, bleibt länger da.",
      ),
    },
  ],
  play = $("#play"),
  light = matchMedia("(prefers-color-scheme: light)"),
  narrow = matchMedia("(max-width: 860px)"),
  lake = Brook.create($<HTMLCanvasElement>("#lake"));
let done = 0;
const show = (from?: number) =>
  lake.show(
    {
      items: [{ kind: "lesson" }, { kind: "lesson" }, { kind: "recall" }],
      done,
      theme: light.matches ? "day" : "dusk",
      // The words fill the whole width there, so it fits only above them.
      light: () =>
        narrow.matches
          ? $("h1").getBoundingClientRect().top -
            $("#lake").getBoundingClientRect().top -
            27
          : undefined,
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
    make(
      "p",
      t("That’s how a lesson works.", "So läuft eine Lektion ab."),
      "kind",
    ),
    make(
      "p",
      t(
        "First you guessed, then you used the idea, and at the end you remembered it yourself. In the app you’d get the question again in about two days, then after eleven days, then after more than six weeks.",
        "Erst hast du geraten, dann die Idee angewendet und dich am Ende selbst daran erinnert. In der App käme die Frage in etwa zwei Tagen wieder, dann nach elf Tagen und dann nach mehr als sechs Wochen.",
      ),
      "ask",
    ),
    make("p", t("What would you like to learn?", "Was willst du lernen?")),
  );
  const link = make(
    "a",
    t("Download Lemmahop", "Lemmahop herunterladen"),
    "primary",
  );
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
        `With ${n} short ${n === 1 ? "review" : "reviews"} there’s a ${percent(end)} chance that you still know it after four months. The last one was on day ${Math.round(recalls.at(-1)!)}.`,
        `Mit ${n} ${n === 1 ? "kurzen Wiederholung" : "kurzen Wiederholungen"} weißt du es nach vier Monaten mit ${percent(end)} Wahrscheinlichkeit noch. Die letzte war an Tag ${Math.round(recalls.at(-1)!)}.`,
      )
    : t(
        `Without a review there’s only a ${percent(end)} chance that you still know it after four months. Try the slider.`,
        `Ohne Wiederholung weißt du es nach vier Monaten nur noch mit ${percent(end)} Wahrscheinlichkeit. Schieb mal am Regler.`,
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
