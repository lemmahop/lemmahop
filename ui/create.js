// New courses and additions to a course. A goal, material or both go in, a plan
// comes out, and no course changes before the learner says so.
//
// Planning goes on when the page is left, and after a restart of the app. "run" is
// the plan on the page, "runs" are all of them.
window.Create = (() => {
  const root = $("#create"),
    runs = new Map();
  let run = null,
    idle = null; // a form that was left with something in it
  const roles = {
    slides: "Lecture",
    transcript: "Transcript",
    reading: "Reading",
    exercise: "Exercise sheet",
    dataset: "Data",
    skip: "Leave out",
  };
  const kb = (n) =>
    n > 950
      ? (n / 1000).toFixed(1) + " MB"
      : Math.max(1, Math.round(n)) + " kB";
  const on = (mine) => runs.has(mine.id),
    alive = (mine) => run === mine && App.view() === "create";

  // --- the question ----------------------------------------------------------------------
  function ask(mine) {
    const { course, branch } = mine,
      topic = branch && Courses.find(course, branch).lesson;
    mine.goal = h("textarea#goalText", {
      rows: 3,
      maxLength: 2000,
      value: mine.start.goal || "",
      placeholder: topic
        ? "What would you like to know beyond this lesson?"
        : course
          ? "What should come next?"
          : "A question, a skill or a topic. The more concrete, the better the course.",
      "aria-label": "What do you want to understand?",
    });
    mine.background = h("textarea", {
      rows: 2,
      maxLength: 1000,
      value: course?.target?.background || "",
      placeholder: "For example: school maths, a bit of Python, no statistics",
    });
    mine.deadline = h("input", { type: "date" });
    mine.strict = h("input", { type: "checkbox" });
    mine.sort = h("input", { type: "checkbox" });
    mine.list = h("div.files");
    mine.note = h("p", { role: "status", style: "color:var(--dim)" });
    mine.go = h(
      "button.primary",
      { style: "min-height:50px;font-size:18px" },
      course ? "Plan the lessons" : "Plan my course",
    );
    mine.keep = h(
      "button",
      { hidden: true, onclick: () => saveOnly() },
      "Only save the material",
    );
    const picker = (props, use) => {
      const el = h("input", {
        type: "file",
        multiple: true,
        hidden: true,
        ...props,
      });
      el.onchange = () => {
        const files = [...el.files];
        el.value = "";
        if (files.length) use(files);
      };
      return el;
    };
    const files = picker(
        {
          accept:
            ".pdf,.txt,.md,.markdown,.vtt,.srt,.json3,.ipynb,.html,.htm,.tex,.rst",
        },
        addFiles,
      ),
      folder = picker({ id: "folderPicker", webkitdirectory: true }, addFolder);
    const way = (name, title, hint, act) =>
      h(
        "button",
        { type: "button", onclick: act },
        h("span", icon(name), " " + title),
        h("small", hint),
      );
    const ways = h(
      "div.ways",
      way("file", "Files", "PDF, notes, captions, notebooks", () =>
        files.click(),
      ),
      way("branch", "A folder", "a whole course or a project", () =>
        folder.click(),
      ),
      way("link", "A link", "YouTube or a web page", () => paste("link")),
      way("pen", "Text", "paste anything", () => paste("text")),
      Material.native() &&
        way("mic", "Recording", "audio or video, on this device", recording),
    );
    const more = h(
      "div.fields",
      h("label.field", "What do you already know about it?", mine.background),
      !course &&
        h("label.field", "Is there an exam or a deadline?", mine.deadline),
    );
    const strict = h(
        "label.strict",
        { hidden: true },
        mine.strict,
        "Stay strictly within this material",
      ),
      sort = h(
        "label.strict",
        { hidden: true },
        mine.sort,
        "Let Pip sort the files and look for deadlines",
      );
    mine.options = { strict, sort };
    mine.box = h(
      "section.plan",
      h(
        "label.field",
        { for: "goalText" },
        topic
          ? "Dig deeper"
          : course
            ? "What should be added?"
            : "What do you want to understand?",
        mine.goal,
      ),
      h(
        "div.field",
        h(
          "span",
          { style: "font-weight:600;font-size:15px" },
          "Material to follow (optional)",
        ),
        ways,
        (mine.paste = h("div")),
        mine.list,
        strict,
        sort,
      ),
      more,
      h("div.actions", mine.go, mine.keep),
      who(),
      mine.note,
      files,
      folder,
    );
    mine.go.onclick = () => plan();
    mine.goal.onkeydown = (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) plan();
    };
    return mine.box;
  }
  // Says where the words go before anything is sent.
  function who() {
    const line = h("small.who");
    const draw = () =>
      line.replaceChildren(
        Tutor.ready()
          ? "Pip plans and writes with " +
              Tutor.name() +
              ". Your goal and the material are sent there. "
          : "Pip needs an AI for this. Your Claude or ChatGPT plan is enough. ",
        h(
          "button.link",
          { onclick: () => courseTutor.configure(draw) },
          Tutor.ready() ? "Change" : "Connect an AI",
        ),
      );
    draw();
    return line;
  }

  // --- material ----------------------------------------------------------------------------
  function draw(mine = run) {
    const { items, list, options } = mine,
      shown = mine.all ? items : items.slice(0, 12);
    list.replaceChildren(
      ...shown.map((item) => {
        const role =
          item.roles &&
          h(
            "select",
            {
              "aria-label": "What is " + item.name + "?",
              style: "width:auto;min-height:34px;padding:4px 8px",
              onchange() {
                item.role = role.value;
                item.fixed = true;
                draw(mine);
              },
            },
            item.roles.map(
              (r) => new Option(roles[r], r, r === item.role, r === item.role),
            ),
          );
        return h(
          "div.file" + (item.error ? ".bad" : ""),
          icon(item.video ? "play" : "file"),
          h("span", { title: item.name }, item.name),
          h(
            "small",
            item.error ||
              (item.busy
                ? "reading…"
                : item.text
                  ? kb(Material.bytes(item.text) / 1000)
                  : ""),
          ),
          role,
          h(
            "button.quiet.icon",
            {
              "aria-label": "Remove " + item.name,
              onclick() {
                mine.items = items.filter((x) => x !== item);
                draw(mine);
              },
            },
            icon("close"),
          ),
        );
      }),
    );
    if (items.length > shown.length)
      list.append(
        h(
          "button.link",
          {
            onclick() {
              mine.all = true;
              draw(mine);
            },
          },
          "and " + (items.length - shown.length) + " more",
        ),
      );
    options.strict.hidden = !items.some((x) => !x.error);
    options.sort.hidden = !items.some((x) => x.roles);
    mine.keep.hidden = !(mine.course && items.some((x) => x.text));
  }
  async function addFiles(files) {
    const mine = run,
      items = files.map((file) => ({
        id: crypto.randomUUID(),
        name: file.name.replace(/\.[^.]+$/, ""),
        file,
        busy: true,
        role: "reading",
      }));
    mine.items.push(...items);
    draw();
    await read(mine, items);
  }
  const is = (item, type) => type.test(item.file?.name || "");
  // Reads a group of items. Captions and their text copy become one source.
  function read(mine, items) {
    const job = (async () => {
      const rows = await Material.files(
        items.map((x) => x.file),
        {
          valid: () => on(mine),
          report: (t) => (mine.note.textContent = t),
          role: (f) => items.find((x) => x.file === f)?.role,
        },
      ).catch((e) =>
        items.map((x) => ({ name: x.name, error: String(e.message || e) })),
      );
      if (!on(mine)) return;
      const got = new Set(items);
      for (const r of rows) {
        const item = items.find((x) => x.name === r.name && got.has(x)) || {
          id: r.id,
          name: r.name,
        };
        got.delete(item);
        Object.assign(item, {
          busy: false,
          text: r.text,
          error: r.error,
          original: r.original,
          role: item.role || r.role,
        });
        if (!mine.items.includes(item)) mine.items.push(item);
      }
      // Whatever was merged into another file leaves the list, and so does the
      // HTML export of a slide deck that also exists as a PDF.
      const decks = new Set(
        mine.items
          .filter((x) => x.role === "slides" && x.text && is(x, /\.pdf$/i))
          .map((x) => x.name.toLowerCase()),
      );
      mine.items = mine.items.filter(
        (x) =>
          !got.has(x) &&
          !(
            x.role === "slides" &&
            is(x, /\.html?$/i) &&
            decks.has(x.name.toLowerCase())
          ),
      );
      mine.note.textContent = "";
      draw(mine);
    })();
    mine.reading = Promise.all([mine.reading, job]);
    return job;
  }
  const excerpts = (name, found) => ({
    id: crypto.randomUUID(),
    name,
    text: FolderStudy.pack(found.slice(0, 40))
      .map((f) => "## " + f.path + "\n" + f.text)
      .join("\n\n"),
    role: "reading",
  });
  // A folder is either a course with lectures and exercise sheets, or a project
  // whose files explain how something works.
  async function addFolder(files) {
    const mine = run,
      name = files[0].webkitRelativePath?.split("/")[0] || "Folder",
      rows = CourseFolder.inventory(files);
    if (!mine.goal.value.trim())
      mine.goal.placeholder =
        "What should the course “" +
        name +
        "” enable you to do? You can leave this empty.";
    mine.folder = name;
    if (rows.some((r) => !/\.(md|rst|txt|html?)$/i.test(r.path))) {
      const items = rows.map((r) => ({
        id: crypto.randomUUID(),
        name: r.file.name.replace(
          /\.(pdf|ipynb|csv|html?|vtt|srt|txt|md)$/i,
          "",
        ),
        path: r.path,
        file: r.file,
        role: r.role,
        roles: /\.(pdf|ipynb)$/i.test(r.path)
          ? ["slides", "reading", "exercise", "skip"]
          : [r.role, "skip"],
      }));
      mine.items.push(...items);
      draw();
      mine.note.textContent =
        items.length +
        " files found. Exercise sheets become assignments, everything else becomes lessons.";
      // Code next to the documents. Scripts of a saved web page don't count.
      const code = files.filter((f) =>
        /\.(rs|py|go|java|kt|c|cc|cpp|h|hpp|cs|rb|swift|scala|jl|r|hs|sql|sh)$/i.test(
          f.name,
        ),
      );
      const parts = code.length
        ? await FolderStudy.scan(code, () => on(mine))
        : [];
      if (!on(mine) || !parts.length) return;
      mine.items.push(excerpts(name + " · code", parts));
      mine.note.textContent +=
        " Excerpts from " +
        Math.min(40, parts.length) +
        " code files are included.";
      draw(mine);
      return;
    }
    mine.note.textContent =
      "Looking through " + files.length + " files on this device…";
    const found = await FolderStudy.scan(files, () => on(mine));
    if (!on(mine)) return;
    if (!found.length)
      return void (mine.note.textContent = "No readable files in this folder.");
    mine.items.push(excerpts(name, found));
    mine.note.textContent =
      "Took excerpts from " +
      Math.min(40, found.length) +
      " files. Files with passwords or keys are left out.";
    draw(mine);
  }
  function paste(kind) {
    const mine = run,
      link = kind === "link",
      field = link
        ? h("input", {
            type: "url",
            placeholder: "https://",
            "aria-label": "Address",
          })
        : h("textarea", {
            rows: 6,
            placeholder: "Paste your notes here",
            "aria-label": "Text",
          }),
      say = h("small", { role: "status" }),
      add = h("button.primary", { type: "submit" }, link ? "Fetch" : "Add"),
      form = h(
        "form.plan",
        { style: "margin-top:10px" },
        field,
        h(
          "div.actions",
          add,
          h(
            "button.quiet",
            { type: "button", onclick: () => mine.paste.replaceChildren() },
            "Cancel",
          ),
          say,
        ),
      );
    form.onsubmit = async (e) => {
      e.preventDefault();
      const value = field.value.trim();
      if (!value) return field.focus();
      add.disabled = true;
      try {
        if (link) say.textContent = "Fetching. Videos can take a minute.";
        const item = link
          ? await Material.link(value)
          : {
              id: crypto.randomUUID(),
              name:
                value
                  .split("\n")[0]
                  .replace(/^#+\s*/, "")
                  .slice(0, 60) || "Notes",
              text: value,
              role: "reading",
            };
        if (!on(mine)) return;
        if (Material.bytes(item.text) > Material.MAX)
          throw Error("This is more than 1 MB of text. Add it in parts.");
        mine.items.push(item);
        mine.paste.replaceChildren();
        draw(mine);
      } catch (error) {
        say.textContent = String(error.message || error);
        add.disabled = false;
      }
    };
    mine.paste.replaceChildren(form);
    field.focus();
  }
  async function recording() {
    const mine = run;
    mine.note.textContent =
      "Choose recordings. Writing them down can take a while.";
    try {
      const rows = await Material.recording();
      if (!on(mine)) return;
      mine.items.push(...rows);
      mine.note.textContent = "";
      draw(mine);
    } catch (e) {
      mine.note.textContent = String(e.message || e);
    }
  }
  // Waits for everything that is still being read and returns the sources.
  async function sources(mine) {
    const wait = mine.items.filter(
      (x) =>
        x.file &&
        !x.text &&
        !x.error &&
        !x.busy &&
        ["slides", "reading", "transcript"].includes(x.role),
    );
    if (wait.length) {
      wait.forEach((x) => (x.busy = true));
      draw(mine);
      read(mine, wait);
    }
    await mine.reading;
    return mine.items.filter((x) => x.text && !x.error && x.role !== "skip");
  }

  // --- the plan ------------------------------------------------------------------------------
  async function plan(wish, mine = run) {
    if (mine.control) return;
    const goal = mine.goal.value.trim();
    if (!goal && !mine.items.some((x) => !x.error)) {
      mine.note.textContent =
        "Write down what you want to understand, or add material.";
      return mine.goal.focus();
    }
    if (!Tutor.ready())
      return run !== mine
        ? later(mine, "missing")
        : courseTutor.configure(
            () => Tutor.ready() && alive(mine) && plan(wish),
          );
    clearTimeout(mine.timer);
    mine.control = new AbortController();
    mine.wish = wish;
    mine.cancelStart?.();
    const { signal } = mine.control,
      previous = wish ? mine.outline : undefined;
    mine.go.disabled = true;
    const out = h("section.plan#outline"),
      say = h("span", "Getting ready"),
      bar = h("progress", { max: 1, hidden: true, "aria-label": "Progress" }),
      wait = h(
        "div.planWait",
        h(
          "div.actions",
          h("span.thinking", h("i"), h("i"), h("i")),
          say,
          h("button.quiet", { onclick: () => mine.control?.abort() }, "Stop"),
        ),
        bar,
        h(
          "small",
          "You can leave this page. Pip goes on and tells you when the plan is ready.",
        ),
      );
    mine.out?.remove();
    mine.out = out;
    out.append(wait);
    mine.page.append(out);
    if (!wish) mine.box.hidden = true;
    if (run === mine) out.scrollIntoView({ block: "nearest" });
    const report = (t, share) => {
      say.textContent = mine.line = t;
      bar.hidden = share === undefined;
      if (share !== undefined) bar.value = share;
      mine.share = share;
      tell();
    };
    report("Getting ready");
    become(mine, "planning");
    try {
      if (mine.course) mine.course = Courses.get(mine.course.id) || mine.course;
      if (
        mine.sort.checked &&
        mine.items.some((x) => x.roles) &&
        !mine.sorted
      ) {
        const rows = mine.items.filter((x) => x.roles);
        await CourseFolder.sort(
          rows,
          courseTutor.sender(),
          (t) => report(t),
          () => on(mine),
        );
        mine.sorted = true;
      }
      const pages = await sources(mine);
      if (!on(mine)) return;
      signal.throwIfAborted();
      mine.pages = pages;
      // Now the text of every file is known and does not have to be read again.
      keep(mine);
      const topic =
        mine.branch && Courses.find(mine.course, mine.branch).lesson;
      const grow = h("div.plan");
      out.prepend(grow);
      const outline = await Writer.plan({
        goal: [
          topic ? "Go deeper than the lesson “" + topic.name + "”." : "",
          goal,
        ]
          .filter(Boolean)
          .join(" "),
        background: [
          mine.background.value.trim(),
          topic ? "Has just learned: " + topic.name : "",
        ]
          .filter(Boolean)
          .join(". "),
        deadline: mine.deadline.value,
        minutes: Number(localStorage.getItem("lemmahop-minutes")) || 10,
        course: mine.course,
        pages: pages.map((p) => ({ id: p.id, name: p.name, text: p.text })),
        strict: mine.strict.checked,
        previous,
        wish,
        signal,
        report,
        onPlan: (early) => on(mine) && sketch(grow, early),
      });
      if (!on(mine)) return;
      mine.outline = outline;
      mine.control = null;
      mine.wish = undefined;
      review(mine);
      begin(mine);
      become(mine, "ready");
      if (run !== mine && App.view() !== "today")
        App.toast(title(mine), {
          label: "Look at it",
          run: () => open(mine.id),
        });
    } catch (e) {
      if (!on(mine)) return;
      const stopped = signal.aborted || e.code === "cancelled",
        why = stopped ? "" : Tutor.explainError(e);
      mine.control = null;
      mine.go.disabled = false;
      if (wish && previous) {
        mine.outline = previous;
        review(mine);
        mine.change.textContent = why;
        become(mine, "ready");
        return;
      }
      out.remove();
      mine.box.hidden = false;
      mine.note.textContent = mine.problem = why;
      if (stopped) become(mine, "form");
      else if (run !== mine && PAUSE[e.code]) later(mine, e.code);
      else become(mine, "failed");
    }
  }

  // --- plans in the background ----------------------------------------------------------------
  // Nobody watches a plan that was left alone. What passes by itself is tried again.
  const PAUSE = { offline: 1, timeout: 1, limit: 15, missing: 60, login: 60 };
  function later(mine, code) {
    mine.problem = Tutor.explainError({ code, message: "" });
    become(mine, "waiting");
    clearTimeout(mine.timer);
    mine.timer = setTimeout(() => resume(mine), PAUSE[code] * 60000);
  }
  function resume(mine) {
    if (on(mine) && mine.state === "waiting" && !mine.control)
      plan(mine.wish, mine);
  }
  for (const name of ["online", "tutorChanged"])
    window.addEventListener(name, () => {
      if (Tutor.ready()) for (const mine of runs.values()) resume(mine);
    });
  // "form", "planning", "waiting", "failed" or "ready". All but the form are kept.
  function become(mine, state) {
    mine.state = state;
    if (state === "form") Material.drafts.drop(mine.id);
    else keep(mine);
    tell();
  }
  const keep = (mine) =>
    Material.drafts.keep({
      id: mine.id,
      scope: mine.scope,
      time: mine.time,
      state: mine.state,
      course: mine.course?.id,
      branch: mine.branch,
      goal: mine.goal.value,
      background: mine.background.value,
      deadline: mine.deadline.value,
      strict: mine.strict.checked,
      sort: mine.sort.checked,
      sorted: mine.sorted,
      wish: mine.wish,
      outline: mine.outline,
      items: mine.items.map(({ busy, ...item }) =>
        item.stored ? { ...item, text: undefined } : item,
      ),
    });
  function forget(mine) {
    runs.delete(mine.id);
    if (idle === mine) idle = null;
    clearTimeout(mine.timer);
    mine.control?.abort();
    if (!mine.done) mine.cancelStart?.();
    Material.drafts.drop(mine.id);
    tell();
  }
  // Once for every space, because the app may connect to one after its start.
  const restored = new Set();
  async function restore() {
    const scope = irisProgress.scope();
    if (restored.has(scope)) return;
    restored.add(scope);
    for (const draft of await Material.drafts.all()) {
      if (draft.scope !== scope || runs.has(draft.id)) continue;
      const course = draft.course && Courses.get(draft.course);
      if (draft.course && !course) {
        Material.drafts.drop(draft.id);
        continue;
      }
      const mine = create(
        { goal: draft.goal, branch: draft.branch },
        course,
        draft,
      );
      mine.background.value = draft.background;
      mine.deadline.value = draft.deadline;
      mine.strict.checked = draft.strict;
      mine.sort.checked = draft.sort;
      Object.assign(mine, {
        sorted: draft.sorted,
        wish: draft.wish,
        outline: draft.outline,
        items: draft.items,
      });
      load(
        mine,
        draft.items.filter((x) => x.stored),
      );
      draw(mine);
      if (draft.state === "ready" || draft.state === "failed") {
        mine.pages = await sources(mine);
        mine.state = draft.state;
        if (draft.outline) showOutline(mine);
        tell();
      } else {
        mine.state = "waiting";
        await Tutor.looked;
        resume(mine);
      }
    }
  }
  function showOutline(mine) {
    mine.out = h("section.plan#outline");
    mine.page.append(mine.out);
    mine.box.hidden = true;
    review(mine);
  }
  const listeners = new Set(),
    tell = () => {
      for (const fn of listeners) fn();
    };
  const short = (text) =>
    text.length > 60 ? text.slice(0, 58).trim() + "…" : text;
  function title(mine) {
    const name = short(
      mine.course?.name ||
        mine.outline?.name ||
        mine.goal.value.trim().replace(/\s+/g, " ") ||
        mine.items[0]?.name ||
        "",
    );
    return mine.state === "ready"
      ? "The plan for “" + name + "” is ready"
      : mine.state === "failed"
        ? "The plan for “" + name + "” is not finished"
        : "Pip plans “" + name + "”";
  }
  // The plans in the making, for the start page. The list keeps itself up to date.
  function list() {
    const box = h("section.drafts", { "aria-label": "Plans in the making" }),
      fill = () => {
        const all = [...runs.values()].filter(
          (x) =>
            x !== run && x.state !== "form" && x.scope === irisProgress.scope(),
        );
        box.hidden = !all.length;
        App.keepFocus(box, () => box.replaceChildren(...all.map(line)));
      };
    listeners.clear();
    listeners.add(fill);
    fill();
    restore();
    return box;
  }
  function line(mine) {
    const { state, share } = mine,
      count = (n, one) => n + " " + one + (n === 1 ? "" : "s"),
      paths = mine.outline?.paths || [];
    return h(
      "div.draft",
      { data: { state } },
      Pip.portrait("pip", 40),
      h(
        "div",
        h("strong", title(mine)),
        h(
          "small",
          { role: "status" },
          state === "ready"
            ? count(paths.length, "path") +
                " with " +
                count(
                  paths.reduce((n, p) => n + p.lessons.length, 0),
                  "lesson",
                )
            : state === "planning"
              ? mine.line
              : state === "waiting"
                ? [mine.problem, "It goes on by itself."]
                    .filter(Boolean)
                    .join(" ")
                : mine.problem,
        ),
        state === "planning" &&
          share !== undefined &&
          h("progress", { max: 1, value: share, "aria-label": "Progress" }),
      ),
      h(
        "button" + (state === "ready" ? ".primary" : ""),
        { onclick: () => open(mine.id) },
        state === "ready" ? "Look at it" : "Open",
      ),
      h(
        "button.quiet.icon",
        {
          "aria-label": "Throw this plan away",
          title: "Throw this plan away",
          async onclick() {
            if (
              await App.confirm({
                title: "Throw this plan away?",
                text: "Your courses stay as they are. Material that is part of a course stays as well.",
                action: "Throw it away",
                danger: true,
              })
            )
              forget(mine);
          },
        },
        icon("close"),
      ),
    );
  }
  const open = (id) => App.go("create", { open: id });
  // The first lesson does not wait for the learner to finish reading the plan.
  function begin(mine) {
    const course = mine.course || {
      name: mine.outline.name,
      target: target(mine),
      pages: mine.pages.map((p) => ({ id: p.id, name: p.name, text: p.text })),
    };
    const shown = mine.course
      ? {
          ...mine.course,
          pages: [
            ...mine.course.pages,
            ...mine.pages.map((p) => ({
              id: p.id,
              name: p.name,
              text: p.text,
            })),
          ],
        }
      : course;
    const first = mine.outline.paths[0].lessons[0];
    mine.first = JSON.stringify([first.name, first.can]);
    mine.cancelStart = Writer.headStart(shown, mine.outline);
  }
  const target = (mine) => ({
    goal: mine.goal.value.trim() || mine.outline.about,
    background: mine.background.value.trim(),
    deadline: mine.deadline.value,
    basis: mine.pages.length ? "source" : "goal",
  });
  // While the plan arrives, new lines appear below the ones already there.
  function sketch(box, early) {
    early.paths.forEach((p, i) => {
      let el = box.children[i];
      if (!el) {
        el = h(
          "section.planPath",
          h("h3", p.name),
          h("p", { style: "color:var(--dim)" }, p.intro),
        );
        box.append(el);
      }
      const have = el.querySelectorAll(".planLesson").length;
      for (const t of p.lessons.slice(have))
        el.append(
          h(
            "div.planLesson.enter",
            h("span.dot", { data: { state: "planned" } }),
            math("strong", t.name),
            h("span"),
            math("small", t.can),
          ),
        );
    });
  }
  // The finished plan. Names can be changed and lessons dropped right here.
  function review(mine) {
    const o = mine.outline,
      all = o.paths.reduce((n, p) => n + p.lessons.length, 0);
    const name = h("input", {
      value: mine.course ? mine.course.name : o.name,
      maxLength: 80,
      "aria-label": "Course name",
      disabled: !!mine.course,
      style:
        "font:400 28px var(--serif);border-color:transparent;background:none;padding:2px 6px;margin-left:-6px",
      oninput: () => (o.name = name.value),
    });
    const paths = o.paths.map((p) => {
      const title = h("input", {
          value: p.name,
          maxLength: 90,
          "aria-label": "Path",
          oninput: () => (p.name = title.value),
        }),
        el = h(
          "section.planPath.still",
          title,
          h("p", { style: "color:var(--dim)" }, p.intro),
        );
      for (const t of p.lessons) {
        const field = h("input", {
            value: t.name,
            maxLength: 90,
            "aria-label": "Lesson",
            oninput: () => (t.name = field.value),
          }),
          row = h(
            "div.planLesson",
            h("span.dot", { data: { state: "planned" } }),
            field,
            h(
              "button.quiet",
              {
                "aria-label": "Leave out " + t.name,
                title: "Leave out",
                onclick() {
                  p.lessons = p.lessons.filter((x) => x !== t);
                  if (!p.lessons.length)
                    o.paths = o.paths.filter((x) => x !== p);
                  if (!o.paths.length) return edit();
                  row.remove();
                  if (!p.lessons.length) el.remove();
                },
              },
              icon("close"),
            ),
            math("small", t.can),
          );
        el.append(row);
      }
      return el;
    });
    const wish = h("input", {
        type: "text",
        maxLength: 400,
        placeholder:
          "For example: shorter, more examples from biology, skip the basics",
        "aria-label": "Change something about the plan",
      }),
      change = h(
        "form.askLine",
        {
          onsubmit(e) {
            e.preventDefault();
            if (wish.value.trim()) plan(wish.value.trim());
          },
        },
        wish,
        h("button", "Change the plan"),
      );
    mine.change = h("small", { role: "status" });
    const start = h(
      "button.primary",
      { style: "min-height:50px;font-size:18px" },
      mine.course ? "Add to the course" : "Start learning",
    );
    start.onclick = () => finish(mine, start);
    const find = h(
      "button",
      {
        style: "min-height:50px",
        title: "A few hard questions show which lessons you can skip",
        onclick: () => finish(mine, find, true),
      },
      "Skip what I know",
    );
    mine.out.replaceChildren(
      ...[
        name,
        h("p", { style: "color:var(--dim)" }, o.about),
        h(
          "small",
          all +
            (all === 1 ? " lesson" : " lessons") +
            " of about 5 minutes. You can rename them or leave some out.",
        ),
        o.pytorch && torch(),
        cloud(),
        ...paths,
        o.gaps && h("div.notice", "Missing in the material: " + o.gaps),
        change,
        mine.change,
        h(
          "div.actions.stick",
          start,
          // Only for whole courses. A few added lessons are quickly judged by name.
          !mine.course && all >= 4 && find,
          h("button.quiet", { onclick: edit }, "Back"),
        ),
      ].filter(Boolean),
    );
    if (run === mine) start.focus({ preventScroll: true });
    // Rust runs on a server, and only if the learner agrees. Without it the lessons
    // ask about code and do not run it.
    function cloud() {
      const language = Languages.all[o.language];
      if (language?.where !== "cloud" || CloudRun.asked()) return null;
      const box = h("div.notice.cloudOffer"),
        done = (text) => box.replaceChildren(h("p", { role: "status" }, text));
      box.append(
        CloudRun.ask(language.name, {
          yes: () => done(`You write and run ${language.name} in the lessons.`),
          no: () =>
            done(
              `The lessons ask about ${language.name} code and do not run it. You can change that in the settings.`,
            ),
        }),
      );
      return box;
    }
    // Real PyTorch needs a setup once. The plan works without it as well.
    function torch() {
      if (!LocalPython.offer()) return null;
      const box = h("div.notice.torchOffer"),
        fill = () =>
          box.replaceChildren(
            ...(LocalPython.offer()
              ? [
                  h(
                    "p",
                    h("strong", "Do you want to use real PyTorch? "),
                    "The lessons can then train real networks. Without it they use plain Python.",
                  ),
                  h(
                    "button",
                    { onclick: () => LocalPython.open(fill) },
                    LocalPython.busy() ? "Show the setup" : "Set up PyTorch",
                  ),
                ]
              : LocalPython.trusted()
                ? [
                    h("p", "PyTorch is ready. New lessons can use it."),
                    h(
                      "button",
                      {
                        onclick: () =>
                          plan(
                            "PyTorch runs in the lessons now. Use it where it serves the goal, and keep what is good without it.",
                          ),
                      },
                      "Plan again with PyTorch",
                    ),
                  ]
                : []),
          );
      fill();
      LocalPython.onChange(() => box.isConnected && fill());
      return box;
    }
    function edit() {
      mine.cancelStart?.();
      mine.out.remove();
      mine.box.hidden = false;
      mine.go.disabled = false;
      mine.outline = undefined;
      become(mine, "form");
    }
  }
  // Saves the material first. The plan then points to the saved sources.
  async function finish(mine, button, find) {
    button.disabled = true;
    const scope = irisProgress.scope(),
      id = mine.course?.id || crypto.randomUUID(),
      name = mine.course?.name || mine.outline.name.trim() || "My course";
    try {
      const { pages, moved } = await store(
        mine,
        { id, name },
        (t) => (mine.change.textContent = t),
      );
      const extra = await exercises(
        mine,
        id,
        (t) => (mine.change.textContent = t),
      );
      if (!on(mine) || scope !== irisProgress.scope()) return;
      const first = mine.outline.paths[0].lessons[0];
      if (JSON.stringify([first.name, first.can]) !== mine.first)
        mine.cancelStart?.();
      const unread = mine.items.filter((x) => x.error).map((x) => x.name);
      if (unread.length) extra.importSummary = { skipped: unread };
      const outline = {
        ...mine.outline,
        paths: mine.outline.paths.map((p) => ({
          ...p,
          lessons: p.lessons.map((t) =>
            t.from
              ? { ...t, from: t.from.map(([x, i]) => [moved.get(x) || x, i]) }
              : t,
          ),
        })),
      };
      const strict = mine.strict.checked,
        parent =
          mine.branch ||
          Courses.lessons(mine.course || { id: "" }).at(-1)?.id ||
          "";
      if (mine.course)
        Courses.update(id, (c) =>
          Writer.adopt(
            { ...c, pages: [...c.pages, ...pages], ...merge(c, extra) },
            outline,
            { parent, strict },
          ),
        );
      else
        Courses.add(
          Writer.adopt(
            { id, name, pages, done: [], target: target(mine), ...extra },
            outline,
            { strict },
          ),
        );
      mine.done = true;
      forget(mine);
      // Known before the queue looks, so it does not write what may be skipped.
      if (find) Placement.open(id);
      Writer.pump();
      if (find) App.go("lesson", { find: id });
      else App.go("course", { id, at: first.id });
    } catch (e) {
      button.disabled = false;
      mine.change.textContent = String(e.message || e);
    }
  }
  async function store(mine, course, report) {
    const pages = [],
      moved = new Map();
    for (const [i, p] of mine.pages.entries()) {
      if (p.stored) {
        moved.set(p.id, p.id);
        continue;
      }
      report(
        "Saving the material" +
          (mine.pages.length > 1
            ? " · " + (i + 1) + " of " + mine.pages.length
            : ""),
      );
      const saved = await Material.save(p, course);
      moved.set(p.id, saved.id);
      pages.push(saved);
    }
    return { pages, moved };
  }
  async function exercises(mine, id, report) {
    const tasks = mine.items
      .filter((x) => ["exercise", "dataset"].includes(x.role) && x.file)
      .map((x) => x.file);
    if (!tasks.length) return {};
    return assignments.fromFolder(
      tasks,
      id,
      irisProgress.scope(),
      () => on(mine),
      report,
      mine.sort.checked ? courseTutor.sender() : null,
    );
  }
  const merge = (c, extra) => ({
    ...(extra.importSummary ? { importSummary: extra.importSummary } : {}),
    ...(extra.assignments
      ? {
          assignments: [...(c.assignments || []), ...extra.assignments],
          datasets: [...(c.datasets || []), ...extra.datasets],
        }
      : {}),
  });
  async function saveOnly() {
    const mine = run;
    mine.keep.disabled = true;
    try {
      mine.pages = await sources(mine);
      const { pages } = await store(
        mine,
        mine.course,
        (t) => (mine.note.textContent = t),
      );
      Courses.update(mine.course.id, (c) => ({
        ...c,
        pages: [...c.pages, ...pages],
      }));
      mine.done = true;
      forget(mine);
      App.go("course", { id: mine.course.id });
    } catch (e) {
      mine.note.textContent = String(e.message || e);
      mine.keep.disabled = false;
    }
  }

  // --- entry -----------------------------------------------------------------------------------
  function create(
    data,
    course,
    { id = crypto.randomUUID(), time = Date.now() } = {},
  ) {
    const mine = {
      id,
      time,
      scope: irisProgress.scope(),
      state: "form",
      start: data,
      course,
      branch: data.branch,
      items: [],
      reading: Promise.resolve(),
      page: h("div.page"),
    };
    runs.set(id, mine);
    const topic = mine.branch && Courses.find(course, mine.branch)?.lesson;
    if (!topic) mine.branch = undefined;
    mine.page.append(
      h(
        "h1",
        topic
          ? math("span", "Deeper into “" + topic.name + "”")
          : course
            ? "Add to “" + course.name + "”"
            : "New course",
      ),
      ask(mine),
    );
    return mine;
  }
  // Material that belongs to the course already. Its text is read again when needed.
  function load(mine, items) {
    for (const item of items) item.busy = true;
    mine.reading = Promise.all([
      mine.reading,
      ...items.map(async (item) => {
        try {
          item.text = await Material.read(
            mine.course.pages.find((p) => p.id === item.id) || item,
          );
        } catch (e) {
          item.error = String(e.message || e);
        }
        item.busy = false;
        if (on(mine)) draw(mine);
      }),
    ]);
  }
  function show(data) {
    if (!data && run) return place();
    if (run) hide();
    const { goal, files, pages, course: courseId, branch } = data || {},
      fresh = goal || files,
      // Going back to a plan in the making is better than a second one beside it.
      old =
        runs.get(data?.open) ||
        (!fresh &&
          (courseId
            ? [...runs.values()].find(
                (x) =>
                  x.state !== "form" &&
                  x.course?.id === courseId &&
                  x.branch === branch,
              )
            : idle?.scope === irisProgress.scope() && idle));
    if (idle && idle !== old) forget(idle);
    idle = null;
    run = old || create(data || {}, courseId ? Courses.get(courseId) : null);
    root.replaceChildren(run.page);
    if (old) {
      if (run.outline && !run.cancelStart) begin(run);
      tell();
      return place();
    }
    const known = (pages || [])
      .map((id) => run.course?.pages.find((p) => p.id === id))
      .filter(Boolean)
      .map((p) => ({ id: p.id, name: p.name, stored: true, role: "reading" }));
    run.items.push(...known);
    load(run, known);
    draw();
    if (files) addFiles(files);
    requestAnimationFrame(() =>
      (goal ? run?.background : run?.goal)?.focus({ preventScroll: true }),
    );
    return place();
  }
  const place = () => ({
    title: run.course ? run.course.name : "New course",
    back: () =>
      run.course
        ? App.go("course", { id: run.course.id, at: run.branch })
        : App.go("today"),
  });
  // Leaving the page loses nothing. A form with something in it waits for a return,
  // and a plan goes on and shows up on the start page.
  function hide() {
    const mine = run;
    run = null;
    root.replaceChildren();
    if (!mine || !on(mine)) return;
    if (mine.state !== "form") return tell();
    if (mine.items.length || mine.goal.value.trim()) idle = mine;
    else forget(mine);
  }
  for (const type of ["dragover", "dragleave", "drop"])
    root.addEventListener(type, (e) => {
      if (!run || run.box?.hidden || !e.dataTransfer?.types.includes("Files"))
        return;
      e.preventDefault();
      run.page.classList.toggle("drop", type === "dragover");
      if (type === "drop") addFiles([...e.dataTransfer.files]);
    });
  App.register("create", { show, hide });
  return { list };
})();
