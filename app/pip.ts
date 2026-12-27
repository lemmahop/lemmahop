// Pip answers questions next to the lesson. Lemma listens while the learner
// explains. Both know which page is open and what was said before.
import { App } from "./app.ts";
import { Blocks } from "./blocks.ts";
import { Courses } from "./courses.ts";
import { $, h, icon, math } from "./dom.ts";
import { Flora } from "./flora.ts";
import { Figures } from "./figures.ts";
import { Lesson } from "./lesson.ts";
import { Material } from "./material.ts";
import type { Place } from "./material.ts";
import { Player } from "./player.ts";
import { Progress } from "./progress.ts";
import { Prompts } from "./prompts.ts";
import { Replan } from "./replan.ts";
import { Sources } from "./sources.ts";
import { Talks } from "./talks.ts";
import { courseTutor } from "./studio.ts";
import { Travel } from "./travel.ts";
import { Tutor } from "./tutor.ts";
import { Visuals } from "./visuals.ts";
import { Flight } from "./flight.ts";
import { Speech } from "./speech.ts";
import { Toolbox } from "./toolbox.ts";
import { Tools } from "./tools.ts";
import { Toolsmith } from "./toolsmith.ts";
import { voiceIO } from "./voice.ts";
import { tr } from "./words.ts";
import { Writer } from "./writer.ts";
import type { Stop } from "./voice.ts";
import type {
  Check,
  ChoiceCheck,
  CourseTool,
  Exchange,
  Step,
} from "./types.ts";

// What Pip knows about the page.
type Context = ReturnType<typeof Player.context>;
interface Chat {
  key: string;
  turns: Exchange[];
  // Where it is kept, and when what was said before is back.
  at?: { scope: string; course: string; lesson: string };
  ready: Promise<unknown>;
}
// Words that were marked in the lesson.
interface Quote {
  text: string;
  around: string;
}

const dock = h("aside#dock", {
    hidden: true,
    "aria-label": "Pip, your tutor",
  }),
  talk = h("div#talk", { role: "log", "aria-live": "polite" }),
  starters = h("div.starters"),
  input = h("textarea", {
    rows: 1,
    maxLength: 4000,
    placeholder: "Ask anything about this",
    "aria-label": "Your question",
  }),
  send = h("button.primary.icon", { "aria-label": "Ask" }, icon("send")),
  form = h("form#askForm", input, send);
let mic: ReturnType<typeof microphone>;
const portrait = (name: keyof typeof Flora.face, size = 34) => {
  const box = h("span");
  box.innerHTML = Flora.face[name];
  (box.firstElementChild as SVGElement).style.cssText =
    `width:${size}px;height:${size}px`;
  return box.firstElementChild!;
};
dock.append(
  h(
    "header",
    portrait("pip"),
    h("strong", "Pip"),
    h(
      "button.quiet.icon",
      {
        "aria-label": "Start a new conversation",
        title: "New conversation",
        onclick: clear,
      },
      icon("refresh"),
    ),
    h(
      "button#closePip.quiet.icon",
      { "aria-label": "Close Pip", onclick: () => close(true) },
      icon("close"),
    ),
  ),
  talk,
  starters,
  form,
);
document.body.append(dock);
const chats = new Map<string, Chat>();
let chat: Chat | null = null,
  quote: Quote | "" = "",
  // The course they are telling something about, instead of asking.
  telling = "",
  running: AbortController | null = null;
const keyOf = (ctx: Context) =>
  Progress.scope() +
  "/" +
  (ctx ? ctx.course + "/" + ctx.lesson?.id : App.view());

