// The pictures of a course: symbols, drawings and photos that its lessons and practice
// tools can use. A tutor says what it needs, the app looks for it on Wikimedia Commons,
// and the tutor picks from what was found, or draws it if nothing fits. A drawing is
// stored in the course. A photo stays where it is, and this device keeps a copy.
import { COMMONS, Commons, trusted } from "./commons.ts";
import type { Hit, Kind } from "./commons.ts";
import { Courses } from "./courses.ts";
import { h } from "./dom.ts";
import type { Child } from "./dom.ts";
import { Prompts } from "./prompts.ts";
import { clean, painted } from "./svg.ts";
import { Theme } from "./theme.ts";
import { Tutor } from "./tutor.ts";
import { Viewer } from "./viewer.ts";
import type { Picture } from "./viewer.ts";
import { tr } from "./words.ts";
import type { Course, CoursePicture, Step, Stop, Work } from "./types.ts";

// What somebody asks for.
export interface Want {
  name: string;
  search: string;
  as: Kind;
  shows: string;
}
// What a tutor has to know to use one.
export type PictureGuide = Pick<
  CoursePicture,
  "id" | "name" | "shows" | "kind" | "ratio"
>;
const MOST = 80,
  AT_ONCE = 8,
  // A larger drawing is kept like a photo.
  LARGEST = 30000,
  DRAWN = 500000;

const word = (s: unknown, max: number) =>
  String(s ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
const same = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();
function wants(raw: unknown): Want[] {
  const list: Want[] = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    const name = word(x?.name, 60),
      search = word(x?.search || x?.name, 80);
    if (!name || list.some((w) => same(w.name, name))) continue;
    list.push({
      name,
      search,
      as: ["symbol", "drawing", "photo", "diagram"].includes(x.as)
        ? x.as
        : "drawing",
      shows: word(x.shows, 1200),
    });
  }
  return list.slice(0, AT_ONCE);
}

// --- this device ---------------------------------------------------------------------------
let db: Promise<IDBDatabase> | undefined;
const store = <T>(
  mode: IDBTransactionMode,
  act: (s: IDBObjectStore) => IDBRequest<T>,
) =>
  (db ??= new Promise<IDBDatabase>((done, fail) => {
    const open = indexedDB.open("lemmahop-library", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("files");
    open.onsuccess = () => done(open.result);
    open.onerror = () => fail(open.error);
  })).then(
    (d) =>
      new Promise<T>((done, fail) => {
        const tx = d.transaction("files", mode),
          request = act(tx.objectStore("files"));
        tx.oncomplete = () => done(request.result);
        tx.onabort = () => fail(tx.error);
      }),
  );
const uri = (blob: Blob) =>
  new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });
const loading = new Map<string, Promise<string>>();
// The photo as data. From this device, or once more from where it was found.
function photo(url: string): Promise<string> {
  let made = loading.get(url);
  if (!made) {
    made = (async () => {
      const kept = await store<string | undefined>("readonly", (s) =>
        s.get(url),
      ).catch(() => undefined);
      if (kept) return kept;
      const blob = await (await Commons.read(url)).blob();
      if (!/^image\/(png|jpeg|webp|gif)$/.test(blob.type) || blob.size > 3e6)
        throw Error("This is no picture.");
      const data = await uri(blob);
      store("readwrite", (s) => s.put(data, url)).catch(() => {});
      return data;
    })();
    made.catch(() => loading.delete(url));
    if (loading.size > 40) loading.clear();
    loading.set(url, made);
  }
  return made;
}

// The course that gets the pictures: its id, or itself while nobody has saved it yet.
// Its first lesson is written before that.
type Home = string | Course;
const at = (home: Home) =>
  typeof home === "string" ? Courses.get(home) : home;

// --- finding them -----------------------------------------------------------------------------
// The ones of a course that nobody has saved yet. Its first steps can be read already.
const loose = new Map<string, CoursePicture>();
const get = (id: string): CoursePicture | undefined => {
  for (const c of Courses.all()) {
    const found = c.library?.find((p) => p.id === id);
    if (found) return found;
  }
  return loose.get(id);
};
const guides = (c?: { library?: CoursePicture[] }): PictureGuide[] =>
  (c?.library || []).map(({ id, name, shows, kind, ratio }) => ({
    id,
    name,
    shows,
    kind,
    ratio,
  }));
