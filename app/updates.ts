// New versions of the desktop app. It only looks. Nothing is loaded or installed
// before the learner clicks, and nothing is said during a lesson.
import { App } from "./app.ts";
import { $, h, icon } from "./dom.ts";
import { tr } from "./words.ts";

// What src-tauri/src/update.rs says about the app and about a newer version.
interface Running {
  version: string;
  channel: string;
  // Which state of the code. Nothing in a copy that was built by hand.
  build: number | null;
  updates: boolean;
}
interface Newer {
  version: string;
  // From the server, as pairs of a build and what it changed.
  changes?: any;
}

const invoke = window.__TAURI__?.core?.invoke,
  CHANNEL = "lemmahop-channel",
  QUIET = "lemmahop-updates-quiet",
  LATER = "lemmahop-update-later",
  HOURS = 4;
let app: Running | null = null, // what runs here
  found: Newer | null = null, // the newer version
  state: "" | "looking" | "newest" | "loading" | "failed" = "",
  share = { loaded: 0, total: 0 },
  problem = "",
  dialog: HTMLDialogElement | null = null,
  after: (() => unknown) | null = null;
const listeners = new Set<() => void>();
const read = (key: string) => {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
};
const write = (key: string, value: string) => {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {}
};
const channel = () => read(CHANNEL) || app?.channel || "stable";
// 0.2.1-preview.312 is the 312th state of the code, on its way to 0.2.1.
function called(version: string) {
  const [, number] = /-preview\.(\d+)$/.exec(version) || [];
  return number ? tr`Preview ${number}` : version;
}
const news = (): string[] =>
  (found?.changes || [])
    .filter((x: unknown) => Array.isArray(x) && !(x[0] <= app!.build!))
    .map((x: unknown[]) => String(x[1]));
