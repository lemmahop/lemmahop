// The connection to Any: accounts, study spaces, shared pages and diagnostics.
// Everything here is optional. Without it courses stay on this device.
import { App } from "./app.ts";
import { Courses } from "./courses.ts";
import { h, icon, type Child } from "./dom.ts";
import { Journey } from "./journey.ts";
import { Lesson } from "./lesson.ts";
import { ios } from "./platform.ts";
import { Records } from "./records.ts";
import { Progress, begun, type Moving } from "./progress.ts";
import { state } from "./state.ts";
import { SyncStatus } from "./sync-status.ts";
import { Words, tr } from "./words.ts";
import type { Course, LessonData, Step } from "./types.ts";

// The account and study space the app is connected to.
export interface Connection {
  account: string;
  network: string;
  port: number;
  managed: boolean;
  linked: boolean;
  space: string;
  name: string;
}
// An account before a study space is chosen.
type Account = Omit<Connection, "space" | "name">;
interface Space {
  id: string;
  name: string;
  role: string;
}

const invoke = window.__TAURI__?.core.invoke,
  key = "lemmahop-connection-v1";
let active: Connection | null = null,
  candidate: Account,
  working = false;
try {
  active = JSON.parse(localStorage.getItem(key) || "null");
} catch {}
const identity = (action: string) => invoke!("identity", { action });
const startAccount = (linked?: boolean) =>
  identity(linked ? "linked-start" : "start");

async function api(
  op: string,
  data: Record<string, unknown> = {},
  connection: Partial<Connection> | null = active,
) {
  const call = () =>
    invoke!("workspace", { request: { ...connection, ...data, op } });
  // The built-in Any picks a new port whenever it restarts. On an iPad it also restarts
  // when the other account was open in between.
  if (connection?.managed && (ios || connection === active))
    connection.port = await startAccount(connection.linked);
  try {
    return await call();
  } catch (error) {
    // A child can exit between the identity check and the workspace read.
    // Reacquire its port. Never blindly replay a possibly committed write.
    if (
      connection?.managed &&
      connection === active &&
      ["resume", "read", "list", "records"].includes(op) &&
      String(error).includes("Cannot reach Any on port")
    ) {
      connection.port = await startAccount(connection.linked);
      if (connection !== active) throw error;
      return call();
    }
    throw error;
  }
}

// Lasts as long as Any reports changes in this space, also those of other devices.
async function listen(connection: Connection, told: () => void) {
  const { Channel } = window.__TAURI__!.core,
    channel = new Channel<null>();
  channel.onmessage = told;
  if (connection.managed)
    connection.port = await startAccount(connection.linked);
  await invoke!("watch", { request: connection, onEvent: channel });
}

// --- dialog -----------------------------------------------------------------------
const dialog = h("dialog", {
  id: "library",
  "aria-labelledby": "syncTitle",
  tabIndex: -1,
});
dialog.innerHTML = `
<div class="dialogHead"><h2 id="syncTitle"></h2><button id="leave" class="quiet icon" aria-label="Close"></button></div>
<div id="setup">
<p id="accountHint"></p>
<div id="accounts" class="aiWays"></div>
<details class="moreWays"><summary>More options</summary>
<div id="moreAccounts" class="aiWays"></div>
<button id="anyLog" class="link">Show the connection log</button>
</details>
</div>
<div id="restore" hidden data-html2canvas-ignore>
<p id="loginHelp"></p>
<label for="words">Any recovery words</label>
<input id="words" type="password" maxlength="512" spellcheck="false" autocapitalize="off" autocomplete="off">
<p><small>Use a device you trust. Lemmahop saves your recovery words in the system keyring. Any keeps a device key and study data on disk.</small></p>
<div class="actions"><button class="primary" id="linkAccount">Sign in and sync</button><button id="cancelLink" class="quiet">Back</button></div>
</div>
<div id="backup" hidden data-html2canvas-ignore>
<div id="keepWords">
<p id="whyWords"></p>
<ol id="phrase" class="phrase" translate="no"></ol>
<button id="copyWords" class="link">Copy them for my password manager</button>
<ul class="advice">
<li><strong>Keep them outside this device.</strong> A password manager on several devices is a good place, or a sheet of paper at home.</li>
<li><strong>Nobody can give them back to you.</strong> Neither Lemmahop nor Any knows them, and you see them only now.</li>
<li><strong>Show them to nobody.</strong> Whoever has them can open your account.</li>
</ul>
<div class="actions"><button id="stored" class="primary">I have stored them</button></div>
</div>
<form id="checkWords" hidden>
<p>Look them up where you stored them. Then you know that they are safe.</p>
<div id="asked" class="asked"></div>
<div class="actions"><button class="primary" id="confirm">Check</button><button id="showWords" type="button" class="quiet">Show the words again</button></div>
</form>
</div>
<div id="choose" hidden>
<p>Your courses are kept in a space. Only you can see your progress. Everyone in the space can read notes, images and study material.</p>
<label class="takeAlong" id="bringRow"><input type="checkbox" id="bring" checked><span></span></label>
<div id="spaces" class="aiWays"></div>
<form class="way" id="newSpace">
<div><label for="spaceName">New space</label><input id="spaceName" value="Lemmahop" maxlength="60" autocomplete="off"></div>
<div class="actions"><button id="create">Create and use</button></div>
</form>
<div class="under"><button id="refreshSpaces" class="link">Refresh the list</button><small id="who"></small></div>
</div>
<output role="status"></output>`;
Words.page(dialog);
document.body.append(dialog);
const $ = <E extends Element = HTMLElement>(s: string) =>
    dialog.querySelector<E>(s)!,
  status = $("output");
