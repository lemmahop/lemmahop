// Session-only diagnostics. Never retain the config object, credentials or images.
import { Progress } from "./progress.ts";
import { Words, tr } from "./words.ts";

const panel = document.createElement("dialog");
panel.id = "tutorLog";
panel.setAttribute("aria-label", tr("Prompt history"));
panel.innerHTML = `
    <div><strong>Prompt history</strong><button id="clearLog">Clear</button><button id="closeLog">Close</button></div>
    <label><input type="checkbox" id="recordLog"> Record tutor requests in this workspace</label>
    <small>Includes private study material. Kept in memory until reload or workspace change. Up to 400 requests or 16 million characters.</small>
    <div><input type="search" placeholder="Search files, prompts and replies" aria-label="Search history">
    <label><input type="checkbox" id="issuesOnly"> Issues only</label></div>
    <small role="status"></small>
    <div class="historyGrid"><div id="requestsList"></div><article></article></div>`;
Words.page(panel);
document.body.append(panel);
const el = <E extends HTMLElement = HTMLElement>(selector: string) =>
  panel.querySelector<E>(selector)!;
const record = el<HTMLInputElement>("#recordLog"),
  search = el<HTMLInputElement>("input[type=search]"),
  issues = el<HTMLInputElement>("#issuesOnly"),
  list = el("#requestsList"),
  detail = el("article");
// What a request is called in the list. A problem found later is added to it.
export interface Trace {
  stage?: string;
  source?: string;
  issue?: (message: string) => void;
}
interface Entry {
  id: number;
  title: string;
  model: string;
  time: string;
  prompt: string;
  reply: string;
  state: string;
  issue: string;
}
let scope: string | null | undefined,
  selected: Entry | null | undefined,
  size = 0,
  sequence = 0,
  entries: Entry[] = [];
function clear() {
  entries = [];
  size = 0;
  selected = null;
  search.value = "";
  issues.checked = false;
  list.replaceChildren();
  detail.replaceChildren();
  render();
}
function workspace(id: string | null) {
  if (scope === id) return;
  scope = id;
  record.checked = false;
  clear();
  panel.close();
}
function add<K extends keyof HTMLElementTagNameMap>(
  parent: HTMLElement,
  tag: K,
  text: string,
) {
  const node = document.createElement(tag);
  node.textContent = tr(text);
  parent.append(node);
  return node;
}
function show(entry: Entry | undefined) {
  selected = entry;
  detail.replaceChildren();
  if (!entry) return;
  add(detail, "strong", entry.title);
  add(detail, "small", [entry.time, entry.model, entry.state].join(" · "));
  if (entry.issue) add(detail, "p", entry.issue);
  for (const [label, text] of [
    ["Prompt", entry.prompt],
    ["Raw reply", entry.reply],
  ]) {
    if (!text) continue;
    const button = add(detail, "button", tr`Copy ${label.toLowerCase()}`);
    button.onclick = async () => {
      try {
        await navigator.clipboard.writeText(text);
        button.textContent = tr("Copied");
      } catch {
        button.textContent = tr("Select the text to copy");
      }
    };
    add(detail, "pre", text);
  }
  detail.scrollTop = 0;
}
function render() {
  if (!panel.open) return;
  const q = search.value.trim().toLowerCase();
  const matches = entries.filter(
    (e) =>
      (!issues.checked || e.issue) &&
      (!q ||
        [e.title, e.prompt, e.reply, e.issue, e.model].some((t) =>
          t.toLowerCase().includes(q),
        )),
  );
  el("[role=status]").textContent = tr(
    entries.length
      ? tr`${matches.length} of ${entries.length} requests`
      : record.checked
        ? "Waiting for a tutor request…"
        : "Enable recording before retrying.",
  );
  if (!matches.includes(selected!)) show(matches[0]);
  const focus = list.querySelector<HTMLElement>(":focus")?.dataset.id;
  list.replaceChildren();
  for (const e of matches) {
    const button = add(list, "button", e.title);
    button.dataset.id = String(e.id);
    button.setAttribute("aria-pressed", String(e === selected));
    add(button, "small", e.time + " · " + (e.issue ? "⚠ Check" : e.state));
    button.onclick = () => {
      show(e);
      render();
    };
  }
  if (focus)
    list
      .querySelector<HTMLElement>('[data-id="' + focus + '"]')
      ?.focus({ preventScroll: true });
}
function update(e: Entry) {
  while (entries.length > 400 || size > 16000000) {
    const old = entries.pop()!;
    size -= old.prompt.length + old.reply.length;
  }
  if (panel.open && e === selected) show(e);
  render();
}
async function capture<T>(
  config: { provider?: string; model?: string; prompt?: unknown },
  trace: Trace | undefined,
  send: () => Promise<T>,
) {
  if (!record.checked || scope !== Progress.scope()) return send();
  const id = ++sequence;
  const e: Entry = {
    id,
    title:
      "#" +
      id +
      " · " +
      [trace?.stage || "Tutor", trace?.source].filter(Boolean).join(" · "),
    model: [config.provider, config.model].filter(Boolean).join(" · "),
    time: new Date().toLocaleTimeString(),
    prompt: String(config.prompt ?? ""),
    reply: "",
    state: "Sending",
    issue: "",
  };
  entries.unshift(e);
  size += e.prompt.length;
  update(e);
  if (trace)
    trace.issue = (msg) => {
      if (!entries.includes(e) || e.issue.length > 1200) return;
      e.issue += (e.issue ? "\n" : "") + msg;
      update(e);
    };
  const start = performance.now();
  try {
    const result = await send();
    if (entries.includes(e)) {
      e.reply = String(result);
      size += e.reply.length;
      e.state = ((performance.now() - start) / 1000).toFixed(1) + " s";
      update(e);
    }
    return result;
  } catch (error) {
    // Provider exceptions can contain request headers or URLs.
    e.issue = String(error).match(/HTTP \d{3}/)?.[0] || "Tutor request failed";
    e.state = "Failed";
    update(e);
    throw error;
  }
}
el("#clearLog").onclick = clear;
el("#closeLog").onclick = () => panel.close();
panel.onclose = () => {
  list.replaceChildren();
  detail.replaceChildren();
  selected = null;
};
record.onchange = issues.onchange = search.oninput = render;
export const tutorHistory = {
  capture,
  workspace,
  open() {
    workspace(Progress.scope());
    panel.showModal();
    render();
  },
};
