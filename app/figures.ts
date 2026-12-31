// The figures in the learner's own PDFs, shown exactly as they are. A graph from the
// lecture may come back in the exam, so a redrawn one is not good enough.
//
// The app finds the figures on a page by itself and gives them numbers. The tutor only
// picks numbers, because a model that guesses coordinates cuts through axes. A lesson
// stores the place in the PDF. The picture is cut from the original, which stays on
// this device.
import { Courses } from "./courses.ts";
import { Deadlines } from "./deadlines.ts";
import { h } from "./dom.ts";
import type { Child } from "./dom.ts";
import { Material } from "./material.ts";
import { Viewer } from "./viewer.ts";
import type { Picture } from "./viewer.ts";
import { Visuals } from "./visuals.ts";
import { tr } from "./words.ts";
import type {
  Check,
  FigureStep,
  OriginalFigure,
  Page,
  Passage,
  Spot,
  Step,
} from "./types.ts";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Line extends Rect {
  text: string;
  // Written from bottom to top.
  up?: boolean;
}
// A figure on offer for a lesson, with the words that stand in it.
export interface Found extends Spot {
  words: string;
}
export interface Offer {
  figures: Found[];
  // All of them in one picture with their numbers, base64.
  sheet: string;
}

// --- finding them -----------------------------------------------------------------
const around = (r: Rect, by: number): Rect => ({
  x: r.x - by,
  y: r.y - by,
  w: r.w + 2 * by,
  h: r.h + 2 * by,
});
const touch = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const join = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
  };
};
// Pieces of text on one height with small gaps are one line. Lines close below each
// other are one block, and a block with a wide line is running text.
function lines(pieces: Line[]) {
  const out: Line[] = [];
  for (const p of [...pieces].sort((a, b) => a.x - b.x)) {
    const row = out.findLast(
      (l) =>
        Math.abs(l.y + l.h - p.y - p.h) < p.h * 0.4 &&
        p.x - l.x - l.w < p.h * 1.2,
    );
    if (row)
      Object.assign(row, join(row, p), { text: row.text + " " + p.text });
    else out.push({ ...p });
  }
  return out.sort((a, b) => a.y - b.y);
}
function blocks(all: Line[], wide: number) {
  const found: Line[][] = [];
  for (const line of all) {
    const block = found.find((b) => {
      const last = b.at(-1)!;
      return (
        line.y - last.y - last.h < line.h * 0.6 &&
        // A larger gap than before starts a new paragraph.
        (b.length < 2 || line.y - last.y < (last.y - b.at(-2)!.y) * 1.15) &&
        line.y > last.y &&
        line.x < last.x + last.w &&
        last.x < line.x + line.w &&
        !CAPTION.test(line.text)
      );
    });
    if (block) block.push(line);
    else found.push([line]);
  }
  return {
    body: new Set(found.filter((b) => b.some((l) => l.w > wide)).flat()),
    // All lines of a caption, unless it is a small essay.
    caption: new Map(
      found
        .filter((b) => CAPTION.test(b[0].text))
        .flatMap((b) => b.map((l) => [l, b.slice(0, 9)] as const)),
    ),
  };
}
const CAPTION =
  /^(?:fig(?:ure|\.)?|abb(?:ildung|\.)?|tab(?:le|elle|\.)?)\s*\d/i;
const inside = (t: Rect, box: Rect) => {
  const y = t.y + t.h / 2,
    x = t.x + t.w / 2;
  return y > box.y && y < box.y + box.h && x > box.x && x < box.x + box.w;
};
// A little air around it that does not cut into the next line.
function margin(box: Rect, all: Line[]) {
  let { x, y, w, h: tall } = around(box, 7);
  for (const t of all) {
    if (!touch({ x, y, w, h: tall }, t) || inside(t, box)) continue;
    if (t.y + t.h / 2 > box.y + box.h) tall = Math.min(tall, t.y - y);
    else if (t.y + t.h / 2 < box.y) {
      const top = Math.min(t.y + t.h, box.y);
      tall -= top - y;
      y = top;
    }
  }
  return { x, y, w, h: tall };
}
// Everything on the page that is not text, in connected parts. "ink" has a 1 for each
// point that differs from the paper.
const CELL = 6,
  REACH = 3;
