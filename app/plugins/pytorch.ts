// A Python with PyTorch on this computer, for lessons that need more than the small
// one in the page. The desktop app sets it up in its own folder and runs code behind
// a fence. This file has the page for the setup and a kernel like pythonKernel().
import { App } from "../app.ts";
import { h, icon } from "../dom.ts";
import { Plugins } from "../plugins.ts";
import { CodeTask } from "../task.ts";
import { tr } from "../words.ts";
import type { Dataset, Output } from "../python.ts";

const native = () => window.__TAURI__?.core;
const PACKAGES = ["torch", "numpy", "matplotlib", "pandas", "sklearn"];
const STEPS: Record<string, string> = {
  tool: "Get the installer",
  python: "Set up Python",
  packages: "Load PyTorch, NumPy, pandas and Matplotlib",
  check: "Train something tiny as a test",
};
const DEVICES: Record<string, string> = {
  cpu: "It runs on the processor, which is enough for small networks.",
  mps: "It can use the graphics chip of your Mac.",
  cuda: "It can use your graphics card.",
};
// { supported, ready, fenced, torch, device, mb } from the app
interface LocalState {
  supported: boolean;
  ready: boolean;
  fenced?: boolean;
  torch?: string;
  device?: string;
  mb?: number;
}
let state: LocalState = { supported: false, ready: false },
  dialog: HTMLDialogElement | null = null,
  after: (() => unknown) | null = null,
  // While it is being set up.
  job: { id: string; step: string; mb: number } | null = null,
  problem = "";

function ask(op: string, more: object = {}, onEvent?: (event: any) => void) {
  const { invoke, Channel } = native()!,
    channel = new Channel();
  if (onEvent) channel.onmessage = onEvent;
  return invoke("python_local", {
    request: { op, ...more },
    onEvent: channel,
  });
}
async function look() {
  try {
    state = (await ask("look")) || state;
  } catch {
    // The page runs in a browser, or the app is older.
  }
  return state;
}
const looked = native() ? look() : Promise.resolve(state);
// Code that a model wrote may only run by itself where it cannot reach anything.
const trusted = () => !!(state.ready && state.fenced);

function kernel(datasets: Dataset[] = []) {
  const id = crypto.randomUUID(),
    ready = ask("start", { id }).then(async () => {
      for (const { name, bytes } of datasets) {
        let text = "";
        for (const b of new Uint8Array(bytes)) text += String.fromCharCode(b);
        await run(
          `import base64\nwith open(${JSON.stringify(name)}, "wb") as f:\n    f.write(base64.b64decode("${btoa(text)}"))`,
        );
      }
    });
  let over = false;
  ready.catch(() => {});
  async function run(code: string): Promise<Output> {
    let reply;
    try {
      reply = await ask("execute", { id, code });
    } catch (e: any) {
      throw Error(e?.message || "Python stopped.");
    }
    if (typeof reply.error === "string") throw Error(reply.error);
    return { text: reply.text || "", png: reply.png || null };
  }
  return {
    async execute(code: string) {
      try {
        await ready;
      } catch (e: any) {
        throw Error(e?.message || "Python could not start.");
      }
      if (over) throw Error("Python stopped.");
      return run(code);
    },
    stop() {
      over = true;
      // A stop during the start would come too early.
      const end = () => ask("stop", { id }).catch(() => {});
      ready.then(end, end);
    },
  };
}

// --- the page for the setup ----------------------------------------------------------
function build() {
  dialog = h("dialog#pytorch", {
    "aria-labelledby": "pytorchTitle",
    tabIndex: -1,
  });
  dialog.onclose = () => {
    const done = after;
    after = null;
    done?.();
  };
  document.body.append(dialog);
}
const size = (mb: number) =>
  mb >= 950 ? tr`${(mb / 1000).toFixed(1)} GB` : tr`${Math.round(mb)} MB`;
