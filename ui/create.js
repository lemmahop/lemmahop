// New courses and additions to a course. A goal, material or both go in, a plan
// comes out, and nothing is stored before the learner says so.
(() => {
  const root = $("#create"),
    page = h("div.page");
  root.append(page);
  let run = null;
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
  const alive = (mine) => run === mine && App.view() === "create";

  // --- the question ----------------------------------------------------------------------
  function ask() {
    const { course, branch } = run,
      topic = branch && Courses.find(course, branch).lesson;
    run.goal = h("textarea#goalText", {
      rows: 3,
      maxLength: 2000,
      value: run.start.goal || "",
      placeholder: topic
        ? "What would you like to know beyond this lesson?"
        : course
          ? "What should come next?"
          : "A question, a skill or a topic. The more concrete, the better the course.",
      "aria-label": "What do you want to understand?",
    });
    run.background = h("textarea", {
      rows: 2,
      maxLength: 1000,
      value: course?.target?.background || "",
      placeholder: "For example: school maths, a bit of Python, no statistics",
    });
    run.deadline = h("input", { type: "date" });
    run.strict = h("input", { type: "checkbox" });
    run.sort = h("input", { type: "checkbox" });
    run.list = h("div.files");
    run.note = h("p", { role: "status", style: "color:var(--dim)" });
    run.go = h(
      "button.primary",
      { style: "min-height:50px;font-size:18px" },
      course ? "Plan the lessons" : "Plan my course",
    );
    run.keep = h(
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
      h("label.field", "What do you already know about it?", run.background),
      !course &&
        h("label.field", "Is there an exam or a deadline?", run.deadline),
    );
    const strict = h(
        "label.strict",
        { hidden: true },
        run.strict,
        "Stay strictly within this material",
      ),
      sort = h(
        "label.strict",
        { hidden: true },
        run.sort,
        "Let Pip sort the files and look for deadlines",
      );
    run.options = { strict, sort };
    run.box = h(
      "section.plan",
      h(
        "label.field",
        { for: "goalText" },
        topic
          ? "Dig deeper"
          : course
            ? "What should be added?"
            : "What do you want to understand?",
        run.goal,
      ),
      h(
        "div.field",
        h(
          "span",
          { style: "font-weight:600;font-size:15px" },
          "Material to follow (optional)",
        ),
        ways,
        (run.paste = h("div")),
        run.list,
        strict,
        sort,
      ),
      more,
      h("div.actions", run.go, run.keep),
      who(),
      run.note,
      files,
      folder,
    );
    run.go.onclick = () => plan();
    run.goal.onkeydown = (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) plan();
    };
    return run.box;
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
  function draw() {
    const { items, list, options } = run,
      shown = run.all ? items : items.slice(0, 12);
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
                draw();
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
                run.items = items.filter((x) => x !== item);
                draw();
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
              run.all = true;
              draw();
            },
          },
          "and " + (items.length - shown.length) + " more",
        ),
      );
    options.strict.hidden = !items.some((x) => !x.error);
    options.sort.hidden = !items.some((x) => x.roles);
    run.keep.hidden = !(run.course && items.some((x) => x.text));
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
          valid: () => run === mine,
          report: (t) => run === mine && (mine.note.textContent = t),
          role: (f) => items.find((x) => x.file === f)?.role,
        },
      ).catch((e) =>
        items.map((x) => ({ name: x.name, error: String(e.message || e) })),
      );
      if (run !== mine) return;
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
      draw();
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
        ? await FolderStudy.scan(code, () => run === mine)
        : [];
      if (run !== mine || !parts.length) return;
      mine.items.push(excerpts(name + " · code", parts));
      mine.note.textContent +=
        " Excerpts from " +
        Math.min(40, parts.length) +
        " code files are included.";
      draw();
      return;
    }
    mine.note.textContent =
      "Looking through " + files.length + " files on this device…";
    const found = await FolderStudy.scan(files, () => run === mine);
    if (run !== mine) return;
    if (!found.length)
      return void (mine.note.textContent = "No readable files in this folder.");
    mine.items.push(excerpts(name, found));
    mine.note.textContent =
      "Took excerpts from " +
      Math.min(40, found.length) +
      " files. Files with passwords or keys are left out.";
    draw();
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
        if (run !== mine) return;
        if (Material.bytes(item.text) > Material.MAX)
          throw Error("This is more than 1 MB of text. Add it in parts.");
        mine.items.push(item);
        mine.paste.replaceChildren();
        draw();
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
      if (run !== mine) return;
      mine.items.push(...rows);
      mine.note.textContent = "";
      draw();
    } catch (e) {
      if (run === mine) mine.note.textContent = String(e.message || e);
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
      draw();
      read(mine, wait);
    }
    await mine.reading;
    return mine.items.filter((x) => x.text && !x.error && x.role !== "skip");
  }

  // --- the plan ------------------------------------------------------------------------------
  async function plan(wish) {
    const mine = run;
    if (mine.control) return;
    const goal = mine.goal.value.trim();
    if (!goal && !mine.items.some((x) => !x.error)) {
      mine.note.textContent =
        "Write down what you want to understand, or add material.";
      return mine.goal.focus();
    }
    if (!Tutor.ready())
      return courseTutor.configure(
        () => Tutor.ready() && alive(mine) && plan(wish),
      );
    mine.control = new AbortController();
    mine.cancelStart?.();
    const { signal } = mine.control,
      previous = wish ? mine.outline : undefined;
    mine.go.disabled = true;
    const out = h("section.plan#outline"),
      say = h("span", "Getting ready"),
      wait = h(
        "div.actions",
        h("span.thinking", h("i"), h("i"), h("i")),
        say,
        h("button.quiet", { onclick: () => mine.control?.abort() }, "Stop"),
      );
    mine.out?.remove();
    mine.out = out;
    out.append(wait);
    page.append(out);
    if (!wish) mine.box.hidden = true;
    out.scrollIntoView({ block: "nearest" });
    const report = (t) => (say.textContent = t);
    try {
      if (
        mine.sort.checked &&
        mine.items.some((x) => x.roles) &&
        !mine.sorted
      ) {
        const rows = mine.items.filter((x) => x.roles);
        await CourseFolder.sort(
          rows,
          courseTutor.sender(),
          report,
          () => run === mine,
        );
        mine.sorted = true;
      }
      const pages = await sources(mine);
      if (run !== mine) return;
      signal.throwIfAborted();
      mine.pages = pages;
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
        onPlan: (early) => run === mine && sketch(grow, early),
      });
      if (run !== mine) return;
      mine.outline = outline;
      mine.control = null;
      review(mine);
      begin(mine);
    } catch (e) {
      if (run !== mine) return;
      mine.control = null;
      mine.go.disabled = false;
      if (wish && previous) {
        mine.outline = previous;
        review(mine);
        if (!signal.aborted && e.code !== "cancelled")
          mine.change.textContent = Tutor.explainError(e);
        return;
      }
      out.remove();
      mine.box.hidden = false;
      mine.note.textContent =
        signal.aborted || e.code === "cancelled" ? "" : Tutor.explainError(e);
    }
  }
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
    start.focus({ preventScroll: true });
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
      if (run !== mine || scope !== irisProgress.scope()) return;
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
      () => run === mine,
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
      App.go("course", { id: mine.course.id });
    } catch (e) {
      mine.note.textContent = String(e.message || e);
      mine.keep.disabled = false;
    }
  }

  // --- entry -----------------------------------------------------------------------------------
  function show(data) {
    if (!data && run) return place();
    run?.control?.abort();
    if (run && !run.done) run.cancelStart?.();
    const course = data?.course ? Courses.get(data.course) : null;
    run = {
      start: data || {},
      course,
      branch: data?.branch,
      items: [],
      reading: Promise.resolve(),
    };
    const topic = run.branch && Courses.find(course, run.branch).lesson;
    page.replaceChildren(
      h(
        "h1",
        topic
          ? math("span", "Deeper into “" + topic.name + "”")
          : course
            ? "Add to “" + course.name + "”"
            : "New course",
      ),
      ask(),
    );
    draw();
    // Material that belongs to the course already, but has no lessons yet.
    const known = (data?.pages || [])
      .map((id) => course?.pages.find((p) => p.id === id))
      .filter(Boolean);
    if (known.length) {
      const mine = run;
      const items = known.map((p) => ({
        id: p.id,
        name: p.name,
        stored: true,
        busy: true,
        role: "reading",
      }));
      mine.items.push(...items);
      draw();
      mine.reading = Promise.all(
        items.map(async (item, i) => {
          try {
            item.text = await Material.read(known[i]);
          } catch (e) {
            item.error = String(e.message || e);
          }
          item.busy = false;
          if (run === mine) draw();
        }),
      );
    }
    if (data?.files) addFiles(data.files);
    requestAnimationFrame(() =>
      (run.start.goal ? run.background : run.goal).focus({
        preventScroll: true,
      }),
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
  function hide() {
    if (!run) return;
    run.control?.abort();
    if (!run.done) run.cancelStart?.();
    run = null;
    page.replaceChildren();
  }
  // One stray Escape must not throw away a plan or the added files.
  let warned = 0;
  function keys(e) {
    if (e.key !== "Escape" || !run) return false;
    if (!run.outline && !run.items.length && !run.goal.value.trim())
      return false;
    if (Date.now() - warned < 4000) return false;
    warned = Date.now();
    App.toast("Press Escape again to leave without saving this course.");
    return true;
  }
  for (const type of ["dragover", "dragleave", "drop"])
    root.addEventListener(type, (e) => {
      if (!run || run.box?.hidden || !e.dataTransfer?.types.includes("Files"))
        return;
      e.preventDefault();
      page.classList.toggle("drop", type === "dragover");
      if (type === "drop") addFiles([...e.dataTransfer.files]);
    });
  App.register("create", { show, hide, keys });
})();