function regions(ink: Uint8Array, w: number, h: number, text: Line[]): Rect[] {
  const cols = Math.ceil(w / CELL),
    rows = Math.ceil(h / CELL),
    cells = new Uint8Array(cols * rows),
    clean = ink.slice();
  for (const t of text)
    for (let y = Math.max(0, t.y | 0); y < Math.min(h, t.y + t.h); y++)
      clean.fill(
        0,
        y * w + Math.max(0, Math.min(w, (t.x - 1) | 0)),
        y * w + Math.max(0, Math.min(w, Math.ceil(t.x + t.w + 1))),
      );
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (clean[y * w + x])
        cells[((y / CELL) | 0) * cols + ((x / CELL) | 0)] = 1;
  let parts: Rect[] = [];
  for (let start = 0; start < cells.length; start++) {
    if (cells[start] !== 1) continue;
    let [x0, y0, x1, y1, size] = [cols, rows, 0, 0, 0];
    const open = [start];
    cells[start] = 2;
    while (open.length) {
      const at = open.pop()!,
        cx = at % cols,
        cy = (at / cols) | 0;
      size++;
      x0 = Math.min(x0, cx);
      x1 = Math.max(x1, cx);
      y0 = Math.min(y0, cy);
      y1 = Math.max(y1, cy);
      for (
        let y = Math.max(0, cy - REACH);
        y <= Math.min(rows - 1, cy + REACH);
        y++
      )
        for (
          let x = Math.max(0, cx - REACH);
          x <= Math.min(cols - 1, cx + REACH);
          x++
        )
          if (cells[y * cols + x] === 1) {
            cells[y * cols + x] = 2;
            open.push(y * cols + x);
          }
    }
    const r = {
        x: x0 * CELL,
        y: y0 * CELL,
        w: (x1 - x0 + 1) * CELL,
        h: (y1 - y0 + 1) * CELL,
      },
      // Lines across the page, and the coloured bars of a slide template.
      rule =
        r.w > w * 0.5 &&
        (r.h < h * 0.04 ||
          (r.h < h * 0.14 &&
            r.w > w * 0.9 &&
            (r.y < h * 0.03 || r.y + r.h > h * 0.97))),
      edge = r.w < w * 0.04 && r.h > h * 0.5,
      // A border around the whole page holds nothing itself.
      frame =
        r.w * r.h > w * h * 0.7 && size < (x1 - x0 + 1) * (y1 - y0 + 1) * 0.12;
    if (!rule && !edge && !frame) parts.push(r);
  }
  for (let again = true; again;) {
    again = false;
    const next: Rect[] = [];
    for (const r of parts) {
      const i = next.findIndex((n) => touch(n, r));
      if (i < 0) next.push(r);
      else {
        next[i] = join(next[i], r);
        again = true;
      }
    }
    parts = next;
  }
  const big = parts.filter(
    (r) => r.w > w * 0.08 && r.h > h * 0.07 && r.w * r.h > w * h * 0.014,
  );
  // The labels at the edge belong to it: ticks first, then the name of the axis. So
  // does the caption, but not the text around it.
  const upright = lines(text.filter((t) => !t.up)),
    all = [...upright, ...text.filter((t) => t.up)],
    found = big.map((r) => {
      const { body, caption } = blocks(upright, r.w * 0.75);
      let box = r;
      for (let i = 0; i < 3; i++)
        for (const t of all)
          if (
            touch(around(box, caption.has(t) ? 24 : i ? 7 : 9), t) &&
            (!body.has(t) || caption.has(t) || inside(t, box))
          )
            box = (caption.get(t) || [t]).reduce<Rect>(join, box);
      return margin(box, all);
    });
  const kept = found.filter(
    (r, i) =>
      !found.some(
        (o, k) => k < i && touch(o, r) && (Object.assign(o, join(o, r)), true),
      ),
  );
  return (kept.length > 3 ? [kept.reduce(join)] : kept)
    .map((r) => {
      const x = Math.max(0, r.x),
        y = Math.max(0, r.y);
      return {
        x,
        y,
        w: Math.min(w, r.x + r.w) - x,
        h: Math.min(h, r.y + r.h) - y,
      };
    })
    .sort((a, b) => (Math.abs(a.y - b.y) > h * 0.05 ? a.y - b.y : a.x - b.x));
}
// 1 where the picture differs from its most common colour.
function inked(data: Uint8ClampedArray) {
  const counts = new Uint32Array(4096),
    key = (i: number) =>
      ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
  for (let i = 0; i < data.length; i += 16) counts[key(i)]++;
  let paper = 0;
  for (let k = 1; k < 4096; k++) if (counts[k] > counts[paper]) paper = k;
  const r = ((paper >> 8) & 15) * 17,
    g = ((paper >> 4) & 15) * 17,
    b = (paper & 15) * 17,
    ink = new Uint8Array(data.length / 4);
  for (let i = 0; i < ink.length; i++)
    ink[i] =
      Math.abs(data[i * 4] - r) +
        Math.abs(data[i * 4 + 1] - g) +
        Math.abs(data[i * 4 + 2] - b) >
      70
        ? 1
        : 0;
  return ink;
}

