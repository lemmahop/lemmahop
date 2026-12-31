// Where things are in the pictures of a lesson. The writer names what a guided look or a
// question is about. Then the picture itself is looked at: once to outline these things,
// and once more by somebody who only sees the outlines. What nobody finds, or what the
// second look doubts, is not shown, because a wrong outline would teach something wrong.
import { h } from "./dom.ts";
import { Marks } from "./marks.ts";
import { Prompts } from "./prompts.ts";
import { Shapes } from "./shapes.ts";
import type { Box, Point } from "./shapes.ts";
import { Tutor } from "./tutor.ts";
import type { FigureStep, Mark, Step, Work } from "./types.ts";

type Pictured = Extract<FigureStep, { kind: "original" | "picture" }>;
// "read" means that its name can still be read beside it, so it is no riddle.
type Found = Mark & { read?: boolean };
// Not found is an answer too, and nobody asks again.
type Known = Map<string, Promise<Found | null>>;

const figureOf = (s: any): Pictured | undefined => {
  const f = s?.type === "check" ? s.figure : s;
  return Marks.pictured(f) ? f : undefined;
};
const named = (s: any): string[] =>
  !figureOf(s)
    ? []
    : s.type === "check"
      ? [
          ...(s.point || []),
          ...(s.kind === "spot" ? [s.target, ...(s.others || [])] : []),
          ...(s.kind === "label" ? s.parts || [] : []),
        ]
      : (s.tour || []).flatMap((x: any) => x.show);
const wanted = (s: any): string[] => [...new Set(named(s).filter(Boolean))];
const key = (f: Pictured) =>
  f.kind === "picture"
    ? f.picture
    : [f.from.page, f.from.at, ...f.from.box].join();

const pictures = new Map<string, Known>();
// What earlier lessons of the course have found in their pictures.
function learn(steps: Step[]) {
  for (const s of steps as any[]) {
    const f = figureOf(s),
      marks: Mark[] | undefined = s?.marks;
    if (!f || !marks) continue;
    const known = about(f);
    for (const m of marks)
      if (!known.has(m.name)) known.set(m.name, Promise.resolve(m));
  }
}
function about(f: Pictured) {
  const k = key(f);
  if (!pictures.has(k)) {
    if (pictures.size > 60) pictures.clear();
    pictures.set(k, new Map());
  }
  return pictures.get(k)!;
}

// --- looking -------------------------------------------------------------------------
const SIZE = 1400;
const INK = ["#e6194b", "#0a5cff", "#008a3e", "#b000c8", "#e67300", "#00798c"];
// The picture as the tutor gets it, on white and with outlines if there are any.
async function drawn(src: string, ratio: number, marks: Mark[] = []) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const wide = ratio >= 1 ? SIZE : Math.round(SIZE * ratio),
    tall = Math.round(wide / ratio),
    canvas = h("canvas", { width: wide, height: tall }),
    pen = canvas.getContext("2d")!;
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, wide, tall);
  pen.drawImage(img, 0, 0, wide, tall);
  for (const m of marks)
    if (m.label) {
      const [x, y, w, high] = m.label;
      pen.fillStyle = "#777";
      pen.fillRect(x * wide, y * tall, w * wide, high * tall);
    }
  marks.forEach((m, i) => {
    pen.beginPath();
    for (const [x, y] of m.outline) pen.lineTo(x * wide, y * tall);
    pen.closePath();
    for (const [width, colour] of [
      [8, "#fff"],
      [4, INK[i % INK.length]],
    ] as const) {
      pen.lineWidth = width;
      pen.strokeStyle = colour;
      pen.stroke();
    }
    const [x, y] = [m.at[0] * wide, m.at[1] * tall];
    pen.fillStyle = INK[i % INK.length];
    pen.beginPath();
    pen.arc(x, y, 17, 0, 7);
    pen.fill();
    pen.fillStyle = "#fff";
    pen.font = "bold 22px sans-serif";
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    pen.fillText(String(i + 1), x, y + 1);
  });
  return canvas.toDataURL("image/jpeg", 0.88).split(",")[1];
}
const share = (n: unknown) =>
  Math.round(Math.min(1, Math.max(0, Number(n) / 100)) * 1000) / 1000;