// Many pictures as one for the tutor, each under its number.
async function together(hits: Hit[], signal?: AbortSignal) {
  const size = 190,
    columns = 6,
    canvas = h("canvas", {
      width: columns * size,
      height: Math.ceil(hits.length / columns) * (size + 30),
    }),
    g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  const shown = await Promise.all(
    hits.map(async (one, i) => {
      let at = "";
      try {
        at = URL.createObjectURL(
          await (await Commons.read(one.small, signal)).blob(),
        );
        const image = new Image();
        image.src = at;
        await image.decode();
        const x = (i % columns) * size,
          y = Math.floor(i / columns) * (size + 30),
          room = size - 10,
          by = Math.min(room / image.width, room / image.height);
        g.fillStyle = "#6b46d9";
        g.fillRect(x + 4, y + 3, 38, 24);
        g.fillStyle = "#fff";
        g.font = "bold 19px sans-serif";
        g.fillText(String(i + 1), x + 11, y + 22);
        g.drawImage(
          image,
          x + (size - image.width * by) / 2,
          y + 30 + (room - image.height * by) / 2,
          image.width * by,
          image.height * by,
        );
        return true;
      } catch {
        signal?.throwIfAborted();
        return false;
      } finally {
        if (at) URL.revokeObjectURL(at);
      }
    }),
  );
  return {
    shown,
    image: shown.some(Boolean)
      ? canvas.toDataURL("image/jpeg", 0.85).split(",")[1]
      : "",
  };
}
const slug = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[^\w ]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\W+/g, "-")
    .slice(0, 30) || "picture";
type Made = Pick<CoursePicture, "ratio" | "svg" | "plain" | "file">;
const small = (svg: string, prefix: string): Made | null => {
  const d = clean(svg, prefix);
  return d && d.svg.length <= LARGEST
    ? { svg: d.svg, ratio: d.ratio, ...(d.plain ? { plain: true } : {}) }
    : null;
};
async function taken(
  one: Hit,
  prefix: string,
  signal?: AbortSignal,
): Promise<Made> {
  if (one.drawn && one.bytes < 300000) {
    const text = await (await Commons.read(one.file, signal)).text(),
      made = small(text, prefix);
    if (made) return made;
  }
  const file = await Commons.large(one, 960, signal);
  await photo(file);
  return { file, ratio: Number((one.width / one.height).toFixed(4)) };
}
// Gets what is wanted into the library of the course. What nobody found is missing in
// the result.
async function find(
  home: Home,
  list: Want[],
  { signal, report }: Work = {},
): Promise<Map<string, CoursePicture>> {
  const c = at(home)!,
    result = new Map<string, CoursePicture>(),
    missing = list.filter((w) => {
      const there = c.library?.find((p) => same(p.name, w.name));
      if (there) result.set(w.name, there);
      return !there;
    }),
    diagrams = missing.filter((w) => w.as === "diagram"),
    open = missing.filter((w) => w.as !== "diagram");
  if ((c.library?.length || 0) + missing.length > MOST) return result;
  // Both at the same time, because somebody waits for the lesson.
  if (diagrams.length) {
    const [one, two] = await Promise.all([
      drawn(c, diagrams, { signal, report }),
      open.length
        ? find(home, open, { signal, report })
        : new Map<string, CoursePicture>(),
    ]);
    add(home, one);
    for (const p of one) result.set(p.name, p);
    for (const [name, p] of two) result.set(name, p);
    return result;
  }
  if (!open.length) return result;
  report?.("Looking for pictures");
  const hits: Hit[] = [],
    numbers = new Map<Want, number[]>();
  if (c.plan?.pictures !== false)
    for (const w of open)
      try {
        const found = await Commons.search(w.search, w.as, 6, signal);
        numbers.set(
          w,
          found.map((one) => hits.push(one)),
        );
      } catch (e) {
        signal?.throwIfAborted();
        // Not there right now. Pip can still draw it.
        break;
      }
  const sees = Tutor.sees() && hits.length > 0,
    { shown, image } = sees
      ? await together(hits, signal)
      : { shown: hits.map(() => true), image: "" };
  const { pictures } = await Tutor.seeing(image, (image) =>
    Tutor.json(
      {
        ...Prompts.pick({
          course: c.name,
          seen: !!image,
          wanted: open.map((w) => ({
            ...w,
            found: (numbers.get(w) || [])
              .filter((n) => shown[n - 1])
              .map((n) => ({
                number: n,
                title: hits[n - 1].title,
                about: hits[n - 1].about || undefined,
                type: hits[n - 1].drawn ? "drawing" : "photo or scan",
              })),
          })),
        }),
        ...(image ? { image } : {}),
        kind: "background",
        urgent: true,
        signal,
        title: "Choosing pictures",
      },
      (v) =>
        Array.isArray(v?.pictures) ? [] : ["Return the list of pictures."],
    ),
  );
  const news: CoursePicture[] = [];
  let ink = weight(c);
  for (const w of open) {
    const said = pictures.find((p: any) => same(word(p?.name, 60), w.name)),
      one = numbers.get(w)?.includes(said?.number)
        ? hits[said.number - 1]
        : null,
      id = slug(w.name) + "-" + crypto.randomUUID().slice(0, 6);
    if (!said) continue;
    let made: Made | null = null;
    try {
      made = one
        ? await taken(one, id, signal)
        : typeof said.svg === "string" && w.as !== "photo"
          ? small(said.svg, id)
          : null;
    } catch {
      signal?.throwIfAborted();
    }
    ink += made?.svg?.length || 0;
    if (!made || (made.svg && ink > DRAWN)) continue;
    const picture: CoursePicture = {
      id,
      name: w.name,
      shows: word(said.shows, 900) || w.shows || w.name,
      kind: w.as,
      ...made,
      ...(one
        ? {
            page: one.page,
            by: one.by,
            licence: one.licence,
            terms: one.terms,
          }
        : {}),
      time: Date.now(),
    };
    news.push(picture);
    result.set(w.name, picture);
  }
  add(home, news);
  return result;
}
const weight = (c: Course) =>
  (c.library || []).reduce((n, p) => n + (p.svg?.length || 0), 0);
