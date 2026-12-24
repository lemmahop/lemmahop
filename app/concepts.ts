// Derive links from the current workspace at read time. Never modify lesson text.
import { readMarkdown } from "./markdown.ts";
import { showMath } from "./math.ts";
import { Player } from "./player.ts";
import { Progress } from "./progress.ts";
import { Words, tr } from "./words.ts";
import type { LessonData } from "./types.ts";

// The lessons of one course that a word can lead to.
export interface Source {
  name: string;
  // The course that is open.
  local?: boolean;
  lessons: LessonData[];
}
// Where one word leads.
interface Entry {
  topic: LessonData;
  course: string;
  local?: boolean;
  // Only the short reminder of the word, there is no lesson about it.
  reminder?: boolean;
}

export const linkConcepts = (
  root: HTMLElement,
  current: LessonData,
  sources: Source[],
) => {
  const scope = Progress.scope();
  const words = /[\p{L}\p{M}\p{N}]+/gu;
  const normalize = (text: string) =>
    text
      .normalize("NFKC")
      .toLowerCase()
      .replace(/neighbour/g, "neighbor");
  const index = new Map<string, Entry>();
  const self = new Set<string>();
  function add(name: string, entry: Entry) {
    if (!name || name.length > 100 || !/^[\p{L}\p{M}\p{N}\s‐‑–-]+$/u.test(name))
      return;
    const tokens = name.match(words);
    if (
      !tokens ||
      tokens.length > 9 ||
      (name.length < 4 && !/^[A-Z]{2,3}$/.test(name))
    )
      return;
    const key = tokens.map(normalize).join(" ");
    if (entry.topic.id === current.id && entry.local) self.add(key);
    else if (!index.has(key)) index.set(key, entry);
  }
  for (const source of sources) {
    for (const topic of source.lessons) {
      const entry = { topic, course: source.name, local: source.local };
      for (const name of [
        topic.concept,
        topic.name,
        ...(Array.isArray(topic.aliases) ? topic.aliases : []),
      ]) {
        if (typeof name !== "string") continue;
        add(name, entry);
      }
    }
  }
  // A vocabulary reminder is useful even if there is no dedicated lesson.
  for (const source of sources) {
    for (const topic of source.lessons) {
      if (topic.refresher && topic.id !== current.id)
        add(topic.refresher.term, {
          topic,
          course: source.name,
          reminder: true,
        });
    }
  }
  const seen = new Set<LessonData>();
  for (const paragraph of root.querySelectorAll(":scope > p")) {
    for (const node of [...paragraph.childNodes]) {
      // Only direct text nodes. KaTeX, diagrams and controls stay untouched.
      if (node.nodeType !== Node.TEXT_NODE) continue;
      const text = (node as Text).data;
      const parts = [...text.matchAll(words)];
      let offset = 0;
      const fragment = document.createDocumentFragment();
      for (let i = 0; i < parts.length && seen.size < 5; i++) {
        const start = parts[i].index;
        let key = "",
          match;
        for (let j = i; j < Math.min(i + 9, parts.length); j++) {
          const token = parts[j];
          if (
            j > i &&
            !/^[\s‐‑–-]+$/u.test(
              text.slice(
                parts[j - 1].index + parts[j - 1][0].length,
                token.index,
              ),
            )
          )
            break;
          key += (j === i ? "" : " ") + normalize(token[0]);
          if (self.has(key) || index.has(key))
            match = {
              end: token.index + token[0].length,
              last: j,
              entry: self.has(key) ? null : index.get(key)!,
            };
        }
        if (!match) continue;
        i = match.last;
        const { entry, end } = match;
        if (!entry || seen.has(entry.topic)) continue;
        seen.add(entry.topic);
        const link = document.createElement("span");
        link.className = "conceptLink";
        link.setAttribute("role", "button");
        link.setAttribute("aria-haspopup", "dialog");
        link.tabIndex = 0;
        link.textContent = text.slice(start, end);
        link.onclick = () => {
          if (scope !== Progress.scope() || !getSelection()!.isCollapsed)
            return;
          openConcept(entry, link);
        };
        link.onkeydown = (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            event.stopPropagation();
            link.click();
          }
        };
        fragment.append(text.slice(offset, start), link);
        offset = end;
      }
      if (offset) {
        fragment.append(text.slice(offset));
        node.replaceWith(fragment);
      }
    }
  }
};

function openConcept({ topic, course, reminder }: Entry, link: HTMLElement) {
  const dialog = document.createElement("dialog");
  dialog.id = "conceptReader";
  dialog.setAttribute("aria-labelledby", "conceptName");
  dialog.innerHTML =
    '<div class="row"><small></small><button autofocus>← Back</button></div><h2 id="conceptName"></h2><div class="meaning"></div><details><summary></summary></details>';
  Words.page(dialog);
  dialog.querySelector("small")!.textContent = course;
  dialog.querySelector("button")!.onclick = () => dialog.close();
  const note = topic.refresher;
  showMath(dialog.querySelector("h2")!, reminder ? note!.term : topic.name);
  const meaning = dialog.querySelector<HTMLElement>(".meaning")!;
  readMarkdown(
    meaning,
    reminder ? note!.meaning : topic.body![1] || topic.body![0],
  );
  const details = dialog.querySelector("details")!;
  details.querySelector("summary")!.textContent = tr(
    reminder ? tr`Read lesson · ${topic.name}` : "Read full lesson",
  );
  details.ontoggle = () => {
    meaning.hidden = details.open && !reminder;
    if (!details.open || details.childElementCount > 1) return;
    for (const text of topic.body!) {
      const part = document.createElement("div");
      readMarkdown(part, text);
      details.append(part);
    }
  };
  dialog.onclose = () => {
    dialog.remove();
    if (link.isConnected) link.focus({ preventScroll: true });
  };
  document.body.append(dialog);
  dialog.showModal();
  Player.did("word");
}