function read(raw: any, name: string): Mark | null {
  if (!Array.isArray(raw?.outline) || !Array.isArray(raw?.at)) return null;
  const outline = raw.outline
      .filter((p: any) => Array.isArray(p) && p.length === 2)
      .slice(0, 40)
      .map((p: any): Point => [share(p[0]), share(p[1])]),
    m: Mark = { name, outline, at: [share(raw.at[0]), share(raw.at[1])] };
  // A point outside of it means that one of both is wrong.
  if (!Shapes.valid(m) || Shapes.area(m.outline) < 0.00004) return null;
  if (!Shapes.holds(m.outline, m.at) && Shapes.far(m.outline, m.at, 1) > 0.03)
    return null;
  const l = raw.label;
  if (Array.isArray(l) && l.length === 4 && l.every(Number.isFinite)) {
    const [x, y] = [share(Math.min(l[0], l[2])), share(Math.min(l[1], l[3]))],
      box: Box = [
        x,
        y,
        share(Math.max(l[0], l[2])) - x,
        share(Math.max(l[1], l[3])) - y,
      ];
    // A name is a few words. Whatever is larger would cover the picture.
    if (box[2] > 0.003 && box[3] > 0.003 && box[2] * box[3] < 0.06)
      m.label = pad(box);
  }
  return m;
}
const pad = ([x, y, w, tall]: Box): Box => {
  // Nothing of a letter may stick out.
  const [dx, dy] = [0.009, 0.012],
    [left, top] = [Math.max(0, x - dx), Math.max(0, y - dy)];
  return [
    left,
    top,
    Math.min(1, x + w + dx) - left,
    Math.min(1, y + tall + dy) - top,
  ].map((n) => Math.round(n * 1000) / 1000) as Box;
};
async function locate(
  f: Pictured,
  names: string[],
  { signal, report }: Work,
): Promise<(Found | null)[]> {
  const none = names.map(() => null),
    picture = Marks.view(f),
    src = picture && Tutor.sees() && (await picture.data());
  if (!picture || !src) return none;
  report?.("Looking closely at a picture");
  const request = {
      kind: "background" as const,
      urgent: true,
      signal,
      title: "Looking closely at a picture",
    },
    reply = await Tutor.json(
      {
        ...Prompts.locate({ picture: f.shows, wanted: names }),
        image: await drawn(src, picture.ratio),
        ...request,
      },
      (v) => (Array.isArray(v?.found) ? [] : ["Return the list “found”."]),
    ),
    first = names.map((name) =>
      read(
        reply.found.find(
          (x: any) =>
            String(x?.name).trim().toLowerCase() === name.toLowerCase(),
        ),
        name,
      ),
    ),
    marks = first.filter((m): m is Mark => !!m);
  if (!marks.length) return none;
  const second = await Tutor.json(
    {
      ...Prompts.outlined(marks.map((m, i) => ({ n: i + 1, name: m.name }))),
      image: await drawn(src, picture.ratio, marks),
      ...request,
    },
    (v) => (Array.isArray(v?.checks) ? [] : ["Return the list “checks”."]),
  );
  return first.map((m) => {
    const said =
      m && second.checks.find((x: any) => x?.n === marks.indexOf(m) + 1);
    if (!m || said?.ok !== true) return null;
    return said.readable === true ? { ...m, read: true } : m;
  });
}
async function find(f: Pictured, names: string[], work: Work) {
  const known = about(f),
    open = names.filter((n) => !known.has(n));
  if (open.length) {
    const all = locate(f, open, work);
    open.forEach((name, i) => {
      const one = all.then((list) => list[i]);
      known.set(name, one);
      // An interrupted look says nothing about the picture.
      one.catch(() => known.delete(name));
    });
  }
  const found = new Map<string, Found>();
  for (const name of names) {
    const m = await known.get(name)!;
    if (m) found.set(name, m);
  }
  return found;
}

// --- in the lesson -------------------------------------------------------------------
const bare = ({ read, ...m }: Found): Mark => m;
// The step with its marks, or without what was not found. Null if nothing is left of it.
function marked(s: any, found: Map<string, Found>): Step | null {
  const pick = (names: string[]) =>
    names.flatMap((n) => (found.has(n) ? [bare(found.get(n)!)] : []));
  if (s.type !== "check") {
    const marks = pick(wanted(s));
    return { ...s, ...(marks.length ? { marks } : {}) };
  }
  const secret = (n: string) => found.has(n) && !found.get(n)!.read;
  if (s.point && !s.point.every(secret)) return null;
  if (s.kind === "spot") {
    if (!secret(s.target)) return null;
    const others = (s.others || []).filter((n: string) => found.has(n));
    return { ...s, others, marks: pick([s.target, ...others]) };
  }
  if (s.kind === "label") {
    const parts = s.parts.filter(secret);
    return parts.length < 3 ? null : { ...s, parts, marks: pick(parts) };
  }
  return { ...s, marks: pick(s.point) };
}
async function mark(
  parts: Step[][],
  work: Work = {},
  course: Step[] = [],
): Promise<Step[][]> {
  const groups = new Map<string, { f: Pictured; names: Set<string> }>();
  for (const s of parts.flat()) {
    const f = figureOf(s),
      names = wanted(s);
    if (!f || !names.length) continue;
    const k = key(f);
    if (!groups.has(k)) groups.set(k, { f, names: new Set() });
    for (const n of names) groups.get(k)!.names.add(n);
  }
  if (!groups.size) return parts;
  learn(course);
  const found = new Map<string, Map<string, Found>>();
  await Promise.all(
    [...groups].map(async ([k, { f, names }]) => {
      try {
        found.set(k, await find(f, [...names], work));
      } catch (e: any) {
        if (work.signal?.aborted || ["cancelled", "login"].includes(e.code))
          throw e;
        found.set(k, new Map());
      }
    }),
  );
  return parts.map((steps) =>
    steps.flatMap((s) => {
      if (!wanted(s).length) return [s];
      const next = marked(s, found.get(key(figureOf(s)!))!);
      return next ? [next] : [];
    }),
  );
}
export const Spots = { wanted, mark };
