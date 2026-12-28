// One way to talk to the tutor, whichever model answers. Streams text, returns
// structured data, repairs small format errors and explains failures.
import { App } from "./app.ts";
import { Connect } from "./connect.ts";
import { Journal } from "./journal.ts";
import { openLink } from "./links.ts";
import { tutorHistory } from "./history.ts";
import type { Trace } from "./history.ts";
import { Prompts } from "./prompts.ts";
import { courseTutor } from "./studio.ts";
import { Travel } from "./travel.ts";
import { tutorUsage } from "./usage.ts";
import { Words, tr } from "./words.ts";
import type {
  ExplainCheck,
  Grade,
  Provider,
  Reply,
  RequestKind,
  TutorConfig,
  TutorReply,
  TutorRequest,
} from "./types.ts";

const native = () => window.__TAURI__?.core;
export interface Account {
  installed?: boolean;
  // null when the program does not say.
  signed?: boolean | null;
  email?: string | null;
  plan?: string | null;
}
export interface Tools {
  claude?: boolean;
  codex?: boolean;
  accounts?: Record<string, Account>;
  // The ChatGPT accounts by their place.
  plans?: Record<string, Account>;
}
// Which command line tutors are installed. Unknown until the app has looked.
let tools: Tools | null = null,
  looking = !!native();
async function look() {
  if (!native()) return;
  try {
    tools = await native()!.invoke<Tools>("tutor_tools");
  } catch {
    tools = null;
  }
}
const account = (c: TutorConfig): Account | undefined =>
  c.provider === "chatgpt"
    ? tools?.plans?.[c.account || ""]
    : tools?.accounts?.[c.provider];
const signed = (c: TutorConfig) => account(c)?.signed;
const looked = (async () => {
  if (!native()) return;
  await look();
  // The settings load after this file.
  if (document.readyState === "loading")
    await new Promise((done) =>
      document.addEventListener("DOMContentLoaded", done, { once: true }),
    );
  looking = false;
  courseTutor.suggest?.(tools);
  window.dispatchEvent(new Event("tutorChanged"));
})();

// --- several connections --------------------------------------------------------
// They stand in the order the learner chose. The first that can answer does.
const id = (c: TutorConfig) => c.provider + " " + (c.account || c.url || "");
// Whoever cannot answer rests for some minutes, so that not every request has to
// find out again. An old entry stays until it works, and nobody is told twice.
const MINUTES: Record<string, number> = {
  limit: 30,
  login: 60,
  missing: 60,
  plan: 60,
  model: 60,
};
interface Rest {
  until: number;
  code: string;
}
const rests = new Map<string, Rest>();
function resting(c: TutorConfig) {
  const rest = rests.get(id(c));
  return rest && rest.until > Date.now() ? rest : null;
}
const awake = (c: TutorConfig) => usable(c) && !resting(c);
function config(): TutorConfig {
  const all = courseTutor.all();
  return all.find(awake) || all.find(usable) || all[0] || { provider: "" };
}
const ready = () => usable(config());
// Usable means: a request has a chance.
function usable(c: TutorConfig) {
  if (c.provider === "chatgpt") return !!native() && signed(c) !== false;
  if (["claude", "codex"].includes(c.provider))
    return (
      !!native() &&
      (tools
        ? !!tools[c.provider as "claude" | "codex"] && signed(c) !== false
        : true)
    );
  if (!c.model && c.provider === "router") return false;
  if (c.provider === "api")
    return !!c.url && (Travel.local(c.url) || !!c.key || !!c.useSaved);
  return c.provider === "router" && (!!c.key || !!c.useSaved);
}
// Tutors that search the web by themselves and name the pages they found.
const searches = (c = config()) =>
  !!native() && ["claude", "chatgpt", "codex"].includes(c.provider);
