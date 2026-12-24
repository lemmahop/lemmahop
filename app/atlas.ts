// The course map. One island is one path, one stone is one lesson.
//   planned path  → a pencil sketch on the water
//   written path  → a real island, dry until something is learned there
//   learned lesson → the land around its stone turns green for good
//   learned idea  → a plant whose size shows how long the idea will last
//   due idea      → the same plant with amber leaves
// Layout is a pure function of the course, so islands never move when you learn.
import { Flora, type Palette } from "./flora.ts";
import { showMath } from "./math.ts";
import { Scenes } from "./scenes.ts";
import { Words, tr } from "./words.ts";
import type { Light, Scene } from "./types.ts";

type Point = [number, number];
type Biome = keyof Palette["ground"];
const F = Flora,
  STEP = 168,
  RISE = 58,
  MARGIN = 128,
  RY = 188,
  GAP = 150;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// What course.ts tells about a lesson and a path.
export interface Stop {
  id: string;
  name: string;
  stage: number;
  status: string;
  scene?: Scene;
  due?: boolean;
  next?: boolean;
  planned?: boolean;
}
export interface MapPath {
  id: string;
  name: string;
  stops: Stop[];
  parent?: string;
  biome?: string;
  note?: string;
  // Not written yet, so it is only drawn with a pencil. Darker while it is being written.
  sketch?: boolean;
  writing?: boolean;
}
export interface MapModel {
  id: string;
  paths: MapPath[];
}
interface Spot {
  x: number;
  y: number;
}
interface Stone extends Spot {
  stop: Stop;
}
interface Island extends MapPath, Spot {
  rx: number;
  ry: number;
  // Its path runs from right to left.
  back: boolean;
  points: Stone[];
}
interface Layout {
  islands: Island[];
  links: { from: Stone; to: Stone; branch: boolean }[];
  box: { x0: number; x1: number; y0: number; y1: number };
}
interface Camera extends Spot {
  z: number;
}

// --- layout -----------------------------------------------------------
// Paths flow like text in alternating directions, so the end of a row is
// always next to the start of the following one.
function layout(paths: MapPath[]): Layout {
  const islands = paths.map((path) => {
    const n = Math.max(1, path.stops.length);
    return {
      ...path,
      rx: ((n - 1) * STEP) / 2 + MARGIN,
      ry: n < 2 ? 150 : RY,
    } as Island;
  });
  const total = islands.reduce((sum, i) => sum + i.rx * 2 + GAP, 0);
  const width = Math.max(1150, Math.sqrt(total * (RY * 2 + GAP) * 1.75));
  const rows: { size: number; list: Island[] }[] = [];
  for (const island of islands) {
    const row = rows.at(-1),
      size = island.rx * 2 + GAP;
    if (!row || row.size + size > width + GAP)
      rows.push({ size, list: [island] });
    else {
      row.size += size;
      row.list.push(island);
    }
  }
  const widest = Math.max(0, ...rows.map((r) => r.size));
  let y = 0;
  for (const [i, row] of rows.entries()) {
    const back = i % 2 === 1;
    // A short last row starts where the previous row ended.
    let x = 0;
    for (const [k, island] of row.list.entries()) {
      const jitter = F.random(island.id + "/place");
      const centre = x + island.rx;
      island.x = back ? widest - GAP - centre : centre;
      island.y = y + (jitter() - 0.5) * 44 + (k % 2 ? 26 : -14);
      island.back = back;
      x += island.rx * 2 + GAP;
      const n = island.stops.length,
        sign = back ? -1 : 1;
      island.points = island.stops.map((stop, j) => ({
        stop,
        x: island.x + sign * ((j - (n - 1) / 2) * STEP),
        y: island.y + (n < 2 ? 12 : (j % 2 ? -RISE : RISE) * 0.86 + 14),
      }));
    }
    y += RY * 2 + GAP * 0.86;
  }
  // Stones across the water: from the end of one path to the next, or from
  // the lesson that a side path grew out of.
  const at = new Map(
    islands.flatMap((i) => i.points.map((p) => [p.stop.id, p])),
  );
  const links: Layout["links"] = [];
  islands.forEach((island, i) => {
    const from = at.get(island.parent ?? "") || islands[i - 1]?.points.at(-1);
    if (from && island.points[0])
      links.push({
        from,
        to: island.points[0],
        branch:
          !!at.get(island.parent ?? "") &&
          from !== islands[i - 1]?.points.at(-1),
      });
  });
  const box = islands.reduce(
    (b, i) => ({
      x0: Math.min(b.x0, i.x - i.rx),
      x1: Math.max(b.x1, i.x + i.rx),
      y0: Math.min(b.y0, i.y - i.ry - 60),
      y1: Math.max(b.y1, i.y + i.ry + 30),
    }),
    { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity },
  );
  return { islands, links, box };
}

