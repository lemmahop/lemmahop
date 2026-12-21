(() => {
  const dialog = document.createElement("dialog");
  dialog.id = "discoverFolder";
  dialog.setAttribute("aria-labelledby", "folderTitle");
  dialog.innerHTML = `
 <div class="row"><small>COURSE BUILDER</small><button id="folderClose">Close</button></div>
 <h2 id="folderTitle">Learn from a folder</h2>
 <p id="folderHint">Choose a project or a folder of study materials. The first scan stays on this device.</p>
 <input id="folderPicker" type="file" webkitdirectory multiple hidden>
 <button id="pickStudyFolder">Choose folder</button>
 <div id="semesterBox" hidden>
 <label for="semesterName">Course name</label><input id="semesterName" maxlength="80">
 <p id="semesterCount"></p>
 <details><summary>Review file types</summary><div id="semesterList"></div></details>
 <label><input type="checkbox" id="semesterAI">Ask the tutor to sort files and find deadlines</label>
 <label><input type="checkbox" id="semesterBuild" checked>Build and check lessons in the background</label>
 <p id="semesterNotice"></p>
 <button id="semesterTutor">Tutor settings</button>
 <button class="primary" id="semesterImport">Import course</button>
 </div>
 <div id="folderSelection" hidden>
 <details id="folderDetails"><summary></summary>
 <input type="search" id="fileSearch" placeholder="Find a file or directory" aria-label="Filter files">
 <button id="clearPicks">Clear selection</button>
 <div id="fileRows"></div>
 </details>
 <details id="folderExcerpts"><summary>Review exact excerpts</summary><pre id="folderPreview"></pre></details>
 <p id="folderNotice"></p>
 <button id="folderTutor">Tutor settings</button>
 <h3 id="ideaTitle" hidden>Choose one or more courses</h3><div id="ideas"></div>
 <label for="focusAnswer" id="focusQuestion"></label>
 <textarea id="focusAnswer" rows="2" maxlength="500" placeholder="I want to trace a request from the UI to the database."></textarea>
 <button id="askFolder" class="primary">Suggest courses</button>
 <div id="folderActions" hidden><p id="folderDestination"></p>
 <label><input type="checkbox" id="folderManual">Advanced · Review each course before adding lessons</label>
 <button class="primary" id="createIdeas">Create & start writing</button></div>
 </div>
 <p id="folderStatus" role="status"></p>`;
  document.body.append(dialog);
  const el = (id) => dialog.querySelector("#" + id);
  let scope,
    version = 0,
    rows = [],
    picked,
    history,
    ideas;
  const status = (msg) => (el("folderStatus").textContent = msg);
  function resetIdeas() {
    history = [];
    ideas = [];
    el("ideaTitle").hidden = true;
    el("askFolder").classList.add("primary");
    el("ideas").replaceChildren();
    el("folderActions").hidden = true;
    el("focusQuestion").textContent =
      "What would you like to learn? (optional)";
    el("askFolder").textContent = "Suggest courses";
  }
  function reset() {
    version++;
    inventory = [];
    semester = false;
    el("folderTitle").textContent = "Learn from a folder";
    el("folderHint").textContent =
      "Choose a project or a folder of study materials. The first scan stays on this device.";
    el("semesterBox").hidden = true;
    el("semesterList").replaceChildren();
    el("semesterList").parentElement.open = false;
    el("semesterAI").checked = false;
    el("semesterBuild").checked = true;
    el("folderManual").checked = false;
    rows = [];
    picked = new Set();
    el("folderSelection").hidden = true;
    el("folderHint").hidden = false;
    el("folderExcerpts").open = false;
    el("pickStudyFolder").textContent = "Choose folder";
    el("folderDetails").open = false;
    el("fileRows").replaceChildren();
    el("folderPreview").textContent = "";
    el("focusAnswer").value = el("fileSearch").value = "";
    resetIdeas();
    status("");
    busy(false);
  }
  function busy(state) {
    for (const node of dialog.querySelectorAll(
      "button:not(#folderClose),textarea,input,select",
    ))
      node.disabled = state;
    dialog.setAttribute("aria-busy", String(state));
  }
  function notice() {
    el("semesterNotice").textContent =
      "Course text saves with " +
      materials.destination() +
      ". Exercise originals stay here. Tutor sorting sends PDF and notebook paths and excerpts to " +
      courseTutor.name() +
      ". Building sends course text and your learning profile to the same tutor. Lessons are added to your map automatically. Large courses can use many requests. CSV contents stay local.";
    el("folderNotice").textContent =
      "Check for private data. Selected excerpts, relative paths and this conversation go to " +
      courseTutor.name() +
      ".";
    el("folderDestination").textContent =
      "Excerpts save with " +
      materials.destination() +
      ". Writing uses your learner profile and multiple tutor requests. Lessons are added to your map automatically unless you choose to review them.";
  }
  function selected() {
    return FolderStudy.pack(rows.filter((r) => picked.has(r)));
  }
  function refresh() {
    resetIdeas();
    el("folderDetails summary").textContent =
      picked.size +
      " selected · " +
      rows.length +
      " available · " +
      (el("folderPicker").files.length - rows.length) +
      " skipped";
    el("folderPreview").textContent = picked.size
      ? selected()
          .map((f) => f.path + "\n" + f.text)
          .join("\n\n")
      : "";
    notice();
  }
  function list() {
    const query = el("fileSearch").value.toLowerCase();
    el("fileRows").replaceChildren();
    for (const row of rows.filter((r) =>
      r.path.toLowerCase().includes(query),
    )) {
      const label = document.createElement("label"),
        box = document.createElement("input");
      box.type = "checkbox";
      box.checked = picked.has(row);
      box.onchange = () => {
        if (box.checked && picked.size >= 50) {
          box.checked = false;
          return status("Choose up to 50 files.");
        }
        if (box.checked) picked.add(row);
        else picked.delete(row);
        refresh();
        status("");
      };
      label.append(box, row.path);
      el("fileRows").append(label);
    }
  }
  function live(id) {
    if (version !== id || !dialog.open) return false;
    if (irisProgress.scope() !== scope) {
      dialog.close();
      return false;
    }
    return true;
  }
  document.getElementById("learnFolder").onclick = () => {
    reset();
    scope = irisProgress.scope();
    dialog.showModal();
  };
  el("folderClose").onclick = () => dialog.close();
  dialog.onclose = () => {
    reset();
    el("folderPicker").value = "";
  };
  el("pickStudyFolder").onclick = () => el("folderPicker").click();
  el("folderTutor").onclick = () => courseTutor.configure(notice);
  el("fileSearch").oninput = list;
  el("clearPicks").onclick = () => {
    picked.clear();
    list();
    refresh();
  };
  el("folderPicker").onchange = async (e) => {
    const files = Array.from(e.target.files);
    if (!files.length) return;
    if (semester) {
      status("");
      el("semesterBox").hidden = true;
      return showInventory(files);
    }
    reset();
    const id = version;
    busy(true);
    status("Scanning " + files.length + " files locally…");
    try {
      const found = await FolderStudy.scan(files, () => live(id));
      if (!live(id)) return;
      if (!found.length)
        return status(
          "No readable excerpts found. Try a folder with source code or text.",
        );
      rows = found;
      picked = new Set(rows.slice(0, 30));
      el("folderSelection").hidden = false;
      el("pickStudyFolder").textContent = "Choose another folder";
      el("folderHint").hidden = true;
      list();
      refresh();
      status("");
    } catch (error) {
      if (live(id)) status(String(error));
    } finally {
      if (live(id)) busy(false);
    }
  };
  function render(data) {
    ideas = data.courses;
    el("folderDetails").open = el("folderExcerpts").open = false;
    el("ideaTitle").hidden = false;
    el("askFolder").classList.remove("primary");
    el("ideas").replaceChildren(
      ...ideas.map((course, i) => {
        const card = document.createElement("div"),
          title = document.createElement("label"),
          box = document.createElement("input"),
          goal = document.createElement("p"),
          files = document.createElement("details"),
          summary = document.createElement("summary");
        box.type = "checkbox";
        box.checked = i === 0;
        course.box = box;
        title.append(box, course.name);
        goal.textContent = course.goal;
        summary.textContent =
          course.files.length +
          (course.files.length === 1 ? " source file" : " source files");
        files.append(
          summary,
          ...course.files.map((file) => {
            const item = document.createElement("div");
            item.textContent = file.path;
            return item;
          }),
        );
        card.append(title, goal, files);
        return card;
      }),
    );
    el("folderActions").hidden = false;
    el("focusQuestion").textContent = data.question;
    el("focusAnswer").value = "";
    el("askFolder").textContent = "Refine suggestions";
    el("ideaTitle").scrollIntoView({ block: "start" });
  }
  el("askFolder").onclick = async () => {
    const id = version,
      answer = el("focusAnswer").value.trim();
    if (ideas.length && !answer)
      return status("Type a refinement or create the courses you selected.");
    busy(true);
    status("Looking for learning goals…");
    try {
      const files = selected();
      const next = [
        ...history,
        {
          question: el("focusQuestion").textContent,
          answer,
          previous: ideas.map((c) => c.name),
        },
      ].slice(-5);
      const raw = await courseTutor.sender()(FolderStudy.prompt(files, next));
      if (!live(id)) return;
      render(FolderStudy.parse(raw, files));
      history = next;
      status("");
    } catch (error) {
      if (live(id)) status(String(error));
    } finally {
      if (live(id)) busy(false);
    }
  };
  el("createIdeas").onclick = async () => {
    if (!live(version)) return;
    const chosen = ideas.filter((c) => c.box.checked);
    if (!chosen.length) return status("Select at least one course.");
    if (!materials.available())
      return status("Finish the current writing session first.");
    try {
      const ids = courseMap.createFromFolder(chosen);
      if (el("folderManual").checked) {
        dialog.close();
        materials.startFolder(ids);
      } else {
        busy(true);
        courseMap.openFolderCourse(ids[0]);
        try {
          await Promise.all(
            ids.map((id) => Travel.build(courseMap.buildInput(id))),
          );
        } catch (error) {
          el("folderActions").hidden = true;
          return status(
            "Courses saved. Open Input material to retry. " + error.message,
          );
        } finally {
          busy(false);
        }
        dialog.close();
      }
    } catch (e) {
      status(String(e));
    }
  };
  let inventory = [],
    semester = false;
  function showCounts() {
    const counts = new Map();
    for (const row of inventory)
      counts.set(row.role, (counts.get(row.role) || 0) + 1);
    const assignmentsCount = new Set(
      inventory
        .filter((r) => r.role === "exercise")
        .map((r) => assignments.grouping(r.file.name).key),
    ).size;
    const labels = {
      slides: "slide files",
      reading: "readings",
      transcript: "transcript files",
      dataset: "datasets",
      skip: "excluded",
    };
    el("semesterCount").textContent = [
      assignmentsCount ? assignmentsCount + " assignments" : null,
      ...Object.entries(labels).map(([key, label]) =>
        counts.has(key) ? counts.get(key) + " " + label : null,
      ),
    ]
      .filter(Boolean)
      .join(" · ");
  }
  function showInventory(files) {
    inventory = CourseFolder.inventory(files);
    if (!inventory.length) return status("No course materials found.");
    el("semesterName").value =
      files[0].webkitRelativePath?.split("/")[0].slice(0, 80) || "My course";
    el("semesterList").replaceChildren(
      ...inventory.map((row) => {
        const label = document.createElement("label"),
          select = document.createElement("select");
        let roles = [row.role];
        if (/\.(pdf|ipynb)$/i.test(row.path))
          roles = ["exercise", "slides", "reading"];
        for (const role of [...roles, "skip"])
          select.add(new Option(role, role));
        select.value = row.role;
        select.onchange = () => {
          row.fixed = true;
          row.role = select.value;
          showCounts();
        };
        label.append(row.path, select);
        return label;
      }),
    );
    el("semesterBox").hidden = false;
    el("folderHint").hidden = true;
    el("pickStudyFolder").textContent = "Choose another folder";
    showCounts();
    notice();
  }
  document.getElementById("importSemester").onclick = () => {
    reset();
    semester = true;
    scope = irisProgress.scope();
    el("folderTitle").textContent = "Import a course folder";
    el("folderHint").textContent =
      "Choose a folder with lectures, exercises and data files.";
    dialog.showModal();
    el("folderPicker").click();
  };
  el("semesterTutor").onclick = () => courseTutor.configure(notice);
  el("semesterImport").onclick = async () => {
    if (!materials.available())
      return status("Finish the current writing session first.");
    const id = version,
      valid = () => live(id);
    if (!valid()) return;
    const name = el("semesterName").value.trim();
    if (!name) return status("Enter a course name.");
    const course = { id: crypto.randomUUID(), name, pages: [], done: [] };
    const send = el("semesterAI").checked ? courseTutor.sender() : null;
    const sorted = inventory.map((r) => ({ ...r }));
    busy(true);
    try {
      if (send) await CourseFolder.sort(sorted, send, status, valid);
      const { pages, skipped } = await CourseFolder.sources(
        sorted,
        valid,
        status,
      );
      if (!valid()) return;
      course.pages = pages;
      const tasks = sorted
        .filter((r) => r.role === "exercise" || r.role === "dataset")
        .map((r) => r.file);
      if (!pages.length && !tasks.length)
        throw Error("No readable material. Check the selection.");
      if (tasks.length)
        Object.assign(
          course,
          await assignments.fromFolder(
            tasks,
            course.id,
            scope,
            valid,
            status,
            send,
          ),
        );
      if (!valid()) return;
      course.importSummary = { skipped };
      courseMap.importCourse(course);
      if (pages.length && el("semesterBuild").checked) {
        try {
          await Travel.build(courseMap.buildInput(course.id));
        } catch (error) {
          el("semesterBox").hidden = true;
          return status(
            "Course saved. Open Input material to retry. " + error.message,
          );
        }
      }
      dialog.close();
    } catch (error) {
      if (valid()) status(String(error));
    } finally {
      if (valid()) busy(false);
    }
  };
})();