// --- drawing ----------------------------------------------------------------------
async function pdf<T>(id: string, work: (doc: any) => Promise<T>) {
  const bytes = await Material.original(id);
  if (!bytes) return null;
  const task = await Deadlines.pdf(bytes);
  try {
    return await work(await task.promise);
  } finally {
    await task.destroy();
  }
}
// One part of a page, "width" points wide.
async function cut(
  doc: any,
  at: number,
  [x, y, w, tall]: Spot["box"],
  width: number,
) {
  const sheet = await doc.getPage(at),
    natural = sheet.getViewport({ scale: 1 }),
    scale = width / (natural.width * w),
    canvas = h("canvas", {
      width: Math.ceil(width),
      height: Math.ceil(natural.height * tall * scale),
    });
  await sheet.render({
    canvasContext: canvas.getContext("2d", { willReadFrequently: true })!,
    viewport: sheet.getViewport({
      scale,
      offsetX: -x * natural.width * scale,
      offsetY: -y * natural.height * scale,
    }),
    // Drawing for the screen waits while the window is hidden.
    intent: "print",
  }).promise;
  return { canvas, sheet };
}
async function onPage(doc: any, at: number) {
  const { canvas, sheet } = await cut(doc, at, [0, 0, 1, 1], 600),
    { width, height } = canvas,
    view = sheet.getViewport({
      scale: width / sheet.getViewport({ scale: 1 }).width,
    }),
    pieces: Line[] = (await sheet.getTextContent()).items
      .filter((t: any) => t.str?.trim())
      .map((t: any) => {
        const [a, b, , , x, y] = t.transform,
          size = Math.hypot(t.transform[2], t.transform[3]) * view.scale,
          long = t.width * view.scale,
          [px, py] = view.convertToViewportPoint(x, y);
        return Math.abs(b) > Math.abs(a)
          ? {
              x: b > 0 ? px - size : px - size * 0.3,
              y: b > 0 ? py - long : py,
              w: size * 1.3,
              h: long,
              text: t.str,
              up: true,
            }
          : { x: px, y: py - size, w: long, h: size * 1.3, text: t.str };
      }),
    data = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
  sheet.cleanup();
  return regions(inked(data), width, height, pieces).map((r) => ({
    at,
    box: [r.x / width, r.y / height, r.w / width, r.h / height] as Spot["box"],
    ratio: r.w / r.h,
    words: lines(pieces.filter((p) => touch(r, p)))
      .map((l) => l.text)
      .join(" · ")
      .slice(0, 600),
  }));
}

// --- the figures for a lesson -------------------------------------------------------
const MOST = 6,
  WIDE = 700,
  TALL = 520;