// --- painting ---------------------------------------------------------
function trail(island: Island): Point[] {
  const s = island.back ? -1 : 1,
    pts = island.points.map((p): Point => [p.x - island.x, p.y - island.y + 8]);
  if (!pts.length) return [];
  const [a, z] = [pts[0], pts.at(-1)!];
  return [
    [-s * (island.rx - 12), a[1] * 0.5 + 12],
    ...pts,
    [s * (island.rx - 12), z[1] * 0.5 + 12],
  ];
}
function sketch(g: CanvasRenderingContext2D, island: Island, theme: Light) {
  const p = F.light(theme),
    r = F.random(island.id),
    coast = F.coast(island.rx, island.ry, island.id);
  g.save();
  g.lineCap = "round";
  g.strokeStyle = p.sketch;
  g.globalAlpha = island.writing ? 0.95 : 0.6;
  g.setLineDash([9, 8]);
  F.shape(
    g,
    F.smooth(coast),
    theme === "day" ? "#ffffff30" : "#ffffff08",
    p.sketch,
    2.4,
  );
  g.globalAlpha *= 0.45;
  F.shape(g, F.smooth(F.scaled(coast, 1.06, 0, 8)), null, p.sketch, 1.4);
  g.setLineDash([]);
  g.globalAlpha *= 1.7;
  for (let i = 0; i < 9 + island.stops.length * 2; i++) {
    const a = r() * Math.PI * 2,
      d = 0.35 + r() * 0.48,
      x = Math.cos(a) * island.rx * d,
      y = Math.sin(a) * island.ry * d;
    if (
      island.points.some(
        (q) => Math.hypot(q.x - island.x - x, (q.y - island.y - y) * 1.3) < 62,
      )
    )
      continue;
    F.shape(
      g,
      r() < 0.6
        ? `M${x} ${y}v-9M${x - 11} ${y - 8}L${x} ${y - 34}L${x + 11} ${y - 8}Z`
        : `M${x} ${y}v-12M${x} ${y - 12}m-11 -9a11 11 0 1 0 22 0a11 11 0 1 0 -22 0`,
      null,
      p.sketch,
      1.7,
    );
  }
  g.setLineDash([2, 11]);
  F.shape(g, F.smooth(trail(island), false), null, p.sketch, 3.4);
  g.setLineDash([]);
  for (const q of island.points)
    F.shape(
      g,
      `M${q.x - island.x - 25} ${q.y - island.y + 8}a25 13 0 1 0 50 0a25 13 0 1 0 -50 0`,
      theme === "day" ? "#e7f4f1" : "#17303a",
      p.sketch,
      2,
    );
  g.restore();
}
// The green part of an island. Every lesson owns the land up to the middle
// between it and its neighbours, so the green is as wide as the progress.
function meadow(island: Island) {
  const known = island.points.map((q) => q.stop.stage > 0),
    s = island.back ? -1 : 1,
    // The borders lean with the trail and wave a little.
    borders = island.points.slice(1).map((b, i) => {
      const a = island.points[i],
        r = F.random(island.id + "/border" + i),
        [u, v] = [r() * 7, r() * 7],
        lean = (-0.55 * (b.y - a.y)) / (b.x - a.x),
        mx = (a.x + b.x) / 2 - island.x,
        my = (a.y + b.y) / 2 - island.y;
      return (y: number) =>
        mx +
        lean * (y - my) +
        11 * Math.sin(y / 33 + u) +
        5 * Math.sin(y / 12 + v);
    });
  const whole = known.length > 0 && known.every(Boolean),
    far = island.rx * 1.5,
    high = island.ry * 1.5,
    area = new Path2D();
  known.forEach((yes, i) => {
    if (!yes || known[i - 1]) return;
    let k = i;
    while (known[k + 1]) k++;
    const left = i ? borders[i - 1] : () => -s * far,
      right = k < borders.length ? borders[k] : () => s * far,
      edge: Point[] = [];
    for (let y = -high; y <= high; y += 9) edge.push([left(y), y]);
    for (let y = high; y >= -high; y -= 9) edge.push([right(y), y]);
    edge.forEach(([x, y], n) => (n ? area.lineTo(x, y) : area.moveTo(x, y)));
    area.closePath();
  });
  return {
    area,
    some: known.some(Boolean),
    whole,
    has: (x: number, y: number) =>
      known[borders.filter((b) => s * (x - b(y)) > 0).length],
  };
}
type Meadow = ReturnType<typeof meadow>;
function ground(
  g: CanvasRenderingContext2D,
  island: Island,
  theme: Light,
  green: Meadow,
) {
  const p = F.light(theme),
    tones = p.ground[island.biome as Biome] || p.ground.woodland,
    coast = F.coast(island.rx, island.ry, island.id),
    body = F.smooth(coast),
    r = F.random(island.id + "/ground");
  for (const [k, a] of [
    [1.13, 0.1],
    [1.085, 0.2],
    [1.04, 0.36],
  ]) {
    g.globalAlpha = a;
    F.shape(
      g,
      F.smooth(F.scaled(coast, k, 0, 15)),
      k < 1.05 ? p.shoal : null,
      p.shoal,
      2,
    );
  }
  g.globalAlpha = 0.34;
  F.shape(g, F.smooth(F.scaled(coast, 1.005, 0, 31)), p.shadow);
  g.globalAlpha = 1;
  F.shape(g, F.smooth(F.scaled(coast, 1, 0, 20)), p.cliff[1]);
  F.shape(g, F.smooth(F.scaled(coast, 1, 0, 11)), p.cliff[0]);
  g.save();
  g.clip(body);
  const top = F.smooth(F.scaled(coast, 0.985, 0, -9)),
    way = F.smooth(trail(island), false),
    patches = Array.from({ length: 6 }, () => [
      (r() - 0.5) * island.rx * 1.7,
      (r() - 0.6) * island.ry * 1.3,
      60 + r() * 95,
      24 + r() * 34,
      (r() - 0.5) * 0.5,
    ]);
  g.lineCap = "round";
  const land = ([rim, middle, bright]: readonly string[]) => {
    F.shape(g, body, rim);
    F.shape(g, top, middle);
    g.globalAlpha = 0.2;
    for (const [x, y, a, b, turn] of patches)
      F.oval(g, x, y, a, b, bright, turn);
    g.globalAlpha = 1;
  };
  if (!green.whole) {
    land(p.dry);
    g.globalAlpha = 0.75;
    for (let i = 0; i < (island.rx * island.ry) / 1500; i++) {
      const a = r() * Math.PI * 2,
        d = Math.sqrt(r()) * 0.92;
      F.crack(
        g,
        Math.cos(a) * island.rx * d,
        Math.sin(a) * island.ry * d - 6,
        0.55 + r() * 0.6,
        r() * 7,
        p.dry[0],
      );
    }
    g.globalAlpha = 1;
    F.shape(g, way, null, p.dry[0], 25);
  }
  if (green.some) {
    g.save();
    // Young grass reaches a little further than the meadow.
    g.globalAlpha = 0.5;
    if (!green.whole) F.shape(g, green.area, null, tones[1], 22);
    g.globalAlpha = 1;
    g.clip(green.area);
    land(tones);
    F.shape(g, way, null, tones[0], 25);
    g.restore();
  }
  F.shape(g, way, null, p.trail[1], 18);
  F.shape(g, way, null, p.trail[0], 12.5);
  g.setLineDash([1, 17]);
  g.globalAlpha = 0.5;
  F.shape(g, way, null, p.trail[1], 4);
  g.setLineDash([]);
  g.globalAlpha = 1;
  g.restore();
}
interface Item extends Partial<Spot> {
  y: number;
  draw(g: CanvasRenderingContext2D): void;
  // Lies on the ground, so it is painted before everything that stands.
  flat?: boolean;
}
// Scenery in a fixed order. Each piece has a threshold: a few bare trees on dry
// land, more and with leaves where it is green, all of them on a learned path.
// So an island only ever fills up, and nothing already planted disappears.
function scenery(island: Island, theme: Light, green: Meadow) {
  const p = F.light(theme),
    r = F.random(island.id + "/scenery"),
    woods: Point[] = [],
    way = trail(island),
    items: Item[] = [],
    tones = p.ground[island.biome as Biome] || p.ground.woodland,
    kinds = {
      woodland: ["oak", "pine", "birch"],
      alpine: ["pine", "pine", "birch"],
      autumn: ["birch", "cherry", "pine"],
      marsh: ["willow", "oak", "pine"],
    }[island.biome as Biome] || ["oak", "pine", "birch"];
  const near = (x: number, y: number) => {
    for (let i = 0; i < way.length - 1; i++) {
      const [ax, ay] = way[i],
        [bx, by] = way[i + 1],
        dx = bx - ax,
        dy = by - ay,
        t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1);
      if (Math.hypot(x - ax - t * dx, (y - ay - t * dy) * 1.2) < 34)
        return true;
    }
    return island.points.some((q) => {
      const dx = x - (q.x - island.x),
        dy = y - (q.y - island.y);
      return Math.abs(dx) < 82 && dy > -58 && dy < 62;
    });
  };
  const count = Math.round((island.rx * island.ry) / 640);
  for (let i = 0; i < count; i++) {
    const a = r() * Math.PI * 2,
      d = Math.sqrt(r()) * 0.9,
      x = Math.cos(a) * island.rx * d,
      y = Math.sin(a) * island.ry * d * 0.94,
      roll = r(),
      need = r(),
      size = r(),
      pick = r();
    if (near(x, y)) continue;
    const alive = green.has(x, y),
      fill = green.whole ? 1 : alive ? 0.78 : 0.36,
      crowd = woods.some(([a, b]) => Math.hypot(a - x, (b - y) * 1.6) < 40);
    if (roll < 0.36 && !crowd && y < island.ry * 0.72) {
      const kind = kinds[Math.floor(pick * kinds.length)];
      // Keeps its place before it grows, so it never pushes another one out.
      woods.push([x, y]);
      if (need < fill)
        items.push({
          x,
          y,
          draw: (g: CanvasRenderingContext2D) =>
            F.at(g, x, y, 1, () =>
              alive
                ? F.tree(g, kind, 0.5 + size * 0.34, F.leaves(p, kind), p.trunk)
                : F.bare(g, kind, 0.5 + size * 0.3, p.bark),
            ),
        });
    } else if (roll < 0.48 && need < fill)
      items.push({
        x,
        y,
        draw: (g: CanvasRenderingContext2D) =>
          alive
            ? F.bush(
                g,
                x,
                y,
                0.75 + size * 0.5,
                p.leaf[pick < 0.7 ? "green" : "lime"],
              )
            : F.twigs(g, x, y, 0.8 + size * 0.5, p.bark),
      });
    else if (roll < 0.54)
      items.push({
        x,
        y,
        draw: (g: CanvasRenderingContext2D) =>
          F.rock(g, x, y, 0.55 + size * 0.5, theme),
      });
    else if (roll < 0.62 && alive && island.biome === "marsh")
      items.push({
        x,
        y,
        draw: (g: CanvasRenderingContext2D) =>
          F.reeds(g, x, y, 0.7 + size * 0.4, p.leaf.green),
      });
    else if (roll < 0.74 && alive && need < fill)
      items.push({
        x,
        y,
        draw: (g: CanvasRenderingContext2D) =>
          F.flower(
            g,
            x,
            y,
            ["#ffb0cf", "#fff6dc", "#b9a2ff", "#ffd27a"][Math.floor(pick * 4)],
            1 + size * 0.4,
          ),
      });
    else
      items.push({
        x,
        y,
        flat: true,
        draw: (g: CanvasRenderingContext2D) =>
          F.tuft(g, x, y, alive ? tones[2] : p.straw, 0.8 + size * 0.6),
      });
  }
  if (green.whole)
    for (let i = 0; i < 4 + island.stops.length * 2; i++) {
      const x = (r() - 0.5) * island.rx * 1.6,
        y = (r() - 0.62) * island.ry * 1.25,
        pick = r();
      items.push({ y: 1e4, draw: (g) => F.spark(g, x, y, pick, theme) });
    }
  return items;
}
// In colour once it is learned or next, before that a figure of sand.
function landmark(g: CanvasRenderingContext2D, stop: Stop, theme: Light) {
  g.save();
  g.translate(-44, -86);
  g.scale(0.88, 0.88);
  if (stop.stage > 0 || stop.next) Scenes.paint(g, stop.scene!);
  else {
    const pad = 12,
      side = 100 + pad * 2,
      k = g.getTransform().a,
      c = document.createElement("canvas");
    c.width = c.height = Math.ceil(side * k);
    const q = c.getContext("2d")!;
    q.scale(k, k);
    q.translate(pad, pad);
    Scenes.paint(q, stop.scene!);
    q.globalCompositeOperation = "source-atop";
    q.globalAlpha = 0.66;
    q.fillStyle = F.light(theme).dry[2];
    q.fillRect(-pad, -pad, side, side);
    g.drawImage(c, -pad, -pad, c.width / k, c.height / k);
  }
  g.restore();
}
// `without` leaves out one plant that is currently growing on screen.
function paint(
  g: CanvasRenderingContext2D,
  island: Island,
  theme: Light,
  without = "",
) {
  if (island.sketch) return sketch(g, island, theme);
  const p = F.light(theme),
    green = meadow(island),
    items = scenery(island, theme, green);
  ground(g, island, theme, green);
  for (const item of items) if (item.flat) item.draw(g);
  for (const q of island.points) {
    const x = q.x - island.x,
      y = q.y - island.y,
      s = q.stop;
    items.push({
      y: y - 6,
      draw: (g) => {
        if (s.id !== without)
          F.at(g, x - 62, y - 4, 0.86, () =>
            F.plant(g, s.id, s.stage, s.due, theme),
          );
      },
    });
    items.push({
      y: y + 8,
      draw: (g) => {
        if (s.next || s.due)
          F.halo(
            g,
            x,
            y - 26,
            84,
            s.due ? "#ffb454" : p.glow,
            s.next && !s.due ? 0.5 : 0.36,
          );
        F.stone(g, x, y + 8, 37, theme, s.stage > 0 && !s.due ? 0.85 : 0);
        if (s.due)
          F.shape(
            g,
            `M${x - 35} ${y + 6}a35 18 0 1 0 70 0a35 18 0 1 0 -70 0`,
            null,
            "#ffc46b",
            3,
          );
        F.at(g, x, y, 1, () => landmark(g, s, theme));
      },
    });
  }
  items
    .filter((i) => !i.flat)
    .sort((a, b) => a.y - b.y)
    .forEach((i) => i.draw(g));
}
function stones(g: CanvasRenderingContext2D, layout: Layout, theme: Light) {
  const p = F.light(theme);
  // The name of an island stands above it, so no stone goes there.
  const titled = (x: number, y: number) =>
    layout.islands.some(
      (i) => Math.abs(x - i.x) < 130 && Math.abs(y - (i.y - i.ry - 26)) < 42,
    );
  for (const { from, to, branch } of layout.links) {
    const a = layout.islands.find((i) => i.points.includes(from))!,
      b = layout.islands.find((i) => i.points.includes(to))!;
    const edge = (island: Island, toward: Island) => {
      const angle = Math.atan2(
        (toward.y - island.y) / island.ry,
        (toward.x - island.x) / island.rx,
      );
      return [
        island.x + Math.cos(angle) * (island.rx + 4),
        island.y + Math.sin(angle) * (island.ry + 4) + 10,
      ];
    };
    // Neighbours in a row meet edge to edge, a new row is reached from above.
    const s = edge(a, b),
      e = edge(b, a),
      far = Math.hypot(e[0] - s[0], e[1] - s[1]),
      n = Math.max(2, Math.round(far / 34));
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        bend = Math.sin(t * Math.PI) * (branch ? 24 : 13) * (a.back ? -1 : 1);
      const x =
          s[0] + (e[0] - s[0]) * t + (far ? ((e[1] - s[1]) / far) * bend : 0),
        y = s[1] + (e[1] - s[1]) * t - (far ? ((e[0] - s[0]) / far) * bend : 0);
      if (titled(x, y)) continue;
      if (b.sketch) {
        g.globalAlpha = 0.6;
        F.shape(
          g,
          `M${x - 9} ${y}a9 5 0 1 0 18 0a9 5 0 1 0 -18 0`,
          null,
          p.sketch,
          1.8,
        );
        g.globalAlpha = 1;
      } else F.stone(g, x, y, 11 + (i % 2) * 2, theme, 0);
    }
  }
}
function water(theme: Light) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 480;
  const g = tile.getContext("2d")!,
    p = F.light(theme),
    r = F.random("water");
  g.lineCap = "round";
  for (let i = 0; i < 26; i++) {
    const x = r() * 440 + 10,
      y = r() * 450 + 15,
      w = 9 + r() * 17;
    g.globalAlpha = theme === "day" ? 0.55 : 0.1 + r() * 0.09;
    F.shape(g, `M${x} ${y}q${w / 4} -4 ${w / 2} 0t${w / 2} 0`, null, p.wave, 2);
  }
  return tile;
}