$("#leave").append(icon("close"));
const sections = ["setup", "restore", "backup", "choose"];
function show(id: string, title: string) {
  $("#syncTitle").textContent = tr(title);
  $<HTMLInputElement>("#words").value = "";
  for (const name of sections) $("#" + name).hidden = name !== id;
  status.textContent = "";
  if (!dialog.open) dialog.showModal();
  dialog.focus();
  dialog.scrollTop = 0;
}
// Where to go on typing. Nothing can take the focus while something is working.
let next: HTMLElement | null = null;
async function task(fn: () => unknown) {
  if (working) return;
  working = true;
  next = null;
  status.textContent = tr("Working…");
  const controls = [
    ...dialog.querySelectorAll<
      HTMLButtonElement | HTMLSelectElement | HTMLInputElement
    >("button,select,input"),
  ].filter((b) => !b.disabled);
  controls.forEach((b) => (b.disabled = true));
  try {
    await fn();
    if (status.textContent === tr("Working…")) status.textContent = "";
  } catch (e) {
    status.textContent = tr(String(e).replace(/^Error: /, ""));
  } finally {
    working = false;
    controls.forEach((b) => (b.disabled = false));
    (next as HTMLElement | null)?.focus();
  }
}
const bind = (id: string, fn: () => unknown) =>
  ($("#" + id).onclick = () => task(fn));
// One choice in the dialog: what it is for whom, and the button for it.
const way = (name: Child, text: Child, actions: Child, note?: Child) =>
  h(
    "section.way",
    h("div", h("h3", name), h("p", text), note),
    h("div.actions", actions),
  );
const act = (id: string, label: string, fn: () => unknown, main = false) =>
  h(
    "button#" + id + (main ? ".primary" : ""),
    { onclick: () => task(fn) },
    label,
  );
// Names that people chose are never translated.
const named = (name: string) => new Text(name);
// Nothing secret stays in the page.
dialog.onclose = () => {
  $<HTMLInputElement>("#words").value = "";
  phrase = [];
  $("#phrase").replaceChildren();
  $("#asked").replaceChildren();
};
dialog.oncancel = (e) => {
  if (working) e.preventDefault();
};
$("#leave").onclick = () => dialog.close();

// --- the connection log -------------------------------------------------------------
const log = h("dialog", {
  id: "anyDiagnostics",
  "aria-label": "Connection log",
});
log.innerHTML = `
<div class="row"><h2>Connection log</h2><button id="closeAnyLog" class="quiet icon" aria-label="Close"></button></div>
<p>The last 100 events on this device since the app started, newest first.</p>
<div class="actions"><button id="refreshAnyLog">Refresh</button><button id="copyAnyLog">Copy</button><button id="clearAnyLog">Clear</button></div>
<pre tabindex="0"></pre>`;
Words.page(log);
document.body.append(log);
log.querySelector("#closeAnyLog")!.append(icon("close"));
const output = log.querySelector("pre")!,
  copy = log.querySelector<HTMLButtonElement>("#copyAnyLog")!;
