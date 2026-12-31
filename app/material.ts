// Study material: reading it, keeping it and quoting it.
//
// A source is { id, name, text }. Its text stays in the connected Any space or
// on this device. A course only remembers the id, so it stays small and syncs.
// Passages are numbered pieces of a source. A lesson knows which passages it was
// written from, so it can always show where something comes from.
import { draftCodec } from "./codec.ts";
import { CourseFolder } from "./course-folder.ts";
import { Deadlines } from "./deadlines.ts";
import { FolderStudy } from "./folder.ts";
import { Transcripts } from "./transcripts.ts";
import { Visuals } from "./visuals.ts";
import { fold, tr } from "./words.ts";
import { Workspace } from "./workspace.ts";
import type { Course, Page, Passage, Report } from "./types.ts";

// Text to be kept, with the file it came from.
export interface Source {
  name: string;
  text: string;
  original?: Blob;
  video?: string;
  slides?: Page["slides"];
}
// A file that was read, or why it could not be.
export interface Item {
  id: string;
  name: string;
  role?: string;
  text?: string;
  original?: File;
  error?: string;
}
export interface FileOptions {
  valid?: () => boolean;
  report?: Report;
  role?: (file: File) => string | undefined;
}
// The library of the first versions, in localStorage.
interface Older {
  id: string;
  name: string;
  text: string;
}

const MAX = 1000000;
const bytes = (text: string) => new Blob([text]).size;

