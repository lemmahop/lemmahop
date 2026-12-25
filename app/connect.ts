// Connecting an AI in plain words. First come the ways the app takes by itself:
// a ChatGPT plan, paying as you go and a model on this computer. Other programs and
// own keys are one click further down, for those who want them.
import { h, icon } from "./dom.ts";
import type { Child } from "./dom.ts";
import { courseTutor } from "./studio.ts";
import { Tutor, USAGE } from "./tutor.ts";
import type { Account, Problem } from "./tutor.ts";
import { tr } from "./words.ts";
import type { Provider, TutorConfig } from "./types.ts";

const native = () => window.__TAURI__?.core;
const PLANS: Record<string, string> = {
  free: "Free",
  pro: "Pro",
  max: "Max",
  team: "Team",
  enterprise: "Enterprise",
};
interface Program {
  name: string;
  text: string;
  program: string;
  from: string;
  page: string;
}
// A server with models on this computer, as the desktop app found it.
interface Model {
  name: string;
  url: string;
  models: string[];
}
// What the dialog shows under one of its rows.
interface Going {
  row?: string;
  text?: string;
  link?: { text: string; url: string } | null;
  failed?: boolean;
  done?: boolean;
}
const programs: Record<string, Program> = {
  claude: {
    name: "Claude",
    text: "For a Claude plan such as Pro or Max. Lessons count toward the limits of your plan.",
    program: "Claude Code",
    from: "claude.ai",
    page: "https://code.claude.com/docs/en/setup",
  },
  codex: {
    name: "ChatGPT through Codex",
    text: "For ChatGPT accounts that OpenAI does not let you connect directly, such as some from a company or a school.",
    program: "Codex",
    from: "chatgpt.com",
    page: "https://learn.chatgpt.com/docs/codex/cli",
  },
};
let dialog: HTMLDialogElement | null = null,
  list: HTMLElement,
  after: ((worked?: boolean) => unknown) | null = null,
  models: Model[] = [],
  job: string | null = null,
  asking: AbortController | null = null,
  // The way through Codex shows up once somebody tried the direct one.
  through = false,
  // The program that was in use when the page opened stays at the top.
  lead = "",
  others = false;
// { row, text, url, failed, stop } of what is going on right now
let state: Going = {};