async function readLog() {
  copy.textContent = tr("Copy");
  try {
    const events = await identity("diagnostics");
    output.textContent = tr(
      events
        .reverse()
        .map(
          ({ time, message }: { time: number; message: string }) =>
            new Date(time * 1000).toLocaleString(Words.locale) + "  " + message,
        )
        .join("\n") || "No events yet.",
    );
  } catch {
    output.textContent = tr("Could not read the log.");
  }
}
export const showAnyLog = () => {
  log.showModal();
  readLog();
};
$("#anyLog").onclick = showAnyLog;
log.querySelector<HTMLButtonElement>("#closeAnyLog")!.onclick = () =>
  log.close();
log.querySelector<HTMLButtonElement>("#refreshAnyLog")!.onclick = readLog;
log.querySelector<HTMLButtonElement>("#clearAnyLog")!.onclick = async () => {
  try {
    await identity("clear-diagnostics");
    await readLog();
  } catch {
    output.textContent = tr("Could not clear the log.");
  }
};
copy.onclick = async () => {
  try {
    await navigator.clipboard.writeText(output.textContent!);
    copy.textContent = tr("Copied");
  } catch {
    copy.textContent = tr("Select the text to copy");
  }
};

// --- signing in -----------------------------------------------------------------------
let protection: { linked: boolean; custody: string } | null = null;
function showWords(linked: boolean, custody: string) {
  protection = custody === "none" ? null : { linked, custody };
  const migrate = custody === "legacy";
  show(
    "restore",
    migrate
      ? "Protect this account"
      : protection
        ? "Restore keyring access"
        : "Sign in with Any",
  );
  next = $<HTMLElement>("#words");
  $("#loginHelp").textContent = tr(
    migrate
      ? "Back up your recovery words first. Lemmahop restarts Any, checks that the account opens from the keyring and then deletes the old unencrypted wallet.key file. Your study space stays in place."
      : protection
        ? "Enter the recovery words of this account to restore its saved sign-in."
        : "Enter the recovery words of your Any account. The first sync needs a connection to the Any network or to another synced device.",
  );
  $("#linkAccount").textContent = tr(
    migrate
      ? "Move to the keyring and remove the old wallet"
      : protection
        ? "Restore sign-in"
        : "Sign in and sync",
  );
}
// Any Desktop signs in by itself. Lemmahop only needs to find it.
const external = h(
  "section.way#external",
  h(
    "div",
    h("h3", "Any Desktop"),
    h(
      "p",
      "If it is open on this computer, Lemmahop can use its account without recovery words. It has to stay open to sync.",
    ),
  ),
  h("div.actions", act("discover", "Find it", discover)),
  h(
    "div.wide",
    h("div#found.actions"),
    h(
      "details",
      h("summary", "Enter its address"),
      h(
        "label",
        { htmlFor: "port" },
        "The address from Settings → API in Any Desktop",
      ),
      h(
        "div.row",
        h("input#port", {
          type: "text",
          placeholder: "http://127.0.0.1:31310",
          autocomplete: "off",
          spellcheck: false,
        }),
        act("connect", "Connect", byAddress),
      ),
    ),
  ),
);
async function setup() {
  show("setup", "Sync with Any");
  const [bundled, linked, own] = await Promise.all(
    ["bundled", "linked-custody", "custody"].map(identity),
  );
  const accounts: HTMLElement[] = [],
    more: HTMLElement[] = [];
  $("#accountHint").hidden = !!active;
  $("#accountHint").textContent = tr(
    bundled
      ? "Use your courses on several devices, and get them back if one breaks. Any syncs them end-to-end encrypted."
      : "Use your courses on several devices, and get them back if one breaks. For that, Lemmahop needs the app Any Desktop here.",
  );
  if (active) {
    const { name, managed, linked } = active;
    accounts.push(
      way(
        [named(name), h("span.chip.known", "In use")],
        [
          SyncStatus.line(),
          !managed && h("span", "Synced through Any Desktop. Keep it open."),
        ],
        [
          managed &&
            act(linked ? "signIn" : "own", "Another space", () =>
              launch(linked),
            ),
          SyncStatus.stage() === "failed" &&
            act("syncAgain", "Try again", async () => {
              await Progress.retry();
              await setup();
            }),
          act("later", "Stop syncing", stop),
        ],
        h("small", "If you stop, your courses stay on this device."),
      ),
    );
    const left = waiting();
    if (left)
      accounts.push(
        way(
          tr`${left === 1 ? "1 course is" : tr`${left} courses are`} only on this device`,
          tr`What you did there is not in “${name}” yet, so nothing protects it.`,
          act("bringRest", "Take them along", () => {
            refresh({ notes: false });
            dialog.close();
          }),
        ),
      );
  }
  if (bundled) {
    // An account that is open already has its own row above.
    if (!active?.managed || !active.linked)
      (active ? more : accounts).push(
        linked === "none"
          ? way(
              "You use Any already",
              "Sign in with the recovery words of your account. This device becomes one more of yours.",
              act("signIn", "Sign in with Any", signIn, !active),
            )
          : way(
              "Your Any account",
              "You are signed in on this device.",
              act("signIn", "Open", signIn, !active),
            ),
      );
    if (!active?.managed || active.linked)
      (active || linked !== "none" ? more : accounts).push(
        own === "none"
          ? way(
              "New to Any",
              "Create an account here, without an email address. You get a few words that you have to keep safe.",
              act("own", "Create an account", create),
            )
          : way(
              "Your Lemmahop account",
              "You created it on this device.",
              act("own", "Open", create),
            ),
      );
  }
  // On an iPad no other app can lend its account.
  if (!ios) (bundled ? more : accounts).push(external);
  if (bundled)
    for (const [custody, linkedOne, protect, lost] of [
      [
        linked,
        true,
        "Protect your Any account",
        "Your Any account does not open?",
      ],
      [
        own,
        false,
        "Protect your Lemmahop account",
        "Your Lemmahop account does not open?",
      ],
    ] as const) {
      if (custody === "none") continue;
      const id = linkedOne ? "protectLinked" : "protectOwn",
        words = () => showWords(linkedOne, custody);
      if (custody === "legacy")
        accounts.push(
          way(
            protect,
            "Its key is still in a file that is not encrypted. Move it to the keyring of the system.",
            act(id, "Protect it", words),
          ),
        );
      else
        more.push(
          way(
            lost,
            "The keyring may have lost the sign-in. Enter your recovery words once more.",
            act(id, "Restore sign-in", words),
          ),
        );
    }
  $("#accounts").replaceChildren(...accounts);
  $("#moreAccounts").replaceChildren(...more);
  $<HTMLDetailsElement>(".moreWays").open = false;
  if (!ios) {
    $("#found").replaceChildren();
    $<HTMLInputElement>("#port").value =
      active && !active.managed ? String(active.port) : "";
  }
  $<HTMLInputElement>("#spaceName").value = "Lemmahop";
}
// Courses on this device that the learner put something into, and that are not in the
// space that is in use.
const waiting = () =>
  (Progress.here()?.courses || []).filter(
    (c) =>
      begun(c) &&
      !(
        active &&
        state.courses?.some((x) => JSON.stringify(x) === JSON.stringify(c))
      ),
  ).length;
