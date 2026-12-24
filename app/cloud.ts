// Some languages need a compiler that does not fit into the app. A free public
// service runs their code instead, once the learner has agreed to that. Only this
// file knows the service, so another one can take its place.
import { h, icon } from "./dom.ts";
import type { Answers } from "./plugins.ts";
import { tr } from "./words.ts";

// A compiler as the service names it.
export interface Compiler {
  lang: string;
  id: string;
  options: string;
  args?: string[];
}
// What came of compiling and running.
export interface Ran {
  built: boolean;
  compiler: string;
  out: string;
  trouble: string;
  late: boolean;
}

const KEY = "lemmahop-cloud",
  WAIT = 40000; // the service stops a program itself after 20 seconds
const SERVICE = {
  name: "Compiler Explorer",
  place: "godbolt.org",
  policy: "https://godbolt.org/#privacy",
  request({ lang, id, options, args }: Compiler, source: string) {
    return [
      `https://${this.place}/api/compiler/${id}/compile`,
      {
        source,
        lang,
        options: {
          userArguments: options,
          compilerOptions: { executorRequest: true },
          filters: { execute: true },
          executeParameters: { args, stdin: "" },
        },
        allowStoreCodeDebug: false,
      },
    ] as const;
  },
  read(reply: any): Ran {
    const text = (rows?: { text: string }[]) =>
      (Array.isArray(rows) ? rows : [])
        .map((r) => String(r?.text ?? ""))
        .join("\n")
        // The compiler colours its messages for a terminal.
        .replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")
        .replaceAll("<source>", "line");
    if (!reply || typeof reply !== "object" || !("code" in reply))
      throw Error("The service gave an answer that makes no sense.");
    return {
      built: reply.didExecute === true,
      compiler: text(reply.buildResult?.stderr),
      out: text(reply.stdout),
      trouble: text(reply.stderr),
      late: reply.timedOut === true,
    };
  },
};
let answer = "";
try {
  answer = localStorage.getItem(KEY) || "";
} catch {}
const allowed = () => answer === "yes",
  listeners = new Set<() => void>();
function allow(yes: boolean) {
  answer = yes ? "yes" : "no";
  try {
    localStorage.setItem(KEY, answer);
  } catch {}
  for (const fn of listeners) fn();
}

// "compiler" is { lang, id, options, args } as the service names them. Returns { built, compiler, out, trouble, late }. Throws an error with the text
// for the learner in "plain" when the service cannot be used right now.
async function run(
  compiler: Compiler,
  source: string,
  { signal }: { signal?: AbortSignal } = {},
) {
  if (!allowed()) throw Error("Nobody agreed to use the service.");
  const [url, body] = SERVICE.request(compiler, source),
    signals = [AbortSignal.timeout(WAIT), signal].filter(
      Boolean,
    ) as AbortSignal[];
  const sorry = (plain: string) => Object.assign(Error(plain), { plain });
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.any(signals),
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw sorry(
      (e as Error).name === "TimeoutError"
        ? tr`${SERVICE.name} takes too long at the moment.`
        : tr`${SERVICE.name} cannot be reached. Are you online?`,
    );
  }
  if (res.status === 429)
    throw sorry(tr`${SERVICE.name} has a lot to do. Wait a minute.`);
  if (!res.ok)
    throw sorry(
      tr`${SERVICE.name} does not work at the moment (${res.status}).`,
    );
  try {
    return SERVICE.read(await res.json());
  } catch (e) {
    if (signal?.aborted) throw e;
    throw sorry(tr`${SERVICE.name} gave an answer the app cannot read.`);
  }
}

// --- asking for permission ------------------------------------------------------------
// The same words in a lesson, beside a plan and in the settings.
const words = (name: string) => [
  h(
    "p",
    tr`Lemmahop has no ${name} compiler of its own. ${SERVICE.name}, a free public service, can compile and run your code.`,
  ),
  h(
    "p",
    tr`It gets the code of the task, which is what you write and the tests. It does not get your name or your course. ${SERVICE.place} sees your internet address, as every website does. `,
    h(
      "a",
      { href: SERVICE.policy, target: "_blank", rel: "noreferrer" },
      "What it keeps",
    ),
  ),
];
function ask(name: string, { yes, no, later = "Not now" }: Answers) {
  return h(
    "section.cloudAsk",
    h("strong", tr`Run ${name} in the cloud?`),
    words(name),
    h(
      "div.actions",
      h(
        "button.primary",
        {
          onclick() {
            allow(true);
            yes?.();
          },
        },
        "Allow it",
      ),
      h(
        "button.quiet",
        {
          onclick() {
            allow(false);
            no?.();
          },
        },
        later,
      ),
    ),
  );
}
function open(name: string, after?: () => unknown) {
  const dialog = h("dialog#cloud", { "aria-labelledby": "cloudTitle" }),
    close = () => dialog.close(),
    button = (kind: string, yes: boolean, text: string) =>
      h(
        "button" + kind,
        {
          onclick() {
            allow(yes);
            close();
          },
        },
        text,
      );
  dialog.append(
    h(
      "div.dialogHead",
      h("h2", { id: "cloudTitle" }, tr`${name} in the cloud`),
      h(
        "button.quiet.icon",
        { "aria-label": "Close", onclick: close },
        icon("close"),
      ),
    ),
    h("p", "Python and JavaScript run in the app. Nothing leaves it."),
    ...words(name),
    h("p", h("strong", allowed() ? "It is on." : "It is off.")),
    h(
      "div.actions",
      allowed()
        ? [
            h("button.primary", { onclick: close }, "Keep it on"),
            button(".quiet", false, "Turn it off"),
          ]
        : [
            button(".primary", true, "Allow it"),
            h("button.quiet", { onclick: close }, "Leave it off"),
          ],
    ),
  );
  dialog.onclose = () => {
    dialog.remove();
    after?.();
  };
  document.body.append(dialog);
  dialog.showModal();
}
// What an add-on for a language needs, if this question is all of its setup.
const consent = (name: string) => ({
  state: (): "on" | "off" => (allowed() ? "on" : "off"),
  declined: () => answer === "no",
  status: () => tr`Runs on ${SERVICE.name}.`,
  ask: (answers: Answers) => ask(name, answers),
  open: (after?: () => unknown) => open(name, after),
  onChange: (fn: () => void) => listeners.add(fn),
});
export const CloudRun = {
  run,
  consent,
  allowed,
  allow,
  name: SERVICE.name,
};