const active = () => {
  const c = courseTutor.config();
  return Tutor.ready()
    ? c.provider === "api" && models.some((m) => m.url === c.url)
      ? "local"
      : c.provider
    : "";
};
function build() {
  list = h("div.aiWays");
  dialog = h(
    "dialog#connectAIs",
    { "aria-labelledby": "connectTitle", tabIndex: -1 },
    h(
      "div.dialogHead",
      h("h2", { id: "connectTitle" }, "Connect an AI"),
      h(
        "button.quiet.icon",
        { "aria-label": "Close", onclick: () => dialog!.close() },
        icon("close"),
      ),
    ),
    h(
      "p",
      "Pip plans your courses, writes your lessons and answers your questions with it. Take the one you already have.",
    ),
    list,
  );
  dialog.onclose = () => {
    const done = after,
      worked = !!state.done;
    stop();
    after = null;
    done?.(worked);
  };
  document.body.append(dialog);
}
function stop() {
  if (job) native()?.invoke("tutor_cancel", { id: job });
  asking?.abort();
  job = asking = null;
  state = {};
}
function button(label: string, act: () => unknown, main?: boolean) {
  return h("button" + (main ? ".primary" : ""), { onclick: act }, label);
}
function way({
  id,
  name,
  text,
  note,
  actions,
}: {
  id: string;
  name: string;
  text: string;
  note?: Child;
  actions: Child;
}) {
  const mine = state.row === id,
    busy = mine && state.text && !state.failed && !state.done;
  return h(
    "section.way" + (mine && state.done ? ".done" : ""),
    { data: { way: id }, "aria-busy": String(!!busy) },
    h(
      "div",
      h("h3", name, active() === id && !mine && h("span.chip.known", "In use")),
      h("p", text),
      note && h("small", note),
      mine &&
        state.text &&
        h(
          "p.state" + (state.failed ? ".failed" : ""),
          { role: "status" },
          busy && h("span.thinking", h("i"), h("i"), h("i")),
          state.done && h("span", { "aria-hidden": "true" }, "✓ "),
          state.text,
        ),
      mine &&
        state.link &&
        h(
          "small.address",
          state.link.text + " ",
          h("span.selectable", state.link.url),
        ),
    ),
    h(
      "div.actions",
      busy
        ? button("Stop", () => {
            stop();
            draw();
          })
        : mine && state.done
          ? button("Go on", () => dialog!.close(), true)
          : actions,
    ),
  );
}
function draw() {
  const accounts: Record<string, Account> = Tutor.tools()?.accounts || {},
    using = active(),
    best = using || "chatgpt";
  const program = (id: string) => {
    const p = programs[id];
    const a: Account = accounts[id] || {
        installed: !!Tutor.tools()?.[id as "claude" | "codex"],
      },
      plan = PLANS[a.plan!] || "";
    return way({
      id,
      name: p.name,
      text: p.text,
      note: !a.installed
        ? tr`Needs ${p.program}, a free program from ${p.from} (300 to 500 MB). Lemmahop installs it in your home folder.`
        : a.signed
          ? tr`Signed in${plan ? tr` with your ${plan} plan` : ""}${a.email ? tr` as ${a.email}` : ""}.`
          : a.signed === false
            ? tr`${p.program} is installed. You only need to sign in.`
            : tr`${p.program} is installed.`,
      actions: !a.installed
        ? button("Install and sign in", () => install(id), best === id)
        : failed(id)
          ? renew(id, () => login(id), { provider: id as Provider })
          : a.signed === false
            ? button("Sign in", () => login(id), best === id)
            : button(
                using === id ? "Try it" : tr`Use ${p.name}`,
                () => use(id, { provider: id as Provider }),
                best === id,
              ),
    });
  };
  const rows = [plan(accounts.chatgpt, using, best)],
    further = Object.keys(programs).filter((id) => id !== lead);
  if (lead) rows.unshift(program(lead));
  if (through && lead !== "codex")
    rows.push(program(further.splice(further.indexOf("codex"), 1)[0]));
  rows.push(
    way({
      id: "router",
      name: "No plan? Pay as you go",
      text: "OpenRouter offers many AI models. You sign in there in your browser, add a few dollars and set a limit. The app does the rest.",
      actions: button(
        using === "router" ? "Sign in again" : "Open OpenRouter",
        router,
        best === "router",
      ),
    }),
  );
  for (const m of models) {
    const choice = h(
      "select",
      { "aria-label": "Model" },
      m.models.map((id) => new Option(id, id)),
    );
    const now = courseTutor.config();
    if (now.url === m.url && m.models.includes(now.model!))
      choice.value = now.model!;
    rows.push(
      way({
        id: "local",
        name: "On this computer",
        text: tr`${m.name} is running here. It is private and free. Small models write weaker lessons and make more mistakes.`,
        actions: [
          choice,
          button("Use it", () =>
            use("local", {
              provider: "api",
              url: m.url,
              model: choice.value,
            }),
          ),
        ],
      }),
    );
  }
  rows.push(
    h(
      "details.moreWays",
      {
        open: others,
        ontoggle: (e: Event) =>
          (others = (e.currentTarget as HTMLDetailsElement).open),
      },
      h("summary", "Claude Code, Codex or your own key"),
      h(
        "div.aiWays",
        further.map(program),
        way({
          id: "api",
          name: "Your own key or server",
          text: "For an API key or any server that speaks the API of OpenAI. You enter the address and the model.",
          actions: button(
            using === "api" ? "Change" : "Enter it yourself",
            () => {
              const done = after;
              after = null;
              dialog!.close();
              courseTutor.settings(done);
            },
          ),
        }),
      ),
    ),
  );
  list.replaceChildren(...rows);
}
// The learner's own ChatGPT plan, with nothing to install.
function plan(account: Account | undefined, using: string, best: string) {
  const id = "chatgpt",
    signed = account?.signed;
  return way({
    id,
    name: "ChatGPT",
    text: "For a personal ChatGPT plan such as Plus or Pro. Lessons count toward the limits of your plan.",
    note: signed
      ? [
          account.email ? tr`Signed in as ${account.email}. ` : "",
          h(
            "span.links",
            h(
              "a",
              { href: USAGE, target: "_blank", rel: "noreferrer" },
              "Manage usage",
            ),
            h(
              "button.link",
              { onclick: () => connect(true) },
              "Another account",
            ),
            h("button.link", { onclick: leave }, "Sign out"),
          ),
        ]
      : "Nothing to install. You sign in at OpenAI in your browser.",
    actions: !signed
      ? button("Continue with ChatGPT", () => connect(), best === id)
      : failed(id)
        ? renew(id, () => connect(), { provider: id })
        : button(
            using === id ? "Try it" : tr`Use ${"ChatGPT"}`,
            () => use(id, { provider: id }),
            best === id,
          ),
  });
}
// A sign-in can look fine and still not count any more.
const failed = (id: string) => state.row === id && !!state.failed;
const renew = (id: string, again: () => unknown, choice: TutorConfig) => [
  button("Sign in again", again, true),
  button("Try it", () => use(id, choice)),
];
async function connect(other = false) {
  const id = "chatgpt";
  through = true;
  show(id, "Your browser opens. Sign in there, then come back.");
  const who = await step(id, "login", id, other);
  if (!who) return;
  await Tutor.look();
  use(
    id,
    { provider: id },
    who.saved
      ? " Lemmahop uses your ChatGPT plan now."
      : " This computer has no keyring, so it lasts until you close the app.",
  );
}
async function leave() {
  show("chatgpt", "Signing out.");
  const reply = await step("chatgpt", "logout", "chatgpt");
  if (!reply) return;
  await Tutor.look();
  // The page hears that nobody may be connected any more.
  window.dispatchEvent(new Event("tutorChanged"));
  if (reply.confirmed) {
    state = {};
    draw();
  } else
    show(
      "chatgpt",
      "Signed out on this computer. OpenAI could not be reached, so it may still list Lemmahop.",
      { failed: true },
    );
}
function show(row: string, text: string, more: Partial<Going> = {}) {
  state = { row, text, ...more };
  draw();
}
// One step of the desktop app. Returns null when it was stopped.
async function step(row: string, op: string, provider?: string, other = false) {
  const id = (job = crypto.randomUUID()),
    { invoke, Channel } = native()!,
    channel = new Channel<{ url?: string; again?: boolean }>();
  channel.onmessage = (e) => {
    if (job !== id) return;
    if (e.again)
      show(row, "OpenAI asks once more in the same tab. Confirm it there.");
    if (!e.url) return;
    state.link = {
      text: "Nothing opened? Copy this address into your browser:",
      url: e.url,
    };
    draw();
  };
  try {
    const reply = await invoke<{
      signed?: boolean | null;
      saved?: boolean;
      key?: string;
      confirmed?: boolean;
    }>("tutor_connect", {
      request: { id, op, provider, ...(other ? { other } : {}) },
      onEvent: channel,
    });
    return job === id ? reply : null;
  } catch (e: any) {
    if (job !== id) return null;
    const p = programs[provider!];
    show(
      row,
      e?.code === "cancelled"
        ? e.message
        : op === "login" && p
          ? tr`The sign-in did not work. Try again, or type “${provider}” into a terminal, sign in there and come back.`
          : e?.message || "That did not work. Try again.",
      {
        failed: true,
        link:
          op === "install" && p
            ? { text: "Other ways to install it:", url: p.page }
            : null,
      },
    );
    return null;
  } finally {
    if (job === id) job = null;
  }
}
async function install(id: string) {
  show(id, tr`Installing ${programs[id].program}. This takes a minute or two.`);
  const who = await step(id, "install", id);
  if (!who) return;
  await Tutor.look();
  if (who.signed) use(id, { provider: id as Provider });
  else login(id);
}
async function login(id: string) {
  show(id, "Your browser opens. Sign in there, then come back.");
  const who = await step(id, "login", id);
  if (!who) return;
  await Tutor.look();
  use(id, { provider: id as Provider });
}
async function router() {
  show("router", "Your browser opens. Sign in there, then come back.");
  const reply = await step("router", "router");
  if (!reply) return;
  use(
    "router",
    { provider: "router", useSaved: reply.saved, key: reply.key },
    reply.saved
      ? ""
      : " This computer has no keyring, so it lasts until you close the app.",
  );
}
// A real question. Only an answer proves that everything works.
async function use(row: string, choice: TutorConfig, note = "") {
  const before = Tutor.ready() ? courseTutor.config() : null;
  courseTutor.choose(choice);
  show(row, "Asking it to say hello.");
  const mine = state;
  asking = new AbortController();
  try {
    await Tutor.ask({
      prompt: "Say hello in one short sentence.",
      kind: "chat",
      title: "Trying the connection",
      signal: asking.signal,
    });
    if (state !== mine) return;
    show(row, tr`It works. Pip is ready.${note}`, { done: true });
    list.querySelector<HTMLElement>(".way.done .primary")?.focus();
  } catch (error) {
    // What worked before stays in use.
    if (before) courseTutor.choose(before);
    if (state !== mine) return;
    if ((error as Problem).code === "login") await Tutor.look();
    const who = programs[row]?.name || "It";
    show(
      row,
      (error as Problem).code === "login"
        ? tr`${who} did not accept the sign-in. Sign in again.`
        : Tutor.explainError(error),
      { failed: true },
    );
  }
}
async function open(callback?: ((worked?: boolean) => unknown) | null) {
  if (!dialog) build();
  after = callback || null;
  state = {};
  others = active() === "api";
  lead = programs[active()] ? active() : "";
  draw();
  if (!dialog!.open) dialog!.showModal();
  (list.querySelector<HTMLElement>(".primary") || dialog!).focus();
  const [, found] = await Promise.allSettled([
    Tutor.look(),
    native()?.invoke("tutor_connect", {
      request: { id: crypto.randomUUID(), op: "local" },
      onEvent: new (native()!.Channel)(),
    }),
  ]);
  // It holds no value if the app could not look.
  models = Array.isArray((found as PromiseFulfilledResult<any>).value)
    ? (found as PromiseFulfilledResult<any>).value
    : [];
  if (dialog!.open && !state.row) draw();
}
export const Connect = { open, isOpen: () => !!dialog?.open };
