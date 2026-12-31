// Finds a word again: in the lessons somebody has done, in what they asked Pip, in the
// material of their courses and in their field notes. A result opens the very place.
import { App } from "./app.ts";
import { Courses } from "./courses.ts";
import { $, h, math } from "./dom.ts";
import { Flight } from "./flight.ts";
import { Lesson } from "./lesson.ts";
import { Material } from "./material.ts";
import { Pip } from "./pip.ts";
import { state } from "./state.ts";
import { Talks } from "./talks.ts";
import { Visuals } from "./visuals.ts";
import { Words, fold, tr } from "./words.ts";
import type { Course, LessonData, Step, Stop } from "./types.ts";

interface Hit {
  title: string;
  where?: string;
  text: string;
  score: number;
  open: () => unknown;
}
// How many results of a kind are shown at first.
const FEW = 5;

// --- what a step says ----------------------------------------------------------------
const cells = (s: Record<string, any>) => [
  ...(s.items || []).map((x: any) => (typeof x === "string" ? x : x.text)),
  ...(s.head || []),
  ...(s.rows || []).flat(),
  ...(s.bars || []).map((x: any) => x.label),
];
function wordsOf(s: Step): string {
  const x = s as Record<string, any>,
    parts =
      s.type === "text"
        ? [s.title, s.text, s.remind?.term, s.remind?.meaning]
        : s.type === "do"
          ? [s.done]
          : s.type === "example"
            ? [s.title, ...s.steps.flatMap((l) => [l.text, l.code])]
            : s.type === "check"
              ? [Lesson.asked(s), s.code, Lesson.solution(s), s.why]
              : [x.title, x.task, x.notice, x.caption, x.shows, x.code].concat(
                  cells(x),
                  (x.tour || []).map((stop: Stop) => stop.text),
                );
  return parts.filter((p) => typeof p === "string" && p.trim()).join("\n");
}
const kept = new WeakMap<LessonData, { text: string; at: number }[]>();
function piecesOf(t: LessonData) {
  if (!kept.has(t))
    kept.set(
      t,
      Lesson.steps(t).flatMap((s, at) => {
        const text = (s as { guess?: boolean }).guess ? "" : wordsOf(s);
        return text ? [{ text, at }] : [];
      }),
    );
  return kept.get(t)!;
}

// --- finding ---------------------------------------------------------------------------
const split = (query: string) => [
  ...new Set(fold(query).split(/\s+/).filter(Boolean)),
];
// How well a text fits, 0 if one of the words is missing. The beginning of a word
// counts more than its middle, and the words side by side count most.
function fit(text: string, words: string[]) {
  const all = fold(text);
  let score = 0;
  for (const w of words) {
    let at = all.indexOf(w);
    if (at < 0) return 0;
    let best = 1;
    for (; at >= 0 && best < 2; at = all.indexOf(w, at + 1))
      if (!at || !/[\p{L}\p{N}]/u.test(all[at - 1])) best = 2;
    score += best;
  }
  return score + (words.length > 1 && all.includes(words.join(" ")) ? 3 : 0);
}
const best = <T extends { score: number }>(rows: T[]) =>
  rows.filter((x) => x.score > 0).sort((a, b) => b.score - a.score);

function lessons(words: string[]): Hit[] {
  return best(
    Courses.all().flatMap((c) =>
      Courses.lessons(c)
        .filter((t) => Courses.done(c, t.id))
        .map((t): Hit => {
          const name = fit([t.name, t.concept, t.can].join("\n"), words),
            pieces = piecesOf(t),
            // The words may stand in different steps of the lesson.
            whole = fit(pieces.map((p) => p.text).join("\n"), words),
            top =
              whole > 0
                ? pieces
                    .map((p) => ({
                      ...p,
                      score:
                        fit(p.text, words) * 10 +
                        words.filter((w) => fold(p.text).includes(w)).length,
                    }))
                    .sort((a, b) => b.score - a.score)[0]
                : null;
          return {
            title: t.name,
            where: c.name,
            text: top?.text || t.can || "",
            score: name * 3 + whole,
            open: () =>
              App.go("lesson", {
                course: c.id,
                lesson: t.id,
                read: true,
                from: "mind",
                at: top?.at,
              }),
          };
        }),
    ),
  );
}
async function talks(words: string[]): Promise<Hit[]> {
  const rows = (await Talks.all()).sort((a, b) => b.time - a.time);
  return best(
    rows.flatMap((x) => {
      const c = Courses.get(x.course),
        t = c && Courses.find(c, x.lesson)?.lesson;
      if (!c || !t) return [];
      return x.turns.map((turn): Hit => {
        const answer = Flight.strip(turn.answer || "").replace(/⁅\d+⁆/g, "");
        return {
          title: turn.question,
          where: t.name + " · " + c.name,
          text:
            fit(answer, words) || !fit(turn.question, words)
              ? answer
              : answer.slice(0, 200),
          score: fit(turn.question + "\n" + answer, words),
          open() {
            App.go("lesson", {
              course: c.id,
              lesson: t.id,
              read: true,
              from: "mind",
            });
            Pip.open({ turn });
          },
        };
      });
    }),
  );
}
async function material(words: string[]) {
  let away = 0;
  const pages = Courses.all().flatMap((c) =>
      (c.pages || []).map((page) => ({ c, page })),
    ),
    rows = await Promise.all(
      pages.map(async ({ c, page }) => {
        try {
          return (await Material.places(page)).map((p): Hit => ({
            title: p.where,
            where: c.name,
            text: p.text,
            score: fit(p.text, words),
            open: () => Visuals.open(page, p.i),
          }));
        } catch {
          away++;
          return [];
        }
      }),
    );
  return { hits: best(rows.flat()), away };
}
function notes(words: string[]): Hit[] {
  let at = 0;
  return best(
    (state.note || "").split(/(\n{2,})/).map((text): Hit => {
      const from = at;
      at += text.length;
      return {
        title: text.trim().split("\n")[0].slice(0, 90),
        text,
        score: fit(text, words),
        open() {
          App.notes(true);
          const area = $<HTMLTextAreaElement>("#notes textarea");
          area.setSelectionRange(from, from + text.length);
          // Only a text field that gets the focus scrolls to what is marked.
          area.blur();
          area.focus();
        },
      };
    }),
  );
}

