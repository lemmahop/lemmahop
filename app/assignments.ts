// Keep originals byte-for-byte on the importing device. Only their manifest,
// dates, status and learner work belong to private course progress.
import { paintCode } from "./code.ts";
import { courseMap } from "./course-map.ts";
import { Deadlines } from "./deadlines.ts";
import type { Hit, Part } from "./deadlines.ts";
import { Journey } from "./journey.ts";
import { readMarkdown } from "./markdown.ts";
import { openPythonNotebook } from "./notebook.ts";
import { Progress } from "./progress.ts";
import { courseTutor } from "./studio.ts";
import { Viewer } from "./viewer.ts";
import { Words, tr } from "./words.ts";
import type { Dataset } from "./python.ts";
import type { Assignment, Course, OriginalFile, Report } from "./types.ts";

// An assignment while its files are being imported.
interface Group extends Omit<Assignment, "status"> {
  // The learner set the deadline, so nothing overwrites it.
  edited?: boolean;
}
// What was read from the files of one group.
interface Found {
  parts: Part[];
  skipped: string[];
  items?: Hit[];
}
// The inputs for a day and a time.
interface DateField extends HTMLDivElement {
  update: (value?: string | null) => void;
}

const dialog = document.createElement("dialog");
dialog.id = "assignments";
dialog.setAttribute("aria-label", tr("Assignments"));
dialog.innerHTML = `
<div class="taskRow"><small id="taskCourse"></small><button id="leaveTasks">Close</button></div>
<div class="taskRow"><h2>Assignments</h2><button id="pickFiles">Add files</button><button class="primary" id="pickFolder">Import folder</button></div>
<label id="autoDeadlineLabel"><input type="checkbox" id="autoDeadline">Extract deadlines with the tutor</label><p id="deadlineDisclosure"></p>
<input type="file" id="taskFolder" multiple webkitdirectory hidden>
<input type="file" id="taskFiles" multiple accept=".pdf,.ipynb,.csv" hidden>
<p id="taskMessage" role="status"></p><div id="taskBody"></div>`;
Words.page(dialog);
document.body.append(dialog);
const $ = <E extends Element = HTMLElement>(id: string) =>
  dialog.querySelector<E>("#" + id)!;
const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string | number | null,
  cls?: string,
) => {
  const n = document.createElement(tag);
  if (text != null) n.textContent = tr(text) as string;
  if (cls) n.className = cls;
  return n;
};
const row = (...nodes: Node[]) => {
  const r = el("div", "", "taskRow");
  r.append(...nodes);
  return r;
};
const msg = (text: string) => ($("taskMessage").textContent = tr(text));
const body = $("taskBody");
const button = (label: string, fn: () => unknown, cls?: string) => {
  const b = el("button", label, cls);
  b.onclick = async () => {
    try {
      b.disabled = true;
      await fn();
    } catch (e) {
      msg(String(e));
      $("taskMessage").scrollIntoView({ block: "nearest" });
    } finally {
      b.disabled = false;
    }
  };
  return b;
};
const byDate = (a: Assignment, b: Assignment) =>
  (a.due || "z").localeCompare(b.due || "z") ||
  a.name.localeCompare(b.name, undefined, { numeric: true });
const dateText = (a: { due?: string | null }) =>
  a.due
    ? Deadlines.from(a.due).toLocaleString(Words.locale, {
        dateStyle: "medium",
        timeStyle: a.due.length === 10 ? undefined : "short",
      })
    : "No deadline";
const pending = (a: Assignment) => a.status !== "Submitted";
const late = (a: Assignment) =>
  pending(a) &&
  a.due &&
  (a.due.length === 10
    ? a.due < Journey.day()
    : Date.parse(a.due) < Date.now());
// The next open deadline, for the button on the course page.
function next(c: Course) {
  const a = (c?.assignments || [])
    .filter((a) => pending(a) && a.due)
    .sort(byDate)[0];
  return (
    a && {
      text: late(a) ? tr`Overdue · ${dateText(a)}` : tr`Due ${dateText(a)}`,
      late: !!late(a),
    }
  );
}
let courseId: string,
  scope: string,
  // The month the calendar shows.
  month: Date,
  // Counts the views, so that late results of an old one are dropped.
  revision = 0,
  // The PDF that is open. PDF.js has no types here.
  documentTask: any,
  db: Promise<IDBDatabase> | undefined;
