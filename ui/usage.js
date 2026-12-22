// Only aggregate counters live on disk.
window.tutorUsage = (() => {
  const key = "lemmahop-usage-1";
  const names = {
    codex: "Codex",
    claude: "Claude",
    router: "OpenRouter",
    api: "Compatible API",
  };
  const empty = () => ({
    calls: 0,
    tokens: 0,
    priced: 0,
    cost: 0,
    measured: 0,
  });
  let totals = {};
  try {
    totals = JSON.parse(localStorage.getItem(key)) || {};
  } catch {}
  const count = (n) => Number.isSafeInteger(n) && n >= 0;
  function add(t, u) {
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
    for (const [k, v] of Object.entries(parts))
      if (count(v)) {
        t[k] = (t[k] ?? 0) + v;
        t[k + "Calls"] = (t[k + "Calls"] ?? 0) + 1;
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
  function describe(t) {
    const parts = [t.calls + " " + (t.calls === 1 ? "reply" : "replies")];
    if (t.measured)
      parts.push(
        t.tokens.toLocaleString("en-US") +
          " tokens" +
          (t.measured < t.calls ? " (partial)" : ""),
      );
    else if (t.calls) parts.push("Tokens unavailable");
    if (t.priced)
      parts.push(
        (t.cost > 0 && t.cost < 0.0001 ? "<$0.0001" : "$" + t.cost.toFixed(4)) +
          " est." +
          (t.priced < t.calls ? " (partial)" : ""),
      );
    const breakdown = [
      ["input", "Input"],
      ["output", "Output"],
      ["read", "Cache read"],
      ["write", "Cache write"],
    ].map(
      ([k, label]) =>
        label +
        " " +
        (t[k + "Calls"]
          ? t[k].toLocaleString("en-US") +
            (t[k + "Calls"] < t.calls ? " (partial)" : "")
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
      row.textContent = name + " · " + describe(t);
      list.append(row);
    }
    if (!list.childElementCount) list.textContent = "No tutor replies yet.";
  }
  function limits(windows) {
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
          ? new Date(reset * 1000).toLocaleString("en-GB", {
              weekday: "short",
              hour: "numeric",
              minute: "2-digit",
            })
          : "";
        return (
          span + " · " + used + "% used" + (when ? " · resets " + when : "")
        );
      })
      .join("\n");
  }
  function record(provider, usage) {
    if (!Object.hasOwn(names, provider)) return;
    const t = (totals[provider] ??= empty());
    add(t, usage || {});
    const last = empty();
    add(last, usage || {});
    const line = document.getElementById("lastUsage");
    if (line) line.textContent = names[provider] + " · " + describe(last);
    try {
      localStorage.setItem(key, JSON.stringify(totals));
    } catch {}
    render();
  }
  return { record, render, limits };
})();