function add(home: Home, news: CoursePicture[]) {
  if (!at(home)) throw Object.assign(Error(), { code: "cancelled" });
  if (!news.length) return;
  if (typeof home === "string") Courses.update(home, (x) => having(x, news));
  else {
    Object.assign(home, having(home, news));
    for (const p of news) loose.set(p.id, p);
  }
}
const having = (c: Course, news: CoursePicture[] = []): Course =>
  news.length ? { ...c, library: [...(c.library || []), ...news] } : c;
// Diagrams for the steps of a lesson. The tutor looks at what it drew and corrects it
// once. Without that look a drawing still counts, if it is one.
async function drawn(
  c: Course,
  list: Want[],
  { signal, report }: Work,
): Promise<CoursePicture[]> {
  report?.("Drawing diagrams");
  const made = new Map<string, CoursePicture>(),
    draw = async (seen: boolean, image?: string) => {
      const { pictures } = await Tutor.json(
        {
          ...Prompts.sketch({
            course: c.name,
            seen,
            wanted: list
              .filter((w) => !seen || made.has(w.name))
              .map((w) => ({
                name: w.name,
                shows: w.shows,
                svg: made.get(w.name)?.svg,
              })),
          }),
          ...(image ? { image } : {}),
          kind: "write",
          urgent: true,
          signal,
          title: seen ? "Checking diagrams" : "Drawing diagrams",
        },
        (v) =>
          Array.isArray(v?.pictures) ? [] : ["Return the list of pictures."],
      );
      for (const w of list) {
        const said = pictures.find((p: any) => same(word(p?.name, 60), w.name)),
          id = slug(w.name) + "-" + crypto.randomUUID().slice(0, 6),
          one = typeof said?.svg === "string" ? small(said.svg, id) : null;
        if (one)
          made.set(w.name, {
            id,
            name: w.name,
            shows: word(said.shows, 900) || w.shows,
            kind: "diagram",
            ...one,
            time: Date.now(),
          });
      }
    };
  await draw(false);
  if (Tutor.sees() && made.size)
    try {
      const image = await measured(
        [...made.values()].map((p) => ({ ...p, id: p.name })),
      );
      if (image) await draw(true, image);
    } catch (e: any) {
      signal?.throwIfAborted();
      if (["cancelled", "limit", "login"].includes(e.code)) throw e;
    }
  let ink = weight(c);
  return [...made.values()].filter((p) => (ink += p.svg!.length) <= DRAWN);
}
// Somebody asks for pictures in their own words, also for many at once.
async function ask(courseId: string, wish: string, work: Work = {}) {
  const c = Courses.get(courseId)!;
  work.report?.("Looking for pictures");
  const reply = await Tutor.json(
      {
        ...Prompts.wants({
          course: c.name,
          wish,
          there: guides(c).map((p) => p.name),
        }),
        kind: "background",
        urgent: true,
        signal: work.signal,
        title: "Looking for pictures",
      },
      (v) =>
        wants(v?.pictures).length ? [] : ["Return the list of pictures."],
    ),
    list = wants(reply.pictures),
    found = await find(courseId, list, work);
  return list.map((w) => found.get(w.name)).filter((p) => !!p);
}