// The talk about this place, with what was said before the app was closed.
function talkOf(ctx: Context): Chat {
  const key = keyOf(ctx),
    known = chats.get(key);
  if (known) return known;
  const mine: Chat = { key, turns: [], ready: Promise.resolve() },
    { course, lesson } = ctx || {};
  chats.set(key, mine);
  if (!course || !lesson) return mine;
  mine.at = { scope: Progress.scope(), course, lesson: lesson.id };
  mine.ready = Talks.read(key).then((old) => {
    if (!old.length || chats.get(key) !== mine) return;
    mine.turns.unshift(...old);
    if (chat !== mine) return;
    talk.prepend(...old.flatMap(bubble));
    talk.scrollTop = talk.scrollHeight;
    if (!running) suggest(Player.context());
  });
  return mine;
}
const keep = (mine: Chat) =>
  mine.ready.then(
    () => mine.at && Talks.write({ ...mine.at, turns: mine.turns }),
  );
// `turn` is the question to show, for somebody who searched for it.
function open({
  marked = "",
  around = "",
  ask = "",
  tell = "",
  turn = undefined as { question: string; answer?: string } | undefined,
} = {}) {
  const ctx = Player.context(),
    next = talkOf(ctx);
  if (chat !== next) {
    running?.abort();
    chat = next;
    talk.replaceChildren(...chat.turns.flatMap(bubble));
  }
  quote = marked ? { text: marked, around } : "";
  App.notes(false);
  dock.hidden = false;
  mic ||= microphone(input, form, terms, send);
  document.body.classList.add("docked");
  Player.did("pip");
  if (quote)
    talk.append(
      math(
        "div.quoted",
        marked.length > 280 ? marked.slice(0, 280) + "…" : marked,
      ),
    );
  talk.scrollTop = talk.scrollHeight;
  telling = tell;
  suggest(ctx);
  if (!Tutor.ready()) connect();
  else input.focus({ preventScroll: true });
  if (ask) submit(ask);
  if (turn)
    next.ready.then(() => {
      const at = next.turns.findIndex(
        (t) => t.question === turn.question && t.answer === turn.answer,
      );
      [...talk.querySelectorAll(".me")][at]?.scrollIntoView({ block: "start" });
    });
}
function close(focus?: boolean) {
  if (dock.hidden) return;
  running?.abort();
  dock.hidden = true;
  quote = telling = "";
  document.body.classList.remove("docked", "pointed");
  Flight.home();
  if (focus) $("#askPip")?.focus();
}
function clear() {
  running?.abort();
  if (chat) {
    const mine = chat;
    mine.turns = [];
    // What is still being read belongs to the talk that ends here.
    mine.ready.then(() => {
      mine.turns = [];
      return Talks.drop(mine.key);
    });
  }
  talk.replaceChildren();
  suggest(Player.context());
}
function connect() {
  if (talk.querySelector(".connect")) return;
  talk.append(
    h(
      "div.notice.connect",
      h(
        "p",
        { style: "margin-bottom:10px" },
        "Pip needs an AI to work. Your ChatGPT plan is enough. Lessons and recalls also work without one.",
      ),
      h(
        "button",
        {
          onclick: () =>
            courseTutor.configure(() => {
              if (!Tutor.ready()) return;
              talk.querySelector(".connect")?.remove();
              suggest(Player.context());
              input.focus();
            }),
        },
        "Connect an AI",
      ),
    ),
  );
}
// What was said about the question that is open now. Earlier talk in the same
// lesson was about something else.
const about = (ctx: Context) =>
  ctx?.open
    ? (chat?.turns || []).filter((t) => t.about === ctx.open!.prompt)
    : [];
