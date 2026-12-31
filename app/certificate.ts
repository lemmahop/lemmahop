// The certificate of a finished course. It lists the skills, grows a plant for
// each of them, and earns a seal when they are still remembered a month later.
import { App } from "./app.ts";
import { Courses } from "./courses.ts";
import { h, icon } from "./dom.ts";
import { Flora } from "./flora.ts";
import { showMath } from "./math.ts";
import { Memory } from "./memory.ts";
import { Project } from "./project.ts";
import { Words, tr } from "./words.ts";
import { Writer } from "./writer.ts";
import type { Course, Issued } from "./types.ts";

const MONTH = 28 * Memory.DAY,
  W = 1414,
  H = 1000;
// --- what it says -----------------------------------------------------------------
const events = (c: Course, id: string) => c.evidence?.[id] || [];
function learnedAt(c: Course, id: string) {
  const times = events(c, id).map((e) => e.time);
  if (c.skipped?.[id]) times.push(c.skipped[id].time);
  return times.length ? Math.min(...times) : c.memory?.[id]?.last || 0;
}
// Recalled from memory at least a month after it was learned, and not lost since.
function remembered(c: Course, id: string) {
  const last = events(c, id).findLast((e) => e.type === "recall");
  return !!last?.result && last.time >= learnedAt(c, id) + MONTH;
}
const complete = (c: Course) => {
  const all = Courses.lessons(c);
  return (
    all.length > 0 &&
    all.every((t) => Courses.done(c, t.id)) &&
    !Writer.missing(c, true).length
  );
};
// A course can grow later. The certificate then keeps the skills it was given
// for, until the new ones are learned as well.
const has = (c: Course) => !!c && (!!c.certificate || complete(c));
function issue(c: Course, now = Date.now()) {
  const old = c.certificate;
  if (complete(c)) {
    const ideas = Courses.lessons(c).map((t) => t.id);
    if (!old || ideas.some((id) => !old.ideas.includes(id)))
      c = {
        ...c,
        certificate: {
          ...old,
          ideas,
          time: Math.max(...ideas.map((id) => learnedAt(c, id))) || now,
          // New skills have to prove themselves too.
          seal: undefined,
        },
      };
  }
  const mine = c.certificate;
  if (mine && !mine.seal && progress(c, now).open === 0)
    c = { ...c, certificate: { ...mine, seal: now } };
  return c;
}
// When it was completed, or 0 if nobody knows.
const completed = (c: Course) => issue(c, 0).certificate?.time || 0;
// Nine in ten are enough, so a single hard idea cannot spoil it.
function progress(c: Course, now = Date.now()) {
  const { ideas } = c.certificate!,
    kept = ideas.filter((id) => remembered(c, id)),
    rest = ideas.filter((id) => !kept.includes(id)),
    need = Math.ceil(ideas.length * 0.9),
    from = (id: string) => learnedAt(c, id) + MONTH;
  return {
    kept: kept.length,
    need,
    open: Math.max(0, need - kept.length),
    ripe: rest.filter((id) => from(id) <= now && Courses.find(c, id)),
    from: rest.length ? Math.min(...rest.map(from)) : 0,
  };
}
function settle(id: string, now?: number) {
  const c = Courses.get(id);
  if (!c || !has(c)) return { given: false, sealed: false };
  const next = Courses.update(id, (x) => issue(x, now))!;
  return {
    given: !c.certificate,
    sealed: !c.certificate?.seal && !!next.certificate?.seal,
  };
}
const day = (time: number) =>
  new Date(time).toLocaleDateString(Words.locale, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
// Formulas in names become plain characters. A canvas cannot draw KaTeX.
function plain(text: string) {
  const box = h("span");
  showMath(box, text || "");
  for (const f of box.querySelectorAll(".katex"))
    f.replaceWith(f.querySelector(".katex-html")?.textContent || "");
  return box.textContent.replace(/\s+/g, " ").trim();
}
const count = (n: number, word: string) =>
  n + " " + tr(n === 1 ? word : word + "s");
function facts(c: Course, now = Date.now()) {
  const { ideas, time, seal } = c.certificate!,
    known = (id: string) => !!c.skipped?.[id],
    paths = Courses.areas(c)
      .map((a) => ({
        name: plain(a.name),
        skills: a.lessons
          .filter((t) => ideas.includes(t.id))
          .map((t) => ({
            id: t.id,
            name: plain(t.name),
            known: known(t.id),
            stage: Math.max(1, Memory.stage(Memory.get(c, t.id))),
          })),
      }))
      .filter((p) => p.skills.length),
    skills = paths.flatMap((p) => p.skills),
    learned = skills.filter((s) => !s.known),
    all = skills.flatMap((s) => events(c, s.id)),
    recalls = all.filter((e) => e.type === "recall" && e.result).length,
    days = Object.values(c.activity || {}).filter(
      (a) => a?.items?.length,
    ).length,
    // Only honest when every lesson has it. Earlier versions did not count.
    first = learned.map((s) => events(c, s.id).find((e) => e.n)),
    asked = first.reduce((n, e) => n + (e?.n || 0), 0),
    right = first.reduce((n, e) => n + (e?.k || 0), 0),
    share = Memory.forecast(c, skills, now).share;
  return {
    course: plain(c.name),
    time,
    seal,
    paths,
    skills,
    learned: learned.length,
    project: c.project?.finished ? plain(c.project.title!) : "",
    stats: [
      days && {
        id: "days",
        label: "Days you studied",
        value: String(days),
        text: days === 1 ? "day of learning" : "days of learning",
      },
      recalls && {
        id: "recalls",
        label: "Recalls from memory",
        value: String(recalls),
        text: recalls === 1 ? "recall from memory" : "recalls from memory",
      },
      learned.length > 0 &&
        first.every(Boolean) && {
          id: "first",
          label: "Right at the first try",
          value: Words.percent(right / asked),
          text: tr`of ${asked} questions right at once`,
        },
      {
        id: "now",
        label: "Remembered today",
        value: Words.percent(share),
        text: tr`remembered on ${day(now)}`,
      },
    ].filter(Boolean),
  };
}

type Facts = ReturnType<typeof facts>;
type Path = Facts["paths"][number];
type Skill = Path["skills"][number];
// What the learner can choose.
type Look = Required<Pick<Issued, "name" | "show">>;

// --- how it looks -------------------------------------------------------------------
// Always the light scene, so it also looks right on paper.
const serif = '"Young Serif", Georgia, serif',
  sans =
    '"Atkinson Hyperlegible Next Variable", "Atkinson Hyperlegible", system-ui, sans-serif',
  ink = "#1d2a26",
  dim = "#51625b",
  green = "#2b7a4b",
  violet = "#5b3fc4",
  gold = "#b9811f";
function wrap(g: CanvasRenderingContext2D, text: string, width: number) {
  const lines = [""];
  for (const word of text.split(" ")) {
    const next = (lines.at(-1) + " " + word).trim();
    if (g.measureText(next).width <= width || !lines.at(-1))
      lines[lines.length - 1] = next;
    else lines.push(word);
  }
  return lines;
}
function cut(g: CanvasRenderingContext2D, text: string, width: number) {
  if (g.measureText(text).width <= width) return text;
  while (text && g.measureText(text + "…").width > width)
    text = text.slice(0, -1);
  return text.trimEnd() + "…";
}
// One line of text. A line that is kept with the next one never ends a column.
interface Row {
  text: string;
  head?: boolean;
  first?: boolean;
  dot?: Skill | false;
  keep: boolean;
}
// The largest type at which every skill fits. A very long course shows its
// paths with the number of skills instead.
function columns(
  g: CanvasRenderingContext2D,
  paths: Path[],
  width: number,
  height: number,
) {
  function flow(size: number, n: number, list: Path[], short: boolean) {
    const gap = 30,
      w = Math.min(420, (width - gap * (n - 1)) / n),
      step = size * 1.42,
      rows: Row[] = [];
    list.forEach((p, i) => {
      g.font = `650 ${size}px ${sans}`;
      const name = short
        ? p.name + " · " + count(p.skills.length, "skill")
        : p.name;
      wrap(g, name, w).forEach((text, j) =>
        rows.push({ text, head: true, first: i > 0 && !j, keep: !short }),
      );
      if (short) return;
      g.font = `400 ${size}px ${sans}`;
      for (const s of p.skills)
        wrap(g, s.name, w - size).forEach((text, j, all) =>
          rows.push({ text, dot: !j && s, keep: j < all.length - 1 }),
        );
    });
    function pack(limit: number) {
      const cols: (Row & { y: number })[][] = [[]];
      let y = 0;
      for (let i = 0; i < rows.length;) {
        // A heading stays with its first skill, a wrapped skill stays whole.
        let end = i;
        while (rows[end].keep && end < rows.length - 1) end++;
        const space = rows[i].first && y ? size * 0.7 : 0,
          tall = (end - i + 1) * step;
        if (y && y + space + tall > limit + 0.01) {
          cols.push([]);
          y = 0;
        } else y += space;
        for (; i <= end; i++, y += step) cols.at(-1)!.push({ ...rows[i], y });
        if (y > limit + 0.01) return null;
      }
      return cols.length <= n ? cols : null;
    }
    let cols = pack(height);
    if (!cols) return null;
    // Even columns look calmer than one full and one nearly empty.
    for (let limit = height; limit > step; limit -= step / 2) {
      const tighter = pack(limit);
      if (!tighter) break;
      cols = tighter;
    }
    // Only as wide as the words, so the block really sits in the middle.
    let used = 0;
    for (const row of cols.flat()) {
      g.font = `${row.head ? 650 : 400} ${size}px ${sans}`;
      used = Math.max(
        used,
        g.measureText(row.text).width + (row.head ? 0 : size),
      );
    }
    return { size, w: Math.min(w, used), gap: gap + 10, cols, step, short };
  }
  for (const short of [false, true])
    for (let size = 23; size >= 9; size -= 0.5)
      for (const n of [1, 2, 3, 4, 5]) {
        const fit = flow(size, n, paths, short);
        if (fit) return fit;
      }
  return flow(9, 5, paths.slice(0, 60), true);
}
function seal(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.save();
  g.translate(x, y);
  g.rotate(0.1);
  g.beginPath();
  for (let i = 0; i <= 72; i++) {
    const a = (i / 72) * Math.PI * 2,
      k = r * (i % 2 ? 1 : 0.94);
    g.lineTo(Math.cos(a) * k, Math.sin(a) * k);
  }
  const shine = g.createLinearGradient(-r, -r, r, r);
  shine.addColorStop(0, "#f7d98b");
  shine.addColorStop(0.5, "#e3ae4a");
  shine.addColorStop(1, "#c48a26");
  g.fillStyle = shine;
  g.fill();
  g.strokeStyle = "#fff6dc";
  g.lineWidth = 2;
  g.beginPath();
  g.arc(0, 0, r * 0.82, 0, Math.PI * 2);
  g.stroke();
  Flora.lemma(g, 0, r * 0.14, r / 118, { happy: true });
  g.fillStyle = "#4a3208";
  g.textAlign = "center";
  g.font = `400 ${r * 0.215}px ${serif}`;
  g.fillText(tr("Remembered"), 0, r * 0.42);
  g.font = `600 ${r * 0.115}px ${sans}`;
  g.fillText(tr("a month later"), 0, r * 0.6);
  g.restore();
}
function garden(g: CanvasRenderingContext2D, skills: Skill[], top: number) {
  const bottom = H - 36,
    left = 36,
    right = W - 36;
  g.save();
  g.beginPath();
  g.roundRect(left, 36, right - left, bottom - 36, 20);
  g.clip();
  for (const [y, lift, colour] of [
    [top + 34, 26, "#e4efdc"],
    [top + 74, 18, "#d3e6cd"],
    [top + 122, 12, "#c0dabb"],
  ] as const) {
    g.fillStyle = colour;
    g.beginPath();
    g.moveTo(left, y);
    g.bezierCurveTo(W * 0.3, y - lift, W * 0.62, y + lift, right, y - 6);
    g.lineTo(right, bottom);
    g.lineTo(left, bottom);
    g.fill();
  }
  const lines = skills.length > 60 ? 3 : skills.length > 22 ? 2 : 1,
    per = Math.ceil(skills.length / lines),
    size = [0, 1.25, 0.8, 0.52][lines] * Math.min(1, 34 / per + 0.2);
  for (let r = 0; r < lines; r++) {
    const row = skills.slice(r * per, (r + 1) * per),
      spread = Math.min(right - left - 110, row.length * 104);
    row.forEach((s, i) => {
      g.save();
      g.translate(
        W / 2 + ((i + 0.5) / row.length - 0.5) * spread,
        bottom - 30 - (lines - 1 - r) * (84 / lines) + (i % 2 ? 7 : 0),
      );
      g.scale(size, size);
      Flora.plant(g, s.id, s.stage, false, "day");
      g.restore();
    });
  }
  g.restore();
}
function draw(
  canvas: HTMLCanvasElement,
  f: Facts,
  { name, show }: Look,
  scale: number,
) {
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const g = canvas.getContext("2d")!;
  g.scale(scale, scale);
  g.fillStyle = "#fbfaf3";
  g.fillRect(0, 0, W, H);
  garden(g, f.skills, 790);
  for (const [inset, line, colour] of [
    [24, 3, green],
    [33, 1, "#9dbf9f"],
  ] as const) {
    g.strokeStyle = colour;
    g.lineWidth = line;
    g.beginPath();
    g.roundRect(inset, inset, W - inset * 2, H - inset * 2, 22);
    g.stroke();
  }
  g.textAlign = "center";
  const line = (
    text: string,
    y: number,
    size: number,
    font: string,
    colour: string,
    weight = 400,
  ) => {
    g.fillStyle = colour;
    do g.font = `${weight} ${size}px ${font}`;
    while (g.measureText(text).width > 940 && --size > 20);
    g.fillText(cut(g, text, 960), W / 2, y);
  };
  Flora.lemma(g, W / 2, 124, 0.86, { happy: true });
  line("Lemmahop", 154, 21, serif, violet);
  line(tr("Certificate of Completion"), 212, 50, serif, ink);
  line(tr("awarded to"), 246, 18, sans, dim);
  if (name) line(name, 294, 42, serif, violet);
  g.strokeStyle = "#c9d2c4";
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(W / 2 - 260, 310);
  g.lineTo(W / 2 + 260, 310);
  g.stroke();
  line(tr("for completing the course"), 338, 18, sans, dim);
  line(f.course, 379, 33, serif, ink);
  const project = show.includes("project") && f.project;
  if (project) line(tr`with the project “${project}”`, 434, 19, serif, violet);
  const top = project ? 462 : 446,
    room = project ? 240 : 256,
    fit = columns(g, f.paths, W - 200, room)!,
    n = fit.cols.length,
    wide = n * fit.w + (n - 1) * fit.gap,
    tall = Math.max(...fit.cols.flat().map((r) => r.y)) + fit.step,
    down = top + Math.max(0, (room - tall) / 2) * 0.6;
  g.textAlign = "center";
  const before = f.skills.length - f.learned;
  line(
    [
      f.learned && tr`${count(f.learned, "skill")} learned`,
      before &&
        tr`${f.learned ? before : count(before, "skill")} known from the start${f.learned && !fit.short ? " (○)" : ""}`,
    ]
      .filter(Boolean)
      .join(", ") + (f.seal ? tr(", still remembered a month later") : ""),
    408,
    17,
    sans,
    dim,
  );
  // Skills
  g.textAlign = "left";
  fit.cols.forEach((rows, i) => {
    // A narrow list sits in the middle of the page, not at the left of its column.
    const x = (W - wide) / 2 + i * (fit.w + fit.gap);
    for (const r of rows) {
      const y = down + r.y + fit.size;
      g.font = `${r.head ? 650 : 400} ${fit.size}px ${sans}`;
      g.fillStyle = r.head ? green : ink;
      g.fillText(r.text, r.head ? x : x + fit.size, y);
      if (!r.dot) continue;
      g.beginPath();
      g.arc(x + fit.size * 0.32, y - fit.size * 0.33, fit.size * 0.21, 0, 7);
      g.lineWidth = 1.5;
      g.strokeStyle = g.fillStyle = green;
      if (r.dot.known) g.stroke();
      else g.fill();
    }
  });
  // Date and chosen numbers
  const boxes = [
    { value: day(f.time), text: "completed" },
    ...f.stats.filter((s) => show.includes(s.id)),
  ];
  const step = Math.min(270, (W - 160) / boxes.length);
  g.textAlign = "center";
  boxes.forEach((b, i) => {
    const x = W / 2 + (i - (boxes.length - 1) / 2) * step;
    g.fillStyle = ink;
    g.font = `400 25px ${serif}`;
    g.fillText(b.value, x, 748);
    g.fillStyle = dim;
    g.font = `400 15px ${sans}`;
    g.fillText(tr(b.text), x, 771);
  });
  if (f.seal) seal(g, W - 172, 172, 96);
}

// --- saving ---------------------------------------------------------------------------
// One picture on one A4 page is all this needs to know about PDF.
type Bytes = Uint8Array<ArrayBuffer>;
function pdf(jpeg: Bytes, width: number, height: number, title: string) {
  const text = new TextEncoder(),
    parts: Bytes[] = [],
    offsets: number[] = [];
  let size = 0;
  const add = (x: string | Bytes) => {
    const bytes = typeof x === "string" ? text.encode(x) : x;
    parts.push(bytes);
    size += bytes.length;
  };
  const object = (...body: (string | Bytes)[]) => {
    offsets.push(size);
    add(offsets.length + " 0 obj\n");
    body.forEach(add);
    add("\nendobj\n");
  };
  const page = "q 841.89 0 0 595.28 0 0 cm /I Do Q",
    hex = [...("\ufeff" + title)]
      .join("")
      .split("")
      .map((ch) => ch.charCodeAt(0).toString(16).padStart(4, "0"))
      .join("");
  add("%PDF-1.4\n");
  object("<</Type/Catalog/Pages 2 0 R>>");
  object("<</Type/Pages/Kids[3 0 R]/Count 1>>");
  object(
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 841.89 595.28]/Contents 4 0 R/Resources<</XObject<</I 5 0 R>>>>>>",
  );
  object(`<</Length ${page.length}>>stream\n${page}\nendstream`);
  object(
    `<</Type/XObject/Subtype/Image/Width ${width}/Height ${height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpeg.length}>>stream\n`,
    jpeg,
    "\nendstream",
  );
  object(`<</Title<${hex}>/Producer(Lemmahop)>>`);
  const start = size;
  add(
    `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n` +
      offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join(""),
  );
  add(
    `trailer<</Size ${offsets.length + 1}/Root 1 0 R/Info 6 0 R>>\nstartxref\n${start}\n%%EOF\n`,
  );
  return new Blob(parts, { type: "application/pdf" });
}
const picture = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob>((done, fail) =>
    canvas.toBlob(
      (b) => (b ? done(b) : fail(Error("The picture could not be made."))),
      type,
      0.93,
    ),
  );