// --- a still picture for course cards ---------------------------------
function preview(canvas: HTMLCanvasElement, path: MapPath, theme: Light) {
  const w = canvas.clientWidth || 260,
    h = canvas.clientHeight || 120,
    ratio = Math.min(2, devicePixelRatio || 1),
    g = canvas.getContext("2d")!;
  canvas.width = w * ratio;
  canvas.height = h * ratio;
  g.scale(ratio, ratio);
  const p = F.light(theme),
    sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, p.water[0]);
  sky.addColorStop(1, p.water[1]);
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  const tile = g.createPattern(water(theme), "repeat");
  g.fillStyle = tile!;
  g.fillRect(0, 0, w, h);
  if (!path) return;
  const { islands } = layout([path]),
    island = islands[0],
    s = Math.min(w / (island.rx * 2 + 70), h / (island.ry * 2 + 96)) * 1.16;
  g.translate(w / 2, h / 2 + 12 * s);
  g.scale(s, s);
  paint(g, island, theme);
}

// --- the interactive map ----------------------------------------------
interface MapOptions {
  open?(stop: Stop): void;
  select?(stop: Stop): void;
  // The size of the card that lies over the map.
  covered?(): { w: number; h: number };
  theme?(): Light;
}
type StopButton = HTMLButtonElement & { point: Stone };
type NameLabel = HTMLDivElement & { island: Island };
function create(
  host: HTMLElement,
  { open, select, covered, theme = () => "dusk" }: MapOptions = {},
) {
  host.classList.add("atlas");
  host.innerHTML =
    '<canvas aria-hidden="true"></canvas><div class="atlasLabels" role="group" aria-label="Lessons"></div>';
  Words.page(host);
  const canvas = host.querySelector("canvas")!,
    labels = host.querySelector<HTMLElement>(".atlasLabels")!,
    g = canvas.getContext("2d")!;
  let plan: Layout = {
      islands: [],
      links: [],
      box: { x0: 0, x1: 1, y0: 0, y1: 1 },
    },
    camera: Camera = { x: 0, y: 0, z: 1 },
    chosen: string | null = null,
    course: string,
    key = "",
    tile: CanvasPattern | null,
    tone: Light,
    frame: number | null = null,
    glide: {
      from: Camera;
      to: Camera;
      start: number;
      time: number;
    } | null = null,
    hop: { path: Spot[]; start: number; time: number } | null = null,
    // A lesson that was just learned. The first time its land turns green as well.
    grow: { id: string; start: number; first: boolean } | null = null,
    veil: HTMLCanvasElement | null = null,
    rabbit: (Spot & { lift?: number }) | null = null,
    blinkAt = 0,
    size = { w: 1, h: 1 },
    buttons = new Map<string, StopButton>(),
    names = new Map<string, NameLabel>(),
    cache = new Map<string, { c: HTMLCanvasElement; w: number; h: number }>();
  const stopAt = (id: string) => {
    for (const island of plan.islands)
      for (const q of island.points) if (q.stop.id === id) return q;
  };
  const visible = (island: Island) => {
    const { x, y, z } = camera;
    return (
      Math.abs(island.x - x) * z < size.w / 2 + (island.rx + 90) * z &&
      Math.abs(island.y - y) * z < size.h / 2 + (island.ry + 150) * z
    );
  };
  // Islands are painted once per zoom band, then moved around as pictures.
  // While a lesson grows there are two: before it was learned and after.
  function picture(island: Island, before = false) {
    const ratio = Math.min(2, devicePixelRatio || 1),
      band = camera.z * ratio > 1.15 ? 2 : camera.z * ratio > 0.55 ? 1 : 0.5,
      without =
        grow?.id && island.points.some((q) => q.stop.id === grow!.id)
          ? grow.id
          : "",
      id = [island.id, band, without, before].join("|");
    let hit = cache.get(id);
    if (!hit) {
      const w = island.rx * 2.5 + 60,
        h = island.ry * 2.5 + 190,
        c = document.createElement("canvas");
      c.width = Math.ceil(w * band);
      c.height = Math.ceil(h * band);
      const q = c.getContext("2d")!;
      q.scale(band, band);
      q.translate(w / 2, island.ry * 1.25 + 120);
      const dry = (stop: Stop): Stop =>
        stop.id === without
          ? { ...stop, stage: 0, due: false, next: true }
          : stop;
      paint(
        q,
        before
          ? {
              ...island,
              stops: island.stops.map(dry),
              points: island.points.map((p) => ({ ...p, stop: dry(p.stop) })),
            }
          : island,
        tone,
        without,
      );
      hit = { c, w, h };
      if (cache.size > 26) cache.delete(cache.keys().next().value!);
    } else cache.delete(id);
    cache.set(id, hit);
    return hit;
  }
  // The new green runs outwards from its stone and leaves a soft edge.
  function spread(island: Island, from: Stone, t: number) {
    const old = picture(island, true),
      { c, w, h } = picture(island),
      k = c.width / w,
      x = island.x - w / 2,
      y = island.y - island.ry * 1.25 - 120,
      all = island.stops.every((s) => s.stage > 0),
      reach = (all ? island.rx * 2 + 60 : 330) * (1 - (1 - t) ** 2);
    g.drawImage(old.c, x, y, w, h);
    if (t <= 0) return;
    // Only the part that the green has reached so far, in pixels of the picture.
    const cx = (from.x - x) * k,
      cy = (from.y - y) * k,
      left = Math.max(0, Math.floor(cx - reach * k)),
      top = Math.max(0, Math.floor(cy - reach * k * 0.8)),
      wide = Math.min(c.width, Math.ceil(cx + reach * k)) - left,
      high = Math.min(c.height, Math.ceil(cy + reach * k * 0.8)) - top;
    if (wide < 1 || high < 1) return;
    veil ??= document.createElement("canvas");
    veil.width = wide;
    veil.height = high;
    const v = veil.getContext("2d")!;
    v.drawImage(c, -left, -top);
    v.globalCompositeOperation = "destination-in";
    v.setTransform(k, 0, 0, k * 0.8, cx - left, cy - top);
    const edge = v.createRadialGradient(0, 0, reach * 0.72, 0, 0, reach);
    edge.addColorStop(0, "#000f");
    edge.addColorStop(1, "#0000");
    v.fillStyle = edge;
    v.fillRect(-reach, -reach, reach * 2, reach * 2);
    g.drawImage(veil, x + left / k, y + top / k, wide / k, high / k);
    const p = F.light(tone),
      r = F.random(from.stop.id + "/spread");
    for (let i = 0; i < 46; i++) {
      const a = r() * Math.PI * 2,
        d = reach * (0.78 + r() * 0.22),
        dx = from.x + Math.cos(a) * d,
        dy = from.y + Math.sin(a) * d * 0.8,
        rise = r() * 26 * t;
      if (
        Math.hypot((dx - island.x) / island.rx, (dy - island.y) / island.ry) >
        0.92
      )
        continue;
      g.globalAlpha = Math.min(1, 2.4 * (1 - t));
      F.oval(g, dx, dy - rise, 3.2, 3.2, i % 3 ? p.moss : p.glow);
    }
    g.globalAlpha = 1;
  }
  function draw(now = performance.now()) {
    frame = null;
    let busy = false;
    if (glide) {
      const t = clamp((now - glide.start) / glide.time, 0, 1),
        e = 1 - (1 - t) ** 3;
      camera = {
        x: glide.from.x + (glide.to.x - glide.from.x) * e,
        y: glide.from.y + (glide.to.y - glide.from.y) * e,
        z: glide.from.z * (glide.to.z / glide.from.z) ** e,
      };
      if (t === 1) glide = null;
      else busy = true;
    }
    const ratio = Math.min(2, devicePixelRatio || 1),
      p = F.light(tone),
      { x, y, z } = camera;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    const back = g.createLinearGradient(0, 0, 0, size.h);
    back.addColorStop(0, p.water[0]);
    back.addColorStop(1, p.water[1]);
    g.fillStyle = back;
    g.fillRect(0, 0, size.w, size.h);
    const world = () =>
      g.setTransform(
        ratio * z,
        0,
        0,
        ratio * z,
        ratio * (size.w / 2 - x * z),
        ratio * (size.h / 2 - y * z),
      );
    if (z > 0.35) {
      world();
      g.fillStyle = tile!;
      g.fillRect(
        x - size.w / 2 / z,
        y - size.h / 2 / z,
        size.w / z,
        size.h / z,
      );
    }
    world();
    stones(g, plan, tone);
    for (const island of plan.islands) {
      if (!visible(island)) continue;
      const q =
        grow?.first && island.points.find((q) => q.stop.id === grow!.id);
      if (q) {
        spread(island, q, clamp((now - grow!.start) / 1700, 0, 1));
        continue;
      }
      const { c, w, h } = picture(island);
      g.drawImage(c, island.x - w / 2, island.y - island.ry * 1.25 - 120, w, h);
    }
    if (grow) {
      const t = clamp((now - grow.start) / 900, 0, 1),
        q = stopAt(grow.id);
      if (q && now > grow.start) {
        // Overshoot once, then settle.
        const k = t < 1 ? 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2 : 1;
        F.at(g, q.x - 62, q.y - 4, 0.86 * Math.max(0.01, k), () =>
          F.plant(g, q.stop.id, q.stop.stage, q.stop.due, tone),
        );
        const r = F.random(grow.id);
        for (let i = 0; i < 14; i++) {
          const a = r() * Math.PI * 2,
            d = 18 + 74 * t * (0.5 + r() * 0.5);
          g.globalAlpha = (1 - t) * 0.95;
          F.oval(
            g,
            q.x - 62 + Math.cos(a) * d,
            q.y - 44 + Math.sin(a) * d * 0.8 + 26 * t * t,
            3.4,
            3.4,
            i % 3 ? p.glow : p.moss,
          );
        }
        g.globalAlpha = 1;
      }
      if (now < grow.start + (grow.first ? 1700 : 900)) busy = true;
      else {
        grow = null;
        veil = null;
        cache.clear();
        busy = true;
      }
    }
    if (rabbit) {
      let pose: Parameters<typeof F.lemma>[4] = {
        blink: now < blinkAt + 130 && now > blinkAt,
      };
      if (hop) {
        const t = clamp((now - hop.start) / hop.time, 0, 1),
          leg = Math.min(
            hop.path.length - 2,
            Math.floor(t * (hop.path.length - 1)),
          ),
          u = t * (hop.path.length - 1) - leg,
          [a, b] = [hop.path[leg], hop.path[leg + 1]];
        rabbit.x = a.x + (b.x - a.x) * u;
        rabbit.y = a.y + (b.y - a.y) * u;
        rabbit.lift = Math.sin(u * Math.PI) * 34;
        pose = {
          squash: u < 0.12 || u > 0.88 ? 0.8 : -0.7,
          ears: 0.28 * Math.sign(b.x - a.x || 1),
          turn: Math.sign(b.x - a.x),
        };
        if (t === 1) {
          hop = null;
          rabbit.lift = 0;
        }
        busy = true;
      }
      F.lemma(g, rabbit.x + 38, rabbit.y + 21 - (rabbit.lift || 0), 0.74, pose);
    }
    place();
    if (busy) request();
  }
  function request() {
    if (!frame && host.isConnected) frame = requestAnimationFrame(draw);
  }
  function place() {
    const { x, y, z } = camera,
      near = z > 0.52;
    labels.classList.toggle("far", !near);
    for (const [id, b] of buttons) {
      const q = b.point,
        sx = size.w / 2 + (q.x - x) * z,
        sy = size.h / 2 + (q.y + 30 - y) * z,
        show = sx > -130 && sx < size.w + 130 && sy > -90 && sy < size.h + 60;
      b.style.visibility = show ? "" : "hidden";
      if (show)
        b.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) translate(-50%,0)`;
    }
    for (const [, n] of names) {
      const sx = size.w / 2 + (n.island.x - x) * z,
        sy =
          size.h / 2 +
          (n.island.y - n.island.ry - 22 - y) * z -
          (n.island.note ? 12 : 4);
      n.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) translate(-50%,-50%)`;
    }
  }
  function move(part: Partial<Camera>, time = 420) {
    const to = { ...camera, ...part };
    if (reduced() || !time) {
      camera = to;
      glide = null;
    } else glide = { from: { ...camera }, to, start: performance.now(), time };
    request();
  }
  function bounds() {
    const { x0, x1, y0, y1 } = plan.box,
      // The buttons above the map would cover the name of the first path.
      bar = Math.min(64, size.h / 6),
      z = clamp(
        Math.min(size.w / (x1 - x0 + 120), (size.h - bar) / (y1 - y0 + 150)),
        0.16,
        1.05,
      );
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 - bar / 2 / z, z };
  }
  const fit = (time: number) => move(bounds(), time);
  function zoom(k: number, cx = size.w / 2, cy = size.h / 2, time = 0) {
    const from = glide?.to || camera,
      z = clamp(from.z * k, Math.min(0.3, bounds().z), 1.6),
      wx = from.x + (cx - size.w / 2) / from.z,
      wy = from.y + (cy - size.h / 2) / from.z;
    move(
      { z, x: wx - (cx - size.w / 2) / z, y: wy - (cy - size.h / 2) / z },
      time,
    );
  }
  function home(point: Stone, animate = true) {
    const order = plan.islands.flatMap((i) => i.points);
    if (!rabbit || !animate || reduced()) {
      rabbit = { x: point.x, y: point.y };
      hop = null;
      return request();
    }
    const a = order.findIndex((q) => q.x === rabbit!.x && q.y === rabbit!.y),
      b = order.indexOf(point);
    if (a === b) return;
    const step = b > a ? 1 : -1,
      path: Spot[] = [{ x: rabbit.x, y: rabbit.y }];
    if (a >= 0 && Math.abs(b - a) <= 4)
      for (let i = a + step; i !== b; i += step) path.push(order[i]);
    path.push({ x: point.x, y: point.y });
    hop = {
      path,
      start: performance.now(),
      time: Math.min(760, 330 * (path.length - 1)),
    };
    request();
  }
  function choose(
    id: string,
    {
      quiet = false,
      pan = true,
      time,
    }: { quiet?: boolean; pan?: boolean; time?: number } = {},
  ) {
    const q = stopAt(id);
    if (!q) return;
    chosen = id;
    for (const [k, b] of buttons)
      b.setAttribute("aria-pressed", String(k === id));
    home(q, !quiet);
    select?.(q.stop);
    // The card in the corner must not hide the lesson it describes.
    const box = covered?.() || { w: 0, h: 0 },
      hidden = (c: Camera) =>
        size.w / 2 + (q.x - c.x) * c.z < box.w + 90 &&
        size.h / 2 + (q.y - c.y) * c.z > size.h - box.h - 112,
      clear = (c: Camera) => {
        if (!hidden(c)) return c;
        const lift =
            c.y +
            (size.h / 2 + (q.y - c.y) * c.z - (size.h - box.h - 112)) / c.z,
          aside = c.x - (box.w + 120 - size.w / 2 - (q.x - c.x) * c.z) / c.z;
        // A low screen has no room above the card, so go beside it.
        const above = size.h - box.h - 112 > 110 || box.w + 200 > size.w;
        return above && (lift - c.y) * c.z < 260
          ? { ...c, y: lift }
          : { ...c, x: aside };
      };
    if (!pan) {
      const now = glide?.to || camera;
      if (hidden(now)) move(clear(now), quiet ? 0 : time);
    } else {
      const z = clamp(camera.z, 0.82, 1.15);
      // Stay with the island, so there is no half screen of open water.
      const island = plan.islands.find((i) => i.points.includes(q))!,
        room = Math.max(0, island.rx + 90 - size.w / 2 / z);
      move(
        clear({
          x: clamp(q.x, island.x - room, island.x + room),
          y: q.y + (size.w < 720 ? 90 : 30) / z,
          z,
        }),
        quiet ? 0 : time,
      );
    }
  }
  function resize() {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (!w || !h || (w === size.w && h === size.h)) return;
    size = { w, h };
    const ratio = Math.min(2, devicePixelRatio || 1);
    canvas.width = w * ratio;
    canvas.height = h * ratio;
    request();
  }
  new ResizeObserver(resize).observe(host);

  function build() {
    const focus =
      labels.contains(document.activeElement) &&
      (document.activeElement as HTMLElement).dataset.stop;
    labels.replaceChildren();
    buttons.clear();
    names.clear();
    for (const island of plan.islands) {
      const n = document.createElement("div") as NameLabel;
      n.className = "islandName" + (island.sketch ? " sketch" : "");
      n.textContent = island.name;
      if (island.note)
        n.append(
          Object.assign(document.createElement("small"), {
            textContent: tr(island.note),
          }),
        );
      n.island = island;
      names.set(island.id, n);
      labels.append(n);
      for (const q of island.points) {
        const s = q.stop,
          b = document.createElement("button") as StopButton;
        b.className = "stop";
        b.dataset.stop = s.id;
        b.dataset.state = s.due
          ? "due"
          : s.stage > 0
            ? "known"
            : s.next
              ? "next"
              : island.sketch || s.planned
                ? "planned"
                : "ahead";
        if (island.sketch) b.dataset.sketch = "";
        b.setAttribute("aria-pressed", String(s.id === chosen));
        const text = document.createElement("span");
        showMath(text, s.name);
        b.append(text);
        b.setAttribute("aria-label", s.name + " · " + tr(s.status));
        b.point = q;
        b.onclick = () =>
          chosen === s.id && !island.sketch && "armed" in b.dataset
            ? open?.(s)
            : (arm(b), choose(s.id));
        buttons.set(s.id, b);
        labels.append(b);
      }
    }
    if (focus) buttons.get(focus)?.focus({ preventScroll: true });
  }
  // The second click on a selected stop opens it.
  function arm(b: StopButton) {
    for (const other of buttons.values()) delete other.dataset.armed;
    b.dataset.armed = "";
  }
  function show(
    model: MapModel,
    // The lesson to stand on, one that was just learned, whether that was for
    // the first time, and no moving map.
    {
      at,
      celebrate,
      first = false,
      still,
    }: {
      at?: string;
      celebrate?: string;
      first?: boolean;
      still?: boolean;
    } = {},
  ) {
    const next = JSON.stringify([model, theme()]),
      moved = course !== model.id;
    if (tone !== theme()) {
      tone = theme();
      tile = g.createPattern(water(tone), "repeat");
      cache.clear();
    }
    resize();
    if (next !== key) {
      key = next;
      cache.clear();
      plan = layout(model.paths);
      if (chosen && !stopAt(chosen)) chosen = null;
      build();
    }
    course = model.id;
    if (moved) {
      rabbit = null;
      glide = null;
      chosen = null;
      const whole = bounds();
      if (whole.z > 0.62 || !at) camera = whole;
    }
    if (celebrate && stopAt(celebrate) && !reduced())
      grow = { id: celebrate, start: performance.now() + 420, first };
    if (at && (moved || celebrate || !chosen)) {
      const whole = bounds();
      choose(at, {
        quiet: moved && !celebrate,
        pan: !still && (whole.z < 0.72 || !!celebrate),
        time: celebrate ? 700 : 420,
      });
    }
    request();
  }

  // --- pointer, wheel and keyboard ------------------------------------
  const fingers = new Map<number, [number, number]>();
  let drag = { moved: 0 };
  host.addEventListener("pointerdown", (e) => {
    if (e.button || (e.target as Element).closest("button")) return;
    host.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    glide = null;
    drag = { moved: 0 };
    host.classList.add("dragging");
  });
  host.addEventListener("pointermove", (e) => {
    const last = fingers.get(e.pointerId);
    if (!last) return;
    const dx = e.clientX - last[0],
      dy = e.clientY - last[1];
    if (fingers.size === 2) {
      const other = [...fingers].find(([id]) => id !== e.pointerId)![1],
        box = host.getBoundingClientRect(),
        before = Math.hypot(last[0] - other[0], last[1] - other[1]),
        after = Math.hypot(e.clientX - other[0], e.clientY - other[1]);
      if (before > 10)
        zoom(
          after / before,
          (e.clientX + other[0]) / 2 - box.left,
          (e.clientY + other[1]) / 2 - box.top,
        );
    }
    camera.x -= dx / camera.z / fingers.size;
    camera.y -= dy / camera.z / fingers.size;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    const { x0, x1, y0, y1 } = plan.box;
    camera.x = clamp(camera.x, x0 - 100, x1 + 100);
    camera.y = clamp(camera.y, y0 - 100, y1 + 100);
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    request();
  });
  const release = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId)) return;
    if (!fingers.size) host.classList.remove("dragging");
    if (e.type === "pointerup" && drag.moved < 6) {
      // A press on the picture counts as a press on the nearest stop.
      const box = host.getBoundingClientRect(),
        x = camera.x + (e.clientX - box.left - size.w / 2) / camera.z,
        y = camera.y + (e.clientY - box.top - size.h / 2) / camera.z;
      let best: Stone | undefined,
        far = 78;
      for (const island of plan.islands)
        for (const q of island.points) {
          const d = Math.hypot(q.x - x, q.y - 24 - y);
          if (d < far) [best, far] = [q, d];
        }
      if (best) buttons.get(best.stop.id)!.click();
      else {
        const island = plan.islands.find(
          (i) => Math.abs(i.x - x) < i.rx && Math.abs(i.y - y) < i.ry,
        );
        if (island && camera.z < 0.6)
          move({
            x: island.x,
            y: island.y,
            z: clamp(size.w / (island.rx * 2 + 160), 0.7, 1.05),
          });
      }
    }
  };
  host.addEventListener("pointerup", release);
  host.addEventListener("pointercancel", release);
  host.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const box = host.getBoundingClientRect(),
        unit = e.deltaMode === 1 ? 16 : 1;
      // Two fingers on a touchpad pan, a mouse wheel and pinching zoom.
      if (
        !e.ctrlKey &&
        (e.deltaX || (Math.abs(e.deltaY) < 40 && e.deltaMode === 0))
      ) {
        glide = null;
        camera.x += (e.deltaX * unit) / camera.z;
        camera.y += (e.deltaY * unit) / camera.z;
        request();
      } else
        zoom(
          Math.exp((-e.deltaY * unit) / (e.ctrlKey ? 140 : 420)),
          e.clientX - box.left,
          e.clientY - box.top,
        );
    },
    { passive: false },
  );
  function step(d: number) {
    const order = plan.islands.flatMap((i) => i.points),
      i = order.findIndex((q) => q.stop.id === chosen),
      q = order[clamp(i + d, 0, order.length - 1)];
    if (!q) return;
    choose(q.stop.id);
    arm(buttons.get(q.stop.id)!);
    buttons.get(q.stop.id)!.focus({ preventScroll: true });
  }
  host.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const acts: Record<string, () => void> = {
      ArrowRight: () => step(1),
      ArrowDown: () => step(1),
      ArrowLeft: () => step(-1),
      ArrowUp: () => step(-1),
      "+": () => zoom(1.3, undefined, undefined, 200),
      "=": () => zoom(1.3, undefined, undefined, 200),
      "-": () => zoom(1 / 1.3, undefined, undefined, 200),
      0: () => fit(300),
    };
    const act = acts[e.key];
    if (!act) return;
    e.preventDefault();
    act();
  });
  // A blink now and then. No permanent animation loop.
  const life = setInterval(() => {
    if (!host.isConnected) return clearInterval(life);
    if (document.hidden || !host.offsetParent || reduced() || hop) return;
    blinkAt = performance.now();
    request();
    setTimeout(request, 150);
  }, 4300);
  return {
    show,
    choose,
    fit: () => fit(300),
    zoom: (k: number) => zoom(k, undefined, undefined, 200),
    island(id: string) {
      const island = plan.islands.find((i) => i.id === id);
      if (island)
        move({
          x: island.x,
          y: island.y,
          z: clamp(size.w / (island.rx * 2 + 160), 0.5, 1.05),
        });
    },
    chosen: () => chosen,
  };
}
export const Atlas = { create, layout, preview, paint };