const asks = (text?: string) => /[?？؟]["'”’»)*_\s]*$/.test(text || "");
// Ways to begin. What the learner adds is worth more, so nothing is sent yet.
const OPENINGS = [
  "This is too easy for me, except …",
  "I have forgotten a lot of …",
  "I want more practice with …",
  "Less of …, and more of …",
];
function suggest(ctx: Context) {
  input.placeholder = tr(
    telling ? "What should be different?" : "Ask anything about this",
  );
  input.setAttribute(
    "aria-label",
    tr(telling ? "How does the course fit you?" : "Your question"),
  );
  dock.classList.toggle("telling", !!telling);
  if (telling)
    return starters.replaceChildren(
      h(
        "p",
        "How does the course fit you? Pip suggests changes to the coming lessons, and you decide.",
      ),
      ...OPENINGS.map(tr<string>).map((text) =>
        h(
          "button",
          {
            onclick() {
              input.value = text;
              input.dispatchEvent(new Event("input"));
              input.focus();
              const at = text.indexOf("…");
              input.setSelectionRange(at, at + 1);
            },
          },
          text,
        ),
      ),
      h(
        "button.done",
        {
          onclick() {
            telling = "";
            suggest(Player.context());
            input.focus();
          },
        },
        "Back to questions",
      ),
    );
  const course = ctx?.course,
    list =
      !ctx || !Tutor.ready()
        ? []
        : quote
          ? ["Explain this", "Give me an example", "Why is that true?"]
          : ctx.open?.kind === "tool"
            ? [
                "What is wrong here?",
                "Give me a hint",
                "How does this tool work?",
              ]
            : ctx.open?.kind === "code"
              ? [
                  "What is wrong with my code?",
                  "Give me a hint",
                  "Show me a similar example",
                ]
              : ctx.open
                ? [
                    "Give me a hint",
                    "What is the question asking?",
                    "Remind me of the idea",
                  ]
                : ctx.last && ctx.last.result !== "right"
                  ? [
                      "Why was my answer wrong?",
                      "Explain it another way",
                      "Give me an example",
                    ]
                  : [
                      "Explain it another way",
                      "Give me an example",
                      "Where would I use this?",
                      "Quiz me on this",
                    ];
  starters.replaceChildren(
    // The learner decides when a talk is over.
    ...(about(ctx).length
      ? [
          h(
            "button.done",
            {
              onclick() {
                close();
                Player.resume();
              },
            },
            ctx!.open!.kind === "code"
              ? "Got it, back to my code"
              : "Got it, back to the question",
          ),
        ]
      : []),
    ...list
      .map(tr<string>)
      .map((text) => h("button", { onclick: () => submit(text) }, text)),
    ...(!quote && course && Replan.able(Courses.get(course))
      ? [
          h(
            "button.steer",
            {
              onclick() {
                telling = course;
                suggest(Player.context());
                input.focus();
              },
            },
            "Tell Pip how the course fits you",
          ),
        ]
      : []),
  );
}
// Pip answers with a suggestion for the plan. It is the same one that also waits
// beside the map, so nothing is lost when the panel is closed.
function pass(course: string, words: string) {
  const card = Replan.card(course);
  talk.append(card);
  // On a phone the suggestion needs the room.
  starters.replaceChildren();
  talk.scrollTop = talk.scrollHeight;
  Replan.tell(course, words).then(() => {
    if (card.isConnected)
      card.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
}
function bubble(turn: Exchange) {
  return [
    turn.quote && math("div.quoted", turn.quote.slice(0, 280)),
    math("div.me", turn.question),
    turn.answer && reply(turn),
  ].filter((x) => x instanceof HTMLElement);
}
function reply(turn: Exchange) {
  const { text, quotes } = Flight.hold(turn.answer!),
    box = h(
      "div",
      Flight.chips(
        Sources.number(Blocks.prose(text), turn.sources),
        quotes,
        Player.spot,
      ),
      Sources.list(turn.sources),
    );
  (box.firstChild as HTMLElement).classList.add("prose");
  box.append(
    h(
      "button.link",
      {
        style: "font-size:14px",
        onclick(e) {
          const area = $<HTMLTextAreaElement>("#notes textarea"),
            text =
              "\n\n" +
              turn.question +
              "\n" +
              Flight.strip(turn.answer!).replace(/⁅(\d+)⁆/g, " [$1]") +
              (turn.sources || [])
                .map((p, i) => `\n[${i + 1}] ${p.title} ${p.url}`.trimEnd())
                .join("");
          if (area.value.length + text.length > area.maxLength)
            return App.toast("Your field notes are full.");
          area.value += text;
          area.dispatchEvent(new Event("input"));
          e.currentTarget.replaceWith(h("small", "In your field notes"));
        },
      },
      "Keep in my notes",
    ),
  );
  return box;
}
// Pip's sign that this was about the course and not about the topic.
const COURSE = "[[course]]",
  // The practice tool is in the way, and not the topic.
  TOOL = "[[tool]]",
  bare = (text: string) => text.replaceAll(COURSE, "").replaceAll(TOOL, "");
// The practice tool in front of them: the one of the open question or the last one.
function toolOf(ctx: Context) {
  const c = ctx && Courses.get(ctx.course),
    id = [ctx?.open, ...(ctx?.seen || []).toReversed()]
      .flatMap((s) => [s, (s as Check | undefined)?.figure])
      .map((s) => s && Tools.uses(s as Step) && (s as { tool?: string }).tool)
      .find((x) => x);
  return c?.tools?.find((t) => t.id === id);
}
// They decide, because it takes some minutes of their AI plan.
function mending(course: string, tool: CourseTool, turns: Exchange[]) {
  const ctx = Player.context(),
    said = turns
      .slice(-3)
      .map((t) => "“" + t.question + "”")
      .join(" "),
    wish = [
      "A learner had trouble with it: " + said,
      ctx?.open?.kind === "tool" && "The task was: " + ctx.open.prompt,
      ctx?.work && "What was there at that moment: " + JSON.stringify(ctx.work),
      "Find the cause in the code and repair it for every task, not only for this one. If something was missing, add it.",
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 4000),
    box: HTMLElement = h("div.notice", { role: "status" }),
    offer = (text: string, label: string) =>
      box.replaceChildren(
        h("p", { style: "margin-bottom:8px" }, text),
        h("div.actions", h("button.primary", { onclick: go }, label)),
      );
  async function go() {
    if (Toolsmith.site(course))
      return offer(
        "Pip is still building something for this course. Try it again in a moment.",
        "Try again",
      );
    const now = Courses.get(course)?.tools?.find((t) => t.id === tool.id);
    if (!now) return box.remove();
    box.replaceChildren(
      h(
        "p",
        "Pip is repairing it. You can go on with the lesson meanwhile, and what you built stays.",
      ),
    );
    const worked = await Toolbox.repair(course, now, wish);
    if (worked)
      box.replaceChildren(
        h(
          "p",
          "It is repaired. Try it, and tell me if something is still wrong.",
        ),
      );
    else if (worked === false)
      offer(Toolbox.sorry(course) || "That did not work.", "Try again");
    else box.remove();
  }
  offer(
    tr`Shall Pip repair “${tool.name}”? It takes some minutes and counts towards your AI plan.`,
    "Repair it",
  );
  return box;
}
// Answers grow while they arrive. Redrawing on every word would flicker.
function grow(host: HTMLElement, numbered: boolean) {
  let text = "",
    timer: number | null,
    flown = false;
  const draw = () => {
    timer = null;
    const near = talk.scrollHeight - talk.scrollTop - talk.clientHeight < 80;
    // An unfinished formula stays plain text until its closing dollar arrives.
    const { text: held, quotes } = Flight.hold(bare(text)),
      seen = Sources.growing(held, numbered),
      odd = (seen.match(/(?<!\\)\$/g) || []).length % 2;
    const shown = odd ? seen.slice(0, seen.lastIndexOf("$")) : seen;
    const next = Flight.chips(Blocks.prose(shown), quotes, Player.spot);
    next.classList.add("prose");
    // To the first place as soon as it is named. The others wait for a click.
    if (quotes.length && !flown) {
      flown = true;
      Flight.to(Player.spot(quotes[0]));
    }
    host.replaceChildren(next);
    if (near) talk.scrollTop = talk.scrollHeight;
  };
  const anew = () => {
    text = "";
    clearTimeout(timer ?? undefined);
    timer = null;
  };
  return {
    onText(delta: string) {
      text += delta;
      timer ??= setTimeout(draw, 70);
    },
    onRepair: anew,
    onLooking(query: string) {
      anew();
      host.replaceChildren(
        h(
          "p.looking",
          h("span.thinking", h("i"), h("i"), h("i")),
          h("small", query ? tr`Looking up “${query}”` : "Looking it up"),
        ),
      );
    },
  };
}
// The places of the course material that fit the question, and a picture of the first
// one if it is about something that text does not show.
const SEEN =
  /figure|diagram|graph|chart|plot|table|picture|image|drawing|curve|axis|arrow|formula|equation|slide|page|shown|abbildung|bild|diagramm|grafik|tabelle|skizze|zeichnung|kurve|achse|pfeil|formel|gleichung|folie|seite|gezeigt/i;
async function own(ctx: Context, question: string) {
  const c = ctx && Courses.get(ctx.course),
    none = { places: [] as Place[], picture: "", image: "" };
  if (!ctx || !c?.pages.length) return none;
  try {
    const lesson = ctx.lesson && Courses.find(c, ctx.lesson.id)?.lesson,
      { named, places } = await Material.search(
        c.pages,
        [question, quote && quote.text].filter(Boolean).join("\n"),
        lesson?.from,
      ),
      first = places[0],
      // The figure they are looking at, unless they name another page.
      shown = named
        ? undefined
        : [...ctx.seen, ctx.open].map(Figures.of).findLast((s) => s)?.from,
      number = shown?.at || named || first?.number;
    // Not every model of another service takes pictures.
    if (!number || !Tutor.sees() || !SEEN.test(question))
      return { ...none, places };
    const image = await Visuals.picture(
      shown?.page || first.page,
      number,
    ).catch(() => "");
    return {
      places,
      image,
      picture:
        image &&
        (shown?.where ||
          first.where.replace(/(Page|Slide) .*/, `$1 ${number}`)),
    };
  } catch {
    return none;
  }
}
async function submit(question: string) {
  question = question.trim();
  if (!question || running) return;
  if (!Tutor.ready()) return connect();
  if (telling) {
    const course = telling;
    telling = input.value = input.style.height = "";
    talk.append(math("div.me", question));
    suggest(Player.context());
    return pass(course, question);
  }
  const ctx = Player.context(),
    mine = chat!,
    turn: Exchange = {
      question,
      quote: (quote as Quote | undefined)?.text,
      about: ctx?.open?.prompt,
    };
  input.value = "";
  input.style.height = "";
  const asked = math("div.me", question);
  talk.append(asked);
  const host = h("div", h("span.thinking", h("i"), h("i"), h("i")));
  talk.append(host);
  talk.scrollTop = talk.scrollHeight;
  starters.replaceChildren(
    h("button", { onclick: () => running?.abort() }, "Stop"),
  );
  const c = ctx && Courses.get(ctx.course),
    ask = (places: Place[] = [], picture?: string) =>
      Prompts.chat({
        steer: Replan.able(c || undefined),
        tool: toolOf(ctx)?.name,
        points: !!ctx,
        material: places,
        picture,
        course: c?.name,
        lesson: ctx?.lesson?.name,
        seen: ctx ? compact(ctx) : undefined,
        open: ctx?.open && (Figures.number([ctx.open])[0] as Check),
        work: ctx?.work,
        wrong: ctx?.wrong,
        about: c?.target?.background,
        turns: mine.turns.slice(-6).map(({ question, answer }) => ({
          learner: question,
          pip: Flight.strip(Sources.plain(answer!)),
        })),
        question,
        research: Tutor.searches(),
        asked: about(ctx).filter((t) => asks(t.answer)).length,
        quote: quote
          ? { text: quote.text, from: quote.around || undefined }
          : undefined,
      });
  let request = ask();
  running = new AbortController();
  const mineRun = running;
  try {
    const { places, picture, image } = await own(ctx, question);
    const send = (image: string) => {
      if (places.length || image) request = ask(places, image && picture);
      return Tutor.ask({
        ...request,
        ...grow(host, places.length > 0),
        ...(image ? { image } : {}),
        research: true,
        quiet: true,
        signal: mineRun.signal,
        title: tr`Pip · ${ctx?.lesson?.name || "Question"}`,
      });
    };
    const { answer, pages } = await Tutor.seeing(image, send);
    const about = answer.includes(COURSE);
    const found = Sources.cite(
      bare(answer).trim(),
      pages,
      places.map(({ page, i, where }) => ({
        url: "",
        title: where,
        own: [page, i],
      })),
    );
    turn.answer = found.text;
    if (found.sources.length) turn.sources = found.sources;
    mine.turns.push(turn);
    keep(mine);
    if (chat === mine) host.replaceWith(reply(turn));
    // They did not ask, they said how the course should be.
    if (about && c && Replan.able(Courses.get(c.id))) pass(c.id, question);
    const tool = answer.includes(TOOL) && toolOf(ctx);
    if (tool && c && chat === mine)
      talk.append(mending(c.id, tool, mine.turns));
  } catch (e: any) {
    if (e.code === "cancelled") host.remove();
    else {
      const way = Tutor.remedy(e),
        again = () => {
          box.remove();
          asked.remove();
          submit(question);
        };
      const box: HTMLElement = h(
        "div.notice",
        h("p", { style: "margin-bottom:8px" }, Tutor.explainError(e)),
        h(
          "div.actions",
          // With a connection that works again the question goes out by itself.
          way &&
            h(
              "button.primary",
              {
                onclick: () =>
                  way.run((worked) => worked && box.isConnected && again()),
              },
              way.label,
            ),
          h("button", { onclick: again }, "Try again"),
          e.code === "offline" &&
            h(
              "button",
              {
                onclick() {
                  Travel.question(
                    question,
                    request.system + "\n\n" + request.prompt,
                  ).catch(() => {});
                  box.replaceWith(
                    h(
                      "small",
                      "Saved. The answer will wait in “Saved work” when you are back online.",
                    ),
                  );
                },
              },
              "Answer me later",
            ),
        ),
      );
      host.replaceWith(box);
    }
  } finally {
    if (running === mineRun) running = null;
    quote = "";
    if (!dock.hidden) suggest(Player.context());
    talk.scrollTop = talk.scrollHeight;
  }
}
// Enough of the lesson to answer well, without pictures and drawing data.
const compact = ({ seen, answers }: NonNullable<Context>) =>
  Figures.number(seen)
    .map((s, i) => ({ s, own: answers.get(seen[i]) }))
    .slice(-24)
    .map(({ s, own }) => {
      if (s.type === "text") return s.text;
      if (s.type === "do") return s.done;
      if (s.type === "example")
        return { example: s.steps.map((x) => Lesson.line(x, s.lang)) };
      if (s.type === "check")
        return {
          question: Lesson.asked(s, "___"),
          options: (s as ChoiceCheck).options?.map((o) => o.text),
          solution: Lesson.solution(s),
          why: s.why,
          ...(own
            ? {
                their_answer: own.said,
                how_it_went: own.went || undefined,
              }
            : {}),
        };
      if (s.kind === "tool")
        return { interactive_element: s.title, what_it_shows: s.shows };
      const { type, scene, ...rest } = s as typeof s & { scene?: unknown };
      return { picture: rest };
    });
function sendIt() {
  const go = () => {
    mic?.quiet();
    submit(input.value);
  };
  if (mic) mic.settled(go);
  else go();
}
form.onsubmit = (e) => {
  e.preventDefault();
  sendIt();
};
input.onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    sendIt();
  } else if (e.key === "Escape") {
    e.stopPropagation();
    close(true);
  }
};
input.oninput = () => {
  input.style.height = "";
  input.style.height = Math.min(160, input.scrollHeight + 2) + "px";
};

// --- speaking instead of typing -------------------------------------------------
// What a question to Pip is probably about.
function terms() {
  const ctx = Player.context();
  return [
    ctx?.lesson?.name,
    ctx?.lesson?.concept,
    quote ? quote.text : ctx?.open?.prompt,
  ]
    .filter(Boolean)
    .join(". ")
    .slice(0, 500);
}
const LONGEST = 240000;
// Only one recording at a time. This throws the present one away.
let discard: (() => void) | null = null;
// `asked` is what the answer is about. A model on this device then hears its terms better.
// With `before`, it is a small button in front of that one, and the rest stands above `box`.
function microphone(
  area: HTMLTextAreaElement,
  box: HTMLElement,
  asked = () => "",
  before?: HTMLElement,
) {
  const { possible } = courseTutor.speech?.() || {};
  if (!possible) return;
  const label = h(before ? "small.hearing" : "span"),
    button = h(
      before ? "button.quiet.icon" : "button",
      {
        type: "button",
        style: before ? "" : "justify-self:start",
        title: before ? "Speak your question" : "Speak your answer",
      },
      icon("mic"),
      ...(before ? [] : [" ", label]),
    );
  let stop: Stop | null = null,
    watch = 0,
    writing: Promise<boolean> | null = null,
    waiting = false;
  const state = (text = "Speak") => {
    label.textContent = tr(text);
    if (!before) return;
    label.hidden = text === "Speak";
    button.setAttribute("aria-label", tr(text));
  };
  state();
  const over = () => {
    clearInterval(watch);
    stop = discard = null;
    button.setAttribute("aria-pressed", "false");
  };
  function listen(capture: Stop) {
    const began = Date.now();
    stop = capture;
    discard = () => {
      over();
      state();
      Promise.resolve(capture(true)).catch(() => {});
    };
    // Nobody is recorded any longer after they have left.
    watch = window.setInterval(() => {
      if (!button.getClientRects().length) discard?.();
      else if (Date.now() - began > LONGEST) finish();
    }, 300);
    button.setAttribute("aria-pressed", "true");
    state("Listening. Press to finish");
  }
  // Whether something was written down.
  async function finish() {
    const end = stop;
    if (!end) return false;
    over();
    button.disabled = true;
    try {
      return await write(await end(false));
    } catch (e: any) {
      state();
      App.toast(String(e.message || e));
      return false;
    } finally {
      button.disabled = false;
    }
  }
  const note = h("div.notice", { role: "status", hidden: true });
  const say = (text: string, ...actions: (HTMLElement | false)[]) => {
    note.hidden = !text;
    note.replaceChildren(
      ...(text
        ? [h("p", text), h("div.actions", actions.filter(Boolean))]
        : []),
    );
  };
  const settings = () =>
    h(
      "button",
      { type: "button", onclick: () => courseTutor.settings(() => say("")) },
      "Voice settings",
    );
  const models = () =>
    note.lastElementChild!.before(
      Speech.panel(() => say("Ready. Press Speak and talk.")),
    );
  const write = (sound: Awaited<ReturnType<Stop>>) => {
    const mine: Promise<boolean> = transcribe(sound).finally(() => {
      if (writing === mine) writing = null;
    });
    return (writing = mine);
  };
  async function transcribe(sound: Awaited<ReturnType<Stop>>) {
    button.disabled = true;
    state("Writing it down");
    let heard = false;
    try {
      const { config } = courseTutor.speech(),
        text = await voiceIO.send(
          {
            ...config,
            op: "voice",
            ...(config.provider === "local"
              ? { prompt: asked().replace(/[$`*_\\]/g, "") }
              : {}),
          },
          sound,
        );
      say("");
      if (!text?.trim()) {
        say("I did not understand anything. Speak again, or type it.");
        return false;
      }
      if (!area.disabled) {
        heard = true;
        area.value = (area.value + " " + text.trim()).trim();
        area.dispatchEvent(new Event("input"));
        area.focus();
      }
      if (config.provider === "local" && (await Speech.better())) {
        const more = h("button", { type: "button" }, "Choose a larger model");
        more.onclick = () => {
          more.remove();
          models();
        };
        say(
          "Did it mishear you? A larger speech model understands more.",
          more,
        );
      }
    } catch (e: any) {
      // What was said is not lost. It can be sent again.
      say(
        tr`${String(e.message || e)} Your recording is still here.`,
        h(
          "button.primary",
          { type: "button", onclick: () => write(sound) },
          "Try again",
        ),
        settings(),
      );
    } finally {
      state();
      button.disabled = false;
    }
    return heard;
  }
  button.onclick = async () => {
    if (stop) return finish();
    button.disabled = true;
    try {
      say("");
      const lack = await voiceIO.lacks(courseTutor.speech().config);
      if (lack) {
        say(lack.text, settings());
        if (["model", "path", "format"].includes(lack.need)) models();
        return;
      }
      discard?.();
      listen(await voiceIO.start(courseTutor.speech().pulse));
    } catch (e: any) {
      App.toast(String(e.message || e));
    } finally {
      button.disabled = false;
    }
  };
  if (before) {
    before.before(button);
    box.before(label, note);
  } else box.append(button, note);
  return {
    quiet: () => say(""),
    // Whoever sends while they speak is done with that, and what they said goes along.
    // If it cannot be written down, nothing is sent.
    settled(send: () => unknown) {
      if (!stop && !writing) return void send();
      if (waiting) return;
      waiting = true;
      (stop ? finish() : writing!)
        .then((heard) => heard && button.getClientRects().length && send())
        .finally(() => (waiting = false));
    },
  };
}

// --- a different version of a lesson ----------------------------------------------
function rewrite(courseId: string, lessonId: string) {
  const WRONG = "Something in it is wrong",
    c = Courses.get(courseId)!,
    { lesson } = Courses.find(c, lessonId)!,
    wishes = [
      "Simpler, with everyday words",
      "More examples",
      "More depth and the maths behind it",
      "Shorter",
      "Show it in code",
      WRONG,
    ],
    field = h("textarea", {
      rows: 3,
      maxLength: 600,
      placeholder:
        "For example: I know statistics already, connect it to that.",
      "aria-label": "What should change?",
    }),
    note = h("p", { role: "status" }),
    go = h("button.primary", "Write it again");
  const dialog: HTMLDialogElement = h(
    "dialog",
    { "aria-label": "Explain this lesson differently" },
    h("h2", "Explain it differently"),
    math(
      "p",
      tr`Pip writes “${lesson.name}” again. What you have learned stays.`,
    ),
    h(
      "div.starters",
      { style: "padding:0 0 12px" },
      wishes.map(tr<string>).map((w) =>
        h(
          "button",
          {
            onclick: () => {
              field.value = w + (w === tr(WRONG) ? ": " : "");
              field.focus();
            },
          },
          w,
        ),
      ),
    ),
    field,
    note,
    h(
      "div.actions",
      { style: "margin-top:14px" },
      go,
      h("button.quiet", { onclick: () => dialog.close() }, "Cancel"),
    ),
  );
  let work: AbortController | null = null;
  dialog.onclose = () => {
    work?.abort();
    dialog.remove();
  };
  go.onclick = async () => {
    if (!field.value.trim()) return field.focus();
    if (!Tutor.ready()) return courseTutor.configure(() => {});
    go.disabled = field.disabled = true;
    work = new AbortController();
    try {
      await Writer.rewrite(courseId, lessonId, field.value.trim(), {
        signal: work.signal,
        report: (t: string) => (note.textContent = tr(t)),
      });
      work = null;
      dialog.close();
      App.go("lesson", { course: courseId, lesson: lessonId, fresh: true });
    } catch (e: any) {
      if (e.code !== "cancelled") note.textContent = tr(Tutor.explainError(e));
      go.disabled = field.disabled = false;
    }
  };
  document.body.append(dialog);
  dialog.showModal();
  field.focus();
}
export const Pip = {
  open,
  close,
  microphone,
  rewrite,
  portrait,
  teach: (course: string, path: string) => App.go("teach", { course, path }),
  isOpen: () => !dock.hidden,
};