function course() {
  const c = courseMap.current();
  if (!dialog.open || c?.id !== courseId || scope !== Progress.scope())
    throw Error("Reopen assignments in the original course.");
  return c;
}
function patch(edit: (c: Course) => Course) {
  course();
  courseMap.patch(edit);
}
function change(id: string, fields: Partial<Assignment>) {
  patch((c) => ({
    ...c,
    assignments: c.assignments!.map((a) =>
      a.id === id ? { ...a, ...fields } : a,
    ),
  }));
}
function clear() {
  revision++;
  documentTask?.destroy();
  documentTask = null;
  msg("");
  body.replaceChildren();
  dialog.scrollTop = 0;
  return revision;
}
function open() {
  const c = courseMap.current()!;
  courseId = c.id;
  scope = Progress.scope();
  $("taskCourse").textContent = c.name;
  $<HTMLInputElement>("autoDeadline").checked = false;
  $("deadlineDisclosure").textContent =
    tr`Optional. Sends PDF and notebook text to ${courseTutor.name()} once per exercise.`;
  month = new Date();
  month.setDate(1);
  dialog.showModal();
  overview();
}
$("leaveTasks").onclick = () => dialog.close();
dialog.onclose = () => {
  clear();
  courseMap.refresh();
};
const originals = () =>
  (db ??= new Promise<IDBDatabase>((res, rej) => {
    const req = indexedDB.open("lemmahop-originals", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("files");
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  }));
Progress.onMove(async (from, to) => {
  const store = (await originals())
      .transaction("files", "readwrite")
      .objectStore("files"),
    keys = store.getAllKeys();
  await new Promise((res, rej) => {
    keys.onsuccess = () => {
      for (const key of keys.result) {
        const [space, ...rest] = JSON.parse(String(key));
        if (space !== from) continue;
        const file = store.get(key);
        file.onsuccess = () => {
          store.put(file.result, JSON.stringify([to, ...rest]));
          store.delete(key);
        };
      }
    };
    store.transaction.oncomplete = res;
    store.transaction.onabort = rej;
  });
});
async function original(
  id: string,
  bytes?: ArrayBuffer,
  space = scope,
  owner = courseId,
) {
  const key = JSON.stringify([space, owner, id]);
  const database = await originals();
  return new Promise<ArrayBuffer | undefined>((res, rej) => {
    const tx = database.transaction("files", bytes ? "readwrite" : "readonly"),
      store = tx.objectStore("files");
    const req = bytes ? store.put(bytes, key) : store.get(key);
    tx.oncomplete = () => res(req.result);
    tx.onabort = () => rej(tx.error);
  });
}
async function load(file: OriginalFile) {
  const bytes = await original(file.id);
  if (!bytes)
    throw Error(
      tr`Import the same folder on this device to reconnect ${file.name}. Your answers will stay in place.`,
    );
  return bytes;
}
function grouping(name: string) {
  const stem = name.replace(/\.[^.]+$/, "");
  const match = stem.match(
    /^(.*?)(?:exercises?|sheets?|assignments?|blatt|aufgabenblatt)[ _-]*(\d+)(?:[-_ ](?:a|task|part)?\d+)?$/i,
  );
  if (!match) return { key: stem.toLowerCase(), name: stem };
  const prefix = match[1].replace(/[-_ ]+$/, "");
  return {
    key: prefix.toLowerCase() + "-exercise-" + Number(match[2]),
    name: tr`${prefix ? prefix.toUpperCase() + " · " : ""}Exercise ${Number(match[2])}`,
  };
}
function dateInput(
  a: { name: string; due?: string | null },
  onchange: (due: string | null) => unknown,
) {
  const date = el("input"),
    time = el("input");
  date.type = "date";
  time.type = "time";
  date.setAttribute("aria-label", tr`Due date for ${a.name}`);
  time.setAttribute("aria-label", tr`Due time for ${a.name}`);
  function update(value?: string | null) {
    date.value = value ? Journey.day(Deadlines.from(value)) : "";
    time.value =
      value && value.length > 10
        ? Deadlines.from(value).toTimeString().slice(0, 5)
        : "";
    time.disabled = !date.value;
  }
  date.onchange = time.onchange = () => {
    try {
      time.disabled = !date.value;
      if (!date.value) time.value = "";
      onchange(
        !date.value
          ? null
          : time.value
            ? new Date(date.value + "T" + time.value).toISOString()
            : date.value,
      );
    } catch (e) {
      msg(String(e));
    }
  };
  update(a.due);
  const field = row(date, time) as DateField;
  field.update = update;
  return field;
}
function showEvidence(
  box: HTMLElement,
  items: Hit[],
  a: Group,
  field: DateField,
) {
  const { due, conflict } = Deadlines.resolve(items);
  box.replaceChildren();
  if (!items.length) {
    box.append(el("p", "No clear deadline found."));
    return;
  }
  if (conflict || !due)
    box.append(
      el(
        "strong",
        conflict
          ? "Conflicting deadlines · Choose one"
          : "Check the date or time manually",
        "late",
      ),
    );
  if (due && !a.due && !a.edited) {
    a.due = due;
    field.update(due);
    a.evidence = items.find((x) => x.due === due)?.location;
  }
  const unique = [
    ...new Map(items.map((hit) => [hit.due || hit.quote, hit])).values(),
  ];
  for (const hit of conflict ? unique : items.slice(0, 6)) {
    const quote = el("p", hit.location + " · “" + hit.quote + "”");
    box.append(quote);
    if (hit.issue) box.append(el("small", hit.issue));
    else if (conflict || a.due !== hit.due)
      box.append(
        button(tr`Use ${dateText(hit)}`, () => {
          a.due = hit.due;
          a.edited = true;
          a.evidence = hit.location;
          field.update(a.due);
        }),
      );
  }
}
function validateFiles(selected: File[]) {
  if (!selected.length) throw Error("Choose PDFs, notebooks or CSV files.");
  if (
    selected.length > 150 ||
    selected.reduce((n, f) => n + f.size, 0) > 150000000
  )
    throw Error("Choose up to 150 files and 150 MB at once.");
}
async function collect(
  selected: File[],
  c: Pick<Course, "assignments" | "datasets">,
  valid: () => boolean,
  report: Report,
) {
  const groups = new Map<string, Group>(),
    finds = new Map<string, Found>(),
    assets: { item: OriginalFile; bytes: ArrayBuffer }[] = [],
    datasets: OriginalFile[] = [],
    names = new Set<string>();
  const known = [
    ...(c.datasets || []),
    ...(c.assignments || []).flatMap((a) => a.files),
  ];
  for (const file of selected) {
    if (!valid()) throw Error("Import stopped.");
    report(tr`Reading ${file.name}`);
    const bytes = await file.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hash = Array.from(new Uint8Array(digest), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
    const item = { id: hash + "-" + file.name, name: file.name };
    const prior = known.find((p) => p.name === item.name);
    if (names.has(file.name) || (prior && prior.id !== item.id))
      throw Error(
        tr`Two versions of ${file.name}. Rename the new file or select a smaller set. No files replaced.`,
      );
    names.add(file.name);
    assets.push({ item, bytes });
    if (prior) continue;
    if (/\.csv$/i.test(file.name)) {
      datasets.push(item);
      continue;
    }
    const { key, name } = grouping(file.name);
    const old = c.assignments?.find((a) => a.key === key);
    if (!groups.has(key))
      groups.set(key, {
        id: old?.id || crypto.randomUUID(),
        key,
        name: old?.name || name,
        due: old?.due || null,
        evidence: old?.evidence,
        files: [],
      });
    groups.get(key)!.files.push(item);
    if (!finds.has(key)) finds.set(key, { parts: [], skipped: [] });
    const info = finds.get(key)!;
    try {
      info.parts.push(...(await Deadlines.extract(item, bytes)));
    } catch {
      info.skipped.push(item.name);
    }
  }

  return { groups, finds, assets, datasets };
}
async function fromFolder(
  files: File[],
  owner: string,
  space: string,
  valid: () => boolean,
  report: Report,
  send: ((prompt: string) => Promise<string>) | null,
) {
  validateFiles(files);
  const { groups, finds, assets, datasets } = await collect(
    files,
    {},
    valid,
    report,
  );
  const assignments: Assignment[] = [];
  for (const [key, group] of groups) {
    if (!valid()) throw Error("Import stopped.");
    const { parts } = finds.get(key)!;
    let hits = Deadlines.candidates(parts).filter((x) => x.automatic);
    if (send && parts.length) {
      report(tr`Checking ${group.name}`);
      const { pages } = Deadlines.excerpts(parts);
      if (pages.length) hits = await Deadlines.classify(pages, send);
    }
    const { due } = Deadlines.resolve(hits);
    assignments.push({
      ...group,
      due,
      status: "To do",
      evidence: due ? hits.find((h) => h.due === due)?.location : undefined,
    });
  }
  for (const { item, bytes } of assets) {
    if (!valid()) throw Error("Import stopped.");
    await original(item.id, bytes, space, owner);
  }
  return { assignments, datasets };
}
async function prepare(files: File[]) {
  const selected = files.filter(
    (f) =>
      /\.(pdf|ipynb|csv)$/i.test(f.name) &&
      !/(^|\/)\./.test(f.webkitRelativePath || f.name),
  );
  validateFiles(selected);
  const useTutor = $<HTMLInputElement>("autoDeadline").checked;
  $<HTMLInputElement>("autoDeadline").checked = false;
  $("autoDeadlineLabel").hidden = $("deadlineDisclosure").hidden = true;
  const c = course(),
    token = clear();
  const { groups, finds, assets, datasets } = await collect(
    selected,
    c,
    () => token === revision,
    msg,
  );
  if (token !== revision) return;
  msg(
    "Review groups and deadlines in your local time. Originals stay on this device. Dates and work save with the course.",
  );
  const ordered = [...groups.values()].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true }),
  );
  const fields: DateField[] = [];
  const checks: {
    pages: Part[];
    box: HTMLElement;
    a: Group;
    field: DateField;
    originalDue?: string | null;
  }[] = [];
  const tutor = button("Check dates with tutor", async () => {
    const save = body.querySelector<HTMLButtonElement>("button.primary")!;
    save.disabled = true;
    try {
      const send = courseTutor.sender();
      for (const check of checks) {
        if (token !== revision) return;
        msg(tr`Checking ${check.a.name}…`);
        try {
          const selected = await Deadlines.classify(check.pages, send);
          if (token !== revision) return;
          if (!check.a.edited && !check.originalDue) {
            check.a.due = null;
            delete check.a.evidence;
            check.field.update(null);
          }
          showEvidence(check.box, selected, check.a, check.field);
        } catch {
          if (token !== revision) return;
          check.box.append(
            el(
              "p",
              "Tutor unavailable or evidence unclear. Check local suggestions.",
            ),
          );
        }
      }
      msg("Review the suggested deadlines before saving.");
    } finally {
      save.disabled = false;
    }
  });
  const disclosure = el("div");
  body.append(disclosure);
  for (const a of ordered) {
    const field = dateInput(a, (v) => {
      a.due = v;
      a.edited = true;
      delete a.evidence;
    });
    fields.push(field);
    const card = el("section", "", "taskCard");
    card.append(
      el("strong", a.name),
      el("p", a.files.map((f) => f.name).join(" · ")),
      row(el("span", "Due"), field),
    );
    const info = finds.get(a.key)!;
    const { parts, skipped } = info;
    const items = (info.items = Deadlines.candidates(parts));
    const { pages, truncated } = Deadlines.excerpts(parts);
    if (truncated)
      card.append(
        el("p", "Only part of this exercise fits in the tutor request."),
      );
    const automatic = items.filter((hit) => hit.automatic);
    const box = el("div", "", "deadlineEvidence");
    showEvidence(box, automatic, a, field);
    card.append(box);
    if (skipped.length)
      card.append(
        el("p", tr`Could not scan ${skipped.join(", ")}. Check manually.`),
      );
    if (pages.length)
      checks.push({
        pages,
        box,
        a,
        field,
        originalDue: c.assignments?.find((old) => old.id === a.id)?.due,
      });
    if (fields.length === 1 && ordered.length > 1)
      card.append(
        button("Fill empty dates weekly", () => {
          if (!a.due) throw Error("Set the first due date and time first.");
          const first = Deadlines.from(a.due);
          ordered.forEach((item, i) => {
            if (
              item.due ||
              item.edited ||
              finds.get(item.key)!.items!.some((hit) => hit.automatic)
            )
              return;
            const d = new Date(first);
            d.setDate(first.getDate() + 7 * i);
            item.due = a.due!.length === 10 ? Journey.day(d) : d.toISOString();
            fields[i].update(item.due);
          });
          msg(
            "Check each deadline before saving. Existing dates are unchanged.",
          );
        }),
      );
    body.append(card);
  }
  if (checks.length)
    disclosure.append(
      tutor,
      el(
        "p",
        tr`Sends PDF and notebook text to ${courseTutor.name()} · ${checks.length} requests. Existing dates are kept.`,
      ),
    );
  if (datasets.length)
    body.append(
      el("p", tr`Shared CSVs · ${datasets.map((f) => f.name).join(" · ")}`),
    );
  const reconnect =
    assets.length -
    datasets.length -
    [...groups.values()].reduce((n, a) => n + a.files.length, 0);
  if (reconnect)
    body.append(
      el(
        "p",
        tr`Reconnect ${reconnect} existing files without changing your work.`,
      ),
    );
  body.append(
    row(
      button("Cancel", overview),
      button(
        "Save assignments",
        async () => {
          if (
            course() !== c &&
            JSON.stringify(course().assignments) !==
              JSON.stringify(c.assignments)
          )
            throw Error("Assignments changed. Reopen this import.");
          for (const { item, bytes } of assets) {
            if (token !== revision) return;
            await original(item.id, bytes);
          }
          if (token !== revision) return;
          patch((current) => {
            const assignments = [...(current.assignments || [])];
            for (const { edited, ...a } of groups.values()) {
              const index = assignments.findIndex((old) => old.id === a.id);
              if (index < 0) assignments.push({ ...a, status: "To do" });
              else
                assignments[index] = {
                  ...assignments[index],
                  due: a.due,
                  evidence: a.evidence,
                  files: [...assignments[index].files, ...a.files],
                };
            }
            return {
              ...current,
              assignments,
              datasets: [...(current.datasets || []), ...datasets],
            };
          });
          if (ordered[0]?.due) month = Deadlines.from(ordered[0].due);
          overview();
        },
        "primary",
      ),
    ),
  );
  if (useTutor && checks.length) tutor.click();
}
for (const [pick, input] of [
  ["pickFolder", "taskFolder"],
  ["pickFiles", "taskFiles"],
]) {
  $(pick).onclick = () => $(input).click();
  $(input).onchange = async (e) => {
    const files = Array.from((e.target as HTMLInputElement).files!);
    (e.target as HTMLInputElement).value = "";
    if (files.length)
      try {
        await prepare(files);
      } catch (err) {
        if (!dialog.open) return;
        overview();
        msg(String(err));
      }
  };
}
function overview() {
  clear();
  $("autoDeadlineLabel").hidden = $("deadlineDisclosure").hidden = false;
  const c = course(),
    all = [...(c.assignments || [])].sort(
      (a, b) => Number(pending(b)) - Number(pending(a)) || byDate(a, b),
    );
  if (!all.length)
    body.append(
      el(
        "p",
        "Import a folder to group exercise PDFs and notebooks by number. CSV files are shared across this course.",
      ),
    );
  const calendar = el("section", "", "taskCard");
  const grid = el("div", "", "taskGrid");
  function shift(delta: number) {
    month.setMonth(month.getMonth() + delta, 1);
    overview();
  }
  const prev = button("←", () => shift(-1)),
    next = button("→", () => shift(1)),
    now = button("Today", () => {
      month = new Date();
      month.setDate(1);
      overview();
    });
  prev.setAttribute("aria-label", tr("Previous month"));
  next.setAttribute("aria-label", tr("Next month"));
  const turn = row(prev, now, next);
  turn.classList.add("turn");
  calendar.append(
    row(
      el(
        "strong",
        month.toLocaleDateString(Words.locale, {
          month: "long",
          year: "numeric",
        }),
      ),
      turn,
    ),
    grid,
  );
  for (const day of ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"])
    grid.append(el("small", day));
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  for (let i = 0; i < (first.getDay() + 6) % 7; i++) grid.append(el("span"));
  const list = el("div", "", "taskList");
  function show(items: Assignment[], filter?: string) {
    list.replaceChildren(
      row(
        el("strong", filter || "All assignments"),
        filter ? button("Show all", () => show(all)) : el("span"),
      ),
    );
    for (const a of items) {
      const b = button("", () => detail(a.id), "taskItem");
      b.append(
        el("strong", a.name),
        el("span", a.status, pending(a) ? "" : "sent"),
        el(
          "span",
          late(a) ? tr`Overdue · ${dateText(a)}` : dateText(a),
          late(a) ? "late" : "",
        ),
      );
      list.append(b);
    }
  }
  for (
    let d = first;
    d.getMonth() === month.getMonth();
    d.setDate(d.getDate() + 1)
  ) {
    const date = Journey.day(d),
      items = all.filter(
        (a) => a.due && Journey.day(Deadlines.from(a.due)) === date,
      );
    const day = items.length
      ? button(String(d.getDate()), () => show(items, date))
      : el("span", d.getDate());
    if (items.length) {
      day.className = items.some(late)
        ? "late"
        : items.some(pending)
          ? "due"
          : "sent";
      day.setAttribute(
        "aria-label",
        tr(date + " · " + items.map((a) => a.name).join(", ")),
      );
    }
    if (date === Journey.day()) day.classList.add("today");
    grid.append(day);
  }
  show(all);
  // An empty calendar has nothing to say.
  if (all.length) body.append(calendar, list);
  if (c.datasets?.length) {
    const links = el("details");
    links.append(el("summary", tr`Shared datasets · ${c.datasets.length}`));
    for (const f of c.datasets)
      links.append(button(f.name, () => viewer(f, overview)));
    body.append(links);
  }
}
function detail(id: string) {
  clear();
  $("autoDeadlineLabel").hidden = $("deadlineDisclosure").hidden = true;
  const a = course().assignments!.find((a) => a.id === id);
  if (!a) return overview();
  const state = el("select");
  state.setAttribute("aria-label", tr("Submission status"));
  for (const value of ["To do", "In progress", "Ready", "Submitted"])
    state.add(new Option(tr(value), value));
  state.value = a.status;
  state.onchange = () => change(id, { status: state.value });
  const notes = el("textarea");
  notes.rows = 6;
  notes.placeholder = tr("Your answers or working notes");
  notes.value = a.notes || "";
  notes.setAttribute("aria-label", tr("Your answers"));
  notes.oninput = () => {
    try {
      change(id, { notes: notes.value });
      msg("Saved with course");
    } catch (e) {
      msg(tr`Unsaved · ${e}`);
    }
  };
  body.append(
    button("← Calendar", overview),
    el("h3", a.name),
    row(
      el("span", "Due"),
      dateInput(a, (due) => change(id, { due, evidence: undefined })),
      state,
    ),
    el("p", "Track submission here. Submit through your university portal."),
  );
  if (a.evidence) body.append(el("small", tr`Deadline from ${a.evidence}`));
  for (const f of a.files) {
    const b = button("", () => viewer(f, () => detail(id)), "taskItem");
    b.append(el("strong", f.name), el("span", "View original →"));
    body.append(b);
  }
  body.append(el("h3", "My work"), notes);
}
async function viewer(file: OriginalFile, back: () => unknown) {
  const token = clear();
  $("autoDeadlineLabel").hidden = $("deadlineDisclosure").hidden = true;
  body.append(button("← Back", back), el("h3", file.name));
  const bytes = await load(file);
  if (token !== revision) return;
  const download = button("Download original", () => {
    const a = el("a");
    a.href = URL.createObjectURL(new Blob([bytes]));
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  });
  const tools = row(download);
  body.append(tools);
  if (/\.pdf$/i.test(file.name)) {
    const task = await Deadlines.pdf(bytes);
    if (token !== revision) {
      await task.destroy();
      return;
    }
    documentTask = task;
    const doc = await documentTask.promise;
    if (token !== revision) return;
    const frame = el("div", "", "paperPage"),
      page = el("canvas"),
      label = el("span");
    frame.append(page);
    let number = 1,
      zoom = 1;
    async function render() {
      for (const b of controls.querySelectorAll("button")) b.disabled = true;
      const source = await doc.getPage(number),
        natural = source.getViewport({ scale: 1 });
      const width = Math.max(280, frame.clientWidth) * zoom;
      const scale = Math.min(
        (width * 2) / natural.width,
        3600 / Math.max(natural.width, natural.height),
      );
      const viewport = source.getViewport({ scale });
      page.width = Math.ceil(viewport.width);
      page.height = Math.ceil(viewport.height);
      page.style.width = width + "px";
      page.setAttribute("aria-label", tr`${file.name} · page ${number}`);
      label.textContent = number + " / " + doc.numPages;
      await source.render({ canvasContext: page.getContext("2d")!, viewport })
        .promise;
      source.cleanup();
      prev.disabled = number === 1;
      next.disabled = number === doc.numPages;
      minus.disabled = zoom <= 1;
      plus.disabled = zoom >= 3;
      frame.scrollLeft = 0;
    }
    const prev = button("Previous", () => {
        number--;
        return render();
      }),
      next = button("Next", () => {
        number++;
        return render();
      }),
      minus = button("−", () => {
        zoom -= 0.5;
        return render();
      }),
      plus = button("+", () => {
        zoom += 0.5;
        return render();
      });
    const controls = row(prev, label, next, minus, plus);
    // The action wrapper re-enables buttons after a click. Keep bounds at the handler too.
    for (const b of [prev, next, minus, plus]) {
      const go = b.onclick;
      b.onclick = async () => {
        if (b.disabled) return;
        await (go as () => Promise<void>)();
        b.disabled =
          b === prev
            ? number <= 1
            : b === next
              ? number >= doc.numPages
              : b === minus
                ? zoom <= 1
                : zoom >= 3;
      };
    }
    body.append(controls, frame);
    await render();
    return;
  }
  if (/\.csv$/i.test(file.name)) {
    body.append(
      el("small", "Preview · first 12 lines"),
      el(
        "pre",
        new TextDecoder()
          .decode(bytes.slice(0, 20000))
          .split(/\r?\n/)
          .slice(0, 12)
          .join("\n"),
      ),
    );
    return;
  }
  if (bytes.byteLength > 10000000)
    throw Error("Notebook preview supports up to 10 MB.");
  const book = JSON.parse(new TextDecoder().decode(bytes));
  if (book.nbformat !== 4 || !Array.isArray(book.cells))
    throw Error("Preview requires a Jupyter v4 notebook.");
  const datasets = course().datasets || [];
  const include = el("input");
  include.type = "checkbox";
  if (datasets.length) {
    const label = el(
      "label",
      tr`Include ${datasets.length} course CSVs in offline Python`,
    );
    label.prepend(include);
    tools.append(label);
  }
  tools.append(
    button(
      "Open working copy",
      async () => {
        const data: Dataset[] = [];
        if (include.checked)
          for (const f of datasets) {
            if (token !== revision) return;
            data.push({ name: f.name, bytes: await load(f) });
          }
        if (token !== revision) return;
        openPythonNotebook(
          {
            name: file.name.replace(/\.ipynb$/i, ""),
            id: "assignment-" + file.id,
          },
          course().id,
          { original: book, datasets: data },
        );
      },
      "primary",
    ),
  );
  body.append(
    el("small", "Original · Code has not been run. Active outputs are hidden."),
  );
  for (const cell of book.cells) {
    const source = [cell.source].flat().join("");
    const section = el("section", "", "taskCard");
    if (cell.cell_type === "markdown") readMarkdown(section, source);
    else section.append(paintCode(el("pre"), source));
    for (const out of cell.outputs || []) {
      const text = out.text || out.data?.["text/plain"] || out.traceback;
      if (text) section.append(el("pre", [text].flat().join(""), "taskOutput"));
      const png = out.data?.["image/png"];
      if (png) {
        const img = el("img");
        img.alt = "Notebook output";
        img.src = "data:image/png;base64," + [png].flat().join("");
        const frame = el("div", "", "original");
        frame.append(img);
        Viewer.closer(frame, () => ({
          title: tr("Notebook output"),
          ratio: img.naturalWidth / img.naturalHeight || 1,
          content: Object.assign(el("img"), { alt: img.alt, src: img.src }),
        }));
        section.append(frame);
      }
    }
    body.append(section);
  }
}
export const assignments = { open, next, grouping, fromFolder };
