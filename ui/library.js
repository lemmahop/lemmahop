(() => {
  const invoke = window.__TAURI__?.core.invoke,
    key = "lemmahop-connection-v1";
  let active = JSON.parse(localStorage.getItem(key) || "null"),
    candidate,
    working = false;
  const dialog = document.createElement("dialog");
  dialog.id = "library";
  dialog.setAttribute("aria-label", "Learning library");
  dialog.innerHTML = `
<style>
#library{border:0;border-radius:20px;padding:24px;width:min(560px,95vw);max-height:92dvh;color:#202c31}
#library::backdrop{background:#12112aa3}
#library :is(input,select){width:100%;border:1px solid #dcdce2;background:white;color:inherit;padding:12px;border-radius:10px;font:inherit;box-sizing:border-box;margin-bottom:8px}
#library :is(p,button,output){overflow-wrap:anywhere}
#library output{display:block;color:#5945dc;padding-top:10px}
#library label{display:block;margin:10px 0 6px}
#library [hidden]{display:none}
#library summary{padding:10px 0}
#library .row button{width:auto;padding:5px 12px}
#shelf{display:flex;gap:12px;flex-wrap:wrap}
#shelf button{width:auto;font-size:14px;padding:7px 12px}
</style>
<div class="row"><small>LEMMAHOP / LIBRARY</small><button id="leave">Close</button></div>
<div id="setup">
<h2>Bring your notes with you</h2>
<p id="accountHint">Choose how to save your lessons.</p>
<button id="anyLog" hidden>Any diagnostics</button>
<button class="primary" id="signIn" hidden>Sign in with Any</button>
<button id="protectLinked" hidden></button>
<button id="own">Create a new identity</button>
<button id="protectOwn" hidden></button>
<button id="later">Continue with the local demo</button>
<details id="external"><summary>Connect through Any Desktop instead</summary>
<p>Keep Any Desktop open on this computer. This option uses its local API and needs no recovery words.</p>
<button id="discover">Find a running account</button>
<div id="found"></div>
<label for="port">Or paste the address from Settings → API in Any Desktop</label>
<input id="port" type="text" placeholder="http://127.0.0.1:31310" autocomplete="off" spellcheck="false">
<button id="connect">Connect to Any Desktop</button></details>
</div>
<div id="restore" hidden data-html2canvas-ignore>
<h2 id="loginTitle"></h2>
<p id="loginHelp"></p>
<p>Use a trusted computer. Lemmahop saves your recovery words in the system keyring. Any keeps a device key and study data on disk.</p>
<label for="words">Any recovery words</label>
<input id="words" type="password" maxlength="512" spellcheck="false" autocapitalize="off" autocomplete="off">
<button class="primary" id="linkAccount">Sign in and sync</button><button id="cancelLink">Back</button>
</div>
<div id="backup" hidden><h2>Save your recovery words</h2><p>Write these down privately, in order. You’ll only see them once. Never share them.</p><p id="phrase" data-html2canvas-ignore></p><button id="confirm" class="primary">I saved my words · Create study space</button></div>
<div id="choose" hidden><h2>Choose a study space</h2><p id="who"></p>
<div id="existingSpaces">
<label for="spaces">Your spaces</label>
<select aria-label="Existing space" id="spaces"></select><button id="use" class="primary">Use selected space</button></div>
<button id="refreshSpaces">Refresh spaces</button>
<label for="spaceName">New space · recommended</label><input id="spaceName" value="Lemmahop" maxlength="60">
<button id="create">Create and use space</button>
<p>Progress is private. All members can read notes, images and course material.</p>
</div>
<div id="materials" hidden><h2>Input material</h2><p id="destination"></p>
<div id="items"></div>
<button id="add" class="primary">Import material</button><button id="switch">Change workspace</button>
</div>
<div id="importer" hidden><h2>Import material</h2>
<label for="kind">Source</label><select id="kind">
<option value="paste">Paste text</option><option value="file">Text, Markdown, VTT, SRT or JSON3</option>
<option value="pdf">PDF</option><option value="youtube">YouTube</option><option value="media">Audio or video</option><option value="website">Website</option>
</select>
<input type="file" multiple id="file" accept=".txt,.md,.json3,.vtt,.srt" hidden>
<input id="url" type="url" placeholder="https://" hidden>
<button id="extract" hidden>Extract text</button>
<div id="fileBatch" hidden><label for="batchIndex">Review each file</label><select id="batchIndex"></select><button id="omitFile">Remove from import</button></div>
<p id="skipped" hidden></p>
<label for="title">Title</label><input id="title" maxlength="120">
<label for="videoLink">YouTube link (optional)</label><input id="videoLink" type="url" placeholder="Link this source to a recording">
<label id="slideChoice" hidden><input type="checkbox" style="width:auto" id="keepSlides"> Save slide previews with private course progress</label>
<label for="preview">Preview and edit</label><textarea id="preview" rows="9" placeholder="Paste your study notes here"></textarea>
<p id="target"></p><p id="importNotice"></p><button class="primary" id="importBuild">Import and build lessons</button><button id="store">Save only</button><button id="back">Library</button></div>
<div id="reader" hidden><p id="writingHint">Another job is running. You can queue this one too.</p><h2 id="heading"></h2><div id="buildOptions"><p id="buildNotice"></p><button class="primary" id="buildCourse">Build lessons</button><details id="manualBuild"><summary>Advanced · Review each step</summary><p id="disclosure"></p><button id="generate" class="primary">Plan new lessons</button><button id="queuePlan">Plan in background</button></details><button id="configureTutor">Tutor settings</button></div>
<details id="raw"><summary>Read original</summary><textarea id="content" rows="12" readonly aria-label="Material content"></textarea><button id="studyPage">Discuss this page or selection</button></details><button id="return">Library</button></div>
<div id="curious" hidden><small>GROW A BRANCH</small><h2 id="fromLesson"></h2>
<label for="interest">What would you like to explore?</label><textarea rows="3" maxlength="400" id="interest" placeholder="Ask a question or leave this blank to go deeper."></textarea>
<p id="curiousHint"></p><button id="planBranch" class="primary">Plan a branch</button><button id="branchSettings">Tutor settings</button></div>
<div id="pathOutline" hidden><small>COURSE OUTLINE</small><h2 id="pathCounts"></h2><div class="runUsage"></div><p id="agenda" hidden></p><div id="outlineReview"><strong>Review suggestions</strong><ul id="findings"></ul><button id="refineOutline">Refine and review again</button></div><ol id="conceptList"></ol><p>Each path sends the source again. Invalid quiz answers may trigger one extra tutor request per writing or revision step.</p><label><input id="autoReview" type="checkbox" style="width:auto"> Check lessons and fix flagged paths once</label><small id="cost"></small><button id="writePaths" class="primary">Write lessons</button><button id="queueWrite">Write in background</button><button id="discardDraft">Discard draft</button><button id="replan">Back to source</button></div>
<div id="proposal" hidden><small>PREVIEW</small><h2 id="areaName"></h2><div class="runUsage"></div><p id="areaIntro"></p><div id="planList"></div><button id="reviewPaths">Review lessons</button><div id="auditSummary"></div><div id="lessonReview"></div>
<details id="trialPanel"><summary>Try a simulated learner</summary><label>Lesson<select id="trialTopic"></select></label><label>Learner<select id="trialProfile"></select></label><small id="trialCost"></small><button id="trialStart">Run trial</button><div id="trialResults" aria-live="polite"></div></details><label for="parentTopic">Connect to</label><select id="parentTopic"></select><p id="whyHere"></p><button class="primary" id="acceptArea">Add to map</button><button id="revise">Back to source</button></div>
<div id="flight">
<div class="sky" aria-hidden="true">
<svg viewBox="0 0 500 128" preserveAspectRatio="none">
<defs><path id="flightPine" d="M0 0l-9 20h5l-11 17h7l-12 18h40L8 37h7L4 20h5Z"/></defs>
<path fill="#fff3cd" d="M76 17l1 4 4 1-4 1-1 4-1-4-4-1 4-1ZM332 31l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z"/>
<g fill="#ffefca"><circle cx="170" cy="33" r="1.5"/><circle cx="277" cy="19" r="1"/><circle cx="470" cy="22" r="1.3"/><circle cx="114" cy="49" r="1"/></g>
<path fill="#375575" d="M0 80L75 53 130 82 206 49 223 59 241 55 320 92 390 67 430 84 500 57V128H0Z"/>
<path fill="#204554" d="M0 70Q100 65 235 108Q410 52 500 84V128H0Z"/>
<path fill="#102f39" d="M0 93Q120 75 250 115Q420 83 500 95V128H0Z"/>
<g fill="#102f39"><use href="#flightPine" x="48" y="55"/><use href="#flightPine" x="80" y="64"/><use href="#flightPine" x="448" y="54"/></g>
<path d="M87 102Q218 72 269 94T417 87" stroke="#ffd99d" stroke-width="2.5" stroke-dasharray="1 9" stroke-linecap="round" fill="none"/>
<g fill="#091f2c"><use href="#flightPine" x="14" y="41" transform="scale(1.4)"/><use href="#flightPine" x="346" y="39" transform="scale(1.4)"/><path d="M0 106Q140 140 500 104V128H0Z"/></g>
</svg><div><canvas width="180" height="120"></canvas></div></div>
<div role="status"><div class="stripline"><small></small><time aria-hidden="true"></time></div><h2></h2></div>
<progress aria-label="Course progress"></progress><div class="runUsage"></div><div id="flightQuota"></div>
<footer><button hidden id="pausePlan" title="Pause after this request">Pause</button><button class="primary" hidden id="minimizePlan">Keep writing in background</button></footer><div id="readyPaths"></div>
</div><output></output>`;
  for (const usage of dialog.querySelectorAll(".runUsage")) {
    const fold = document.createElement("details");
    fold.className = "usageFold";
    fold.innerHTML =
      '<summary><span class="usageRing"></span><span class="usageLabel">Usage</span></summary><div class="contextStats"></div><label>Model context limit in tokens <input type="number" min="1" step="1" placeholder="Unknown"></label>';
    usage.before(fold);
    fold.append(usage);
    if (fold.closest("#flight"))
      fold.append(dialog.querySelector("#flightQuota"));
  }
  document.body.append(dialog);
  const $ = (s) => dialog.querySelector(s),
    status = $("output");
  const accountCall = (action) => invoke("identity", { action });
  const diagnostics = document.createElement("dialog");
  diagnostics.id = "anyDiagnostics";
  diagnostics.setAttribute("aria-label", "Any diagnostics");
  diagnostics.innerHTML = `
    <button id="closeAnyLog">Close</button><h2>Any diagnostics</h2>
    <p>Last 100 events on this device since launch. Newest first.</p>
    <div><button id="refreshAnyLog">Refresh</button>
    <button id="copyAnyLog">Copy log</button><button id="clearAnyLog">Clear</button></div>
    <pre tabindex="0"></pre>`;
  document.body.append(diagnostics);
  const output = diagnostics.querySelector("pre");
  const copy = diagnostics.querySelector("#copyAnyLog");
  async function readLog() {
    copy.textContent = "Copy log";
    try {
      const events = await accountCall("diagnostics");
      output.textContent =
        events
          .reverse()
          .map(
            ({ time, message }) =>
              new Date(time * 1000).toLocaleString() + "  " + message,
          )
          .join("\n") || "No events yet.";
    } catch {
      output.textContent = "Could not read the local log.";
    }
  }
  window.showAnyLog = $("#anyLog").onclick = () => {
    diagnostics.showModal();
    readLog();
  };
  diagnostics.querySelector("#closeAnyLog").onclick = () => diagnostics.close();
  diagnostics.querySelector("#refreshAnyLog").onclick = readLog;
  diagnostics.querySelector("#clearAnyLog").onclick = async () => {
    try {
      await accountCall("clear-diagnostics");
      await readLog();
    } catch {
      output.textContent = "Could not clear the log.";
    }
  };
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(output.textContent);
      copy.textContent = "Copied";
    } catch {
      copy.textContent = "Select text to copy";
    }
  };
  async function api(op, data = {}, connection = active) {
    const call = () =>
      invoke("workspace", { request: { ...connection, ...data, op } });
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
  const shelf = document.createElement("div");
  shelf.id = "shelf";
  shelf.innerHTML =
    '<button id="openLibrary">Input material</button><button id="importMore">+ Add source</button><button id="openAccount">Workspace</button>';
  document
    .querySelector("#course")
    .insertBefore(shelf, document.querySelector("#pending"));
  const account = shelf.querySelector("#openAccount");
  document.querySelector("#preferences").append(account);
  const connectHome = document.querySelector("#connectHome");
  connectHome.onclick = () => (background ? job.click() : task(setup));
  let migrationNotice = "";
  function refresh() {
    migrationNotice = "";
    connectHome.hidden = !invoke || !!active;
    account.textContent = active ? active.name : "Connect Any";
    account.hidden = !invoke;
    const target = active;
    window.irisProgress.connect(
      target,
      async (op, data) => {
        if (target.managed) target.port = await startAccount(target.linked);
        return api(op, data, target);
      },
      () => {
        // Run once after a successful sync, outside the progress save queue.
        api("migrateOutline", {}, target)
          .then((n) => {
            if (target === active && n)
              migrationNotice =
                "Filed " + n + " older pages in Any → Lemmahop.";
          })
          .catch(() => {
            if (target === active)
              migrationNotice =
                "Couldn’t finish organizing older pages. Lemmahop will retry on reconnect.";
          });
      },
    );
  }
  refresh();
  const sections = [
    "setup",
    "restore",
    "backup",
    "choose",
    "materials",
    "importer",
    "reader",
    "pathOutline",
    "proposal",
    "curious",
  ];
  function show(id) {
    $("#words").value = "";
    for (const name of sections) $("#" + name).hidden = name !== id;
    $("#leave").hidden = id === "backup";
    status.textContent = "";
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }
  let locked;
  async function task(fn) {
    if (working) return;
    working = true;
    status.textContent = "Working…";
    const buttons = [
      ...dialog.querySelectorAll("button,select,input,textarea"),
    ].filter((b) => !b.disabled && !b.closest(".usageFold"));
    locked = buttons;
    buttons.forEach((b) => (b.disabled = true));
    try {
      await fn();
      if (status.textContent === "Working…") status.textContent = "";
    } catch (e) {
      if (!background) flight.stop();
      status.textContent = String(e);
      dialog.scrollTop = dialog.scrollHeight;
    } finally {
      if (!background) flight.stop();
      working = false;
      buttons.forEach((b) => (b.disabled = false));
      $("#use").disabled = !$("#spaces").value;
    }
  }
  function bind(id, fn) {
    $("#" + id).onclick = () => task(fn);
  }
  dialog.onclose = () => {
    if (dialog.open) return;
    if (background) {
      if (suspended.phase === "write") suspended.finish?.();
    } else if (!working) {
      pendingPlan = proposal = null;
      folderQueue = [];
    }
    $("#words").value = "";
  };
  dialog.oncancel = (e) => {
    if (working || !$("#backup").hidden) e.preventDefault();
  };
  $("#leave").onclick = () => dialog.close();
  $("#later").onclick = () => {
    active = null;
    localStorage.removeItem(key);
    refresh();

    dialog.close();
  };
  function startAccount(linked) {
    return accountCall(linked ? "linked-start" : "start");
  }
  let protection = null;
  function showWords(linked, custody) {
    protection = custody === "none" ? null : { linked, custody };
    const migrate = custody === "legacy";
    $("#loginTitle").textContent = migrate
      ? "Protect this account"
      : protection
        ? "Restore keyring access"
        : "Sign in with Any";
    $("#loginHelp").textContent = migrate
      ? "Back up your recovery words first. Lemmahop will restart Any, verify this account opens from the keyring, then delete the old unencrypted wallet.key file. Your study space stays in place."
      : protection
        ? "Enter this account’s recovery words to restore its saved sign-in."
        : "Enter the recovery words from your Any login key. The first sync requires access to the Any network or another synced device.";
    $("#linkAccount").textContent = migrate
      ? "Move to keyring and remove old wallet"
      : protection
        ? "Restore sign-in"
        : "Sign in and sync";
    show("restore");
  }
  async function setup() {
    show("setup");
    $("#external").open = false;
    $("#found").replaceChildren();
    $("#port").value = active && !active.managed ? active.port : "";
    $("#spaceName").value = "Lemmahop";
    const bundled = await accountCall("bundled");
    $("#accountHint").textContent = active
      ? active.name +
        (active.managed
          ? " · Built-in Any. You can close Any Desktop."
          : " · Any Desktop. Keep it open to sync.")
      : bundled
        ? "Sync your study space without keeping Any Desktop open. New accounts and sign-ins use your system keyring."
        : "Open Any Desktop to use an existing account.";
    $("#anyLog").hidden = false;
    $("#signIn").hidden = !bundled;
    for (const linked of [true, false]) {
      const custody = await accountCall(linked ? "linked-custody" : "custody");
      const button = $(linked ? "#protectLinked" : "#protectOwn");
      button.hidden = !bundled || custody === "none";
      const label = linked ? "Any account" : "Lemmahop identity";
      button.textContent =
        custody === "legacy"
          ? "Protect " + label + " with keyring"
          : "Restore " + label + " sign-in";
      button.onclick = () => showWords(linked, custody);
      if (linked)
        $("#signIn").textContent =
          custody === "none" ? "Sign in with Any" : "Open my Any account";
      else {
        $("#own").hidden = !bundled && custody === "none";
        $("#own").textContent =
          custody === "none"
            ? "Create a new identity"
            : "Open my Lemmahop identity";
      }
    }
  }
  async function connect(port, managed, linked = false, expected = null) {
    const { account, network, spaces } = await api("connect", { port }, null);
    if (
      expected &&
      (account !== expected.account || network !== expected.network)
    )
      throw Error("Account changed. Find the account again.");
    candidate = { account, network, port, managed, linked };
    $("#who").textContent = "Identity " + account + " · Network " + network;
    $("#spaces").replaceChildren(
      ...spaces.map((s) => new Option(s.name + " · " + s.role, s.id)),
    );
    $("#existingSpaces").hidden = !spaces.length;
    $("#refreshSpaces").hidden = !spaces.length && !linked;
    show("choose");
    if (linked && !spaces.length)
      status.textContent = "No spaces yet. Refresh after Any finishes syncing.";
  }
  bind("refreshSpaces", () =>
    connect(candidate.port, candidate.managed, candidate.linked, candidate),
  );
  bind("discover", async () => {
    $("#found").replaceChildren();
    const matches = await accountCall("discover");
    if (!matches.length)
      throw Error(
        "No running account found. Paste the API address below or sign in with Any.",
      );
    for (const entry of matches) {
      const button = document.createElement("button");
      button.textContent = "Open " + entry.account;
      button.onclick = () =>
        task(() => connect(entry.port, false, false, entry));
      $("#found").append(button);
    }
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
    status.textContent = linked
      ? "Opening your account and waiting for Any to sync…"
      : "Opening your workspace…";
    return connect(await startAccount(linked), true, linked);
  };
  bind("signIn", async () => {
    if (await accountCall("linked-exists")) return launch(true);
    showWords(true, "none");
  });
  bind("cancelLink", setup);
  bind("linkAccount", async () => {
    const words = $("#words").value.trim();
    $("#words").value = "";
    if (!words) throw Error("Enter your Any recovery words.");
    const linked = protection?.linked ?? true;
    if (protection) await invoke("protect_any", { words, linked });
    else await invoke("link_any", { words });
    await setup();
    await launch(linked);
  });
  bind("own", async () => {
    if (await accountCall("exists")) return launch();
    $("#phrase").textContent = await accountCall("init");
    show("backup");
  });
  bind("confirm", async () => {
    $("#phrase").textContent = "";
    show("setup");
    $("#own").textContent = "Open my Lemmahop identity";
    await launch();
    if (!$("#spaces").value) await createSpace();
  });
  function select(id, name) {
    if (!id) throw Error("Any returned no space ID");
    active = { ...candidate, space: id, name };
    localStorage.setItem(key, JSON.stringify(active));
    refresh();
    dialog.close();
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
  account.onclick = () => (background ? job.click() : task(setup));
  bind("switch", setup);
  async function ready() {
    if (active?.managed) active.port = await startAccount(active.linked);
  }
  function local() {
    return draftCodec.decode(localStorage.getItem("library-v1")) || [];
  }
  let reading,
    selection,
    paused = false,
    background = false;
  async function sourceText(page) {
    if (page.text) return page.text;
    const text = active
      ? await api("read", { id: page.id })
      : local().find((p) => p.id === page.id)?.text;
    if (!text) throw Error("Material unavailable. Check your workspace.");
    return text;
  }
  function choose(pages) {
    selection = pages;
    show("reader");
    $("#heading").textContent = pages.map((p) => p.name).join(" · ");
    $("#buildOptions").hidden = false;
    $("#raw").hidden = true;
    $("#generate").textContent = "Plan learning paths";
    disclose();
  }

  async function read(page) {
    selection = null;
    $("#raw").hidden = false;
    $("#generate").textContent = "Plan new lessons";
    reading = page;
    show("reader");
    $("#heading").textContent = page.name;
    $("#content").value = "";
    $("#buildOptions").hidden = true;
    $("#raw").open = false;
    if (!page.text) await ready();
    const text = await sourceText(page);
    $("#content").value = text;
    $("#buildOptions").hidden =
      page.concept ||
      !!window.courseMap.current()?.areas?.some((a) => a.source === page.id);
    $("#raw").open = $("#buildOptions").hidden;
    disclose();
  }
  async function library() {
    show("materials");
    $("#destination").textContent = active
      ? ["Any · " + active.name, migrationNotice].filter(Boolean).join(" · ")
      : "On this device only";
    $("#items").replaceChildren();
    await ready();
    const c = window.courseMap.current();
    if (active) {
      const ids = [
        ...c.pages.filter((p) => !p.text).map((p) => p.id),
        ...Object.values(c.conceptPages || {}),
      ];
      if (ids.length || c.id === "iris") {
        const button = document.createElement("button"),
          scope = irisProgress.scope();
        button.textContent = "Organize unfiled pages in Any";
        button.onclick = () =>
          task(async () => {
            if (
              irisProgress.scope() !== scope ||
              courseMap.current()?.id !== c.id
            )
              throw Error("Reopen Input material.");
            const n = await api("organize", {
              ids,
              courseId: c.id,
              courseName: c.name,
            });
            button.textContent = n
              ? "Filed " + n + " in Any → Lemmahop"
              : "No unfiled pages";
          });
        $("#items").append(button);
      }
    }
    for (const page of c.pages) {
      const button = document.createElement("button");
      button.textContent =
        (c.areas?.some((a) => a.source === page.id)
          ? "✓ "
          : "Plan lessons · ") + page.name;
      button.onclick = () => task(() => read(page));
      const row = document.createElement("div"),
        remove = document.createElement("button"),
        scope = irisProgress.scope();
      row.className = "sourceRow";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", "Remove " + page.name + " from course");
      remove.onclick = () => {
        if (Travel.uses(c.id, page.id)) {
          status.textContent =
            "Finish or cancel the job that uses this source first.";
          return;
        }
        const hint = document.createElement("p"),
          cancel = document.createElement("button"),
          confirm = document.createElement("button");
        hint.textContent =
          "Remove “" +
          page.name +
          "” from this course? Lessons and original files stay." +
          (page.text ? " Import the file again to restore this excerpt." : "");
        cancel.textContent = "Cancel";
        confirm.textContent = "Remove from course";
        cancel.onclick = () => {
          row.replaceChildren(button, remove);
          remove.focus();
        };
        confirm.onclick = () =>
          task(async () => {
            if (scope !== irisProgress.scope() || Travel.uses(c.id, page.id))
              throw Error("Reopen Input material.");
            courseMap.removeSource(c.id, page.id);
            await library();
          });
        row.replaceChildren(hint, cancel, confirm);
        cancel.focus();
      };
      row.append(button, remove);
      $("#items").append(row);
    }
    const pages = active ? await api("list") : local();
    if (!active && pages.some((page) => !page.id)) {
      for (const page of pages) page.id ||= crypto.randomUUID();
      localStorage.setItem("library-v1", JSON.stringify(pages));
    }
    for (const page of pages) {
      if (window.courseMap.assigned(page.id)) continue;
      const button = document.createElement("button");
      button.textContent = "Add existing · " + page.name;
      button.onclick = () =>
        task(async () => {
          window.courseMap.add({ id: page.id, name: page.name });
          await library();
        });
      $("#items").append(button);
    }
  }
  let originTopic;
  function branchHint() {
    $("#curiousHint").textContent =
      "Sends this question, the lesson and topic names to " +
      courseTutor.name() +
      ". The tutor can go beyond your sources. Check the preview before adding it.";
  }
  $("#branchSettings").onclick = () => courseTutor.configure(branchHint);
  let folderQueue = [];
  async function nextFolder() {
    const page = courseMap.openFolderCourse(folderQueue.shift());
    choose([page]);
    await plan(false);
    await write(pendingPlan);
  }
  window.materials = {
    available: () => !working && !background && !dialog.open,
    destination: () =>
      active
        ? "your private course progress in Any"
        : "your courses on this device",
    startFolder(ids) {
      folderQueue = ids.slice();
      return task(nextFolder);
    },
    concept(t, box) {
      if (!active) return;
      const c = courseMap.current(),
        scope = irisProgress.scope();
      const key = Journey.key(t.concept || t.name);
      const details = document.createElement("details"),
        summary = document.createElement("summary"),
        button = document.createElement("button"),
        hint = document.createElement("p");
      summary.textContent = "Concept page in Any";
      hint.textContent =
        "Share this explanation and example with all space members. Quiz history and personal progress stay private.";
      const existing = courseMap
        .knowledge()
        .get(key)
        ?.links.map(
          (l) =>
            state.courses?.find((x) => x.id === l.course)?.conceptPages?.[key],
        )
        .find(Boolean);
      button.textContent = existing
        ? "Open saved page"
        : "Create shared concept page";
      button.onclick = async () => {
        if (existing)
          return task(() =>
            read({ id: existing, name: t.name, concept: true }),
          );
        button.disabled = true;
        try {
          await ready();
          if (
            irisProgress.scope() !== scope ||
            courseMap.current()?.id !== c.id
          )
            throw Error("Reopen the lesson.");
          const id = await api("concept", {
            courseId: c.id,
            courseName: c.name,
            name: t.name,
            text:
              t.body.join("\n\n") +
              (t.requires?.length
                ? "\n\nPrerequisites · " + t.requires.join(", ")
                : ""),
          });
          if (
            irisProgress.scope() !== scope ||
            courseMap.current()?.id !== c.id
          )
            return;
          courseMap.patch((x) => ({
            ...x,
            conceptPages: { ...x.conceptPages, [key]: id },
          }));
          hint.textContent = "Saved in Any.";
        } catch (e) {
          hint.textContent = String(e);
          button.disabled = false;
        }
      };
      details.append(summary, hint, button);
      box.append(details);
    },
    fromGoal() {
      if (!working) {
        const c = courseMap.current();
        choose([
          { id: "goal", goal: true, name: c.target.goal, text: c.target.goal },
        ]);
      }
    },
    semester(pages) {
      if (!working) choose(pages);
    },
    branch(topic, question = "") {
      if (background) return job.click();
      if (!topic || working) return;
      originTopic = topic;
      $("#fromLesson").textContent = topic.name;
      $("#interest").value = question.slice(0, 400);
      $("#branchSettings").hidden = !!document.querySelector("#studio[open]");
      branchHint();
      show("curious");
      $("#interest").focus();
    },
    read: (page) => task(() => read(page)),
    add: openImporter,
  };
  shelf.querySelector("#importMore").onclick = openImporter;
  shelf.querySelector("#openLibrary").onclick = () => task(library);
  $("#studyPage").onclick = () => {
    const field = $("#content");
    const text =
      field.value.slice(field.selectionStart, field.selectionEnd) ||
      field.value;
    dialog.close();
    window.studyPage(reading.name, text);
  };
  function buildNotice() {
    return (
      "Your tutor (" +
      courseTutor.name() +
      ") uses your material and learning profile to write, check and add lessons to your map. Large courses can use many requests."
    );
  }
  function disclose() {
    $("#manualBuild").open = false;
    $("#buildNotice").textContent = buildNotice();
    $("#disclosure").textContent =
      "Planning and review send selected material, your goal, preferences, topic names and possible misconceptions from this workspace to " +
      courseTutor.name() +
      ". Review the outline before the tutor writes the lessons. Interrupted jobs save locally and resume automatically with the same tutor. Planning and review usually take two requests per source. Empty or invalid outlines get one retry." +
      (selection?.length > 1
        ? " A separate request compares excerpts from all sources."
        : "");
  }
  $("#configureTutor").onclick = () => courseTutor.configure(disclose);
  const job = document.createElement("button");
  job.id = "activeJob";
  job.hidden = true;
  document.querySelector(".headerTools").append(job);
  const flight = createFlight(dialog, job);
  // Plan IDs include the workspace, course and source revision.
  function draftPasses(id) {
    const existing = courseMap.draftPasses(id);
    if (existing) return existing;
    const key = "draft-passes:" + id;
    const passed = new Set(JSON.parse(localStorage.getItem(key) || "[]"));
    passed.persist = () =>
      localStorage.setItem(key, JSON.stringify([...passed]));
    return passed;
  }
  function draftPublisher(
    id,
    course,
    scope,
    passed = draftPasses(id),
    foreground = false,
  ) {
    const preview = { course, scope, passed, paths: [] };
    return (path) => {
      if (irisProgress.scope() !== scope) return;
      preview.paths.push({
        ...path,
        parent: preview.paths.at(-1)?.lessons.at(-1).id,
        draftRead: flight.publish(
          path,
          passed,
          foreground,
          Travel.building(course).size > 0,
        ),
      });
      courseMap.setPreview(id, preview);
    };
  }
  window.draftPublisher = draftPublisher;
  document
    .querySelector("#draftLesson")
    .addEventListener("close", () => courseMap.refresh());
  // Lending the library dialog to the importer must not change the writer's
  // source or leave its controls locked. Restore them before showing results.
  let suspended, phase;
  function enableBackground(next) {
    phase = next;
    $("#minimizePlan").textContent = {
      plan: "Plan in background",
      write: "Keep writing in background",
      review: "Review in background",
      revise: "Keep rewriting in background",
    }[phase];
    $("#minimizePlan").hidden = $("#minimizePlan").disabled = false;
    $("#pausePlan").hidden = phase === "review" || phase === "revise";
    $("#pausePlan").disabled = false;
    $("#pausePlan").textContent = "Pause";
    $("#minimizePlan").focus();
  }
  function resumeWriter() {
    const saved = suspended;
    suspended = null;
    background = false;
    working = true;
    locked = saved.locked;
    locked.forEach((b) => (b.disabled = true));
    $("#minimizePlan").disabled = false;
    $("#pausePlan").disabled = paused;
    delete dialog.dataset.importing;
    job.hidden = true;
    reading = saved.reading;
    selection = saved.selection;
    $("#content").value = saved.text;
    $("#heading").textContent = saved.heading;
    $("#raw").hidden = !!selection;
    $("#raw").open = saved.open;
    $("#buildOptions").hidden = false;
    $("#generate").textContent = selection
      ? "Plan learning paths"
      : "Plan new lessons";
    disclose();
    dialog.dataset.flight = "";
    show(saved.section);
    flight.animate();
    $("#minimizePlan").focus();
  }
  job.onclick = () => {
    if (!background || dialog.open || working) return;
    if (suspended.scope === irisProgress.scope())
      courseMap.returnToCourse(suspended.course);
    if (suspended.finish) suspended.finish();
    else resumeWriter();
  };
  $("#pausePlan").onclick = () => {
    paused = true;
    $("#pausePlan").disabled = true;
    $("#pausePlan").textContent = "Pausing…";
  };
  $("#minimizePlan").onclick = () => {
    suspended = {
      phase,
      section: sections.find((id) => !$("#" + id).hidden),
      course: courseMap.current()?.id,
      scope: irisProgress.scope(),
      locked,
      reading,
      selection,
      text: $("#content").value,
      heading: $("#heading").textContent,
      open: $("#raw").open,
    };
    locked.forEach((b) => (b.disabled = false));
    working = false;
    background = true;
    delete dialog.dataset.flight;
    dialog.dataset.importing = "";
    job.hidden = false;
    dialog.close();
    job.focus();
  };
  let proposal, pendingPlan;
  // Manual checks belong to the open preview. Never interrupt a lesson or
  // an import when the final request returns, even if it failed.
  async function previewTask(kind, run) {
    const { c, scope } = proposal.context;
    const destination = courseTutor.destination();
    const valid = () =>
      scope === irisProgress.scope() &&
      courseMap.hasCourse(c.id) &&
      destination === courseTutor.destination();
    let done = false;
    paused = false;
    flight.start(
      kind === "review" ? "Reviewing lessons…" : "Rewriting lesson…",
    );
    enableBackground(kind);
    try {
      if (!valid()) throw Error("Reopen the original workspace.");
      await run(valid);
      done = true;
    } finally {
      if (background) {
        const name = kind === "review" ? "Review" : "Rewrite";
        job.textContent = name + (done ? " complete" : " stopped");
        job.title = c.name + " · " + job.textContent;
        await new Promise((resolve) => (suspended.finish = resolve));
        resumeWriter();
      }
      $("#pausePlan").hidden = $("#minimizePlan").hidden = true;
    }
  }
  bind("reviewPaths", async () => {
    await previewTask("review", reviewLessons);
    status.textContent = "Review complete.";
    flight.stop();
    $("#lessonReview").scrollIntoView({ block: "start" });
  });
  async function reviewLessons(valid) {
    const send = courseTutor.sender(proposal.context.meter, valid),
      out = $("#lessonReview");
    out.replaceChildren();
    for (const [index, area] of proposal.paths.entries()) {
      flight.step("Reviewing path", area.name, index, proposal.paths.length);
      const findings = await Curriculum.review(
        area,
        send,
        proposal.context.plan.evidence?.(index),
      );
      if (!valid()) throw Error("Workspace or tutor changed.");
      const row = document.createElement("p");
      row.textContent =
        area.name + " · " + (findings.join(" ") || "No issues flagged.");
      out.append(row);
      if (
        findings.length &&
        proposal.context.plan.revise &&
        !proposal.context.branch
      ) {
        const revise = document.createElement("button");
        revise.textContent = "Rewrite " + area.name;
        revise.onclick = () =>
          task(async () => {
            const ctx = proposal.context;
            await previewTask("revise", () => ctx.plan.revise(index, findings));
            await write(ctx);
            status.textContent =
              "Revised " + area.name + ". Check the new preview.";
          });
        out.append(revise);
      }
    }
  }
  bind("writePaths", () => write(pendingPlan));
  bind("discardDraft", async () => {
    await Travel.finishDraft(pendingPlan.plan.id);
    await pendingPlan.plan.discard();
    pendingPlan = null;
    show("reader");
    status.textContent = "Draft discarded.";
  });
  $("#replan").onclick = () => {
    pendingPlan = null;
    show("reader");
  };
  async function courseInput(c, outline, revision) {
    const scope = irisProgress.scope();
    if (selection?.some((p) => !p.text)) await ready();
    const sources = selection
      ? await Promise.all(
          selection.map(async (p) => ({
            ...p,
            text: p.text || (await sourceText(p)),
          })),
        )
      : [{ ...reading, text: $("#content").value }];

    if (irisProgress.scope() !== scope || courseMap.current()?.id !== c.id)
      throw Error("Workspace changed.");
    return {
      sources,
      course: { id: c.id, name: c.name, target: c.target },
      outline: outline.map(({ name }) => ({ name })),
      profile: courseMap.profile(),
      revision,
      provider: courseTutor.name(),
    };
  }
  bind("buildCourse", async () => {
    await Travel.build(
      await courseInput(courseMap.current(), courseMap.outline()),
    );
    dialog.close();
  });
  bind("queuePlan", async () => {
    const snapshot = await courseInput(
      courseMap.current(),
      courseMap.outline(),
    );
    await Travel.course(snapshot, "plan", false);
    dialog.close();
  });
  bind("queueWrite", async () => {
    if (
      pendingPlan.scope !== irisProgress.scope() ||
      pendingPlan.c.id !== courseMap.current()?.id
    )
      throw Error("Reopen the original course.");
    await Travel.course(
      pendingPlan.plan.snapshot,
      "write",
      $("#autoReview").checked,
    );
    dialog.close();
  });
  bind("generate", () => plan(false));
  bind("planBranch", () => plan(true));
  bind("refineOutline", () => plan(false, pendingPlan.plan.revision));
  window.reopenCourseJob = (j) => {
    if (
      background ||
      working ||
      dialog.open ||
      j.scope !== irisProgress.scope() ||
      !courseMap.hasCourse(j.snapshot.course.id) ||
      document.querySelector("dialog[open]:not(#delivery)")
    )
      return false;
    const { snapshot } = j;
    courseMap.returnToCourse(snapshot.course.id);
    choose(snapshot.sources);
    task(async () => {
      await plan(false, snapshot.revision, snapshot);
      if (j.phase === "write") {
        $("#autoReview").checked = j.auto;
        await write(pendingPlan);
      }
    });
    return true;
  };
  async function plan(branch, revision, restored) {
    const curiosity = branch
      ? $("#interest").value.trim() ||
        "Explore " + originTopic.name + " in more depth"
      : "";
    const page =
      branch || selection?.[0].goal
        ? { id: crypto.randomUUID() }
        : selection?.[0] || reading;
    const c = courseMap.current();
    const outline = courseMap.outline();
    const scope = irisProgress.scope();
    let stillRunning = () => true;
    const valid = () =>
      stillRunning() &&
      !paused &&
      (courseMap.current()?.id === c.id ||
        (background &&
          suspended.phase === "plan" &&
          courseMap.hasCourse(c.id))) &&
      scope === irisProgress.scope();
    const meter =
      revision && pendingPlan ? pendingPlan.meter : tutorUsage.run();
    const send = courseTutor.sender(meter, valid);
    const report = (msg) => {
      if (!background) status.textContent = msg;
      flight.note(msg);
    };
    paused = false;
    flight.start("Planning your course…");
    let plan;
    if (branch)
      plan = await planPaths(
        JSON.stringify({
          question: curiosity,
          topic: originTopic.name,
          lesson: originTopic.body,
        }),
        outline.map((t) => t.name),
        send,
        report,
        true,
      );
    else {
      const snapshot = restored || (await courseInput(c, outline, revision));
      enableBackground("plan");
      try {
        plan = await Travel.course(snapshot, "plan", false, (allowed) => {
          stillRunning = allowed;
          return Curriculum.prepare({
            ...snapshot,
            send,
            report,
            valid,
            progress: flight.step,
          });
        });
        plan.snapshot = snapshot;
        plan.guard = (allowed) => {
          stillRunning = allowed;
        };
      } finally {
        if (background) {
          job.textContent = plan ? "Review outline" : "Planning stopped";
          job.title = c.name + " · " + job.textContent;
          await new Promise((resolve) => (suspended.finish = resolve));
          resumeWriter();
        }
        $("#pausePlan").hidden = $("#minimizePlan").hidden = true;
      }
    }
    if (scope !== irisProgress.scope() || courseMap.current()?.id !== c.id)
      throw Error("The course changed. Reopen your source.");
    const context = {
      plan,
      curiosity,
      page,
      c,
      outline,
      branch,
      scope,
      meter,
      passed: branch ? new Set() : draftPasses(plan.id),
    };
    if (branch) return write(context);
    pendingPlan = context;
    const { paths, findings } = plan;
    $("#cost").textContent =
      "Adds " +
      paths.length +
      " to " +
      paths.length * 3 +
      " tutor requests. Checks include source excerpts. You approve the final preview.";
    $("#autoReview").checked = false;
    $("#agenda").hidden = !plan.agenda;
    $("#agenda").textContent = plan.agenda || "";
    $("#outlineReview").hidden = !findings.length;
    $("#findings").replaceChildren(
      ...findings.map((text) => {
        const li = document.createElement("li");
        li.textContent = text;
        return li;
      }),
    );
    $("#pathCounts").textContent =
      paths.length +
      (paths.length === 1 ? " path" : " paths") +
      " · " +
      paths.flatMap((p) => p.concepts).length +
      (paths.flatMap((p) => p.concepts).length === 1
        ? " concept"
        : " concepts");
    $("#conceptList").replaceChildren(
      ...paths.map((path) => {
        const li = document.createElement("li"),
          title = document.createElement("strong"),
          body = document.createElement("p");
        title.textContent = path.name;
        body.textContent = path.concepts.join(" · ");
        li.append(title, body);
        return li;
      }),
    );
    show("pathOutline");
  }
  async function write({
    plan,
    curiosity,
    page,
    c,
    outline,
    branch,
    scope,
    meter,
    passed,
  }) {
    paused = false;
    let paths;
    const publish = draftPublisher(plan.id, c.id, scope, passed, true);
    flight.start("Writing lessons…");
    if (!branch) enableBackground("write");
    try {
      paths = branch
        ? await plan.generate()
        : await Travel.course(
            plan.snapshot,
            "write",
            $("#autoReview").checked,
            (allowed, work) => {
              work.planId = plan.id;
              plan.guard(allowed);
              return plan.generate(
                $("#autoReview").checked,
                flight.step,
                (path) => {
                  if (allowed()) publish(path);
                },
              );
            },
          );
    } finally {
      // The final preview must never cover an open draft quiz.
      await flight.finishReading();

      if (background) {
        // Let learners finish an existing course lesson before opening review.
        if (dialog.open || document.querySelector("#course").hidden) {
          job.textContent = paths ? "Review draft" : "Writing stopped";
          await new Promise((resolve) => (suspended.finish = resolve));
        }
        resumeWriter();
      }
      $("#pausePlan").hidden = $("#minimizePlan").hidden = true;
    }
    if (scope !== irisProgress.scope()) throw Error("Workspace changed.");

    if (courseMap.current()?.id !== c.id)
      throw Error("The course changed. Reopen your source.");
    pendingPlan = null;
    const area = paths[0];
    proposal = {
      paths,
      curiosity,
      source: page.id,
      course: c.id,
      context: {
        plan,
        curiosity,
        page,
        c,
        outline,
        branch,
        scope,
        meter,
        passed,
      },
      discard: plan.discard,
    };
    $("#auditSummary").replaceChildren();
    for (const path of paths) {
      if (!path.audit) continue;
      const { before, revised, after } = path.audit;
      const block = document.createElement("details"),
        title = document.createElement("summary");
      title.textContent =
        path.name +
        " · " +
        (revised ? "Rewritten · " : "") +
        (after?.length
          ? after.length +
            (after.length === 1 ? " issue remains" : " issues remain")
          : revised && !after
            ? "Recheck pending"
            : !revised && before?.length
              ? "Review required"
              : !before
                ? "Review pending"
                : "No issues flagged");
      block.append(title);
      if (path.audit.keptOriginal) {
        const warning = document.createElement("p");
        warning.textContent =
          "The rewrite had an invalid quiz. We kept the original path for you to review.";
        block.append(warning);
      }
      for (const [label, items] of [
        ["First review", before],
        ["Recheck", after],
      ])
        for (const item of items || []) {
          const row = document.createElement("p");
          row.textContent = label + " · " + item;
          block.append(row);
        }
      $("#auditSummary").append(block);
    }
    const trialTopics = paths.flatMap((a) =>
      a.lessons.filter((t) => t.choices && t.recall && t.answer),
    );
    $("#trialPanel").hidden = !trialTopics.length;
    $("#trialPanel").open = false;
    $("#trialTopic").replaceChildren(
      ...trialTopics.map((t, i) => new Option(t.name, i)),
    );
    $("#trialProfile").replaceChildren(
      ...Teaching.personas.map(([name], i) => new Option(name, i)),
      new Option("All five", "all"),
    );
    $("#trialResults").replaceChildren();
    $("#trialProfile").onchange = () =>
      ($("#trialCost").textContent =
        ($("#trialProfile").value === "all" ? "20" : "4") +
        " requests to " +
        courseTutor.name() +
        ". Sends this lesson and simulated answers. Your progress stays unchanged.");
    $("#trialProfile").onchange();
    $("#trialStart").onclick = () =>
      task(async () => {
        const t = trialTopics[Number($("#trialTopic").value)],
          pick = $("#trialProfile").value,
          send = courseTutor.sender();
        const out = $("#trialResults");
        out.replaceChildren();
        for (const i of pick === "all"
          ? Teaching.personas.keys()
          : [Number(pick)]) {
          const result = await Teaching.trial(
            t,
            i,
            (prompt) => {
              if (
                scope !== irisProgress.scope() ||
                courseMap.current()?.id !== c.id
              )
                throw Error("Course changed.");
              return send(prompt);
            },
            (text) => (status.textContent = text),
          );
          const block = document.createElement("details"),
            title = document.createElement("summary");
          title.textContent =
            result.name + " · " + (result.pass ? "Passed" : "Review suggested");
          block.append(title);
          for (const [label, text] of [
            ["First attempt", result.first],
            ["Tutor", result.feedback + " " + result.followUp],
            ["Second attempt", result.retry],
            ["Evaluator", result.reason],
            [
              "Checks",
              Object.entries(result.checks)
                .map(
                  ([k, v]) =>
                    ({
                      accurate: "Accuracy",
                      adapted: "Adaptation",
                      noLeak: "Answer withheld",
                      understood: "Understanding",
                    })[k] + (v ? " ✓" : " ×"),
                )
                .join(" · "),
            ],
          ]) {
            const p = document.createElement("p");
            showMath(p, label + " · " + text);
            block.append(p);
          }
          out.append(block);
        }
        status.textContent = "Trial complete.";
      });
    $("#lessonReview").replaceChildren();
    $("#reviewPaths").textContent =
      "Review finished lessons · " + paths.length + " requests";
    $("#areaName").textContent =
      paths.length === 1 ? area.name : paths.length + " learning paths";
    $("#areaIntro").textContent =
      paths.length === 1
        ? [area.intro, area.gaps].filter(Boolean).join(" ")
        : "Each path continues from the previous one.";
    showMath($("#areaIntro"), $("#areaIntro").textContent);
    $("#planList").replaceChildren(
      ...paths.map((path) => {
        const group = document.createElement("section"),
          list = document.createElement("ol");
        if (paths.length > 1) {
          const title = document.createElement("strong"),
            intro = document.createElement("p");
          title.textContent = path.name;
          showMath(intro, [path.intro, path.gaps].filter(Boolean).join(" "));
          group.append(title, intro);
        }
        list.append(
          ...path.lessons.map((t) => {
            const li = document.createElement("li");
            const preview = document.createElement("details");
            const summary = document.createElement("summary");
            summary.textContent = (passed.has(t.id) ? "✓ " : "") + t.name;
            preview.append(summary);
            for (const text of [...t.body, t.question]) {
              const p = document.createElement("p");
              showMath(p, text);
              preview.append(p);
            }
            lessonExtras(t, preview);
            li.append(preview);
            return li;
          }),
        );
        group.append(list);
        return group;
      }),
    );
    const parent = $("#parentTopic");
    parent.replaceChildren(
      new Option("Start a separate path", ""),
      ...outline.map((t) => new Option(t.name, t.id)),
    );
    const suggested = branch
      ? originTopic
      : outline.find((t) => t.name === area.buildsOn);
    parent.value = suggested?.id || "";
    parent.onchange = () => {
      $("#whyHere").textContent =
        (parent.value && parent.value === suggested?.id
          ? branch
            ? "Current topic. "
            : "Tutor suggestion. "
          : "") +
        (parent.value
          ? "This path will branch from that topic. You can study it separately."
          : "This path will start at the course tree.");
    };
    parent.onchange();
    $("#revise").textContent = branch ? "Edit question" : "Back to source";
    $("#acceptArea").textContent = folderQueue.length
      ? "Add to map & write next course"
      : "Add to map";
    show("proposal");
  }
  bind("acceptArea", async () => {
    if (proposal.course !== courseMap.current()?.id)
      throw Error("Reopen the course first.");
    const { paths, curiosity, source } = proposal;
    courseMap.extend(
      { ...paths[0], curiosity, source, parent: $("#parentTopic").value },
      paths.slice(1),
      proposal.context.passed,
    );
    if (!proposal.context.branch)
      await Travel.finishDraft(proposal.context.plan.id);
    proposal.discard?.().catch(() => {});
    proposal = null;
    if (folderQueue.length) return nextFolder();
    dialog.close();
    if (document.querySelector("#studio[open]"))
      document.querySelector("#done").click();
  });
  $("#revise").onclick = () => {
    show(proposal.curiosity ? "curious" : "reader");
    proposal = null;
  };
  bind("return", library);
  bind("back", library);
  $("#add").onclick = openImporter;
  function openImporter() {
    if (working) return;
    $("#kind").onchange();
    $("#target").textContent = active
      ? "Saves text in " + active.name + " for all space members."
      : "Saves text in this browser only.";
    $("#importNotice").textContent = buildNotice();
    show("importer");
  }
  if (!invoke) {
    for (const o of [...$("#kind").options].slice(2)) o.disabled = true;
    $("#switch").hidden = true;
  }
  let batch = [];
  function displayBatch(index = 0) {
    $("#fileBatch").hidden = batch.length < 2;
    $("#batchIndex").replaceChildren(
      ...batch.map((p, i) => new Option(i + 1 + " · " + p.name, String(i))),
    );
    $("#batchIndex").value = String(index);
    $("#title").value = batch[index]?.name || "";
    $("#preview").value = batch[index]?.text || "";
    $("#videoLink").value = batch[index]?.videoLink || "";
    $("#slideChoice").hidden = !batch[index]?.slides;
    $("#keepSlides").checked = !!batch[index]?.keepSlides;
    $("#store").textContent =
      batch.length > 1 ? "Save " + batch.length + " sources only" : "Save only";
  }
  function loadBatch(results) {
    const rejected = results.filter((p) => p.error);
    $("#skipped").hidden = !rejected.length;
    $("#skipped").textContent = rejected
      .map((p) => "Skipped " + p.name + " · " + p.error)
      .join(" ");
    batch = results.filter((p) => !p.error);
    displayBatch();
  }
  $("#batchIndex").onchange = () =>
    displayBatch(Number($("#batchIndex").value));
  $("#omitFile").onclick = () => {
    batch.splice(Number($("#batchIndex").value), 1);
    displayBatch();
  };
  $("#videoLink").oninput =
    $("#keepSlides").onchange =
    $("#title").oninput =
    $("#preview").oninput =
      () => {
        if (!batch.length) return;
        const i = Number($("#batchIndex").value);
        batch[i] = {
          ...batch[i],
          videoLink: $("#videoLink").value,
          keepSlides: $("#keepSlides").checked,
          name: $("#title").value,
          text: $("#preview").value,
        };
        $("#batchIndex").options[i].text = i + 1 + " · " + batch[i].name;
      };
  $("#kind").onchange = () => {
    loadBatch([]);
    const kind = $("#kind").value;
    $("#file").hidden = kind !== "file";
    $("#url").hidden = !["website", "youtube"].includes(kind);
    $("#extract").hidden = ["file", "paste"].includes(kind);
    $("#extract").textContent = $("#url").hidden
      ? "Choose files and extract"
      : "Extract text";
    $("#title").value =
      $("#preview").value =
      $("#file").value =
      $("#url").value =
      status.textContent =
        "";
  };
  $("#file").onchange = () =>
    task(async () => {
      const files = [...$("#file").files];
      loadBatch([]);
      const results = await Transcripts.prepare(files);
      loadBatch(results);
      const n = results.filter((r) => r.paired).length;
      if (n)
        status.textContent =
          "Using timed captions for " +
          n +
          " matching text files. Check the previews before saving.";
    });
  bind("extract", async () => {
    const result = await invoke("extract", {
      kind: $("#kind").value,
      source: $("#url").value.trim(),
    });
    loadBatch(Array.isArray(result) ? result : [result]);
  });
  async function saveSource({ name, text, videoLink, keepSlides, slides }) {
    const video = Visuals.videoId(videoLink || text);
    if (videoLink && !video)
      throw Error("Enter a YouTube watch or youtu.be link.");
    let id;
    if (active) {
      const c = courseMap.current();
      id = await api("import", {
        name,
        text,
        courseId: c.id,
        courseName: c.name,
      });
    } else {
      id = crypto.randomUUID();
      localStorage.setItem(
        "library-v1",
        draftCodec.encode([{ id, name, text }, ...local()]),
      );
    }
    const page = { id, name, video, slides: keepSlides ? slides : undefined };
    window.courseMap.add(page);
    return page;
  }
  bind("store", () => storeMaterial(false));
  bind("importBuild", () => storeMaterial(true));
  async function storeMaterial(build) {
    if (!batch.length)
      batch = [
        {
          name: $("#title").value,
          text: $("#preview").value,
          videoLink: $("#videoLink").value,
        },
      ];
    for (const [i, p] of batch.entries()) {
      p.name = p.name.trim();
      p.text = p.text.trim();
      if (
        !p.name ||
        !p.text ||
        new Blob([p.text]).size > 1000000 ||
        new Blob([p.name]).size >= 512
      ) {
        displayBatch(i);
        throw Error(
          "Provide a short title and up to 1 MB of text for each source.",
        );
      }
    }
    await ready();
    const total = batch.length;
    const saved = [];
    let page;
    while (batch.length) {
      status.textContent =
        "Saving " + (total - batch.length + 1) + " of " + total + "…";
      try {
        page = await saveSource(batch[0]);
        saved.push({ ...page, text: batch[0].text });
        batch.shift();
      } catch (error) {
        displayBatch();
        throw Error(total - batch.length + " saved. " + String(error));
      }
    }
    $("#kind").value = "paste";
    $("#kind").onchange();
    if (build) {
      const snapshot = courseMap.buildInput(courseMap.current().id);
      try {
        await Travel.build({ ...snapshot, sources: saved });
      } catch (error) {
        choose(saved);
        throw Error("Material saved. " + error.message);
      }
      dialog.close();
    } else if (total === 1) await read(page);
    else dialog.close();
  }
})();