// Can it look at pictures? Models of other services often cannot.
const sees = () => searches();
const names: Record<string, string> = {
  claude: "Claude",
  chatgpt: "ChatGPT",
  codex: "ChatGPT",
  router: "OpenRouter",
  api: "your own tutor",
};
const name = (c = config()) => names[c.provider] || "a tutor";
// With two accounts of the same kind the address says which one is meant.
function label(c: TutorConfig) {
  const twins = courseTutor.all().filter((x) => x.provider === c.provider),
    which =
      account(c)?.email ||
      (c.url && URL.canParse(c.url) ? new URL(c.url).host : "");
  return twins.length > 1 && which ? `${name(c)} (${which})` : name(c);
}
// Quick answers should be quick. Writing a lesson deserves the strongest model.
function model(c: TutorConfig, kind?: RequestKind) {
  if (c.model || c.provider !== "claude") return c.model;
  return kind === "write" ? "opus" : "sonnet";
}

class Problem extends Error {
  declare code: string;
  // A reply that stayed wrong, and what was wrong with it.
  declare value?: Reply;
  declare problems?: string[];
  // Why the service refused, in its own words.
  declare said?: string;
  // Whose problem it is.
  declare who?: string;
  // The model of a key or server of the learner's own, or "" if it has no name.
  declare model?: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}
export type { Problem };
// Anything can be thrown.
const asProblem = (e: any): Problem => {
  if (e instanceof Problem) return e;
  const text = String(e?.message || e);
  // Browser exceptions carry an old number as their code, so names go first.
  if (e?.name === "AbortError") return new Problem("cancelled", "");
  if (e?.name === "TimeoutError") return new Problem("timeout", text);
  if (e?.code && typeof e.code === "string") {
    const problem = new Problem(e.code, e.message || "");
    if (e.said) problem.said = e.said;
    return problem;
  }
  if (/HTTP (401|403)/.test(text)) return new Problem("login", text);
  if (/HTTP (402|429)/.test(text)) return new Problem("limit", text);
  if (/HTTP 404/.test(text)) return new Problem("model", text);
  if (/HTTP 4(?!08)/.test(text)) return new Problem("refused", text);
  if (/timed? ?out|timeout/i.test(text)) return new Problem("timeout", text);
  if (Travel.transient(text)) return new Problem("offline", text);
  return new Problem("failed", text);
};
function explainError(error: unknown): string {
  const e = asProblem(error);
  return e.model === undefined ? explain(e) : ownService(e);
}
// Whoever entered an address, a key and a model has to know which one is wrong. So
// this names what it was, and what the service itself says about it.
function ownService(e: Problem): string {
  const { who, said = "" } = e,
    text =
      (
        {
          // Without words of a service it is about the saved key.
          login: said ? tr`${who} did not accept the API key.` : "",
          model: e.model
            ? tr`${who} does not have the model “${e.model}”.`
            : tr`${who} needs the name of a model.`,
          refused: tr`${who} refused the request.`,
          limit: tr`${who} has reached its usage limit for now.`,
          // The desktop app knows why, a browser does not.
          offline: native() ? "" : tr`No connection to ${who}.`,
        } as Record<string, string>
      )[e.code] || tr(explain(e, true));
  if (!said || e.code === "cancelled") return text;
  return /^\d+$/.test(said)
    ? `${text} (HTTP ${said})`
    : tr`${text} It says: “${said}”`;
}
function explain(e: Problem, own = false): string {
  const who = e.who || name();
  if (own && ["login", "offline"].includes(e.code) && e.message)
    return e.message;
  return (
    (
      {
        missing: tr`${who} is not installed on this computer.`,
        login: tr`${who} is not signed in, or the key was rejected.`,
        limit: tr`${who} has reached its usage limit for now.`,
        refused: e.said
          ? tr`${who} refused the request: “${e.said}”`
          : tr`${who} refused the request.`,
        plan: "OpenAI does not let Lemmahop use this ChatGPT account. It takes a personal plan such as Plus or Pro.",
        offline: "No connection to the tutor.",
        timeout: "The tutor took too long.",
        cancelled: "Stopped.",
        model:
          "This model is not available. Choose another one in the settings.",
        format: "The tutor’s reply was not usable.",
      } as Record<string, string>
    )[e.code] ||
    (e.message && e.message.length < 160
      ? e.message
      : "The tutor could not answer.")
  );
}
// What the learner can do about it. Nobody should have to look for the place.
interface Remedy {
  label: string;
  // Whether an AI works afterwards.
  run: (then?: (worked?: boolean) => unknown) => unknown;
}
function remedy(error: unknown): Remedy | null {
  const label = (
    {
      login: "Connect again",
      missing: "Connect again",
      plan: "Connect again",
      model: "Check the connection",
      refused: "Check the connection",
      limit: "Use another AI",
    } as Record<string, string>
  )[asProblem(error).code];
  return label ? { label, run: (then) => courseTutor.configure(then) } : null;
}

