// The connection to Any: accounts, study spaces, shared pages and diagnostics.
// Everything here is optional. Without it courses stay on this device.
window.Workspace = (() => {
  const invoke = window.__TAURI__?.core.invoke,
    key = "lemmahop-connection-v1";
  let active = null,
    candidate,
    working = false;
  try {
    active = JSON.parse(localStorage.getItem(key) || "null");
  } catch {}
  const identity = (action) => invoke("identity", { action });
  const startAccount = (linked) => identity(linked ? "linked-start" : "start");

  async function api(op, data = {}, connection = active) {
    const call = () =>
      invoke("workspace", { request: { ...connection, ...data, op } });
    // The built-in Any picks a new port whenever it restarts.
    if (connection?.managed && connection === active)
      connection.port = await startAccount(connection.linked);
    try {
      return await call();
    } catch (error) {
      // A child can exit between the identity check and the workspace read.
      // Reacquire its port. Never blindly replay a possibly committed write.
      if (
        connection?.managed &&
        connection === active &&
        ["resume", "read", "list"].includes(op) &&
        String(error).includes("Cannot reach Any on port")
      ) {
        connection.port = await startAccount(connection.linked);
        if (connection !== active) throw error;
        return call();
      }
      throw error;
    }
  }

  // --- dialog -----------------------------------------------------------------------
  const dialog = h("dialog", { id: "library", "aria-label": "Sync with Any" });
  dialog.innerHTML = `
<div class="row"><h2>Sync with Any</h2><button id="leave" class="quiet icon" aria-label="Close"></button></div>
<div id="setup">
<p id="accountHint"></p>
<div class="choices">
<button class="primary" id="signIn" hidden>Sign in with Any</button>
<button id="protectLinked" hidden></button>
<button id="own">Create a new identity</button>
<button id="protectOwn" hidden></button>
<button id="later">Keep everything on this device</button>
</div>
<details id="external"><summary>Connect through Any Desktop instead</summary>
<p>Keep Any Desktop open on this computer. This uses its local connection and needs no recovery words.</p>
<div class="choices"><button id="discover">Find a running account</button><div id="found" class="choices"></div></div>
<label for="port">Or paste the address from Settings → API in Any Desktop</label>
<div class="row"><input id="port" type="text" placeholder="http://127.0.0.1:31310" autocomplete="off" spellcheck="false"><button id="connect">Connect</button></div>
</details>
<button id="anyLog" class="link" hidden>Show the connection log</button>
</div>
<div id="restore" hidden data-html2canvas-ignore>
<h3 id="loginTitle"></h3>
<p id="loginHelp"></p>
<p>Use a computer you trust. Lemmahop saves your recovery words in the system keyring. Any keeps a device key and study data on disk.</p>
<label for="words">Any recovery words</label>
<input id="words" type="password" maxlength="512" spellcheck="false" autocapitalize="off" autocomplete="off">
<div class="actions"><button class="primary" id="linkAccount">Sign in and sync</button><button id="cancelLink" class="quiet">Back</button></div>
</div>
<div id="backup" hidden><h3>Write down your recovery words</h3><p>Keep them private and in this order. You see them only once.</p><p id="phrase" data-html2canvas-ignore></p><button id="confirm" class="primary">I wrote them down</button></div>
<div id="choose" hidden><h3>Choose a study space</h3><p id="who"></p>
<div id="existingSpaces"><label for="spaces">Your spaces</label>
<div class="row"><select id="spaces"></select><button id="use" class="primary">Use this space</button></div></div>
<button id="refreshSpaces" class="link">Refresh the list</button>
<label for="spaceName">New space</label>
<div class="row"><input id="spaceName" value="Lemmahop" maxlength="60"><button id="create">Create and use</button></div>
<p>Your progress stays private. Everyone in the space can read notes, images and study material.</p>
</div>
<output role="status"></output>`;
  Words.page(dialog);
  document.body.append(dialog);
  const $ = (s) => dialog.querySelector(s),
    status = $("output");
  $("#leave").append(icon("close"));
  const sections = ["setup", "restore", "backup", "choose"];
  function show(id) {
    $("#words").value = "";
    for (const name of sections) $("#" + name).hidden = name !== id;
    $("#leave").hidden = id === "backup";
    status.textContent = "";
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }
  async function task(fn) {
    if (working) return;
    working = true;
    status.textContent = tr("Working…");
    const controls = [...dialog.querySelectorAll("button,select,input")].filter(
      (b) => !b.disabled,
    );
    controls.forEach((b) => (b.disabled = true));
    try {
      await fn();
      if (status.textContent === "Working…") status.textContent = "";
    } catch (e) {
      status.textContent = tr(String(e).replace(/^Error: /, ""));
    } finally {
      working = false;
      controls.forEach((b) => (b.disabled = false));
      $("#use").disabled = !$("#spaces").value;
    }
  }
  const bind = (id, fn) => ($("#" + id).onclick = () => task(fn));
  dialog.onclose = () => ($("#words").value = "");
  dialog.oncancel = (e) => {
    if (working || !$("#backup").hidden) e.preventDefault();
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
  log.querySelector("#closeAnyLog").append(icon("close"));
  const output = log.querySelector("pre"),
    copy = log.querySelector("#copyAnyLog");
  async function readLog() {
    copy.textContent = tr("Copy");
    try {
      const events = await identity("diagnostics");
      output.textContent = tr(
        events
          .reverse()
          .map(
            ({ time, message }) =>
              new Date(time * 1000).toLocaleString(Words.locale) +
              "  " +
              message,
          )
          .join("\n") || "No events yet.",
      );
    } catch {
      output.textContent = tr("Could not read the log.");
    }
  }
  window.showAnyLog = $("#anyLog").onclick = () => {
    log.showModal();
    readLog();
  };
  log.querySelector("#closeAnyLog").onclick = () => log.close();
  log.querySelector("#refreshAnyLog").onclick = readLog;
  log.querySelector("#clearAnyLog").onclick = async () => {
    try {
      await identity("clear-diagnostics");
      await readLog();
    } catch {
      output.textContent = tr("Could not clear the log.");
    }
  };
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(output.textContent);
      copy.textContent = tr("Copied");
    } catch {
      copy.textContent = tr("Select the text to copy");
    }
  };

  // --- signing in -----------------------------------------------------------------------
  let protection = null;
  function showWords(linked, custody) {
    protection = custody === "none" ? null : { linked, custody };
    const migrate = custody === "legacy";
    show("restore");
    $("#loginTitle").textContent = tr(
      migrate
        ? "Protect this account"
        : protection
          ? "Restore keyring access"
          : "Sign in with Any",
    );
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
  async function setup() {
    show("setup");
    $("#external").open = false;
    $("#found").replaceChildren();
    $("#port").value = active && !active.managed ? active.port : "";
    $("#spaceName").value = "Lemmahop";
    const bundled = await identity("bundled");
    $("#accountHint").textContent = tr(
      active
        ? tr`Connected to “${active.name}” ${active.managed ? "with the built-in Any." : "through Any Desktop. Keep it open to sync."}`
        : bundled
          ? "Use your courses and progress on several devices. Any syncs them end-to-end encrypted. Your account is kept in the system keyring."
          : "Open Any Desktop to use an existing account.",
    );
    $("#anyLog").hidden = false;
    $("#signIn").hidden = !bundled;
    for (const linked of [true, false]) {
      const custody = await identity(linked ? "linked-custody" : "custody"),
        button = $(linked ? "#protectLinked" : "#protectOwn"),
        label = linked ? "Any account" : "Lemmahop identity";
      button.hidden = !bundled || custody === "none";
      button.textContent = tr(
        custody === "legacy"
          ? tr`Protect ${label} with the keyring`
          : tr`Restore ${label} sign-in`,
      );
      button.onclick = () => showWords(linked, custody);
      if (linked)
        $("#signIn").textContent = tr(
          custody === "none" ? "Sign in with Any" : "Open my Any account",
        );
      else {
        $("#own").hidden = !bundled && custody === "none";
        $("#own").textContent = tr(
          custody === "none"
            ? "Create a new identity"
            : "Open my Lemmahop identity",
        );
      }
    }
  }
  async function connect(port, managed, linked = false, expected = null) {
    const { account, network, spaces } = await api("connect", { port }, null);
    if (
      expected &&
      (account !== expected.account || network !== expected.network)
    )
      throw Error("The account changed. Find it again.");
    candidate = { account, network, port, managed, linked };
    $("#who").textContent = tr`Identity ${account} · Network ${network}`;
    $("#spaces").replaceChildren(
      ...spaces.map((s) => new Option(s.name + " · " + s.role, s.id)),
    );
    $("#existingSpaces").hidden = !spaces.length;
    $("#refreshSpaces").hidden = !spaces.length && !linked;
    show("choose");
    if (linked && !spaces.length)
      status.textContent = tr(
        "No spaces yet. Refresh when Any has finished syncing.",
      );
  }
  bind("refreshSpaces", () =>
    connect(candidate.port, candidate.managed, candidate.linked, candidate),
  );
  bind("discover", async () => {
    $("#found").replaceChildren();
    const matches = await identity("discover");
    if (!matches.length)
      throw Error(
        "No running account found. Paste the address below or sign in with Any.",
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
  });
  bind("connect", () => {
    const match = $("#port")
      .value.trim()
      .match(/^(?:http:\/\/(?:127\.0\.0\.1|localhost):)?(\d{4,5})\/?$/i);
    if (!match || +match[1] < 1024 || +match[1] > 65535)
      throw Error(
        "Paste the local address from Any Desktop or enter its port.",
      );
    return connect(+match[1], false);
  });
  const launch = async (linked = false) => {
    status.textContent = tr(
      linked
        ? "Opening your account and waiting for Any to sync…"
        : "Opening your account…",
    );
    return connect(await startAccount(linked), true, linked);
  };
  bind("signIn", async () => {
    if (await identity("linked-exists")) return launch(true);
    showWords(true, "none");
  });
  bind("cancelLink", setup);
  bind("linkAccount", async () => {
    const words = $("#words").value.trim();
    $("#words").value = "";
    if (!words) throw Error("Enter your recovery words.");
    const linked = protection?.linked ?? true;
    if (protection) await invoke("protect_any", { words, linked });
    else await invoke("link_any", { words });
    await setup();
    await launch(linked);
  });
  bind("own", async () => {
    if (await identity("exists")) return launch();
    const phrase = await identity("init");
    show("backup");
    $("#phrase").textContent = phrase;
  });
  bind("confirm", async () => {
    $("#phrase").textContent = "";
    show("setup");
    $("#own").textContent = tr("Open my Lemmahop identity");
    await launch();
    if (!$("#spaces").value) await createSpace();
  });
  function select(id, name) {
    if (!id) throw Error("Any returned no space");
    active = { ...candidate, space: id, name };
    localStorage.setItem(key, JSON.stringify(active));
    refresh();
    dialog.close();
    App.go("today");
    App.toast(tr`Connected to “${name}”.`);
  }
  async function createSpace() {
    const s = await api("create", { name: $("#spaceName").value }, candidate);
    select(s.id, s.name);
  }
  bind("create", createSpace);
  bind("use", () =>
    select(
      $("#spaces").value,
      $("#spaces").selectedOptions[0].text.split(" · ")[0],
    ),
  );
  $("#later").onclick = () => {
    if (active) {
      active = null;
      localStorage.removeItem(key);
      refresh();
      App.go("today");
    }
    dialog.close();
  };

  // --- saving --------------------------------------------------------------------------
  const account = h("button#openAccount", {
    "aria-haspopup": "dialog",
    hidden: !invoke,
    onclick() {
      document.querySelector("#preferences").hidden = true;
      task(setup);
    },
  });
  document.querySelector("#sync").after(account);
  function refresh() {
    account.textContent = tr(
      active ? tr`Sync · ${active.name}` : "Sync with Any",
    );
    const target = active;
    window.irisProgress.connect(
      target,
      (op, data) => api(op, data, target),
      // Once after a successful sync, outside the queue that saves progress.
      () => api("migrateOutline", {}, target).catch(() => {}),
    );
  }

  // --- pages in the space -----------------------------------------------------------------
  // A lesson as an ordinary page that everyone in the space can read.
  function page(t) {
    const out = [];
    for (const s of Lesson.steps(t)) {
      if (s.guess) continue;
      if (s.title) out.push("## " + s.title);
      if (s.type === "text") out.push(s.text);
      else if (s.type === "example")
        out.push(s.steps.map((x, i) => i + 1 + ". " + x.text).join("\n"));
      else if (s.type === "check")
        out.push(
          "**" +
            s.prompt.replace("___", "…") +
            "**\n\n" +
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
      if (s.caption) out.push(s.caption);
    }
    return (
      out.join("\n\n") +
      (t.requires?.length ? "\n\nBuilds on · " + t.requires.join(", ") : "")
    );
  }
  async function share(c, t) {
    const concept = Journey.key(t.concept || t.name),
      saved = Courses.all()
        .map((x) => x.conceptPages?.[concept])
        .find(Boolean);
    if (saved)
      return App.toast(tr`This lesson is already a page in “${active.name}”.`);
    const yes = await App.confirm({
      title: "Share this lesson?",
      text: tr`Everyone in “${active.name}” can then read the lesson as a page. Your answers and your progress stay private.`,
      action: "Create the page",
    });
    if (!yes) return;
    const scope = irisProgress.scope();
    try {
      const id = await api("concept", {
        courseId: c.id,
        courseName: c.name,
        name: t.name,
        text: page(t),
      });
      if (irisProgress.scope() !== scope) return;
      Courses.update(c.id, (x) => ({
        ...x,
        conceptPages: { ...x.conceptPages, [concept]: id },
      }));
      App.toast(tr`Saved as a page in “${active.name}”.`);
    } catch (e) {
      App.toast(String(e).replace(/^Error: /, ""));
    }
  }
  // Pages from before courses had their own folder in Any.
  const organize = (c) =>
    api("organize", {
      ids: [
        ...c.pages.filter((p) => !p.text).map((p) => p.id),
        ...Object.values(c.conceptPages || {}),
      ],
      courseId: c.id,
      courseName: c.name,
    });
  return {
    active: () => active,
    api,
    setup: () => task(setup),
    refresh,
    share,
    shareable: () => !!active,
    organize,
    page,
    destination: () => (active ? tr`“${active.name}” in Any` : "this device"),
  };
})();