// --- keeping text on this device ---------------------------------------------
// "read" keeps what a tutor found in a part of a source, and "drafts" keeps
// courses that are being planned. Both are for this device only.
const STORES = ["texts", "files", "read", "drafts"];
let db: Promise<IDBDatabase> | undefined;
function store(
  mode: IDBTransactionMode,
  act: (tx: IDBTransaction) => { result: unknown } | void,
): Promise<any> {
  db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("lemmahop-material", 2);
    open.onupgradeneeded = () => {
      for (const name of STORES)
        if (!open.result.objectStoreNames.contains(name))
          open.result.createObjectStore(name);
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return db.then(
    (database) =>
      new Promise((resolve, reject) => {
        const tx = database.transaction(STORES, mode),
          request = act(tx);
        tx.oncomplete = () => resolve(request?.result);
        tx.onabort = () => reject(tx.error);
      }),
  );
}
const older = (): Older[] => {
  try {
    return draftCodec.decode(localStorage.getItem("library-v1")) || [];
  } catch {
    return [];
  }
};
async function save(
  { name, text, original, video, slides }: Source,
  course?: Course,
) {
  if (!text.trim()) throw Error(tr`${name} has no readable text.`);
  if (bytes(text) > MAX)
    throw Error(tr`${name} is larger than 1 MB of text. Split it into parts.`);
  // Any limits a page title to 512 bytes.
  while (bytes(name) >= 500) name = name.slice(0, -10);
  const id = Workspace.active()
    ? await Workspace.api("import", {
        name,
        text,
        courseId: course!.id,
        courseName: course!.name,
      })
    : crypto.randomUUID();
  if (!Workspace.active())
    await store("readwrite", (tx) =>
      tx.objectStore("texts").put({ name, text }, id),
    );
  // The original PDF stays on this device to show the slide behind a lesson.
  if (original && original.size < 60000000)
    await original
      .arrayBuffer()
      .then((data) =>
        store("readwrite", (tx) => tx.objectStore("files").put(data, id)),
      )
      .catch(() => {});
  return {
    id,
    name,
    ...(video ? { video } : {}),
    ...(slides ? { slides } : {}),
  };
}
async function read(page: Page): Promise<string> {
  if (page.text) return page.text;
  const local = await store("readonly", (tx) =>
    tx.objectStore("texts").get(page.id),
  ).catch(() => null);
  const text =
    local?.text ||
    older().find((p) => p.id === page.id)?.text ||
    (Workspace.active() ? await Workspace.api("read", { id: page.id }) : "");
  if (!text)
    throw Error(
      tr`“${page.name}” is stored on another device. Connect the same Any space, or import the file again.`,
    );
  return text;
}
const original = (id: string) =>
  store("readonly", (tx) => tx.objectStore("files").get(id)).catch(() => null);
async function list() {
  if (Workspace.active()) return Workspace.api("list");
  const rows = await store("readonly", (tx) => {
    const keys = tx.objectStore("texts").getAllKeys(),
      values = tx.objectStore("texts").getAll();
    return {
      get result() {
        return keys.result.map((id, i) => ({
          id,
          name: values.result[i].name,
        }));
      },
    };
  }).catch(() => []);
  return [
    ...rows,
    ...older()
      .filter((p) => p.id)
      .map(({ id, name }) => ({ id, name })),
  ];
}
const forget = (id: string) =>
  store("readwrite", (tx) => {
    tx.objectStore("texts").delete(id);
    return tx.objectStore("files").delete(id);
  }).catch(() => {});

// --- work in progress ------------------------------------------------------------
// Reading a book takes minutes. Each part is kept when it is done, so nothing is
// read twice after a break, an error or a restart.
const MONTH = 30 * 86400000;
async function remember<T>(text: string, make: () => Promise<T>): Promise<T> {
  const hash = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(text),
    ),
    id = [...new Uint8Array(hash)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join(""),
    old = await store("readonly", (tx) => tx.objectStore("read").get(id)).catch(
      () => null,
    );
  if (old) return old.value;
  const value = await make();
  await store("readwrite", (tx) => {
    const box = tx.objectStore("read"),
      all = box.openCursor();
    all.onsuccess = () => {
      const at = all.result;
      if (!at) return;
      if (at.value.time < Date.now() - MONTH) at.delete();
      at.continue();
    };
    return box.put({ value, time: Date.now() }, id);
  }).catch(() => {});
  return value;
}
const drafts = {
  all: () =>
    store("readonly", (tx) => tx.objectStore("drafts").getAll()).catch(
      () => [],
    ),
  // A file that this device cannot keep is left out. The text is what counts.
  keep: (draft: {
    id: string;
    items: Record<string, unknown>[];
    [more: string]: unknown;
  }) =>
    store("readwrite", (tx) =>
      tx.objectStore("drafts").put(draft, draft.id),
    ).catch(() =>
      store("readwrite", (tx) =>
        tx.objectStore("drafts").put(
          {
            ...draft,
            items: draft.items.map(({ file, original, ...item }) => item),
          },
          draft.id,
        ),
      ).catch(() => {}),
    ),
  drop: (id: string) =>
    store("readwrite", (tx) => tx.objectStore("drafts").delete(id)).catch(
      () => {},
    ),
};

// --- passages ------------------------------------------------------------------
// Cut where the material itself has a border: slides, minutes, headings,
// paragraphs. The same text always gives the same passages.
const marks =
  /^(?:\[(Slide \d+)\]|\[(\d+:\d\d:\d\d)\]|(#{1,4} .+)|\[(Page \d+)\])/;
function passages(text: string, size = 1100) {
  const parts: { label: string; text: string; to?: string }[] = [];
  let label = "";
  for (const line of text.replace(/\r\n?/g, "\n").split(/\n+/)) {
    const m = line.match(marks);
    if (m)
      label = m[1] || m[2] || m[4] || m[3].replace(/^#+\s*/, "").slice(0, 60);
    let rest = (m && !m[3] ? line.slice(m[0].length) : line).trim();
    if (!rest) continue;
    const last = parts.at(-1);
    const fresh = m && (m[1] || m[3] || m[4]);
    if (last && !fresh && last.text.length + rest.length < size) {
      last.text += "\n" + rest;
      continue;
    }
    // A slide with three words belongs to the one before it.
    if (last && fresh && last.text.length + rest.length < 420) {
      last.text += "\n" + rest;
      last.to = label;
      continue;
    }
    while (rest.length > size * 1.5) {
      let cut = rest.lastIndexOf(". ", size) + 1;
      if (cut < size / 2) cut = rest.lastIndexOf(" ", size);
      if (cut < size / 2) cut = size;
      parts.push({ label, text: rest.slice(0, cut).trim() });
      rest = rest.slice(cut).trim();
    }
    parts.push({ label, text: rest });
  }
  return parts.map(({ label, to, text }, i) => ({
    i,
    text,
    label: !label
      ? tr`Part ${i + 1}`
      : to && /^\D+\d+$/.test(to)
        ? label + "–" + to.match(/\d+$/)![0]
        : label,
  }));
}

// --- reading files ---------------------------------------------------------------
async function pdf(file: File, valid: () => boolean, report: Report) {
  if (file.size > 100000000) throw Error("The PDF is larger than 100 MB");
  const task = await Deadlines.pdf(new Uint8Array(await file.arrayBuffer()));
  try {
    const doc = await task.promise,
      parts = [];
    // Landscape pages are slides. Portrait pages are a script or a book.
    const first = (await doc.getPage(1)).getViewport({ scale: 1 }),
      kind = first.width > first.height ? "Slide" : "Page";
    for (let i = 1; i <= doc.numPages; i++) {
      if (!valid()) throw Error("Stopped");
      if (i % 20 === 0)
        report?.(tr`${file.name} · page ${i} of ${doc.numPages}`);
      const page = await doc.getPage(i),
        text = (await page.getTextContent()).items
          .map((x: any) => x.str + (x.hasEOL ? "\n" : ""))
          .join(" ")
          .replace(/[ \t]+/g, " ")
          .replace(/ ?\n ?/g, kind === "Slide" ? "\n" : " ")
          .trim();
      if (text)
        parts.push("[" + kind + " " + i + "] " + text.replace(/\n+/g, " · "));
      page.cleanup();
    }
    if (parts.join("").length < 40)
      throw Error(
        "This PDF contains only pictures of text. Run text recognition (OCR) on it first",
      );
    return parts.join("\n");
  } finally {
    await task.destroy();
  }
}
// Every kind of file ends up as plain text. Nothing in a file is ever run.
const known = /\.(pdf|ipynb|txt|md|markdown|rst|tex|vtt|srt|json3|html?)$/i;
async function files(
  all: File[],
  {
    valid = () => true,
    report = () => {},
    role = () => "reading",
  }: FileOptions = {},
) {
  const out: Item[] = [],
    plain: File[] = [];
  for (const file of all) {
    if (!valid()) throw Error("Stopped");
    report(tr`Reading ${file.name}`);
    const item = {
      id: crypto.randomUUID(),
      name: file.name.replace(/\.[^.]+$/, ""),
      role: role(file),
    };
    try {
      if (/\.pdf$/i.test(file.name))
        out.push({
          ...item,
          text: await pdf(file, valid, report),
          original: file,
        });
      else if (/\.html?$/i.test(file.name))
        out.push({ ...item, text: CourseFolder.htmlText(await file.text()) });
      else if (/\.ipynb$/i.test(file.name))
        out.push({ ...item, text: await FolderStudy.read(file) });
      else if (known.test(file.name)) plain.push(file);
      else out.push({ ...item, error: "This type of file cannot be read" });
    } catch (e) {
      if (!valid()) throw e;
      out.push({ ...item, error: String((e as Error).message || e) });
    }
  }
  for (let i = 0; i < plain.length; i += 100)
    for (const r of await Transcripts.prepare(plain.slice(i, i + 100))) {
      const file = plain.find((f) => f.name === r.name)!;
      out.push({
        id: crypto.randomUUID(),
        name: r.name.replace(/\.[^.]+$/, ""),
        role: role(file),
        text: r.text,
        error: r.error?.replace(/^Error: /, ""),
      });
    }
  for (const item of out)
    if (!item.error && !item.text?.trim()) item.error = "No readable text";
    else if (!item.error && bytes(item.text!) > MAX)
      item.error = "More than 1 MB of text. Split it into parts";
  return out;
}
// Pages, videos and recordings need the desktop app, which fetches them.
const native = () => window.__TAURI__?.core.invoke;
async function link(url: string): Promise<Item & { video?: string }> {
  url = url.trim();
  if (!/^https:\/\//i.test(url))
    url = "https://" + url.replace(/^http:\/\//i, "");
  if (!native())
    throw Error(
      "Links can be read in the desktop app. Here you can paste the text instead.",
    );
  const youtube =
    /^https:\/\/(?:(?:www|m)\.)?(?:youtube\.com|youtu\.be)\//i.test(url);
  if (!youtube) return fetched(url);
  const r = await native()!("extract", { kind: "youtube", source: url });
  return {
    id: crypto.randomUUID(),
    name: r.name,
    text: r.text,
    role: "reading",
    video: Visuals.videoId(r.videoLink || url),
  };
}
// A page or a document. A PDF keeps its pages, so lessons can show figures from it.
async function fetched(url: string) {
  const all = new Uint8Array(await native()!("fetch_link", { link: url })),
    cut = all.indexOf(10),
    head = JSON.parse(new TextDecoder().decode(all.subarray(0, cut))),
    body = all.slice(cut + 1);
  let name = String(head.file || "");
  try {
    name = decodeURIComponent(name);
  } catch {}
  name = name.replace(/\.(pdf|html?|txt|md)$/i, "").replace(/[_+\s]+/g, " ");
  if (head.kind === "pdf") {
    const [item] = await files([
      new File([body], (name.trim() || head.host) + ".pdf", {
        type: "application/pdf",
      }),
    ]);
    if (item.error) throw Error(item.error);
    return item;
  }
  // What the server says, then what the page says about itself.
  const said =
    head.charset ||
    new TextDecoder("latin1")
      .decode(body.subarray(0, 2048))
      .match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1];
  let raw: string;
  try {
    raw = new TextDecoder(said || "utf-8").decode(body);
  } catch {
    raw = new TextDecoder().decode(body);
  }
  const html = head.kind === "html",
    text = html ? CourseFolder.htmlText(raw) : raw.trim();
  // Pages that a script fills arrive empty.
  if (text.length < 40) throw Error("There is no readable text on this page.");
  const title =
    html &&
    new DOMParser()
      .parseFromString(raw, "text/html")
      .title.replace(/\s+/g, " ")
      .trim();
  return {
    id: crypto.randomUUID(),
    name: (title || name.trim() || head.host).slice(0, 80),
    text: url + "\n\n" + text,
    role: "reading",
  };
}
async function recording() {
  const rows = await native()!("extract", { kind: "media", source: "" });
  return rows.map((r: any) => ({
    id: crypto.randomUUID(),
    name: r.name,
    text: r.text,
    error: r.error,
    role: "transcript",
  }));
}
// The passages of all sources of a course, numbered across sources.
async function passagesOf(pages: Page[]) {
  const out = [];
  for (const page of pages) {
    const text = await read(page);
    for (const p of passages(text))
      out.push({
        n: out.length + 1,
        page: page.id,
        source: page.name,
        i: p.i,
        label: p.label,
        text: p.text,
      });
  }
  return out;
}
// --- finding the place for a question ----------------------------------------------
// Only the beginning of a word counts, so "storing" finds "stored".
const stems = (text: string) =>
  (fold(text).match(/[\p{L}\p{N}]{2,}/gu) || []).map((w) => w.slice(0, 5));
// The rows that fit best. Rare words count more, long rows less (BM25). Words that
// stand almost everywhere say nothing.
function rank<T extends { text: string }>(
  rows: T[],
  question: string,
  many = 5,
) {
  const words = new Set(stems(question)),
    counts = rows.map((r) => {
      const found = new Map<string, number>(),
        all = stems(r.text);
      for (const w of all)
        if (words.has(w)) found.set(w, (found.get(w) || 0) + 1);
      return { found, size: all.length };
    }),
    mean = counts.reduce((n, c) => n + c.size, 0) / (rows.length || 1) || 1;
  const worth = new Map(
    [...words].map((w) => {
      const n = counts.filter((c) => c.found.has(w)).length;
      return [
        w,
        rows.length > 8 && n > rows.length / 4
          ? 0
          : Math.log(1 + (rows.length - n + 0.5) / (n + 0.5)),
      ];
    }),
  );
  return counts
    .map(({ found, size }, i) => ({
      row: rows[i],
      score: [...found].reduce(
        (sum, [w, n]) =>
          sum +
          (worth.get(w)! * n * 2.2) / (n + 1.2 * (0.25 + (0.75 * size) / mean)),
        0,
      ),
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, many)
    .map((x) => x.row);
}
export interface Place {
  page: string;
  i: number;
  where: string;
  text: string;
  // The number of the slide or of the page, and of the last one if there are several.
  number?: number;
  last?: number;
}
const kept = new Map<string, Place[]>();
async function places(page: Page) {
  if (!kept.has(page.id)) {
    if (kept.size > 40) kept.clear();
    kept.set(
      page.id,
      passages(await read(page)).map(({ i, label, text }) => ({
        page: page.id,
        i,
        where: page.name + " · " + label,
        text,
        number: Number(label.match(/^(?:Slide|Page) (\d+)/)?.[1]) || undefined,
        last: Number(label.match(/–(\d+)$/)?.[1]) || undefined,
      })),
    );
  }
  return kept.get(page.id)!;
}
// What the material of a course says about a question. The page somebody names comes
// first, then what fits, then what the open lesson was written from.
async function search(pages: Page[], question: string, lesson: Passage[] = []) {
  const all = (
      await Promise.all(pages.map((p) => places(p).catch(() => [])))
    ).flat(),
    named = Number(
      question.match(/\b(?:page|slide|seite|folie)\s+(\d+)/i)?.[1],
    ),
    // Short pages share a passage with the ones before them.
    asked = named
      ? pages.flatMap(
          (p) =>
            all.findLast(
              (x) => x.page === p.id && x.number && x.number <= named,
            ) || [],
        )
      : [],
    own = lesson
      .slice(0, 3)
      .flatMap(([id, i]) => all.find((x) => x.page === id && x.i === i) || []);
  const found = [
    ...new Set([...asked.slice(0, 3), ...rank(all, question), ...own]),
  ];
  let room = 9000;
  return {
    named: asked.length ? named : undefined,
    places: found.filter((x) => (room -= x.text.length) > 0).slice(0, 8),
  };
}
export const Material = {
  rank,
  search,
  places,
  save,
  read,
  original,
  list,
  forget,
  remember,
  drafts,
  passages,
  passagesOf,
  files,
  link,
  recording,
  native: () => !!native(),
  bytes,
  MAX,
};