async function connect(
  port: number,
  managed: boolean,
  linked = false,
  expected: Pick<Connection, "account" | "network"> | null = null,
) {
  const { account, network, spaces } = await api("connect", { port }, null);
  if (
    expected &&
    (account !== expected.account || network !== expected.network)
  )
    throw Error("The account changed. Find it again.");
  candidate = { account, network, port, managed, linked };
  $("#who").textContent = tr`Identity ${account} · Network ${network}`;
  // The space from another computer first.
  const rank = (s: Space) => (s.name === "Lemmahop" ? 0 : 1),
    list = (spaces as Space[]).toSorted((a, b) => rank(a) - rank(b)),
    known = list.some((s) => !rank(s));
  found = list.length;
  $("#spaces").replaceChildren(
    ...list.map((s) =>
      way(
        named(s.name),
        { owner: "Your space", writer: "Shared with you" }[s.role] || s.role,
        h(
          "button.use" + (rank(s) ? "" : ".primary"),
          { onclick: () => task(() => use(s)) },
          "Use this space",
        ),
      ),
    ),
  );
  $("#create").classList.toggle("primary", !known);
  const n = active ? 0 : waiting();
  $("#bringRow").hidden = !n;
  $<HTMLInputElement>("#bring").checked = true;
  $("#bringRow span").textContent =
    tr`Take ${n === 1 ? "my course" : tr`my ${n} courses`} and my progress along`;
  $("#refreshSpaces").hidden = !spaces.length && !linked;
  show("choose", "Choose a study space");
  if (linked && !spaces.length)
    status.textContent = tr(
      "No spaces yet. Refresh when Any has finished syncing.",
    );
}
bind("refreshSpaces", () =>
  connect(candidate.port, candidate.managed, candidate.linked, candidate),
);
async function discover() {
  $("#found").replaceChildren();
  const matches = await identity("discover");
  if (!matches.length)
    throw Error(
      "No running account found. Open Any Desktop first, or enter its address.",
    );
  for (const entry of matches)
    $("#found").append(
      h(
        "button",
        {
          onclick: () => task(() => connect(entry.port, false, false, entry)),
        },
        tr`Open ${entry.account}`,
      ),
    );
}
function byAddress() {
  const match = $<HTMLInputElement>("#port")
    .value.trim()
    .match(/^(?:http:\/\/(?:127\.0\.0\.1|localhost):)?(\d{4,5})\/?$/i);
  if (!match || +match[1] < 1024 || +match[1] > 65535)
    throw Error("Paste the local address from Any Desktop or enter its port.");
  return connect(+match[1], false);
}
const launch = async (linked = false) => {
  status.textContent = tr(
    linked
      ? "Opening your account and waiting for Any to sync…"
      : "Opening your account…",
  );
  return connect(await startAccount(linked), true, linked);
};
async function signIn() {
  if (await identity("linked-exists")) return launch(true);
  showWords(true, "none");
}
bind("cancelLink", setup);
bind("linkAccount", async () => {
  const words = $<HTMLInputElement>("#words").value.trim();
  $<HTMLInputElement>("#words").value = "";
  if (!words) throw Error("Enter your recovery words.");
  const linked = protection?.linked ?? true;
  if (protection) await invoke!("protect_any", { words, linked });
  else await invoke!("link_any", { words });
  await setup();
  await launch(linked);
});
// --- a new account ----------------------------------------------------------------------
// The words are the only key. Whoever loses them and the computer loses the courses, so
// the app explains that and lets the learner look a few of them up.
let phrase: string[] = [],
  asked: number[] = [];