// The pages behind the passages, and pages right after them that hold only a picture.
async function pagesOf(page: Page, parts: number[]) {
  const places = await Material.places(page),
    out = new Set<number>();
  for (const i of parts) {
    const { number: first, last } = places[i] || {};
    if (!first) continue;
    const next = places.slice(i + 1).find((p) => p.number !== first)?.number,
      end = Math.max(
        last || first,
        Math.min((next || 0) - 1, (last || first) + 3),
      );
    for (let n = first; n <= end; n++) out.add(n);
  }
  return [...out].slice(0, 12);
}
async function offer(pages: Page[], from: Passage[]): Promise<Offer | null> {
  const found: (Found & { picture: HTMLCanvasElement })[] = [];
  for (const id of new Set(from.map(([id]) => id))) {
    const page = pages.find((p) => p.id === id);
    if (!page) continue;
    const numbers = await pagesOf(
      page,
      from.filter(([x]) => x === id).map(([, i]) => i),
    );
    if (!numbers.length) continue;
    const kind = (await Material.places(page)).some((p) =>
      p.where.includes("· Slide"),
    )
      ? "Slide"
      : "Page";
    await pdf(id, async (doc) => {
      for (const at of numbers) {
        if (at > doc.numPages) continue;
        for (const f of await onPage(doc, at))
          found.push({
            ...f,
            page: id,
            where: `${page.name} · ${kind} ${at}`,
            // Large enough to read, for a model as well.
            picture: (await cut(doc, at, f.box, Math.min(WIDE, TALL * f.ratio)))
              .canvas,
          });
      }
    });
  }
  const size = (f: Found) => f.box[2] * f.box[3],
    best = [...found].sort((a, b) => size(b) - size(a)).slice(0, MOST),
    chosen = found.filter((f) => best.includes(f));
  if (!chosen.length) return null;
  return {
    sheet: together(chosen.map((f) => f.picture)),
    figures: chosen.map(({ picture, ...f }) => f),
  };
}
// Two next to each other, each under its number.
function together(pictures: HTMLCanvasElement[]) {
  const columns = pictures.length > 1 ? 2 : 1,
    rows = Array.from(
      { length: Math.ceil(pictures.length / columns) },
      (_, i) =>
        Math.max(
          ...pictures
            .slice(i * columns, (i + 1) * columns)
            .map((p) => p.height),
        ),
    ),
    canvas = h("canvas", {
      width: columns * (WIDE + 20),
      height: Math.ceil(rows.reduce((n, r) => n + r + 60, 0)),
    }),
    g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  let y = 0;
  for (const [i, p] of pictures.entries()) {
    const x = (i % columns) * (WIDE + 20) + 10;
    g.fillStyle = "#6b46d9";
    g.fillRect(x, y + 8, 46, 34);
    g.fillStyle = "#fff";
    g.font = "bold 26px sans-serif";
    g.fillText(String(i + 1), x + 15, y + 35);
    g.drawImage(p, x, y + 48);
    if (i % columns === columns - 1) y += rows[(i / columns) | 0] + 60;
  }
  const data = canvas.toDataURL("image/png").split(",")[1];
  return data.length < 7e6 ? data : "";
}

// --- between the tutor and the lesson -------------------------------------------------
const drawn = (s: any): s is OriginalFigure =>
  s?.type === "figure" && s.kind === "original";
// The original that a step shows.
const of = (s: any): OriginalFigure | undefined =>
  drawn(s) ? s : s?.type === "check" && drawn(s.figure) ? s.figure : undefined;