type Kind = "pdf" | "png";
async function save(blob: Blob, name: string, kind: Kind) {
  if (window.__TAURI__?.core?.invoke) {
    const url = await new Promise<string>((done, fail) => {
      const reader = new FileReader();
      reader.onload = () => done(reader.result as string);
      reader.onerror = () => fail(reader.error);
      reader.readAsDataURL(blob);
    });
    return tr`Saved to ${await window.__TAURI__.core.invoke("export_certificate", { name, kind, data: url.slice(url.indexOf(",") + 1) })}`;
  }
  const link = h("a", { href: URL.createObjectURL(blob) });
  link.download = name.replace(/[^\p{L}\p{N} _-]/gu, "") + "." + kind;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  return "Saved to your downloads.";
}

// --- the window -------------------------------------------------------------------------
function open(id: string) {
  settle(id);
  const c = Courses.get(id);
  if (!c?.certificate) return;
  const f = facts(c),
    last = Courses.all()
      .map((x) => (x.certificate?.name ? x.certificate : null))
      .filter(Boolean)
      .sort((a, b) => b.time - a.time)[0],
    look: Look = {
      name: c.certificate.name ?? last?.name ?? "",
      show: c.certificate.show ?? ["days", "recalls", "now", "project"],
    },
    canvas = h("canvas", { role: "img" }),
    note = h("p", { role: "status" }),
    name = h("input", {
      value: look.name,
      maxLength: 60,
      autocomplete: "name",
      placeholder: "Your name",
    });
  function paint() {
    draw(canvas, f, look, 1.4);
    canvas.setAttribute(
      "aria-label",
      tr`Certificate of Completion for ${f.course}${look.name ? tr`, awarded to ${look.name}` : ""}, ${day(f.time)}. ${count(f.skills.length, "skill")}: ${f.skills.map((s) => s.name).join(", ")}${f.project && look.show.includes("project") ? tr`. With the project ${f.project}` : ""}`,
    );
  }
  // Saved with every choice, so nothing is lost when the app is closed.
  function keep() {
    const now = Courses.get(id)?.certificate;
    if (
      now &&
      (now.name !== look.name || String(now.show) !== String(look.show))
    )
      Courses.update(id, (x) => ({
        ...x,
        certificate: { ...x.certificate!, ...look },
      }));
  }
  let timer: number | undefined;
  name.onchange = keep;
  name.oninput = () => {
    look.name = name.value.trim();
    clearTimeout(timer);
    timer = setTimeout(paint, 120);
  };
  const choices = [
    ...f.stats,
    f.project && { id: "project", label: "Your project" },
  ]
    .filter(Boolean)
    .map((s) =>
      h(
        "label",
        h("input", {
          type: "checkbox",
          checked: look.show.includes(s.id),
          onchange(e) {
            look.show = e.target.checked
              ? [...look.show, s.id]
              : look.show.filter((x) => x !== s.id);
            paint();
            keep();
          },
        }),
        " " + s.label,
      ),
    );
  const formats = [
    ["pdf", "Save as PDF", ".primary"],
    ["png", "Save as image", ""],
  ] as const;
  const buttons = formats.map(([kind, label, look2]) =>
    h(`button${look2}`, { type: "button", onclick: () => write(kind) }, label),
  );
  async function write(kind: Kind) {
    for (const b of buttons) b.disabled = true;
    note.textContent = tr("Saving …");
    try {
      const big = h("canvas"),
        title = tr`Certificate ${f.course}`;
      draw(big, f, look, 2.5);
      const image = await picture(
        big,
        kind === "pdf" ? "image/jpeg" : "image/png",
      );
      const file =
        kind === "pdf"
          ? pdf(
              new Uint8Array(await image.arrayBuffer()),
              big.width,
              big.height,
              title,
            )
          : image;
      note.textContent = tr(await save(file, title, kind));
    } catch (e) {
      note.textContent = tr`Could not save it. ${String((e as Error).message || e)}`;
    } finally {
      for (const b of buttons) b.disabled = false;
    }
  }
  const p = progress(c),
    sealBox = h(
      "div.sealBox",
      h("strong", f.seal ? "Remembered" : "Next: the “Remembered” seal"),
      h(
        "p",
        f.seal
          ? "A month after learning it, you still knew it."
          : tr`Recall ${p.need === f.skills.length ? "every skill" : tr`${p.need} of the ${f.skills.length} skills`} from memory a month after learning it. ${p.ripe.length || p.kept ? tr`${p.kept} of ${p.need} so far.` : tr`The first one counts from ${day(p.from)}.`}`,
      ),
      !f.seal &&
        p.ripe.length > 0 &&
        h(
          "button",
          {
            type: "button",
            onclick() {
              dialog.close();
              App.go("lesson", {
                recall: p.ripe
                  .slice(0, 12)
                  .map((lesson) => ({ course: id, lesson })),
                back: id,
              });
            },
          },
          tr`Recall ${count(Math.min(12, p.ripe.length), "skill")} now`,
        ),
    );
  const dialog: HTMLDialogElement = h(
    "dialog#certificate",
    { "aria-label": tr`Certificate for ${f.course}` },
    h(
      "header",
      h("h2", "Your certificate"),
      h(
        "button.quiet.icon",
        { "aria-label": "Close", onclick: () => dialog.close() },
        icon("close"),
      ),
    ),
    canvas,
    !Project.of(c) &&
      h(
        "p",
        "What will you make with it? ",
        h(
          "button.link",
          {
            onclick() {
              dialog.close();
              App.go("project", { course: id });
            },
          },
          "Start a project of your own",
        ),
      ),
    h(
      "div.choices",
      h("label.field", "Name on the certificate", name),
      h("fieldset", h("legend", "Show"), choices),
    ),
    h("div.actions", buttons),
    note,
    sealBox,
  );
  dialog.onclose = () => {
    clearTimeout(timer);
    dialog.remove();
    keep();
  };
  document.body.append(dialog);
  paint();
  dialog.showModal();
  // The canvas has to wait for its letters, for example a name with ł or ő.
  const words = JSON.stringify([f.paths, f.course, f.project, look.name]);
  Promise.all(
    [`400 20px ${serif}`, `400 20px ${sans}`, `650 20px ${sans}`].map((x) =>
      document.fonts.load(x, words + "0123456789 Certificate"),
    ),
  )
    .then(() => canvas.isConnected && paint())
    .catch(() => {});
}
export const Certificate = {
  has,
  complete,
  completed,
  day,
  issue,
  progress,
  settle,
  facts,
  remembered,
  open,
};