async function create() {
  // Whoever closed the app before the words were stored gets them once more.
  const words = (await identity("exists"))
    ? await identity("unstored")
    : await identity("init");
  if (!words) return launch();
  phrase = words.trim().split(/\s+/);
  showPhrase();
}
function showPhrase() {
  show("backup", "Your recovery words");
  $("#keepWords").hidden = false;
  $("#checkWords").hidden = true;
  $("#whyWords").textContent =
    tr`These ${phrase.length} words are the key to your account. With them you sign in on your other devices, and get your courses back if this one breaks.`;
  $("#copyWords").textContent = tr("Copy them for my password manager");
  $("#phrase").replaceChildren(
    ...phrase.map((word) => {
      const item = document.createElement("li");
      item.textContent = word;
      return item;
    }),
  );
}
bind("copyWords", async () => {
  try {
    await navigator.clipboard.writeText(phrase.join(" "));
    $("#copyWords").textContent = tr("Copied. Paste them there right away.");
  } catch {
    $("#copyWords").textContent = tr("Select the text to copy");
  }
});
bind("stored", () => {
  const all = phrase.map((_, i) => i);
  asked = [];
  while (asked.length < 3)
    asked.push(...all.splice(Math.floor(Math.random() * all.length), 1));
  asked.sort((a, b) => a - b);
  $("#keepWords").hidden = true;
  $("#phrase").replaceChildren();
  $("#checkWords").hidden = false;
  $("#asked").replaceChildren(
    ...asked.map((i) =>
      h(
        "label",
        tr`Word ${i + 1}`,
        h("input", {
          type: "text",
          autocomplete: "off",
          autocapitalize: "off",
          spellcheck: false,
        }),
      ),
    ),
  );
  next = $<HTMLElement>("#asked input");
});
bind("showWords", showPhrase);
$<HTMLFormElement>("#checkWords").onsubmit = (e) => {
  e.preventDefault();
  task(async () => {
    const said = [...dialog.querySelectorAll<HTMLInputElement>("#asked input")],
      wrong = said.findIndex(
        (x, i) => x.value.trim().toLowerCase() !== phrase[asked[i]],
      );
    if (wrong >= 0) {
      next = said[wrong];
      throw Error(
        tr`Word ${asked[wrong] + 1} is a different one. Look it up again where you stored them.`,
      );
    }
    await identity("stored");
    phrase = [];
    $("#asked").replaceChildren();
    await launch();
    if (!found) await createSpace();
  });
};