const used = (s: any) => !!of(s);
// The tutor writes the number of a figure. The lesson keeps its place.
function place(steps: Step[], figures: Found[] = [], shown: Step[] = steps) {
  const known = (n: unknown): Spot | undefined => {
    const f = figures[Number(n) - 1];
    if (!f) return;
    const { words, ...place } = f;
    return place;
  };
  const all = shown
    .filter(drawn)
    .map((s: any) => ({ ...s, from: s.from || known(s.number) }));
  return steps.map((s: any) => {
    if (drawn(s)) {
      const { number, ...rest } = s as any,
        from = rest.from || known(number);
      return from ? { ...rest, from } : s;
    }
    if (s?.type !== "check" || s.figure?.from || s.figure === undefined)
      return s;
    // Drawn by a practice tool, or from the library of the course.
    if (["tool", "picture"].includes(s.figure?.kind))
      return { ...s, figure: { ...s.figure, type: "figure" } };
    const { figure, ...rest } = s,
      from = known(figure?.number ?? figure),
      same = all.find((x) => from && key(x.from) === key(from));
    // A question may only show what the lesson explained, and without the title and
    // the caption, because those may hold the answer.
    return same
      ? {
          ...rest,
          figure: {
            type: "figure",
            kind: "original",
            from: same.from,
            shows: same.shows,
          },
        }
      : rest;
  }) as Step[];
}
// Does the figure of this question stand right above it anyway?
function above(steps: Step[], s: Check) {
  const before: any = steps[steps.indexOf(s) - 1];
  if (before?.kind === "picture" && s.figure?.kind === "picture")
    return before.picture === s.figure.picture;
  return (
    drawn(before) && drawn(s.figure) && key(before.from) === key(s.figure.from)
  );
}
const key = (p?: Spot) => p && [p.page, p.at, ...p.box].join();
// Outlines mean nothing in a text.
const plain = (s: any) => {
  if (!s?.marks) return s;
  const { marks, ...rest } = s;
  return rest;
};
// And back again, for a tutor that repairs or tests the lesson.
function number(steps: Step[], figures: Found[] = []): Step[] {
  const brief = ({ from, ...rest }: OriginalFigure) => ({
    ...rest,
    number: figures.findIndex((f) => key(f) === key(from)) + 1 || undefined,
    where: from?.where,
  });
  return steps.map(plain).map((s: any) =>
    drawn(s)
      ? brief(s)
      : (s as Check)?.type === "check" && drawn(s.figure)
        ? {
            ...s,
            figure: figures.length ? brief(s.figure).number : brief(s.figure),
          }
        : s,
  ) as Step[];
}

// --- in the lesson ------------------------------------------------------------------
const cache = new Map<string, Promise<string>>();
function picture(from: Spot) {
  const id = key(from)!;
  if (!cache.has(id)) {
    if (cache.size > 30) cache.clear();
    const made = pdf(from.page, async (doc) =>
      (await cut(doc, from.at, from.box, 1400)).canvas.toDataURL("image/png"),
    ).then((data) => data || "");
    made.then(
      (data) => data || cache.delete(id),
      () => cache.delete(id),
    );
    cache.set(id, made);
  }
  return cache.get(id)!;
}
// Drawn anew from the file, so that small print can be read.
const fine = (from: Spot, shows: string) =>
  pdf(from.page, async (doc) => {
    // An iPhone refuses larger pictures than 16 million points.
    const width = Math.min(3600, Math.sqrt(12e6 * from.ratio)),
      { canvas } = await cut(doc, from.at, from.box, width);
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", shows);
    return canvas as HTMLElement;
  });
// A lesson keeps the place in English, whatever the language of the app is.
const placed = (where: string) =>
  where.replace(/(Slide|Page)(?= \d+$)/, (word) => tr(word));
const origin = (from: Spot): Child => {
  const source = Courses.page(from.page);
  return source
    ? h(
        "button.link",
        { onclick: () => Visuals.open(source, { at: from.at }) },
        placed(from.where),
      )
    : placed(from.where);
};
const view = ({
  from,
  shows,
}: Pick<OriginalFigure, "from" | "shows">): Picture => ({
  shows,
  ratio: from.ratio,
  kind: "original",
  data: () => picture(from).catch(() => ""),
  async load() {
    const src = await picture(from).catch(() => "");
    return src ? h("img", { alt: shows, src }) : null;
  },
  source: () => origin(from),
  sharper: () => fine(from, shows),
});
function show(s: OriginalFigure): Child {
  const source = Courses.page(s.from.page),
    img = h("img", { alt: s.shows }),
    frame = h("div.original", img);
  frame.style.aspectRatio = String(s.from.ratio);
  picture(s.from)
    .catch(() => "")
    .then((data) => {
      if (data) {
        img.src = data;
        return Viewer.closer(frame, () => ({
          title: s.shows,
          ratio: s.from.ratio,
          content: h("img", { alt: s.shows, src: data }),
          source: h("small", placed(s.from.where)),
          sharper: () => fine(s.from, s.shows),
        }));
      }
      frame.style.aspectRatio = "";
      frame.classList.add("gone");
      frame.replaceChildren(
        h("p", s.shows),
        h(
          "small",
          tr`The picture itself is on the device where you added ${source?.name || "the file"}.`,
        ),
      );
    });
  return [frame, h("small.from", origin(s.from))];
}
export const Figures = {
  offer,
  place,
  number,
  above,
  of,
  view,
  show,
  used,
  regions,
};