// --- structured replies -------------------------------------------------------
// Models write LaTeX inside JSON and forget to double the backslash. JSON then
// reads \frac as a form feed followed by "rac". Undo that inside formulas.
const lost: Record<string, RegExp> = {
  "\n": /^(?:abla|atural|earrow|eg|eq|e|exists|geq|i|leq|mid|ot|otin|u|parallel)(?![a-z])/,
  "\r": /^(?:angle|brace|ceil|floor|ho|ight|ightarrow|m|oot)(?![a-z])/,
  "\t": /^(?:an|anh|au|ext|extbf|extit|extrm|frac|heta|herefore|ilde|imes|o|op|riangle)(?![a-z])/,
};
function mend(value: any): any {
  if (typeof value === "string")
    return value
      .replace(/[\b\f](?=[a-z])/g, (c) => (c === "\b" ? "\\b" : "\\f"))
      .replace(/\$[^$]+\$/g, (m) =>
        m.replace(/[\n\r\t](?=[a-z])/g, (c, at) =>
          lost[c].test(m.slice(at + 1))
            ? (
                { "\n": "\\n", "\r": "\\r", "\t": "\\t" } as Record<
                  string,
                  string
                >
              )[c]
            : c,
        ),
      );
  if (Array.isArray(value)) return value.map(mend);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, mend(v)]),
    );
  return value;
}
function parse(text: string): Reply {
  let s = String(text).trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence && /^[[{]/.test(fence[1].trim())) s = fence[1].trim();
  const start = s.search(/[[{]/),
    end = Math.max(s.lastIndexOf("}"), s.lastIndexOf("]"));
  if (start < 0 || end < start)
    throw new Problem("format", "No JSON in the reply");
  s = s.slice(start, end + 1);
  for (const attempt of [
    (x: string) => x,
    // A single backslash before anything JSON does not know.
    (x: string) =>
      x.replace(/(^|[^\\])((?:\\\\)*)\\(?!["\\/bfnrtu])/g, "$1$2\\\\"),
    (x: string) =>
      x
        .replace(/(^|[^\\])((?:\\\\)*)\\(?!["\\/bfnrtu])/g, "$1$2\\\\")
        .replace(/\\u(?![0-9a-f]{4})/gi, "\\\\u")
        .replace(/,\s*([\]}])/g, "$1"),
  ])
    try {
      return mend(JSON.parse(attempt(s)));
    } catch {}
  throw new Problem("format", "The reply was not valid JSON");
}
// Reads the finished part of JSON that is still being written.
// With `words` also a list or a text that is not complete yet.
function partial(text: string, words = false): Reply {
  const start = text.indexOf("{");
  if (start < 0) return null;
  const s = text.slice(start),
    open: string[] = [];
  let quoted = false,
    safe = 0,
    closers = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === "\\") i++;
      else if (c === '"') quoted = false;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === "{" || c === "[") open.push(c === "{" ? "}" : "]");
    else if (c === "}" || c === "]") {
      open.pop();
      safe = i + 1;
      closers = [...open].reverse().join("");
    } else if (words && c === ",") {
      safe = i;
      closers = [...open].reverse().join("");
    }
  }
  const ends = [s.slice(0, safe) + closers];
  if (words)
    // Without half of an escaped character. A name without a value is no JSON
    // and leaves the second way.
    ends.unshift(
      (quoted
        ? s.replace(/(^|[^\\])((?:\\\\)*)\\(?:u[0-9a-f]{0,3})?$/i, "$1$2") + '"'
        : s) + [...open].reverse().join(""),
    );
  for (const end of ends)
    try {
      return mend(JSON.parse(end));
    } catch {}
  return null;
}

// --- one request ---------------------------------------------------------------
// What the desktop app or the service is sent.
interface Call {
  id: string;
  provider: Provider;
  model?: string;
  url?: string;
  key?: string;
  useSaved?: boolean;
  account?: string;
  system: string;
  prompt: string;
  image?: string;
  schema?: object;
  research?: boolean;
  stream: boolean;
}
type Listeners = Pick<TutorRequest, "onText" | "signal">;
const describe = (schema: object) =>
  "\n\nReturn only one JSON object that matches this JSON Schema. No code fence, no other text. Double every backslash.\n" +
  JSON.stringify(schema);
async function send(
  c: TutorConfig,
  {
    system = "",
    prompt,
    image,
    schema,
    kind = "chat",
    research,
    onText,
    onJson,
    onLooking,
    signal,
  }: TutorRequest,
): Promise<TutorReply> {
  if (!c.provider) throw new Problem("missing", "");
  // These two take a schema as such. The others read it in the prompt.
  const structured = ["claude", "chatgpt"].includes(c.provider),
    request: Call = {
      id: crypto.randomUUID(),
      provider: c.provider,
      model: model(c, kind),
      url: c.url,
      key: c.key,
      useSaved: c.useSaved,
      account: c.account,
      system,
      prompt: schema && !structured ? prompt + describe(schema) : prompt,
      image,
      ...(schema && structured ? { schema } : {}),
      ...(research && searches(c) ? { research } : {}),
      stream: !!(onText || onJson),
    };
  if (signal?.aborted) throw new Problem("cancelled", "");
  if (native()) {
    const { invoke, Channel } = native()!;
    const channel = new Channel<{
      text?: string;
      json?: string;
      looking?: string;
    }>();
    channel.onmessage = (event) => {
      if (signal?.aborted) return;
      if (event.looking != null) onLooking?.(event.looking);
      if (event.text) onText?.(event.text);
      if (event.json || (schema && event.text))
        onJson?.((event.json || event.text)!);
    };
    const stop = () =>
      invoke("tutor_cancel", { id: request.id }).catch(() => {});
    signal?.addEventListener("abort", stop, { once: true });
    try {
      const reply = await invoke<TutorReply>("tutor", {
        request,
        onEvent: channel,
      });
      tutorUsage.record(c.provider, reply.usage);
      return reply;
    } finally {
      signal?.removeEventListener("abort", stop);
    }
  }
  if (structured || c.provider === "codex") throw new Problem("missing", "");
  return http(request, { onText: schema ? onJson : onText, signal });
}
// The browser version talks to OpenAI compatible services directly.
async function http(r: Call, { onText, signal }: Listeners) {
  const address =
    r.provider === "router"
      ? "https://openrouter.ai/api/v1/chat/completions"
      : r.url!;
  if (!URL.canParse(address))
    throw new Problem("input", "Use HTTPS, or HTTP on this computer.");
  const url = new URL(address);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !(url.protocol === "https:" || Travel.local(url.href))
  )
    throw new Problem("input", "Use HTTPS, or HTTP on this computer.");
  const content = r.image
    ? [
        { type: "text", text: r.prompt },
        {
          type: "image_url",
          image_url: {
            url:
              "data:image/" +
              (r.image.startsWith("/9j/") ? "jpeg" : "png") +
              ";base64," +
              r.image,
          },
        },
      ]
    : r.prompt;
  const limit = AbortSignal.timeout(300000);
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(r.key ? { Authorization: "Bearer " + r.key } : {}),
    },
    body: JSON.stringify({
      model: r.model,
      messages: [
        ...(r.system ? [{ role: "system", content: r.system }] : []),
        { role: "user", content },
      ],
      ...(r.stream
        ? { stream: true, stream_options: { include_usage: true } }
        : {}),
    }),
    redirect: "error",
    credentials: "omit",
    signal: signal ? AbortSignal.any([signal, limit]) : limit,
  });
  if (!response.ok) {
    const { status } = response,
      problem = asProblem(Error("HTTP " + status)),
      reply = await response.json().catch(() => null),
      words = Array.isArray(reply) ? reply[0] : reply,
      said = words?.error?.message || words?.detail || words?.error;
    problem.said =
      typeof said === "string" && said
        ? `${said.slice(0, 300)} (${status})`
        : String(status);
    // A page that is not there is an address, and only words can be about a model.
    if (status === 404 && !/model/i.test(problem.said))
      throw Object.assign(
        new Problem(
          "failed",
          "The tutor address was not found. Check it in Settings.",
        ),
        { said: problem.said },
      );
    throw problem;
  }
  let answer = "",
    usage = null;
  if (!(response.headers.get("content-type") || "").includes("event-stream")) {
    const body = await response.json().catch(() => null);
    if (!body)
      throw new Problem(
        "failed",
        "The tutor address did not answer as expected. Check it in Settings.",
      );
    if (body.error)
      throw Object.assign(new Problem("failed", ""), {
        said: String(body.error.message || body.error).slice(0, 300),
      });
    answer = body.choices?.[0]?.message?.content || "";
    usage = body.usage;
    if (answer) onText?.(answer);
  } else {
    const reader = response
      .body!.pipeThrough(new TextDecoderStream())
      .getReader();
    let rest = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const lines = (rest + value).split(/\r?\n/);
      rest = lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith("data:") || line.includes("[DONE]")) continue;
        let event;
        try {
          event = JSON.parse(line.slice(5));
        } catch {
          continue;
        }
        if (event.error)
          throw Error(
            String(event.error.message || "The service failed").slice(0, 160),
          );
        const delta = event.choices?.[0]?.delta?.content;
        if (delta) {
          answer += delta;
          onText?.(delta);
        }
        usage = event.usage || usage;
      }
    }
  }
  if (!answer.trim()) throw new Problem("failed", "The reply was empty.");
  tutorUsage.record(r.provider, usage);
  return { answer, data: null, usage };
}
async function ask(
  request: TutorRequest,
  trace: Trace = {},
): Promise<TutorReply> {
  const journal = Journal.of(request.signal),
    question = request,
    kept = await journal?.find(question);
  request = { ...request, prompt: request.prompt + Words.wish };
  trace.stage = request.title || "Pip";
  if (kept) {
    request.signal?.throwIfAborted();
    request.onText?.(kept.answer);
    request.onJson?.(kept.data ? JSON.stringify(kept.data) : kept.answer);
    return kept;
  }
  const full = (request.system ? request.system + "\n\n" : "") + request.prompt,
    tried = new Set<string>();
  // Chosen when it is its turn. While it waited, another one may have taken over.
  const next = () =>
    request.only
      ? !tried.size && request.only
      : courseTutor.all().find((c) => awake(c) && !tried.has(id(c)));
  for (;;) {
    let c = config(),
      reply: TutorReply | undefined;
    try {
      const run = () => {
        c = next() || c;
        tried.add(id(c));
        return tutorHistory.capture(
          { ...c, model: model(c, request.kind), prompt: full },
          trace,
          () => send(c, request).then((r) => (reply = r).answer),
        );
      };
      await Travel.limited(
        run,
        request.urgent ??
          !(["write", "background"] as (RequestKind | undefined)[]).includes(
            request.kind,
          ),
        request.soon,
      );
      rests.delete(id(c));
      await journal?.keep(question, reply!);
      return reply!;
    } catch (e) {
      const problem = asProblem(e),
        { code } = problem,
        known = rests.has(id(c));
      problem.who = label(c);
      if (["router", "api"].includes(c.provider)) {
        problem.model = c.model || "";
        if (c.url && URL.canParse(c.url)) problem.who = new URL(c.url).host;
      }
      if (request.only) throw problem;
      if (MINUTES[code])
        rests.set(id(c), { code, until: Date.now() + MINUTES[code] * 60000 });
      // The core may have found out just now that the sign-in has ended.
      if (code === "login") look();
      const other = next();
      if (other && (MINUTES[code] || code === "refused")) {
        if (!known && code !== "refused") handOver(problem, other);
        // What is there of the first answer does not belong to the second.
        request.onRepair?.([]);
        continue;
      }
      const way = remedy(problem);
      if (code === "limit") {
        if (c.provider === "chatgpt")
          tell(problem, "Manage usage", () => openLink(USAGE));
      } else if (way && !request.quiet) tell(problem, way.label, way.run);
      throw problem;
    }
  }
}
// It goes on by itself, but nobody should wonder who answers now.
const handOver = (problem: Problem, other: TutorConfig) =>
  Connect.isOpen() ||
  App.toast(tr`${explainError(problem)} ${label(other)} takes over.`, {
    label: "Connections",
    run: () => courseTutor.configure(),
  });
