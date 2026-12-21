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
  const progress = new Map();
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
  panel.setAttribute("aria-label", "Connection and saved work");
  document.querySelector(".headerTools").append(indicator);
  document.body.append(panel);
  const element = (tag, text, fn) => {
    const e = document.createElement(tag);
    e.textContent = text;
    if (fn) e.onclick = fn;
    return e;
  };
  const reader = document.createElement("dialog");
  reader.id = "answerReader";
  reader.setAttribute("aria-label", "Tutor answer");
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
          element("button", "Read answer · " + j.passage.question, () =>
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
  function builds(id) {
    return items.filter(
      (j) => j.publish && j.scope === scope() && j.snapshot.course.id === id,
    );
  }
  function updateProgress() {
    const button = document.getElementById("courseProgress");
    if (!button) return;
    const jobs = builds(courseMap.current()?.id);
    const current = jobs.find((j) => j.error) || jobs[0];
    button.hidden = !current;
    if (current)
      button.textContent = current.error
        ? current.next === null
          ? "Course needs attention →"
          : "Waiting for connection…"
        : progress.get(current.id) || "Preparing lessons…";
  }
  function draw() {
    updateProgress();
    const waiting = items.filter((j) => !j.ready).length,
      done = items.length - waiting;
    const label = [
      !navigator.onLine ? "Offline" : "",
      waiting ? waiting + " pending" : "",
      done ? done + " ready" : "",
      sync.startsWith("Local copy") ? "Local copy" : "",
    ]
      .filter(Boolean)
      .join(" · ");
    indicator.hidden = !label;
    indicator.textContent = label || "Connection";
    indicator.title = "Saved work · " + sync;
    indicator.setAttribute(
      "aria-label",
      "Saved work · " + indicator.textContent,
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
    if (mode) panel.append(element("p", "Workspace · " + mode));
    panel.append(element("small", sync));
    if (mode && sync.startsWith("Local copy"))
      panel.append(
        element("button", "Retry sync", async (event) => {
          const button = event.currentTarget;
          button.disabled = true;
          button.textContent = "Connecting…";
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
            ? j.type === "course"
              ? "Ready for review"
              : "Answer ready"
            : j.error ||
                live.get(j.id) ||
                j.status ||
                (busy ? "Working…" : "Queued"),
        ),
      );
      if (j.answer) {
        row.append(element("button", "Read answer", () => readAnswer(j)));
      }
      if (j.type === "course" && j.ready && !busy)
        row.append(
          element("button", "Review", () => {
            if (!matches(j)) {
              row.querySelector("p").textContent =
                "Restore the original tutor and model first.";
              return;
            }
            if (!window.reopenCourseJob(j)) {
              row.querySelector("p").textContent =
                "Close the current activity and reopen the original course.";
              return;
            }
            panel.close();
          }),
        );
      if (!busy && !j.ready)
        row.append(
          element("button", "Retry now", () => {
            j.attempts = 0;
            execute(j);
          }),
        );
      if (!busy || j.type === "course")
        row.append(
          element("button", j.ready ? "Dismiss" : "Cancel", () => {
            if (busy) cancelled.add(j.id);
            const planId = j.planId || restored.get(j.id)?.planId;
            if (planId) courseMap.setPreview(planId);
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
  // Retain a lightweight identity for cancellation, never a copy of the course.
  const restored = new Map();
  // Offline and already finished jobs may never enter execute(). Replay only
  // their cached, reviewed prefix without saving or starting a tutor call.
  async function restoreMap(j) {
    const token = {};
    restored.set(j.id, token);
    const valid = () => j.scope === scope() && restored.get(j.id) === token;
    const stop = new Error("End of cached lessons");
    try {
      const plan = await Curriculum.prepare({
        ...j.snapshot,
        cachedOnly: true,
        valid,
        report: () => {},
        send: async () => {
          throw stop;
        },
      });
      if (!valid()) return;
      token.planId = plan.id;
      const publish = window.draftPublisher(
        plan.id,
        j.snapshot.course.id,
        j.scope,
      );
      await plan.generate(j.auto, undefined, (path) => {
        if (valid()) publish(path);
      });
    } catch (error) {
      if (error !== stop && valid())
        console.warn("Could not restore the cached map.");
    }
  }
  async function finishDraft(id) {
    courseMap.setPreview(id);
    localStorage.removeItem("draft-passes:" + id);
    for (const j of items)
      if (j.planId === id || restored.get(j.id)?.planId === id) await remove(j);
  }
  async function refresh() {
    const ticket = ++epoch,
      key = scope();
    if (scopeId !== key) {
      restored.clear();
      scopeId = key;
      items = [];
      panel.close();
      reader.close();
      lessonAnswers();
      draw();
    }
    const rows = await store("list", key);
    if (ticket !== epoch || key !== scope()) return;
    const buildsKey = () =>
      items
        .filter((j) => j.publish)
        .map((j) => j.id)
        .join();
    const previous = buildsKey();
    items = rows.sort((a, b) => a.created - b.created);
    if (previous !== buildsKey()) courseMap.refresh();
    lessonAnswers();
    for (const j of items) {
      if (
        j.type !== "course" ||
        j.phase !== "write" ||
        running.has(j.id) ||
        restored.has(j.id)
      )
        continue;
      restoreMap(j);
    }
    draw();
  }
  const remove = async (j) => {
    restored.delete(j.id);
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
  async function limited(send) {
    await new Promise((resolve) => {
      waiting.push(resolve);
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
  async function course(snapshot, phase, auto, fn, publish = false) {
    const j = job("course", snapshot.course.name, {
      snapshot,
      phase,
      auto,
      publish,
    });
    j.id =
      "course-" +
      (await Curriculum.hash(
        JSON.stringify([
          j.scope,
          j.destination,
          snapshot.course.id,
          snapshot.sources,
          snapshot.revision,
        ]),
      ));
    if (running.has(j.id))
      throw Error("This job is running. Check Saved work.");
    if (!matches(j)) throw Error("Workspace or tutor changed.");
    if (
      items.some(
        (item) =>
          item.type === "course" &&
          (publish || item.publish) &&
          item.snapshot.course.id === snapshot.course.id &&
          item.snapshot.sources.some((p) =>
            snapshot.sources.some((s) => s.id === p.id),
          ),
      )
    )
      throw Error("These sources already have a job. Open Saved work.");
    if (!fn) {
      if (items.some((item) => item.id === j.id))
        throw Error("Already queued. Open Saved work.");
      await save(j);
      pump();
      return;
    }
    restored.delete(j.id);
    return runCourse(j, fn);
  }
  async function runCourse(j, fn) {
    running.add(j.id);
    try {
      await save(j);
      const valid = () => !cancelled.has(j.id) && matches(j);
      check(j);
      const handle = {};
      restored.set(j.id, handle);
      const result = await fn(valid, handle);
      j.planId = handle.planId;
      check(j);
      if (j.phase === "write") {
        j.ready = true;
        await save(j);
      } else await remove(j);
      return result;
    } catch (e) {
      if (transient(e)) {
        await defer(j, e);
        throw Error(
          "Connection interrupted. Saved work will resume automatically.",
        );
      } else if (j.phase === "write" && !cancelled.has(j.id)) await defer(j, e);
      else await remove(j);
      throw e;
    } finally {
      live.delete(j.id);
      running.delete(j.id);
      cancelled.delete(j.id);
      draw();
    }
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
      } else {
        const valid = () =>
          matches(j) &&
          !cancelled.has(j.id) &&
          courseMap.hasCourse(j.snapshot.course.id);
        if (!valid()) throw Error("Open the original library to continue.");
        const plan = await Curriculum.prepare({
          ...j.snapshot,
          send: courseTutor.sender(undefined, valid),
          valid,
          progress: (_, name, i, total) => {
            progress.set(j.id, "Reading source " + (i + 1) + " of " + total);
            updateProgress();
          },
          report: (msg) => {
            if (j.publish && msg.includes("Loading saved path")) return;
            live.set(j.id, msg);
            draw();
          },
        });
        if (j.phase === "write") {
          j.planId = plan.id;
          restored.set(j.id, { planId: plan.id });
          const publish = window.draftPublisher(
            plan.id,
            j.snapshot.course.id,
            j.scope,
          );
          const paths = await plan.generate(
            j.auto,
            (phase, title, index, total) => {
              const action =
                phase === "Writing path"
                  ? "Writing"
                  : phase === "Rewriting"
                    ? "Improving"
                    : "Checking";
              progress.set(
                j.id,
                action +
                  " lessons · " +
                  (index + 1) +
                  " of " +
                  total +
                  " paths",
              );
              live.set(
                j.id,
                phase + " " + (index + 1) + " / " + total + " · " + title,
              );
              draw();
            },
            (path) => {
              if (valid()) publish(path);
            },
          );
          if (j.publish) {
            check(j);
            const id = j.snapshot.course.id;
            if (!courseMap.published(id, plan.id)) {
              if (!paths.length) throw Error("No lessons were created.");
              courseMap.extend(
                { ...paths[0], planId: plan.id },
                paths.slice(1),
                courseMap.draftPasses(plan.id),
                id,
              );
            }
            courseMap.setPreview(plan.id);
            await remove(j);
            localStorage.removeItem("draft-passes:" + plan.id);
            await plan.discard().catch(() => {});
            return;
          }
        }
        check(j);
        j.ready = true;
        await save(j);
      }
    } catch (e) {
      if (!cancelled.has(j.id)) await defer(j, e);
    } finally {
      progress.delete(j.id);
      live.delete(j.id);
      running.delete(j.id);
      cancelled.delete(j.id);
      draw();
    }
  }
  function pump(force = false) {
    for (const type of ["image", "question", "course"]) {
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
        indicator.textContent = "Queue unavailable";
      });
  window.addEventListener("DOMContentLoaded", connect);
  window.addEventListener("online", () => {
    draw();
    pump(true);
  });
  window.addEventListener("offline", draw);
  setInterval(() => pump(), 1500);
  return {
    finishDraft,
    build: (snapshot) => course(snapshot, "write", true, undefined, true),
    building: (id) =>
      new Set(builds(id).flatMap((j) => j.snapshot.sources.map((s) => s.id))),
    updateProgress,
    uses: (course, id) =>
      items.some(
        (j) =>
          j.type === "course" &&
          j.snapshot.course.id === course &&
          j.snapshot.sources.some((p) => p.id === id),
      ),
    infer,
    limit,
    configure,
    question,
    prose,
    attachAnswers,
    course,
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
