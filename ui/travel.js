// Device-local outbox. Prompts and snapshots stay in IndexedDB, keys stay in the tutor.
window.Travel = (() => {
  const scope = () => irisProgress.scope();
  const local = (url) => {
    try {
      const u = new URL(url);
      return (
        ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) &&
        ["http:", "https:"].includes(u.protocol) &&
        !u.username &&
        !u.password &&
        !u.search &&
        !u.hash
      );
    } catch {
      return false;
    }
  };
  const temporary = (e) =>
    /failed to fetch|fetch failed|networkerror|network error|load failed|network connection|connection (failed|lost|reset)|temporarily unavailable|cannot reach any|timed? ?out|timeouterror|offline|HTTP (408|429|500|502|503|504)\b/i.test(
      String(e),
    );
  const transient = (e) =>
    temporary(e) && !/HTTP (401|403|400|404)\b/.test(String(e));
  const running = new Set(),
    cancelled = new Set();
  const live = new Map();
  let db,
    items = [],
    sync = "",
    mode = "",
    scopeId,
    epoch = 0;
  function store(method, ...args) {
    db ??= new Promise((resolve, reject) => {
      const req = indexedDB.open("lemmahop-outbox", 1);
      req.onupgradeneeded = () =>
        req.result
          .createObjectStore("work", { keyPath: "id" })
          .createIndex("scope", "scope");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return db.then(
      (database) =>
        new Promise((resolve, reject) => {
          const tx = database.transaction(
              "work",
              method === "list" ? "readonly" : "readwrite",
            ),
            s = tx.objectStore("work");
          const req =
            method === "list"
              ? s.index("scope").getAll(...args)
              : s[method](...args);
          tx.oncomplete = () => resolve(req.result);
          tx.onabort = () => reject(tx.error);
        }),
    );
  }
  const indicator = document.createElement("button"),
    panel = document.createElement("dialog");
  indicator.id = "outbox";
  indicator.hidden = true;
  indicator.setAttribute("aria-haspopup", "dialog");
  panel.id = "delivery";
  panel.setAttribute("aria-label", tr("Connection and saved work"));
  document.querySelector(".headerTools").prepend(indicator);
  document.body.append(panel);
  const element = (tag, text, fn) => {
    const e = document.createElement(tag);
    e.textContent = tr(text);
    if (fn) e.onclick = fn;
    return e;
  };
  const reader = document.createElement("dialog");
  reader.id = "answerReader";
  reader.setAttribute("aria-label", tr("Tutor answer"));
  document.body.append(reader);
  reader.onclose = () => reader.replaceChildren();
  function readAnswer(j) {
    const bar = element("div", "");
    bar.className = "row";
    bar.append(
      element("strong", "Tutor answer"),
      element("button", "Close", () => reader.close()),
    );
    const page = element("div", "");
    if (j.passage?.quote) {
      const quote = element("blockquote", "");
      showMath(quote, j.passage.quote);
      page.append(element("small", j.passage.title), quote);
    }
    const question = element("h2", "");
    showMath(question, j.passage?.question || j.title);
    page.append(question, prose(j.answer));
    reader.replaceChildren(bar, page);
    reader.showModal();
    reader.scrollTop = 0;
  }
  function prose(text) {
    const body = element("div", "");
    body.className = "tutorProse";
    readMarkdown(body, text);
    return body;
  }
  // Keep the original reading position when a reply arrives in the background.
  function lessonAnswers() {
    for (const host of document.querySelectorAll(".lessonAnswers")) {
      const replies = items.filter(
        (j) =>
          j.answer &&
          j.passage &&
          j.passage.course === host.dataset.course &&
          (j.passage.lesson && host.dataset.lesson
            ? j.passage.lesson === host.dataset.lesson
            : j.passage.title === host.dataset.title),
      );
      host.replaceChildren(
        ...replies.map((j) =>
          element("button", tr`Read answer · ${j.passage.question}`, () =>
            readAnswer(j),
          ),
        ),
      );
      host.hidden = !replies.length;
    }
  }
  function attachAnswers(parent, topic) {
    const host = element("div", "");
    host.className = "lessonAnswers";
    host.dataset.course = courseMap.current()?.id || "";
    host.dataset.title = topic.name;
    host.dataset.lesson = topic.id || "";
    parent.append(host);
    lessonAnswers();
  }
  function draw() {
    const waiting = items.filter((j) => !j.ready).length,
      done = items.length - waiting;
    const label = [
      !navigator.onLine ? "Offline" : "",
      waiting ? tr`${waiting} pending` : "",
      done ? tr`${done} ready` : "",
      sync.startsWith("Local copy") ? "Local copy" : "",
    ]
      .filter(Boolean)
      .join(" · ");
    indicator.hidden = !label;
    indicator.textContent = tr(label || "Connection");
    indicator.title = tr`Saved work · ${sync}`;
    indicator.setAttribute(
      "aria-label",
      tr`Saved work · ${indicator.textContent}`,
    );
    if (!panel.open) return;
    panel.replaceChildren(
      element("button", "Close", () => panel.close()),
      element("h2", "Saved work"),
    );
    if (!navigator.onLine)
      panel.append(
        element("p", "Offline · Online requests will retry when connected."),
      );
    if (mode) panel.append(element("p", tr`Workspace · ${mode}`));
    panel.append(element("small", sync));
    if (mode && sync.startsWith("Local copy"))
      panel.append(
        element("button", "Retry sync", async (event) => {
          const button = event.currentTarget;
          button.disabled = true;
          button.textContent = tr("Connecting…");
          try {
            await irisProgress.retry();
          } finally {
            draw();
          }
        }),
      );
    if (mode && window.__TAURI__)
      panel.append(element("button", "Any diagnostics", window.showAnyLog));
    for (const j of items) {
      const row = element("section", ""),
        busy = running.has(j.id);
      row.append(
        element("strong", j.title),
        element(
          "p",
          j.ready
            ? "Answer ready"
            : j.error ||
                live.get(j.id) ||
                j.status ||
                (busy ? "Working…" : "Queued"),
        ),
      );
      if (j.answer) {
        row.append(element("button", "Read answer", () => readAnswer(j)));
      }
      if (!busy && !j.ready)
        row.append(
          element("button", "Retry now", () => {
            j.attempts = 0;
            execute(j);
          }),
        );
      if (!busy)
        row.append(
          element("button", j.ready ? "Dismiss" : "Cancel", () => {
            remove(j);
          }),
        );
      panel.append(row);
    }
  }
  indicator.onclick = () => {
    panel.showModal();
    draw();
  };
  async function refresh() {
    const ticket = ++epoch,
      key = scope();
    if (scopeId !== key) {
      scopeId = key;
      items = [];
      panel.close();
      reader.close();
      lessonAnswers();
      draw();
    }
    const rows = await store("list", key);
    if (ticket !== epoch || key !== scope()) return;
    // Earlier versions queued whole courses here. They stay where they are.
    items = rows
      .filter((j) => j.type !== "course")
      .sort((a, b) => a.created - b.created);
    lessonAnswers();
    draw();
  }
  const remove = async (j) => {
    await store("delete", j.id);
    await refresh();
  };
  async function save(j) {
    if (cancelled.has(j.id)) return;
    await store("put", j);
    await refresh();
  }
  const matches = (j) =>
    j.scope === scope() &&
    (j.type === "image" || j.destination === courseTutor.destination());
  function check(j) {
    if (cancelled.has(j.id) || j.scope !== scope())
      throw Error("Paused. Reopen this workspace to resume.");
    if (!matches(j))
      throw Error(
        "Restore the original tutor, model and credentials to resume.",
      );
  }
  function wait(ms) {
    return new Promise((resolve) => {
      const timer = setTimeout(wake, ms);
      function wake() {
        clearTimeout(timer);
        window.removeEventListener("online", wake);
        resolve();
      }
      window.addEventListener("online", wake);
    });
  }
  // One FIFO limit for foreground work, queued jobs and retries.
  const limit = () =>
    Math.min(
      8,
      Math.max(
        1,
        Math.trunc(Number(localStorage.getItem("tutor-concurrency")) || 2),
      ),
    );
  let inFlight = 0;
  const waiting = [];
  function drain() {
    while (waiting.length && inFlight < limit()) {
      inFlight++;
      waiting.shift()();
    }
  }
  // A question from the learner never waits behind background writing.
  // What the learner waits for goes to the front of the queue ("soon").
  async function limited(send, urgent = false, soon = false) {
    if (urgent) inFlight++;
    else
      await new Promise((resolve) => {
        if (soon) waiting.unshift(resolve);
        else waiting.push(resolve);
        drain();
      });
    try {
      return await send();
    } finally {
      inFlight--;
      drain();
    }
  }
  function configure(n) {
    localStorage.setItem("tutor-concurrency", String(n));
    drain();
    pump();
  }
  async function infer(config, meter, valid = () => true, trace) {
    const home = config.provider === "api" && local(config.url),
      key = scope();
    const fallback = courseTutor.fallback();
    const attempt = (c) =>
      limited(async () => {
        if (key !== scope() || !valid())
          throw Error("Paused. Reopen the same plan to resume.");
        meter?.request(c.prompt, c.provider, c.model);
        return tutorHistory.capture(c, trace, () =>
          voiceIO.send(c, undefined, meter),
        );
      });
    let failure;
    for (let i = 0; i < 4; i++) {
      if (!home && !navigator.onLine) {
        failure = Error("Offline");
        break;
      }
      try {
        return await attempt(config);
      } catch (e) {
        if (!transient(e)) throw e;
        failure = e;
        if (
          (!home && (fallback || !navigator.onLine)) ||
          /timed? ?out|timeouterror/i.test(String(e))
        )
          break;
        if (i < 3) await wait(1000 * 2 ** i);
      }
    }
    if (!home && fallback) {
      // Never forward the cloud credential or use its saved key for a local model.
      try {
        return await attempt({
          ...fallback,
          op: "chat",
          prompt: config.prompt,
          image: config.image,
        });
      } catch (e) {
        if (!transient(e)) throw e;
      }
    }
    throw failure;
  }
  const job = (type, title, data) => ({
    type,
    title,
    scope: scope(),
    id: crypto.randomUUID(),
    created: Date.now(),
    destination: type === "image" ? null : courseTutor.destination(),
    ...data,
  });
  async function defer(j, e) {
    j.attempts = (j.attempts || 0) + 1;
    const retry =
      transient(e) && (!/HTTP |timed? ?out/i.test(String(e)) || j.attempts < 3);
    j.error = retry ? "Waiting for connection" : String(e).slice(0, 240);
    j.next = retry
      ? Date.now() + Math.min(60000, 2000 * 2 ** Math.min(5, j.attempts - 1))
      : null;
    await save(j);
  }
  async function question(
    title,
    prompt,
    studio = false,
    image,
    visible = () => true,
    passage,
  ) {
    const j = job("question", title, { prompt, studio, image, passage });
    running.add(j.id);
    try {
      await save(j);
      check(j);
      const result = await answer(j);
      if (visible() && scope() === j.scope) await remove(j);
      else await finishQuestion(j, result);
      return result;
    } catch (e) {
      if (!transient(e)) {
        await remove(j);
        throw e;
      }
      await defer(j, e);
      return null;
    } finally {
      live.delete(j.id);
      running.delete(j.id);
      draw();
    }
  }
  const answer = (j) =>
    j.studio
      ? infer({
          ...courseTutor.config(),
          op: "chat",
          prompt: j.prompt,
          image: j.image,
        })
      : courseTutor.sender()(j.prompt);
  async function finishQuestion(j, result) {
    if (!result?.trim()) throw Error("Empty tutor reply");
    if (j.studio) {
      try {
        const parsed = JSON.parse(
          result.trim().replace(/^\x60{3}(?:json)?|\x60{3}$/gi, ""),
        );
        result =
          [parsed.feedback, parsed.question].filter(Boolean).join("\n\n") ||
          result;
      } catch {}
    }
    j.answer = result.slice(0, 8000);
    j.ready = true;
    delete j.prompt;
    delete j.image;
    await save(j);
    if (j.passage && j.scope === scope())
      document.dispatchEvent(
        new CustomEvent("passageReply", {
          detail: { ...j.passage, answer: j.answer },
        }),
      );
  }
  async function execute(j) {
    if (running.has(j.id) || j.scope !== scope() || j.ready) return;
    running.add(j.id);
    j.error = "";
    draw();
    try {
      check(j);
      if (j.type === "question") {
        await finishQuestion(j, await answer(j));
      } else if (j.type === "image") {
        await irisProgress.deliver(j, () => save(j));
        await remove(j);
      }
    } catch (e) {
      if (!cancelled.has(j.id)) await defer(j, e);
    } finally {
      live.delete(j.id);
      running.delete(j.id);
      cancelled.delete(j.id);
      draw();
    }
  }
  function pump(force = false) {
    for (const type of ["image", "question"]) {
      const available =
        (type === "image" ? 1 : limit()) -
        items.filter((j) => j.type === type && running.has(j.id)).length;
      if (available <= 0) continue;
      if (
        type !== "image" &&
        !navigator.onLine &&
        !courseTutor.offlineCapable()
      )
        continue;
      for (const j of items
        .filter(
          (j) =>
            j.type === type &&
            !j.ready &&
            !running.has(j.id) &&
            j.next !== null &&
            (force || !j.next || j.next <= Date.now()),
        )
        .slice(0, available))
        execute(j);
    }
  }
  const connect = () =>
    refresh()
      .then(() => pump(true))
      .catch(() => {
        indicator.hidden = false;
        indicator.textContent = tr("Queue unavailable");
      });
  window.addEventListener("DOMContentLoaded", connect);
  window.addEventListener("online", () => {
    draw();
    pump(true);
  });
  window.addEventListener("offline", draw);
  setInterval(() => pump(), 1500);
  return {
    infer,
    limited,
    limit,
    configure,
    question,
    prose,
    attachAnswers,
    local,
    transient,
    connect,
    remove,
    open: () => indicator.click(),
    sync: (text, connection = "") => {
      mode = connection;
      sync = text;
      draw();
    },
    image: async (png) => {
      const j = job("image", "Field note image", { png });
      running.add(j.id);
      try {
        await save(j);
        check(j);
        await irisProgress.deliver(j, () => save(j), true);
        await remove(j);
        return true;
      } catch (e) {
        if (!transient(e)) {
          await defer(j, e);
          throw e;
        }
        await defer(j, e);
        return false;
      } finally {
        running.delete(j.id);
        draw();
      }
    },
  };
})();