// Where OpenAI shows what the plan has used, and sets limits for this app.
export const USAGE = "https://chatgpt.com/settings/usage";
// Signed out in the meantime, or used up. One tap leads to the place that solves it.
let told = -Infinity;
function tell(problem: Problem, label: string, run: () => unknown) {
  if (Connect.isOpen() || performance.now() - told < 60000) return;
  told = performance.now();
  App.toast(explainError(problem), { label, run });
}
// Ask for data. `check` returns a list of problems. They go back once, in words.
// A picture helps, but nothing may fail because of it. An old Claude Code takes none, for
// example. Then the same is asked once more without it.
async function seeing<T>(
  image: string | undefined,
  run: (image: string) => Promise<T>,
): Promise<T> {
  try {
    return await run(image || "");
  } catch (e: any) {
    if (!image || !BLIND.includes(e.code)) throw e;
    return run("");
  }
}
const BLIND = ["failed", "refused", "input"];
async function json(
  request: TutorRequest,
  check: (value: Reply) => string[] = () => [],
): Promise<Reply> {
  let note = "";
  for (let round = 0; ; round++) {
    const trace: Trace = {},
      reply = await ask({ ...request, prompt: request.prompt + note }, trace);
    let value: Reply, problems: string[];
    try {
      value = reply.data ? mend(reply.data) : parse(reply.answer);
      problems = check(value);
    } catch (e) {
      problems = [(e as Error).message];
    }
    if (!problems.length) return value;
    trace.issue?.(problems.slice(0, 12).join("\n"));
    if (round >= (request.repairs ?? 1)) {
      const e = new Problem("format", problems.slice(0, 3).join(" "));
      e.value = value;
      e.problems = problems;
      throw e;
    }
    request.onRepair?.(problems);
    note =
      "\n\nYour previous reply had these problems. Return the complete corrected object.\n- " +
      problems.slice(0, 12).join("\n- ") +
      (value ? "\nPrevious reply:\n" + JSON.stringify(value) : "");
  }
}
// What the tutor says about an answer in the learner's own words.
export interface Judgement {
  points: boolean[];
  grade: Grade;
  feedback: string;
  // What the feedback is about, as it stands in the answer.
  words?: string;
  misconception: string;
}
// The marks and the words are handed over while they are written.
async function judge(
  step: ExplainCheck,
  said: string,
  onPart?: (part: Partial<Judgement>) => void,
): Promise<Judgement> {
  let raw = "";
  const r = await json(
    {
      ...Prompts.judge({
        prompt: step.prompt,
        answer: step.answer,
        points: step.points,
        said,
      }),
      kind: "chat",
      title: "Reading an answer",
      onRepair: () => (raw = ""),
      onJson(delta: string) {
        const part = partial((raw += delta), true);
        if (part) onPart?.(part);
      },
    },
    (v) =>
      Array.isArray(v?.points) &&
      v.points.length === step.points.length &&
      [1, 2, 3, 4].includes(v.grade) &&
      typeof v.feedback === "string"
        ? []
        : [
            "Return one boolean per key point, a grade from 1 to 4 and the feedback.",
          ],
  );
  return {
    ...r,
    misconception: /^thinks|^denkt/i.test(r.misconception || "")
      ? r.misconception.slice(0, 160)
      : "",
  };
}
export const Tutor = {
  ready,
  config,
  usable,
  resting,
  account,
  label,
  id,
  // It works again, or it is another one now.
  wake: (c: TutorConfig) => rests.delete(id(c)),
  searches: () => searches(),
  sees,
  name: () => name(),
  ask,
  seeing,
  json,
  judge,
  parse,
  partial,
  mend,
  explainError,
  remedy,
  looked,
  look,
  settled: () => !looking,
  tools: () => tools,
  model: (kind: RequestKind) => model(config(), kind),
};