// --- the space ----------------------------------------------------------------------------
let found = 0;
// From one space to another nothing moves.
const along = () =>
  !active && ($("#bringRow").hidden || $<HTMLInputElement>("#bring").checked);
function select(id: string, name: string, notes: boolean) {
  if (!id) throw Error("Any returned no space");
  const moving = along() && (waiting() || notes) ? { notes } : null;
  active = { ...candidate, space: id, name };
  localStorage.setItem(key, JSON.stringify(active));
  refresh(moving);
  dialog.close();
  App.go("today");
  App.toast(tr`Connected to “${name}”.`);
}
// Only the learner is in a new space, so the notes can come along without asking.
async function createSpace() {
  const s = await api(
    "create",
    { name: $<HTMLInputElement>("#spaceName").value },
    candidate,
  );
  select(s.id, s.name, along() && !!Progress.here()?.note.trim());
}
$<HTMLFormElement>("#newSpace").onsubmit = (e) => {
  e.preventDefault();
  task(createSpace);
};
async function use({ id, name }: Space) {
  const notes =
    along() &&
    Progress.ownNotes({ ...candidate, space: id, name }) &&
    (await App.confirm({
      title: "Take your notes along?",
      text: tr`Everyone in “${name}” can then read them. Otherwise they stay on this device, and you see them again when you stop syncing.`,
      action: "Take them along",
      other: "Leave them here",
    }));
  select(id, name, notes);
}
async function stop() {
  await Progress.takeBack();
  // They know it. The line on the start page can wait until there is a lot more.
  putOff(state.courses);
  active = null;
  localStorage.removeItem(key);
  refresh();
  dialog.close();
  App.go("today");
  App.toast("Your courses are only on this device now.");
}

// --- saving --------------------------------------------------------------------------
const account = h("button#openAccount", {
  "aria-haspopup": "dialog",
  hidden: !invoke,
  onclick() {
    document.querySelector<HTMLElement>("#preferences")!.hidden = true;
    task(setup);
  },
});
document.querySelector("#sync")!.after(account);
document.querySelector<HTMLElement>("#syncState")!.onclick = () =>
  SyncStatus.stage() === "choice" ? Progress.choose() : task(setup);
function refresh(moving?: Moving | null) {
  account.textContent = tr(
    active ? tr`Sync · ${active.name}` : "Sync with Any",
  );
  const target = active;
  Progress.connect(
    target,
    (op, data) => api(op, data, target),
    // Once after a successful sync, outside the queue that saves progress.
    () => api("migrateOutline", {}, target).catch(() => {}),
    moving,
    (told) => listen(target!, told),
  );
  Records.connect(
    Progress.scope(),
    target && {
      space: target.space,
      send: (op, data) => api(op, data, target),
      async hear(about, told) {
        const { Channel } = window.__TAURI__!.core,
          channel = new Channel<any>();
        channel.onmessage = told;
        if (target.managed) target.port = await startAccount(target.linked);
        await invoke!("watch_lesson", {
          request: { ...target, about },
          onEvent: channel,
        });
      },
      leave: () => void invoke!("leave_lesson").catch(() => {}),
    },
  );
}

// One line on the start page, early enough that not much can get lost. Whoever puts it
// off sees it again when there is a lot more, and three times at most.
const LATER = "lemmahop-sync-later",
  FROM = [3, 12, 40];
let safe = !invoke;
const lines = new Set<() => void>();
if (invoke)
  identity("bundled")
    .then((bundled) => (safe = !bundled))
    .catch(() => (safe = true))
    .then(() => lines.forEach((fn) => fn()));
const finished = (courses: Course[] = []) =>
  courses.reduce((sum, c) => sum + c.done.length, 0);
