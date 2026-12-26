// Which speech model listens on this device: the list to choose from, the downloads, and
// a model that somebody already has. The files are the business of core/src/whisper.rs.
import { h, icon } from "./dom.ts";
import { missing } from "./voice.ts";
import { tr } from "./words.ts";

interface Choice {
  model?: string;
  path?: string;
}
interface About {
  models: { id: string; bytes: number; here: boolean }[];
  // "ready", or what is missing with the present choice.
  need: string;
  // The one of the list that listens now.
  using: string | null;
  // From the environment variable WHISPER_MODEL.
  preset: string | null;
  loading: { id: string; done: number } | null;
}
const NAMES: Record<string, [name: string, note: string]> = {
  tiny: ["Tiny", "The fastest, but it often mishears."],
  base: ["Base", "Fast, and fine for short, clear sentences."],
  small: ["Small", "A good choice for most computers."],
  turbo: [
    "Large Turbo",
    "Understands the most, also technical terms. It takes several seconds.",
  ],
};
const invoke = window.__TAURI__?.core.invoke;
const KEY = "lemmahop-speech-model";
function read(): Choice {
  try {
    const { model, path } = JSON.parse(localStorage.getItem(KEY) || "{}");
    return path
      ? { path: String(path) }
      : model
        ? { model: String(model) }
        : {};
  } catch {
    return {};
  }
}
let choice = read();
function choose(c: Choice) {
  choice = c;
  localStorage.setItem(KEY, JSON.stringify(c));
}
const call = (op: string, more: object = {}) =>
  invoke!<string>("studio", { request: { op, provider: "local", ...more } });
const about = async (c = choice): Promise<About> =>
  JSON.parse(await call("speechModels", c));
const size = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;
const wrong: Record<string, string> = {
  path: "There is no file at this path.",
  format:
    "This is not a Whisper model for whisper.cpp. Such files usually are called ggml-….bin.",
};

// The list, wherever somebody needs it. `ready` is called once a model can listen.
function panel(ready?: () => void) {
  const box = h("div.speechModels"),
    name = "speech-" + Math.random().toString(36).slice(2);
  if (!invoke) return box;
  // What went wrong last, and the path as far as it is typed.
  let trouble = "",
    typed = choice.path || "",
    watching = false;
  async function use(c: Choice) {
    const { need } = await about(c);
    if (wrong[need]) trouble = wrong[need];
    else {
      trouble = "";
      choose(c);
      if (need === "ready") ready?.();
    }
    await draw();
  }
  async function load(id: string) {
    trouble = "";
    const running = call("speechDownload", { model: id });
    watch();
    try {
      await running;
      await use({ model: id });
    } catch (e: any) {
      trouble = String(e.message || e);
      if (trouble === "The download was stopped.") trouble = "";
      await draw();
    }
  }
  // A download goes on when the page behind it closes, so the list asks how far it is.
  async function watch() {
    if (watching) return;
    watching = true;
    do {
      await new Promise((r) => setTimeout(r, 400));
      const now = await about();
      if (!now.loading) break;
      const bar = box.querySelector<HTMLProgressElement>("progress");
      if (bar?.title === now.loading.id) bar.value = now.loading.done;
      else await draw(now);
    } while (box.isConnected);
    watching = false;
    if (box.isConnected) await draw();
  }
  const pick = (on: boolean, c: Choice, label: string) =>
    h("input", {
      type: "radio",
      name,
      checked: on,
      "aria-label": label,
      onchange: () => use(c),
    });
  async function draw(now?: About) {
    now ??= await about();
    const { using, loading } = now,
      own = choice.path,
      field = h("input", {
        type: "text",
        value: typed,
        placeholder: "/path/to/ggml-large-v3.bin",
        spellcheck: false,
        "aria-label": "Path to a Whisper model",
        oninput(e) {
          typed = e.currentTarget.value;
        },
      }),
      rows = now.models.map((m) => {
        const [title, note] = NAMES[m.id] || [m.id, ""],
          busy = loading?.id === m.id;
        return h(
          m.here ? "label.speechModel" : "div.speechModel",
          m.here
            ? pick(!own && using === m.id, { model: m.id }, title)
            : h("span.speechDot"),
          h(
            "span",
            h("strong", title),
            " ",
            h("small", size(m.bytes)),
            busy
              ? h("progress", {
                  max: m.bytes,
                  value: loading.done,
                  title: m.id,
                  "aria-label": "Download",
                })
              : h("small.speechNote", note),
          ),
          busy
            ? h(
                "button",
                { type: "button", onclick: () => call("speechStop") },
                "Stop",
              )
            : !m.here
              ? h(
                  "button",
                  {
                    type: "button",
                    disabled: !!loading,
                    "aria-label": tr`Download ${title}`,
                    onclick: () => load(m.id),
                  },
                  "Download",
                )
              : h(
                  "button.quiet.icon",
                  {
                    type: "button",
                    title: "Remove from this device",
                    "aria-label": tr`Remove ${title} from this device`,
                    async onclick(e) {
                      e.preventDefault();
                      await call("speechRemove", { model: m.id });
                      if (choice.model === m.id) choose({});
                      await draw();
                    },
                  },
                  icon("trash"),
                ),
        );
      });
    const focus = box.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).getAttribute("aria-label")
      : null;
    box.replaceChildren(
      ...([
        now.need === "cli" && h("p.notice", missing.cli),
        ...rows,
        now.preset &&
          !own &&
          !choice.model &&
          h("small", tr`In use: ${now.preset} (WHISPER_MODEL)`),
        h(
          "form.speechOwn",
          {
            onsubmit(e) {
              e.preventDefault();
              const path = typed.trim();
              if (path) use({ path });
            },
          },
          h(
            "label",
            own && !wrong[now.need]
              ? "Your own model is in use:"
              : "Do you already have a model? Any Whisper model for whisper.cpp works:",
            field,
          ),
          h(
            "span.actions",
            h("button", "Use this file"),
            own &&
              h(
                "button.quiet",
                {
                  type: "button",
                  onclick() {
                    typed = "";
                    use({});
                  },
                },
                "Stop using it",
              ),
          ),
        ),
        (trouble || (own && wrong[now.need])) &&
          h("p.notice", { role: "alert" }, trouble || wrong[now.need]),
      ].filter(Boolean) as Node[]),
    );
    if (focus)
      for (const x of box.querySelectorAll<HTMLElement>("[aria-label]"))
        if (x.getAttribute("aria-label") === focus) x.focus();
    if (loading) watch();
  }
  draw().catch((e) =>
    box.replaceChildren(h("p.notice", String(e.message || e))),
  );
  return box;
}

// Whoever speaks with one of the small models hears once that there are better ones.
async function better(): Promise<boolean> {
  try {
    if (!invoke || localStorage.getItem(KEY + "-told")) return false;
    const { using } = await about();
    if (choice.path || !["tiny", "base"].includes(using || "")) return false;
    localStorage.setItem(KEY + "-told", "1");
    return true;
  } catch {
    return false;
  }
}
export const Speech = {
  // What a request for this device carries along.
  choice: () => ({ ...choice }),
  panel,
  better,
};