function progress() {
  const names = Object.keys(STEPS),
    at = names.indexOf(job!.step);
  return h(
    "ol.setupSteps",
    names.map((name, i) =>
      h(
        "li",
        {
          data: { state: i < at ? "done" : i === at ? "now" : "" },
          "aria-current": i === at ? "step" : null,
        },
        h("span.mark", { "aria-hidden": "true" }, i < at ? "✓" : ""),
        h(
          "span",
          STEPS[name],
          i === at && job!.mb > 0 && h("small", " · " + size(job!.mb)),
        ),
      ),
    ),
  );
}
function draw() {
  if (!dialog?.open) return;
  const { ready } = state;
  dialog.replaceChildren(
    ...([
      h(
        "div.dialogHead",
        h("h2", { id: "pytorchTitle" }, "PyTorch on this computer"),
        h(
          "button.quiet.icon",
          { "aria-label": "Close", onclick: () => dialog!.close() },
          icon("close"),
        ),
      ),
      h(
        "p",
        ready
          ? tr`PyTorch ${state.torch} works. ${DEVICES[state.device!] || ""}`
          : "Researchers and companies build neural networks with PyTorch. With it you train real ones in your lessons.",
      ),
      !ready &&
        h(
          "p",
          "Lemmahop sets up its own Python for this. Your computer stays as it is, and you can remove it here at any time.",
        ),
      h(
        "p.fence",
        state.fenced === false
          ? "This computer cannot shield your files from code in this Python. Lessons therefore do not use it. In a practice notebook it runs when you press Run."
          : tr`Code in lessons runs behind a fence. It cannot use the internet or read your files.${ready ? "" : " The setup tests that."}`,
      ),
      job
        ? progress()
        : !ready &&
          h("p.setupSize", "Loads about 350 MB and needs 1.5 GB of space."),
      problem && h("div.notice", { role: "alert" }, problem),
      h("p.visuallyHidden", { role: "status" }, job ? STEPS[job.step] : ""),
      h(
        "div.actions",
        job
          ? [
              h("button", { onclick: stop }, "Stop"),
              h(
                "button.quiet",
                { onclick: () => dialog!.close() },
                "Go on learning meanwhile",
              ),
            ]
          : ready
            ? [
                h(
                  "button.primary",
                  { onclick: () => dialog!.close() },
                  "Go on",
                ),
                h(
                  "button.quiet",
                  { onclick: remove },
                  tr`Remove it (${size(state.mb || 1500)})`,
                ),
              ]
            : h(
                "button.primary",
                { onclick: setup },
                problem ? "Try again" : "Set it up",
              ),
      ),
    ].filter(Boolean) as Node[]),
  );
}
function stop() {
  if (job) native()!.invoke("tutor_cancel", { id: job.id });
}
async function setup() {
  problem = "";
  CodeTask.stop();
  const mine = (job = { id: crypto.randomUUID(), step: "tool", mb: 0 });
  draw();
  try {
    state = await ask("install", { id: mine.id }, (e) => {
      if (job !== mine || !STEPS[e?.step]) return;
      Object.assign(mine, { step: e.step, mb: e.mb || 0 });
      draw();
    });
    if (!dialog!.open) App.toast("PyTorch is ready.");
  } catch (e: any) {
    if (e?.code !== "cancelled")
      problem = e?.message || "That did not work. Try again.";
    await look();
    if (!dialog!.open && problem)
      App.toast(problem, { label: "Open", run: () => open() });
  }
  job = null;
  draw();
  dialog!.querySelector<HTMLElement>(".actions .primary")?.focus();
  for (const fn of listeners) fn();
}
async function remove() {
  if (!confirm(tr("Remove Python and PyTorch? You can set it up again later.")))
    return;
  CodeTask.stop();
  try {
    state = await ask("remove");
  } catch (e: any) {
    problem = e?.message || "It could not be removed.";
  }
  draw();
  for (const fn of listeners) fn();
}
const listeners = new Set<() => void>();
async function open(callback?: () => unknown) {
  if (!dialog) build();
  after = callback || null;
  if (!job) problem = "";
  await look();
  if (!dialog!.open) dialog!.showModal();
  draw();
  dialog!.focus();
}
Plugins.add({
  id: "pytorch",
  name: "PyTorch",
  about: "Build and train real neural networks in your lessons.",
  when: "the goal is to build, train or understand neural networks in code",
  rules:
    "  With torch use small tensors with given values or a fixed seed, on the CPU, without torch.compile or extra worker processes.",
  invite: "Set up PyTorch",
  with: "PyTorch is ready. The lessons use it.",
  without: "The lessons then use plain Python.",
  looked,
  state: () => (state.ready ? "on" : state.supported ? "off" : "none"),
  status: () =>
    tr`PyTorch ${state.torch} on this computer${state.fenced === false ? ", only in notebooks" : ""}`,
  busy: () => !!job,
  open,
  onChange: (fn: () => void) => listeners.add(fn),
  python: {
    brings: [...PACKAGES, "scikit_learn"],
    packages: () => (trusted() ? PACKAGES : []),
    kernel,
  },
});
export const LocalPython = { state: () => state, open };