// --- showing -----------------------------------------------------------------------------
// The part of a text around the first word, with the words marked. A formula is
// never cut in two.
function excerpt(text: string, words: string[], size = 190) {
  const plain = text
      .replace(/\*\*|`/g, "")
      .trim()
      .replace(/\s*\n\s*/g, " · ")
      .replace(/\s+/g, " ")
      .trim(),
    all = fold(plain),
    found = words.map((w) => all.indexOf(w)).filter((i) => i >= 0),
    first = found.length ? Math.min(...found) : 0,
    formulas = [...plain.matchAll(/\$[^$]+\$/g)].map((m) => [
      m.index,
      m.index + m[0].length,
    ]);
  let from = first < size / 2 ? 0 : plain.lastIndexOf(" ", first - 60) + 1,
    to = Math.min(plain.length, from + size);
  if (to < plain.length) to = Math.max(plain.lastIndexOf(" ", to), first + 1);
  for (const [a, b] of formulas) {
    if (from > a && from < b) from = a;
    if (to > a && to < b) to = b;
  }
  const spots: [number, number][] = [];
  for (const w of words)
    for (let i = all.indexOf(w, from); i >= 0 && i + w.length <= to;) {
      const end = i + w.length;
      if (
        !formulas.some(([a, b]) => i < b && end > a) &&
        !spots.some(([a, b]) => i < b && end > a)
      )
        spots.push([i, end]);
      i = all.indexOf(w, end);
    }
  const box = h("span.excerpt", from > 0 && "… ");
  let at = from;
  for (const [a, b] of spots.sort((x, y) => x[0] - y[0])) {
    if (a > at) box.append(math("span", plain.slice(at, a)));
    box.append(h("mark", plain.slice(a, b)));
    at = b;
  }
  if (at < to) box.append(math("span", plain.slice(at, to)));
  if (to < plain.length) box.append(" …");
  return box;
}
function group(name: string, hits: Hit[], words: string[]) {
  const list = h("ul.hits"),
    more = h("button.link", tr`Show all ${hits.length}`),
    row = (x: Hit) =>
      h(
        "li",
        h(
          "button",
          { onclick: x.open },
          math("strong", x.title),
          x.where && math("small", x.where),
          x.text && excerpt(x.text, words),
        ),
      );
  list.append(...hits.slice(0, FEW).map(row));
  more.onclick = () => {
    const next = hits.slice(FEW, 100).map(row);
    list.append(...next);
    more.remove();
    next[0].querySelector("button")!.focus();
  };
  return h("section", h("h2", name), list, hits.length > FEW && more);
}
// Draws the results into the box. What takes longer comes in below.
let turn = 0;
async function show(box: HTMLElement, query: string) {
  const mine = ++turn;
  let words = split(query);
  if (!words.length || fold(query).trim().length < 2)
    return box.replaceChildren();
  const look = async (words: string[]) => ({
    lessons: lessons(words),
    notes: notes(words),
    talks: await talks(words),
    material: await material(words),
  });
  let found = await look(words);
  const none = () =>
    !(
      found.lessons.length +
      found.notes.length +
      found.talks.length +
      found.material.hits.length
    );
  // “Capacitors” should find a capacitor.
  if (none() && words.some((w) => w.length > 5)) {
    words = words.map((w) => w.slice(0, 5));
    found = await look(words);
  }
  if (mine !== turn) return;
  const { away } = found.material;
  box.replaceChildren(
    ...[
      none() && h("p", tr`Nothing found for “${query.trim()}”.`),
      found.lessons.length > 0 && group("Lessons", found.lessons, words),
      found.talks.length > 0 && group("Talks with Pip", found.talks, words),
      found.notes.length > 0 && group("Field notes", found.notes, words),
      found.material.hits.length > 0 &&
        group("Your material", found.material.hits, words),
      away > 0 &&
        h(
          "small",
          { style: "display:block;margin-top:18px" },
          tr`${away}${away === 1 ? " source is" : " sources are"} on another device and could not be searched.`,
        ),
    ].filter((x) => x instanceof HTMLElement),
  );
}
export const Search = { show, words: split, fit, excerpt };