// --- in a lesson ---------------------------------------------------------------------------------
const pictured = (s: any) => s?.type === "figure" && s.kind === "picture";
const of = (s: any) =>
  pictured(s)
    ? s
    : s?.type === "check" && s.figure?.kind === "picture"
      ? s.figure
      : null;
// The writer of a lesson describes a picture. Here it gets one from the library, and
// what nobody found is left out together with the questions about it.
async function fill(
  home: Home,
  parts: Step[][],
  work: Work = {},
): Promise<Step[][]> {
  const all: any[] = parts.flat().map(of).filter(Boolean),
    list = wants(
      all.filter((f) => !f.picture && (f.search || f.as === "diagram")),
    );
  if (list.length)
    try {
      await find(home, list, work);
    } catch (e: any) {
      if (work.signal?.aborted || e.code === "cancelled") throw e;
    }
  const library = at(home)?.library || [],
    one = (f: any) =>
      library.find((p) => p.id === f.picture) ||
      library.find((p) => same(p.name, word(f.name || f.picture, 60)));
  const filled = (s: any) => {
    const f = of(s);
    if (!f) return [s];
    const p = one(f);
    // What was said about it is worth reading without it.
    if (!p)
      return s === f && s.tour
        ? s.tour.map((x: Stop) => ({ type: "text", text: x.text }))
        : [];
    const figure = {
      type: "figure",
      kind: "picture",
      picture: p.id,
      shows: p.shows,
    };
    if (s !== f) return [{ ...s, figure }];
    const { title, caption, tour } = s;
    return [
      {
        ...figure,
        ...(title ? { title } : {}),
        ...(caption ? { caption } : {}),
        ...(tour ? { tour } : {}),
      },
    ];
  };
  return parts.map((steps) => steps.flatMap(filled));
}

// --- on the page -----------------------------------------------------------------------------------
const paint = (p: CoursePicture) => {
  const style = getComputedStyle(document.documentElement);
  return painted(
    { svg: p.svg!, ratio: p.ratio, plain: !!p.plain },
    style.getPropertyValue("--text").trim() || undefined,
    style.getPropertyValue("--panel").trim() || undefined,
  );
};
const painting = new Map<HTMLImageElement, CoursePicture>();
Theme.onChange(() => {
  for (const [img, p] of painting)
    if (img.isConnected) img.src = paint(p);
    else painting.delete(img);
});
// Its own element for every place it stands in.
function image(p: CoursePicture, alt = p.shows, gone?: () => void) {
  const img = h("img", { alt });
  if (p.svg) {
    img.src = paint(p);
    if (p.plain) painting.set(img, p);
  } else if (p.file)
    photo(p.file).then(
      (data) => (img.src = data),
      () => gone?.(),
    );
  return img;
}
// A free licence asks for the author, itself, and whether something was changed.
function credit(p: CoursePicture): Child {
  if (!p.page || !trusted(p.page)) return tr("Drawn by Pip");
  const link = (href: string, text: string) =>
    h("a", { href, target: "_blank", rel: "noreferrer" }, text);
  return [
    p.by ? tr`Picture: ${p.by}` + " · " : "",
    link(p.page, COMMONS.name),
    " · ",
    /^https:\/\/creativecommons\.org\//.test(p.terms || "")
      ? link(p.terms!, p.licence!)
      : p.licence === "Public domain"
        ? tr("Public domain")
        : p.licence,
    p.svg && p.plain && /^cc[ -]by/i.test(p.licence || "")
      ? " · " + tr("colours changed")
      : "",
  ];
}
function view(s: { picture: string; shows: string }): Picture | null {
  const p = get(s.picture);
  if (!p) return null;
  const data = async () => {
    if (p.svg) return painted({ svg: p.svg, ratio: p.ratio, plain: !!p.plain });
    return p.file ? photo(p.file).catch(() => "") : "";
  };
  return {
    shows: s.shows,
    ratio: p.ratio,
    kind: p.kind,
    data,
    async load() {
      if (!p.svg && !(await data())) return null;
      const img = image(p, s.shows);
      img.classList.toggle("plain", !!p.plain);
      return img;
    },
    source: () => credit(p),
  };
}
function show(s: { picture: string; shows: string }): Child {
  const p = get(s.picture);
  if (!p) return h("div.original.gone", h("p", s.shows));
  const frame = h("div.original");
  frame.classList.add(p.kind);
  if (p.plain) frame.classList.add("plain");
  frame.style.aspectRatio = String(p.ratio);
  frame.append(
    image(p, s.shows, () => {
      frame.classList.remove("closer");
      frame.style.aspectRatio = "";
      frame.classList.add("gone");
      frame.replaceChildren(
        h("p", s.shows),
        h("small", "The picture itself appears when you are online."),
      );
    }),
  );
  Viewer.closer(frame, () => {
    const content = image(p, s.shows);
    content.classList.toggle("plain", !!p.plain);
    return {
      title: s.shows,
      ratio: p.ratio,
      content,
      source: h("small", credit(p)),
    };
  });
  return [frame, h("small.from", credit(p))];
}

