// Only aggregate counters live on disk.
import { Words, tr } from "./words.ts";
import type { Usage } from "./types.ts";

const key = "lemmahop-usage-1";
const names: Record<string, string> = {
  chatgpt: "ChatGPT",
  codex: "Codex",
  claude: "Claude",
  router: "OpenRouter",
  api: "Compatible API",
};
// The parts of the tokens, each with how many replies reported it.
type Part = "input" | "output" | "read" | "write";
interface Totals extends Partial<Record<Part | `${Part}Calls`, number>> {
  calls: number;
  tokens: number;
  priced: number;
  cost: number;
  measured: number;
}
const empty = (): Totals => ({
  calls: 0,
  tokens: 0,
  priced: 0,
  cost: 0,
  measured: 0,
});
let totals: Partial<Record<string, Totals>> = {};
try {
  totals = JSON.parse(localStorage.getItem(key)!) || {};
} catch {}
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
function add(t: Totals, u: Usage) {
  t.calls++;
  // Claude reports cache reads and writes separately. Codex and OpenAI
  // already include cached tokens in the input count.
  const input = u.input ?? u.prompt_tokens,
    output = u.output ?? u.completion_tokens;
  const total =
    u.total ??
    u.total_tokens ??
    (count(input) && count(output)
      ? input + output + (u.cacheRead ?? 0) + (u.cacheWrite ?? 0)
      : null);
  const read =
    u.cacheRead ??
    u.cached ??
    u.cached_input_tokens ??
    u.prompt_tokens_details?.cached_tokens ??
    u.input_tokens_details?.cached_tokens;
  const write = u.cacheWrite ?? u.prompt_tokens_details?.cache_write_tokens;
  const parts = {
    input: count(input)
      ? input + (u.cacheRead ?? 0) + (u.cacheWrite ?? 0)
      : null,
    output,
    read,
    write,
  };
  for (const [k, v] of Object.entries(parts) as [Part, number][])
    if (count(v)) {
      t[k] = (t[k] ?? 0) + v;
      t[(k + "Calls") as `${Part}Calls`] =
        (t[(k + "Calls") as `${Part}Calls`] ?? 0) + 1;
    }
  if (count(total)) {
    t.measured++;
    t.tokens += total;
  }
  if (Number.isFinite(u.cost) && u.cost >= 0) {
    t.priced++;
    t.cost += u.cost;
  }
}
function describe(t: Totals) {
  const parts = [t.calls === 1 ? tr("1 reply") : tr`${t.calls} replies`];
  if (t.measured)
    parts.push(
      tr`${t.tokens.toLocaleString(Words.locale)} tokens${t.measured < t.calls ? " (partial)" : ""}`,
    );
  else if (t.calls) parts.push(tr("Tokens unavailable"));
  if (t.priced)
    parts.push(
      tr`${t.cost > 0 && t.cost < 0.0001 ? "<$0.0001" : "$" + t.cost.toFixed(4)} est.${t.priced < t.calls ? " (partial)" : ""}`,
    );
  const breakdown = (
    [
      ["input", "Input"],
      ["output", "Output"],
      ["read", "Cache read"],
      ["write", "Cache write"],
    ] as [Part, string][]
  ).map(
    ([k, label]) =>
      tr(label) +
      " " +
      (t[(k + "Calls") as `${Part}Calls`]
        ? t[k]!.toLocaleString(Words.locale) +
          (t[(k + "Calls") as `${Part}Calls`]! < t.calls
            ? tr(" (partial)")
            : "")
        : "—"),
  );
  return parts.join(" · ") + "\n" + breakdown.join(" · ");
}
function render() {
  const list = document.getElementById("usageTotals");
  if (!list) return;
  list.replaceChildren();
  for (const [provider, name] of Object.entries(names)) {
    const t = totals[provider];
    if (!t?.calls) continue;
    const row = document.createElement("div");
    row.textContent = tr(name + " · " + describe(t));
    list.append(row);
  }
  if (!list.childElementCount) list.textContent = tr("No tutor replies yet.");
}
// How much of a plan's allowance is used, as Codex reports it.
export interface Allowance {
  used: number;
  minutes?: number | null;
  reset?: number | null;
}
function limits(windows: Allowance[] | null | undefined) {
  return (windows || [])
    .map(({ minutes, used, reset }) => {
      const span =
        minutes === 10080
          ? "Weekly"
          : minutes && minutes % 60 === 0
            ? minutes / 60 + "h"
            : minutes
              ? minutes + "m"
              : "Limit";
      const when = reset
        ? new Date(reset * 1000).toLocaleString(Words.locale, {
            weekday: "short",
            hour: "numeric",
            minute: "2-digit",
          })
        : "";
      return tr`${span} · ${Words.percent(used / 100)} used${when ? tr` · resets ${when}` : ""}`;
    })
    .join("\n");
}
function record(provider: string, usage: Usage | null | undefined) {
  if (!Object.hasOwn(names, provider)) return;
  const t = (totals[provider] ??= empty());
  add(t, usage || {});
  const last = empty();
  add(last, usage || {});
  const line = document.getElementById("lastUsage");
  if (line) line.textContent = tr(names[provider] + " · " + describe(last));
  try {
    localStorage.setItem(key, JSON.stringify(totals));
  } catch {}
  render();
}
const used = (provider: string) => !!totals[provider]?.calls;
export const tutorUsage = { record, render, limits, used };
