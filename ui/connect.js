// Connecting an AI in plain words. The page looks which programs are here and who
// is signed in, and offers the next step as one button: use, sign in or install.
// Keys, addresses and model names stay in the settings, for those who want them.
window.Connect = (() => {
  const native = () => window.__TAURI__?.core;
  const PLANS = {
    free: "Free",
    pro: "Pro",
    max: "Max",
    team: "Team",
    enterprise: "Enterprise",
  };
  const programs = {
    claude: {
      name: "Claude",
      text: "For a Claude plan such as Pro or Max. Lessons count toward the limits of your plan.",
      program: "Claude Code",
      from: "claude.ai",
      page: "https://code.claude.com/docs/en/setup",
    },
    codex: {
      name: "ChatGPT",
      text: "For a ChatGPT plan such as Plus or Pro. Lessons count toward the limits of your plan.",
      program: "Codex",
      from: "chatgpt.com",
      page: "https://learn.chatgpt.com/docs/codex/cli",
    },
  };
  let dialog = null,
    list,
    after = null,
    models = [],
    job = null,
    asking = null;
  // { row, text, url, failed, stop } of what is going on right now
  let state = {};

  const active = () => {
    const c = courseTutor.config();
    return Tutor.ready()
      ? c.provider === "api" && models.some((m) => m.url === c.url)
        ? "local"
        : c.provider
      : "";
  };
  function build() {
    list = h("div.aiWays");
    dialog = h(
      "dialog#connectAIs",
      { "aria-labelledby": "connectTitle", tabIndex: -1 },
      h(
        "div.dialogHead",
        h("h2", { id: "connectTitle" }, "Connect an AI"),
        h(
          "button.quiet.icon",
          { "aria-label": "Close", onclick: () => dialog.close() },
          icon("close"),
        ),
      ),
      h(
        "p",
        "Pip plans your courses, writes your lessons and answers your questions with it. Take the one you already have.",
      ),
      list,
      h(
        "p.more",
        h("small", "You have an API key or your own server? "),
        h(
          "button.link",
          {
            onclick() {
              const done = after;
              after = null;
              dialog.close();
              courseTutor.settings(done);
            },
          },
          "Enter it yourself",
        ),
      ),
    );
    dialog.onclose = () => {
      stop();
      const done = after;
      after = null;
      done?.();
    };
    document.body.append(dialog);
  }
  function stop() {
    if (job) native()?.invoke("tutor_cancel", { id: job });
    asking?.abort();
    job = asking = null;
    state = {};
  }
  function button(label, act, main) {
    return h("button" + (main ? ".primary" : ""), { onclick: act }, label);
  }
  function way({ id, name, text, note, actions }) {
    const mine = state.row === id,
      busy = mine && state.text && !state.failed && !state.done;
    return h(
      "section.way" + (mine && state.done ? ".done" : ""),
      { data: { way: id }, "aria-busy": String(!!busy) },
      h(
        "div",
        h(
          "h3",
          name,
          active() === id && !mine && h("span.chip.known", "In use"),
        ),
        h("p", text),
        note && h("small", note),
        mine &&
          state.text &&
          h(
            "p.state" + (state.failed ? ".failed" : ""),
            { role: "status" },
            busy && h("span.thinking", h("i"), h("i"), h("i")),
            state.done && h("span", { "aria-hidden": "true" }, "✓ "),
            state.text,
          ),
        mine &&
          state.link &&
          h(
            "small.address",
            state.link.text + " ",
            h("span.selectable", state.link.url),
          ),
      ),
      h(
        "div.actions",
        busy
          ? button("Stop", () => {
              stop();
              draw();
            })
          : mine && state.done
            ? button("Go on", () => dialog.close(), true)
            : actions,
      ),
    );
  }
  function draw() {
    const accounts = Tutor.tools()?.accounts || {},
      using = active(),
      // The shortest way gets the strong button.
      best =
        using ||
        ["claude", "codex"].find((p) => accounts[p]?.signed) ||
        ["claude", "codex"].find((p) => accounts[p]?.installed) ||
        "";
    const rows = Object.entries(programs).map(([id, p]) => {
      const a = accounts[id] || { installed: !!Tutor.tools()?.[id] },
        plan = PLANS[a.plan] || "";
      return way({
        id,
        name: p.name,
        text: p.text,
        note: !a.installed
          ? `Needs ${p.program}, a free program from ${p.from} (300 to 500 MB). Lemmahop installs it in your home folder.`
          : a.signed
            ? "Signed in" +
              (plan ? ` with your ${plan} plan` : "") +
              (a.email ? ` as ${a.email}` : "") +
              "."
            : a.signed === false
              ? `${p.program} is installed. You only need to sign in.`
              : `${p.program} is installed.`,
        actions: !a.installed
          ? button("Install and sign in", () => install(id), best === id)
          : a.signed === false
            ? button("Sign in", () => login(id), best === id)
            : button(
                using === id ? "Try it" : `Use ${p.name}`,
                () => use(id, { provider: id }),
                best === id,
              ),
      });
    });
    rows.push(
      way({
        id: "router",
        name: "No plan? Pay as you go",
        text: "OpenRouter offers many AI models. You sign in there in your browser, add a few dollars and set a limit. The app does the rest.",
        actions: button(
          using === "router" ? "Sign in again" : "Open OpenRouter",
          router,
          best === "router",
        ),
      }),
    );
    for (const m of models) {
      const choice = h(
        "select",
        { "aria-label": "Model" },
        m.models.map((id) => new Option(id, id)),
      );
      const now = courseTutor.config();
      if (now.url === m.url && m.models.includes(now.model))
        choice.value = now.model;
      rows.push(
        way({
          id: "local",
          name: "On this computer",
          text: `${m.name} is running here. It is private and free. Small models write weaker lessons and make more mistakes.`,
          actions: [
            choice,
            button("Use it", () =>
              use("local", {
                provider: "api",
                url: m.url,
                model: choice.value,
              }),
            ),
          ],
        }),
      );
    }
    list.replaceChildren(...rows);
  }
  function show(row, text, more = {}) {
    state = { row, text, ...more };
    draw();
  }
  // One step of the desktop app. Returns null when it was stopped.
  async function step(row, op, provider) {
    const id = (job = crypto.randomUUID()),
      { invoke, Channel } = native(),
      channel = new Channel();
    channel.onmessage = (e) => {
      if (job !== id || !e.url) return;
      state.link = {
        text: "Nothing opened? Copy this address into your browser:",
        url: e.url,
      };
      draw();
    };
    try {
      const reply = await invoke("tutor_connect", {
        request: { id, op, provider },
        onEvent: channel,
      });
      return job === id ? reply : null;
    } catch (e) {
      if (job !== id) return null;
      const p = programs[provider];
      show(
        row,
        e?.code === "cancelled"
          ? e.message
          : op === "login"
            ? `The sign-in did not work. Try again, or type “${provider}” into a terminal, sign in there and come back.`
            : e?.message || "That did not work. Try again.",
        {
          failed: true,
          link:
            op === "install" && p
              ? { text: "Other ways to install it:", url: p.page }
              : null,
        },
      );
      return null;
    } finally {
      if (job === id) job = null;
    }
  }
  async function install(id) {
    show(id, `Installing ${programs[id].program}. This takes a minute or two.`);
    const who = await step(id, "install", id);
    if (!who) return;
    await Tutor.look();
    if (who.signed) use(id, { provider: id });
    else login(id);
  }
  async function login(id) {
    show(id, "Your browser opens. Sign in there, then come back.");
    const who = await step(id, "login", id);
    if (!who) return;
    await Tutor.look();
    use(id, { provider: id });
  }
  async function router() {
    show("router", "Your browser opens. Sign in there, then come back.");
    const reply = await step("router", "router");
    if (!reply) return;
    use(
      "router",
      { provider: "router", useSaved: reply.saved, key: reply.key },
      reply.saved
        ? ""
        : " This computer has no keyring, so it lasts until you close the app.",
    );
  }
  // A real question. Only an answer proves that everything works.
  async function use(row, choice, note = "") {
    const before = Tutor.ready() ? courseTutor.config() : null;
    courseTutor.choose(choice);
    show(row, "Asking it to say hello.");
    const mine = state;
    asking = new AbortController();
    try {
      await Tutor.ask({
        prompt: "Say hello in one short sentence.",
        kind: "chat",
        title: "Trying the connection",
        signal: asking.signal,
      });
      if (state !== mine) return;
      show(row, "It works. Pip is ready." + note, { done: true });
      list.querySelector(".way.done .primary")?.focus();
    } catch (error) {
      // What worked before stays in use.
      if (before) courseTutor.choose(before);
      if (state !== mine) return;
      if (error.code === "login") await Tutor.look();
      const who = programs[row]?.name || "It";
      show(
        row,
        error.code === "login"
          ? `${who} did not accept the sign-in. Sign in again.`
          : Tutor.explainError(error),
        { failed: true },
      );
    }
  }
  async function open(callback) {
    if (!dialog) build();
    after = callback || null;
    state = {};
    draw();
    if (!dialog.open) dialog.showModal();
    (list.querySelector(".primary") || dialog).focus();
    const [, found] = await Promise.allSettled([
      Tutor.look(),
      native()?.invoke("tutor_connect", {
        request: { id: crypto.randomUUID(), op: "local" },
        onEvent: new (native().Channel)(),
      }),
    ]);
    models = Array.isArray(found.value) ? found.value : [];
    if (dialog.open && !state.row) draw();
  }
  return { open, isOpen: () => !!dialog?.open };
})();