function changed() {
  if (dialog?.open) App.keepFocus(dialog, draw);
  for (const fn of listeners) fn();
}
async function look(quiet?: boolean | Event) {
  if (!app?.updates || state === "looking" || state === "loading") return;
  const wanted = channel();
  state = "looking";
  changed();
  try {
    const next = await invoke!<Newer | null>("update_check", {
      channel: wanted,
    });
    if (wanted !== channel()) {
      state = "";
      return look(quiet);
    }
    found = next;
    state = found ? "" : "newest";
  } catch (error) {
    // Nobody asked, so nobody has to hear that GitHub did not answer.
    problem = String(error);
    state = quiet === true ? "" : "failed";
  }
  changed();
}
async function install() {
  if (!found || state === "loading") return;
  const events = new window.__TAURI__!.core.Channel<typeof share>();
  share = { loaded: 0, total: 0 };
  events.onmessage = (event) => {
    share = event;
    const bar = dialog?.querySelector("progress");
    if (bar) progress(bar);
  };
  state = "loading";
  changed();
  try {
    // The app starts again after this.
    await invoke!("update_install", { onEvent: events });
  } catch (error) {
    problem = String(error);
    state = "failed";
    changed();
  }
}
const mega = (bytes: number) => Math.round(bytes / 1e6);
function progress(bar: HTMLProgressElement) {
  const { loaded, total } = share;
  if (total) {
    bar.max = total;
    bar.value = loaded;
  }
  bar.nextElementSibling!.textContent = !loaded
    ? tr("Starting the download…")
    : total && loaded >= total
      ? tr("Installing. Lemmahop starts again in a moment.")
      : total
        ? tr`${mega(loaded)} of ${mega(total)} MB`
        : tr`${mega(loaded)} MB`;
}
function status() {
  if (state === "loading") {
    const bar = h("progress", { "aria-label": "Update" }),
      box = h("div.updating", bar, h("small", { role: "status" }));
    progress(bar);
    return [box];
  }
  if (state === "failed")
    return [
      h("p.notice", { role: "status" }, problem),
      h(
        "div.actions",
        h(
          "button",
          { onclick: () => (found ? install() : look()) },
          "Try again",
        ),
      ),
    ];
  if (found) {
    const lines = news();
    return [
      h("h3", tr`${called(found.version)} is ready`),
      lines.length > 0 &&
        h(
          "ul.news",
          lines.slice(0, 12).map((x) => h("li", { lang: "en" }, x)),
          lines.length > 12 && h("li", tr`and ${lines.length - 12} more`),
        ),
      h(
        "div.actions",
        h("button.primary", { onclick: install }, "Update and restart"),
      ),
      h("small", "Your courses and your place in a lesson stay."),
    ];
  }
  return [
    state === "newest" &&
      h(
        "p",
        { role: "status" },
        app!.channel === "preview" && channel() === "stable"
          ? "This preview is newer than the last release. You get the next release as soon as it is out."
          : "You have the newest version.",
      ),
    h(
      "div.actions",
      h(
        "button",
        { onclick: () => look(), disabled: state === "looking" },
        state === "looking" ? "Looking…" : "Look for a new version",
      ),
    ),
  ];
}
function choices() {
  const pick = h(
    "select",
    { id: "channel" },
    new Option(tr("Releases, tried out"), "stable"),
    new Option(tr("Previews, every change at once"), "preview"),
  );
  pick.value = channel();
  pick.disabled = state === "loading";
  pick.onchange = () => {
    write(CHANNEL, pick.value);
    found = null;
    state = state === "looking" ? state : "";
    look();
  };
  return h(
    "div.updateChoices",
    h("label", { htmlFor: "channel" }, "Which versions?", pick),
    h(
      "label.check",
      h("input", {
        type: "checkbox",
        checked: !read(QUIET),
        onchange: (e) => write(QUIET, e.target.checked ? "" : "yes"),
      }),
      h("span", "Look for new versions by itself"),
    ),
  );
}
function draw() {
  dialog!.replaceChildren(
    ...([
      h(
        "div.dialogHead",
        h("h2", { id: "updatesTitle" }, "Updates"),
        h(
          "button.quiet.icon",
          { "aria-label": "Close", onclick: () => dialog!.close() },
          icon("close"),
        ),
      ),
      h("p", tr`This is Lemmahop ${called(app!.version)}.`),
      ...(app!.updates
        ? [...status(), choices()]
        : [
            h(
              "p",
              "This copy was built from the source code, so it does not update itself.",
            ),
          ]),
      others,
    ].filter(Boolean) as Node[]),
  );
}
// Licences ask to be shown. The list is long, so it is only read on request.
const others = h(
  "details.others",
  {
    async ontoggle() {
      const list = others.querySelector("pre")!;
      if (!others.open || list.textContent) return;
      const reply = await fetch("build/THIRD_PARTY.txt").catch(() => null);
      if (reply?.ok) list.textContent = await reply.text();
    },
  },
  h("summary", "Lemmahop is built on the work of others"),
  h(
    "p",
    "Lemmahop itself is free software under the GNU AGPL, version 3 or later. These are the licences of the other parts.",
  ),
  h("pre", { tabIndex: 0 }),
);
function open(callback?: () => unknown) {
  if (!dialog) {
    dialog = h("dialog#updates", {
      "aria-labelledby": "updatesTitle",
      tabIndex: -1,
    });
    dialog.onclose = () => {
      const done = after;
      after = null;
      done?.();
    };
    document.body.append(dialog);
  }
  after = callback || null;
  if (!dialog.open) dialog.showModal();
  draw();
  dialog.focus();
  if (!found && !state) look();
}
// One line on the start page, until this version is installed or put off.
function notice() {
  const box = h("div.updateLine", { hidden: true }),
    fill = () => {
      box.hidden =
        !found || read(LATER) === found.version || state === "loading";
      if (box.hidden) return box.replaceChildren();
      box.replaceChildren(
        h("span", tr`Lemmahop ${called(found!.version)} is ready.`),
        h("button.link", { onclick: () => open(show) }, "What is new"),
        h(
          "button.link",
          {
            onclick() {
              write(LATER, found!.version);
              changed();
            },
          },
          "Later",
        ),
      );
    },
    show = () => box.querySelector("button")?.focus();
  listeners.clear();
  listeners.add(fill);
  fill();
  return box;
}
// Ready once the app has said what it is. In a browser there is nothing to update.
const ready = (async () => {
  if (!invoke) return;
  app = await invoke<Running>("app_version").catch(() => null);
  if (!app) return;
  $("#updateSettings").hidden = false;
  const quietly = () => read(QUIET) || look(true);
  setTimeout(quietly, 4000);
  setInterval(quietly, HOURS * 3600000);
})();
export const Updates = {
  open,
  notice,
  look,
  ready,
  version: () => app?.version || "",
};
