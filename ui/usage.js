// Only aggregate counters live on disk. A run belongs to its sender, so other
// tutor requests made during background writing don't change its total.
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
        t.tokens.toLocaleString() +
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
          ? t[k].toLocaleString() +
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
          ? new Date(reset * 1000).toLocaleString(undefined, {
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
  let worker,
    sequence = 0;
  function run() {
    const t = empty();
    let nextCheck = 0;
    const quota = document.getElementById("flightQuota");
    quota.run = t;
    quota.textContent = "";
    const folds = document.querySelectorAll(".usageFold");
    let estimate, setting, reported, modelName, current;
    function context() {
      const capacity = reported || Number(localStorage.getItem(setting));
      const source = estimate?.source || 0;
      const percent = (n) =>
        ((n * 100) / (capacity || estimate.input || 1)).toFixed(1) + "%";
      for (const fold of folds) {
        const field = fold.querySelector("input");
        if (document.activeElement !== field) field.value = capacity || "";
        field.disabled = !!reported;
        fold
          .querySelector(".usageRing")
          .style.setProperty("--source", estimate ? percent(source) : "0%");
        fold
          .querySelector(".usageRing")
          .style.setProperty(
            "--input",
            estimate ? percent(estimate.input) : "0%",
          );
        fold.querySelector(".usageLabel").textContent =
          estimate && source
            ? "Sources ≈ " +
              percent(source) +
              (capacity ? " of context" : " of prompt")
            : "Usage";
        fold.querySelector(".contextStats").textContent = estimate
          ? (modelName || "Tutor") +
            " · Latest request\nSource material ≈ " +
            source.toLocaleString() +
            " tokens\nWhole prompt ≈ " +
            estimate.input.toLocaleString() +
            " tokens" +
            (capacity ? " · " + percent(estimate.input) + " of context" : "") +
            "\nLocal o200k estimate. Excludes provider instructions and output. " +
            (reported
              ? "Limit reported by provider."
              : capacity
                ? "Using your limit."
                : "Enter your model’s limit to compare with its context window.")
          : "No prompt estimate yet.";
      }
    }
    for (const fold of folds) {
      fold.open = false;
      fold.querySelector("input").onchange = (e) => {
        if (!setting || reported) return;
        const n = Number(e.target.value);
        if (Number.isSafeInteger(n) && n > 0) localStorage.setItem(setting, n);
        else localStorage.removeItem(setting);
        e.target.blur();
        context();
      };
    }
    function update() {
      for (const el of document.querySelectorAll(".runUsage"))
        el.textContent = t.calls
          ? "This run · " +
            describe(t) +
            "\nCache counts are included in input. — means unavailable."
          : "";
    }
    update();
    return {
      t,
      update,
      windowSize(value) {
        if (count(value) && value) {
          reported = value;
          context();
        }
      },
      request(prompt, provider, model) {
        modelName = model || names[provider];
        const key = "lemmahop-context:" + provider + ":" + (model || "default");
        if (key !== setting) reported = null;
        setting = key;
        current = ++sequence;
        estimate = null;
        context();
        try {
          worker ??= new Worker("build/tokens.js");
          worker.onmessage = ({ data }) => {
            if (data.id === current && quota.run === t) {
              estimate = data;
              context();
            }
          };
          worker.postMessage({ id: current, prompt });
        } catch {
          /* Telemetry must not block a request. */
        }
      },
      check(provider) {
        if (provider !== "codex" || !window.__TAURI__ || Date.now() < nextCheck)
          return;
        nextCheck = Date.now() + 90000;
        quota.textContent = "";
        voiceIO
          .send({ op: "cliInfo", provider })
          .then((raw) => {
            if (quota.run === t) {
              const details = limits(JSON.parse(raw).limits);
              quota.textContent = details ? "Codex account\n" + details : "";
            }
          })
          .catch(() => {});
      },
    };
  }
  function record(provider, usage, meter) {
    if (!Object.hasOwn(names, provider)) return;
    const t = (totals[provider] ??= empty());
    add(t, usage || {});
    if (meter) {
      add(meter.t, usage || {});
      meter.windowSize(usage?.context ?? usage?.context_window);
      meter.update();
    }
    const last = empty();
    add(last, usage || {});
    const line = document.getElementById("lastUsage");
    if (line) line.textContent = names[provider] + " · " + describe(last);
    try {
      localStorage.setItem(key, JSON.stringify(totals));
    } catch {}
    render();
  }
  return { run, record, render, limits };
})();