function putOff(courses?: Course[]) {
  const next = FROM.findIndex((n) => n > finished(courses));
  localStorage.setItem(LATER, String(next < 0 ? FROM.length : next));
}
function notice(courses: Course[]) {
  const box = h("div.updateLine", { hidden: true }),
    fill = () => {
      const from = FROM[Number(localStorage.getItem(LATER)) || 0];
      box.hidden = safe || !!active || !(finished(courses) >= from);
      box.replaceChildren(
        ...(box.hidden
          ? []
          : [
              h(
                "span",
                "Your courses are only on this device. If it breaks, they are gone.",
              ),
              h(
                "button.link",
                { onclick: () => task(setup) },
                "Keep them safe",
              ),
              h(
                "button.link",
                {
                  onclick() {
                    putOff(courses);
                    fill();
                  },
                },
                "Later",
              ),
            ]),
      );
    };
  lines.clear();
  lines.add(fill);
  fill();
  return box;
}

// --- pages in the space -----------------------------------------------------------------
// A lesson as an ordinary page that everyone in the space can read.
function page(t: LessonData) {
  const out = [];
  // Only some kinds of step have these.
  type Loose = Step & { guess?: boolean; title?: string; caption?: string };
  for (const s of Lesson.steps(t) as Loose[]) {
    if (s.guess) continue;
    if (s.title) out.push("## " + s.title);
    if (s.type === "text") out.push(s.text);
    else if (s.type === "example")
      out.push(
        s.steps.some((x) => x.code)
          ? "```\n" +
              s.steps.map((x) => Lesson.line(x, s.lang)).join("\n") +
              "\n```"
          : s.steps.map((x, i) => i + 1 + ". " + x.text).join("\n"),
      );
    else if (s.type === "check")
      out.push(
        Lesson.asked(s).replace(/^.*/, "**$&**") +
          "\n\n" +
          [Lesson.solution(s), s.why].filter(Boolean).join("\n\n"),
      );
    else if (s.kind === "flow") out.push(s.items.join(" → "));
    else if (s.kind === "table")
      out.push(
        [s.head, s.head.map(() => "---"), ...s.rows]
          .map((r) => "| " + r.join(" | ") + " |")
          .join("\n"),
      );
    else if (s.kind === "code") out.push("```\n" + s.code + "\n```");
    else if (s.kind === "tool" && s.shows) out.push(s.shows);
    else if ((s.kind === "picture" || s.kind === "original") && s.tour)
      out.push(...s.tour.map((x) => x.text));
    if (s.caption) out.push(s.caption);
  }
  return (
    out.join("\n\n") +
    (t.requires?.length ? "\n\nBuilds on · " + t.requires.join(", ") : "")
  );
}
async function share(c: Course, t: LessonData) {
  const concept = Journey.key(t.concept || t.name),
    saved = Courses.all()
      .map((x) => x.conceptPages?.[concept])
      .find(Boolean);
  if (saved)
    return App.toast(tr`This lesson is already a page in “${active!.name}”.`);
  const yes = await App.confirm({
    title: "Share this lesson?",
    text: tr`Everyone in “${active!.name}” can then read the lesson as a page. Your answers and your progress stay private.`,
    action: "Create the page",
  });
  if (!yes) return;
  const scope = Progress.scope();
  try {
    const id = await api("concept", {
      courseId: c.id,
      courseName: c.name,
      name: t.name,
      text: page(t),
    });
    if (Progress.scope() !== scope) return;
    Courses.update(c.id, (x) => ({
      ...x,
      conceptPages: { ...x.conceptPages, [concept]: id },
    }));
    App.toast(tr`Saved as a page in “${active!.name}”.`);
  } catch (e) {
    App.toast(String(e).replace(/^Error: /, ""));
  }
}
// Pages from before courses had their own folder in Any.
const organize = (c: Course) =>
  api("organize", {
    ids: [
      ...c.pages.filter((p) => !p.text).map((p) => p.id),
      ...Object.values(c.conceptPages || {}),
    ],
    courseId: c.id,
    courseName: c.name,
  });
export const Workspace = {
  active: () => active,
  api,
  setup: () => task(setup),
  refresh: () => refresh(),
  notice,
  share,
  shareable: () => !!active,
  organize,
  page,
  destination: () => (active ? tr`“${active.name}” in Any` : "this device"),
};