// --- for practice tools --------------------------------------------------------------------------------
// The ones that a tool or a task names.
const named = (text: string, library: CoursePicture[] = []) =>
  library.filter((p) => text.includes(p.id));
// As the frame of a tool takes them.
const packed = (list: CoursePicture[]) =>
  Promise.all(
    list.map(async (p) => ({
      id: p.id,
      name: p.name,
      ratio: p.ratio,
      ...(p.svg
        ? { svg: p.svg, plain: p.plain }
        : { data: await photo(p.file!).catch(() => "") }),
    })),
  );
// For the tutor who programs with them: with a ruler, so that it can say where in the
// picture something is.
async function measured(list: CoursePicture[]) {
  const width = 640,
    gap = 44,
    parts = await Promise.all(
      list.slice(0, 6).map(async (p) => {
        const img = new Image();
        img.src = p.svg
          ? painted({ svg: p.svg, ratio: p.ratio, plain: !!p.plain })
          : await photo(p.file!);
        await img.decode();
        return { p, img, height: Math.min(900, width / p.ratio) };
      }),
    ).catch(() => []);
  if (!parts.length) return "";
  const canvas = h("canvas", {
      width: width + 2 * gap,
      height: Math.ceil(parts.reduce((n, x) => n + x.height + 2 * gap, 0)),
    }),
    g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  let y = gap;
  for (const { p, img, height } of parts) {
    const w = height * p.ratio;
    g.fillStyle = "#111";
    g.font = "bold 16px sans-serif";
    g.fillText(p.id, gap, y - 22);
    g.drawImage(img, gap, y, w, height);
    g.font = "11px sans-serif";
    g.lineWidth = 0.6;
    for (let i = 0; i <= 10; i++) {
      const [px, py] = [gap + (w * i) / 10, y + (height * i) / 10];
      g.strokeStyle = i % 5 ? "rgba(107,70,217,.4)" : "rgba(107,70,217,.8)";
      g.beginPath();
      g.moveTo(px, y);
      g.lineTo(px, y + height);
      g.moveTo(gap, py);
      g.lineTo(gap + w, py);
      g.stroke();
      g.fillText(String(i * 10), px - 6, y - 5);
      g.fillText(String(i * 10), gap - 24, py + 4);
    }
    y += height + 2 * gap;
  }
  return canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
}

export const Library = {
  get,
  guides,
  wants,
  find,
  ask,
  fill,
  having,
  of,
  view,
  show,
  image,
  credit,
  named,
  packed,
  measured,
  remove: (courseId: string, id: string) =>
    Courses.update(courseId, (c) => ({
      ...c,
      library: (c.library || []).filter((p) => p.id !== id),
    })),
  MOST,
};
