// The drawing kit for the forest. Everything here is pure painting: it takes a
// 2D context and plain numbers, and never reads course data or the DOM.
// Landscape has no outlines. Characters and landmarks keep the ink outline of
// the logo, so the things you can act on stand out from the scenery.
import type { Light, Step } from "./types.ts";

const tau = Math.PI * 2;
function hash(text: string) {
  let h = 2166136261;
  for (const c of String(text)) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  return h >>> 0;
}
function random(seed: string) {
  let a = typeof seed === "number" ? seed >>> 0 : hash(seed);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Fill = string | CanvasGradient | CanvasPattern;
type Point = [number, number];
// Shade, middle and light of one colour.
type Shades = readonly string[];
export type Palette = (typeof lights)[Light];
const ink = "#33264a";
const lights = {
  dusk: {
    water: ["#1a3b45", "#122b35"],
    shoal: "#5fa7a3",
    wave: "#8fd0c4",
    shadow: "#06131a",
    sketch: "#8fb3b1",
    trunk: ["#6b4a45", "#4a3338"],
    trail: ["#d9c08e", "#a88a63"],
    stone: ["#9fb0ab", "#71857f", "#4b5d5a"],
    moss: "#7fc98f",
    glow: "#ffcf7a",
    sky: ["#17233f", "#3b3f6b", "#8a6a86", "#e6a07c"],
    hills: ["#40507a", "#2f4a63", "#21414c"],
    leaf: {
      green: ["#23594b", "#34785c", "#57a374"],
      deep: ["#184a4b", "#256662", "#3f8a7b"],
      lime: ["#3c6a3f", "#5a934f", "#8ec26a"],
      rose: ["#8b4668", "#c06b8b", "#f0a3b4"],
      amber: ["#a4552c", "#dc8a3c", "#ffc766"],
    },
    ground: {
      woodland: ["#2a5f47", "#38795a", "#55a071"],
      alpine: ["#33655c", "#458075", "#6fa895"],
      autumn: ["#46683f", "#5c8350", "#86aa68"],
      marsh: ["#24595a", "#30736f", "#4d9a8d"],
    },
    // Land where nothing is learned yet, the same in every landscape.
    dry: ["#4d4340", "#665a50", "#7d6f60"],
    straw: "#9c8a6c",
    bark: ["#a08d7c", "#77675c"],
    cliff: ["#4a3a46", "#33283a"],
  },
  day: {
    water: ["#bfe3e0", "#a5d3d6"],
    shoal: "#f3fbf2",
    wave: "#ffffff",
    shadow: "#2d5a63",
    sketch: "#5e8a8c",
    trunk: ["#93674f", "#734c3e"],
    trail: ["#f2dfb0", "#cda978"],
    stone: ["#e3e6dc", "#b9c3b8", "#8e9d95"],
    moss: "#6cb36f",
    glow: "#ffd98a",
    sky: ["#9fd3ea", "#c4e6ee", "#e9f3e2", "#fbeecb"],
    hills: ["#a9cfd0", "#8fc1b4", "#74ae95"],
    leaf: {
      green: ["#3a8460", "#55a673", "#8acb8b"],
      deep: ["#2b7468", "#44958a", "#77bfab"],
      lime: ["#6b9a45", "#91bd5a", "#c2dc82"],
      rose: ["#c46a8b", "#e795ac", "#ffc9d3"],
      amber: ["#c9702f", "#ee9d44", "#ffd37a"],
    },
    ground: {
      woodland: ["#6fb57f", "#8acb8b", "#aedd9f"],
      alpine: ["#7fbfa4", "#9dd3b7", "#c2e6cf"],
      autumn: ["#9cbd72", "#b6d287", "#d4e6a9"],
      marsh: ["#68b3a4", "#84c9b8", "#abdecb"],
    },
    dry: ["#c4ad8c", "#dac6a4", "#e9dabd"],
    straw: "#b59b70",
    bark: ["#a3897a", "#836b5f"],
    cliff: ["#a98468", "#8b6756"],
  },
};
const light = (theme: Light) => lights[theme === "day" ? "day" : "dusk"];

// --- primitives -------------------------------------------------------
function oval(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  a: number,
  b: number,
  fill: Fill,
  turn: number = 0,
) {
  g.beginPath();
  g.ellipse(x, y, a, b, turn, 0, tau);
  g.fillStyle = fill;
  g.fill();
}
function shape(
  g: CanvasRenderingContext2D,
  d: string | Path2D,
  fill: Fill | null,
  stroke?: Fill,
  width: number = 1,
) {
  const p = d instanceof Path2D ? d : new Path2D(d);
  if (fill) {
    g.fillStyle = fill;
    g.fill(p);
  }
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = width;
    g.stroke(p);
  }
}
function at(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  draw: () => void,
) {
  g.save();
  g.translate(x, y);
  if (s !== 1) g.scale(s, s);
  draw();
  g.restore();
}
function halo(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  colour: string,
  strength: number = 1,
) {
  const c = g.createRadialGradient(x, y, 0, x, y, r);
  // Fade to the same colour. "transparent" would pass through grey.
  c.addColorStop(0, colour);
  c.addColorStop(1, colour.slice(0, 7) + "00");
  g.save();
  g.globalAlpha *= strength;
  oval(g, x, y, r, r, c);
  g.restore();
}
// A closed curve through every point, so coastlines have no corners.
function smooth(points: readonly Point[], close: boolean = true) {
  const p = new Path2D(),
    n = points.length,
    get = (i: number) =>
      close ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))];
  p.moveTo(points[0][0], points[0][1]);
  for (let i = 0; i < (close ? n : n - 1); i++) {
    const [a, b, c, d] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
    p.bezierCurveTo(
      b[0] + (c[0] - a[0]) / 6,
      b[1] + (c[1] - a[1]) / 6,
      c[0] - (d[0] - b[0]) / 6,
      c[1] - (d[1] - b[1]) / 6,
      c[0],
      c[1],
    );
  }
  if (close) p.closePath();
  return p;
}
function coast(rx: number, ry: number, seed: string) {
  const r = random(seed),
    n = 13,
    phase = r() * tau,
    points: Point[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * tau,
      k =
        1 +
        0.075 * Math.sin(a * 2 + phase) +
        0.05 * Math.sin(a * 3 + phase * 2.3) +
        (r() - 0.5) * 0.09;
    // A squarer ellipse leaves room for a trail near the ends.
    const c = Math.cos(a),
      s = Math.sin(a),
      q = Math.pow(Math.abs(c) ** 2.5 + Math.abs(s) ** 2.5, -1 / 2.5);
    points.push([c * q * rx * k, s * q * ry * k]);
  }
  return points;
}
const scaled = (points: readonly Point[], k: number, dx = 0, dy = 0) =>
  points.map(([x, y]): Point => [x * k + dx, y * k + dy]);

// --- plants -----------------------------------------------------------
function pine(
  g: CanvasRenderingContext2D,
  s: number,
  [shade, mid, tip]: Shades,
  trunk: Shades,
) {
  at(g, 0, 0, s, () => {
    oval(g, 4, 1, 19, 5, "#05111a38");
    shape(g, "M-3 2L-2 -18H2L3 2Z", trunk[1]);
    for (let i = 0; i < 4; i++) {
      const base = -9 - i * 14,
        w = 22 - i * 4,
        top = i === 3 ? base - 26 : base - 30;
      shape(
        g,
        `M0 ${top}C${w * 0.35} ${base - 14} ${w * 0.7} ${base - 4} ${w} ${base}Q${w * 0.5} ${base + 7} 0 ${base + 5}Q${-w * 0.5} ${base + 7} ${-w} ${base}C${-w * 0.7} ${base - 4} ${-w * 0.35} ${base - 14} 0 ${top}Z`,
        mid,
      );
      shape(
        g,
        `M0 ${top}C${w * 0.35} ${base - 14} ${w * 0.7} ${base - 4} ${w} ${base}Q${w * 0.5} ${base + 7} 0 ${base + 5}Q${w * 0.3} ${base - 8} 0 ${top}Z`,
        shade,
      );
      shape(
        g,
        `M${-w * 0.12} ${top + 9}Q${-w * 0.4} ${base - 9} ${-w * 0.78} ${base - 2}Q${-w * 0.42} ${base - 3} ${-w * 0.12} ${top + 9}Z`,
        tip,
      );
    }
  });
}
const crowns = {
  oak: [
    [-20, -44, 19],
    [18, -42, 20],
    [-9, -62, 20],
    [12, -64, 17],
    [0, -46, 22],
  ],
  birch: [
    [0, -40, 14],
    [-6, -54, 14],
    [6, -60, 14],
    [0, -74, 11],
  ],
  cherry: [
    [-23, -46, 16],
    [22, -48, 17],
    [-12, -61, 17],
    [11, -65, 17],
    [0, -48, 18],
  ],
};
function crown(
  g: CanvasRenderingContext2D,
  s: number,
  kind: string,
  [shade, mid, tip]: Shades,
  trunk: Shades,
) {
  const balls = crowns[kind as keyof typeof crowns];
  at(g, 0, 0, s, () => {
    oval(g, 5, 1, 24, 6, "#05111a38");
    if (kind === "birch") {
      shape(g, "M-3.4 2L-2.4 -46H2.4L3.4 2Z", "#e9e6da");
      for (const [x, y] of [
        [-2, -10],
        [0, -19],
        [-2.4, -28],
      ])
        shape(g, `M${x} ${y}h3`, null, "#5d5563", 1.6);
    } else {
      shape(
        g,
        "M-6 2Q-3 -12 -4 -26L-14 -40L-10 -42L-1 -31L10 -44L13 -41L4 -26Q3 -10 6 2Q0 4 -6 2Z",
        trunk[0],
      );
      shape(g, "M1 3Q2 -12 2 -27L11 -42L13 -41L4 -26Q3 -10 6 2Z", trunk[1]);
    }
    for (const [x, y, r] of balls) oval(g, x + 2, y + 4, r, r * 0.95, shade);
    for (const [x, y, r] of balls)
      oval(g, x - 1.5, y - 1.5, r * 0.86, r * 0.8, mid);
    for (const [x, y, r] of balls)
      oval(g, x - r * 0.28, y - r * 0.36, r * 0.42, r * 0.32, tip, -0.5);
  });
}
function willow(
  g: CanvasRenderingContext2D,
  s: number,
  [shade, mid, tip]: Shades,
  trunk: Shades,
) {
  at(g, 0, 0, s, () => {
    oval(g, 4, 1, 26, 6, "#05111a38");
    shape(g, "M-5 2Q-2 -20 -6 -44L6 -46Q3 -20 6 2Z", trunk[0]);
    oval(g, 1, -54, 25, 17, shade);
    oval(g, -2, -58, 22, 13, mid);
    for (let i = -4; i <= 4; i++) {
      const x = i * 6.4,
        len = 40 - Math.abs(i) * 2 + ((i * 7) % 5);
      shape(
        g,
        `M${x} -56Q${x + i * 1.9} ${-46 + len * 0.3} ${x + i * 1.2} ${-54 + len}`,
        null,
        i % 2 ? shade : mid,
        6.5,
      );
    }
    for (const x of [-12, 0, 11])
      shape(g, `M${x} -60Q${x - 2} -44 ${x - 1} -34`, null, tip, 2.6);
  });
}
const species = ["oak", "pine", "birch", "willow", "cherry"];
const speciesOf = (id: string) => species[hash(id) % species.length];
function leaves(p: Palette, kind: string) {
  return kind === "pine"
    ? p.leaf.deep
    : kind === "birch"
      ? p.leaf.lime
      : kind === "cherry"
        ? p.leaf.rose
        : p.leaf.green;
}
function tree(
  g: CanvasRenderingContext2D,
  kind: string,
  s: number,
  colours: Shades,
  trunk: Shades,
) {
  if (kind === "pine") pine(g, s, colours, trunk);
  else if (kind === "willow") willow(g, s, colours, trunk);
  else crown(g, s, kind, colours, trunk);
}
// The same tree before anything is learned around it: only the wood.
const boughs = {
  round: [
    "M0 -24Q-3 -36 -15 -47M-7 -38Q-8 -47 -4 -56M0 -26Q5 -40 15 -48M7 -39Q8 -50 5 -60",
    "M-15 -47L-24 -50M-15 -47L-16 -58M15 -48L25 -50M15 -48L17 -59M-4 -56L-9 -64M5 -60L10 -68M5 -60L1 -68",
  ],
  tall: [
    "M0 -20Q-1 -44 0 -74M0 -30L-11 -40M0 -36L10 -47M0 -50L-9 -60M0 -56L7 -66",
    "M-11 -40L-13 -48M10 -47L12 -56M-9 -60L-9 -67",
  ],
};
function bare(
  g: CanvasRenderingContext2D,
  kind: string,
  s: number,
  [lit, dark]: Shades,
) {
  const [thick, thin] =
    boughs[kind === "pine" || kind === "birch" ? "tall" : "round"];
  at(g, 0, 0, s, () => {
    oval(g, 4, 1, 15, 4, "#05111a30");
    g.lineCap = "round";
    shape(g, "M-6 2Q-2.6 -10 -2.4 -28L2.6 -28Q3 -10 6 2Q0 4 -6 2Z", lit);
    shape(g, "M1.4 3Q1 -12 1 -28L2.6 -28Q3 -10 6 2Z", dark);
    shape(g, thick, null, lit, 3.4);
    shape(g, thin, null, lit, 1.9);
  });
}
// Growth stage 1–5 mirrors how long an idea is expected to stay with you.
// Amber foliage always and only means that it is time to recall it.
function plant(
  g: CanvasRenderingContext2D,
  id: string,
  stage: number,
  due: boolean | undefined,
  theme: Light,
) {
  const p = light(theme),
    kind = speciesOf(id),
    colours = due ? p.leaf.amber : leaves(p, kind);
  if (stage <= 0) return;
  if (stage === 1) {
    oval(g, 0, 1, 11, 3.6, "#05111a30");
    oval(g, 0, 0, 8, 3, p.trunk[1]);
    shape(g, "M0 0Q-1 -9 0 -15", null, colours[1], 2.6);
    shape(g, "M0 -13Q-12 -25 -15 -13Q-9 -7 0 -13Z", colours[1]);
    shape(g, "M0 -14Q11 -28 16 -16Q10 -8 0 -14Z", colours[2]);
    return;
  }
  if (stage === 2) {
    oval(g, 1, 1, 13, 4, "#05111a30");
    shape(g, "M-1.6 1Q-.6 -14 0 -26Q1 -14 2 1Z", p.trunk[0]);
    if (kind === "pine") return pine(g, 0.45, colours, p.trunk);
    for (const [x, y, r] of [
      [-8, -25, 9],
      [8, -27, 9],
      [0, -36, 11],
    ]) {
      oval(g, x + 1, y + 2, r, r * 0.9, colours[0]);
      oval(g, x - 1, y - 1, r * 0.8, r * 0.72, colours[1]);
      oval(g, x - 3, y - 4, r * 0.35, r * 0.26, colours[2], -0.5);
    }
    return;
  }
  const s = [0, 0, 0, 0.78, 1.12, 1.42][stage];
  tree(g, kind, s, colours, p.trunk);
  if (stage === 5) {
    // An old tree gets lanterns. They burn in daylight as well.
    for (const [x, y] of [
      [-24, -66],
      [17, -57],
      [-3, -92],
    ]) {
      halo(g, x, y, 15, p.glow + "aa");
      oval(g, x, y, 3.6, 4.4, "#fff3c9");
    }
  }
  if (due)
    for (const [x, y] of [
      [-17, 3],
      [13, 5],
      [22, 0],
    ])
      oval(g, x * s, y, 3, 1.7, colours[2], x);
}

// --- ground -----------------------------------------------------------
function tuft(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  colour: string,
  s = 1,
) {
  shape(
    g,
    `M${x - 4 * s} ${y}Q${x - 3 * s} ${y - 5 * s} ${x - 5 * s} ${y - 7 * s}M${x} ${y}V${y - 9 * s}M${x + 4 * s} ${y}Q${x + 3 * s} ${y - 5 * s} ${x + 5 * s} ${y - 7 * s}`,
    null,
    colour,
    1.5 * s,
  );
}
function flower(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  colour: string,
  s = 1,
) {
  shape(g, `M${x} ${y}v${-6 * s}`, null, "#4f8a62", 1.3 * s);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * tau;
    oval(
      g,
      x + Math.cos(a) * 2.2 * s,
      y - 7.5 * s + Math.sin(a) * 2.2 * s,
      1.7 * s,
      1.7 * s,
      colour,
    );
  }
  oval(g, x, y - 7.5 * s, 1.3 * s, 1.3 * s, "#ffe59b");
}
function stone(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  theme: Light,
  moss = 0,
) {
  const [top, side, low] = light(theme).stone;
  oval(g, x + 1, y + r * 0.42, r * 1.12, r * 0.56, "#04101755");
  oval(g, x, y + r * 0.2, r, r * 0.56, low);
  oval(g, x, y, r, r * 0.54, side);
  oval(g, x - r * 0.05, y - r * 0.07, r * 0.88, r * 0.42, top);
  if (moss) {
    g.save();
    g.globalAlpha *= moss;
    oval(g, x - r * 0.05, y - r * 0.07, r * 0.88, r * 0.42, light(theme).moss);
    g.restore();
  }
}
function bush(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  colours: Shades,
) {
  at(g, x, y, s, () => {
    oval(g, 2, 1, 15, 4, "#05111a30");
    for (const [a, b, r] of [
      [-8, -5, 8],
      [8, -5, 8],
      [0, -10, 9],
    ]) {
      oval(g, a + 1, b + 1.5, r, r * 0.86, colours[0]);
      oval(g, a - 1, b - 0.5, r * 0.82, r * 0.66, colours[1]);
    }
    oval(g, -4, -14, 3.6, 2.4, colours[2], -0.4);
  });
}
// A dry twig bush.
function twigs(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  [lit]: Shades,
) {
  at(g, x, y, s, () => {
    oval(g, 1, 1, 11, 3, "#05111a28");
    g.lineCap = "round";
    shape(
      g,
      "M0 1Q-4 -6 -11 -9M0 1Q-2 -8 -5 -15M0 1Q1 -9 3 -17M0 1Q4 -7 11 -11M-6 -6L-7 -11M5 -6L10 -6",
      null,
      lit,
      1.8,
    );
  });
}
// A place where the ground has split in the sun.
function crack(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  turn: number,
  colour: string,
) {
  g.save();
  g.translate(x, y);
  g.scale(s, s * 0.55);
  g.rotate(turn);
  g.lineJoin = g.lineCap = "round";
  shape(
    g,
    "M0 0L9 -5L17 -3L25 -10M17 -3L22 5M0 0L-4 10L-13 14L-15 23M-13 14L-22 12M0 0L-9 -8L-8 -17L-15 -24",
    null,
    colour,
    2.2,
  );
  g.restore();
}
// Lives only where a whole path is learned: fireflies at night, butterflies by day.
function spark(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  pick: number,
  theme: Light,
) {
  if (theme !== "day") {
    halo(g, x, y, 13, "#ffe08acc");
    return oval(g, x, y, 2.1, 2.1, "#fff6cf");
  }
  const colour = ["#ff9dbd", "#fffaf0", "#a98bff", "#ffc45c"][
    Math.floor(pick * 4)
  ];
  at(g, x, y, 1, () => {
    g.rotate((pick - 0.5) * 0.9);
    for (const side of [-1, 1]) {
      oval(g, side * 4.4, -2.4, 4.6, 3.6, colour, side * -0.6);
      oval(g, side * 3.2, 2.6, 3, 2.5, colour, side * 0.6);
    }
    oval(g, 0, 0, 1, 4.6, ink);
  });
}
function rock(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  theme: Light,
) {
  const [top, side, low] = light(theme).stone;
  at(g, x, y, s, () => {
    oval(g, 2, 1, 15, 4, "#05111a30");
    shape(g, "M-14 1L-11 -10L-2 -17L9 -12L14 1Q0 5 -14 1Z", side);
    shape(g, "M-2 -17L9 -12L14 1Q6 3 1 3L-1 -8Z", low);
    shape(g, "M-11 -10L-2 -17L-1 -8L-7 -5Z", top);
  });
}
function reeds(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  colours: string[],
) {
  at(g, x, y, s, () => {
    for (const [a, h] of [
      [-6, 22],
      [-1, 29],
      [4, 24],
      [9, 17],
    ]) {
      shape(
        g,
        `M${a} 1Q${a + 1} ${-h / 2} ${a + 2} ${-h}`,
        null,
        colours[1],
        2,
      );
      oval(g, a + 2, -h, 2, 5, "#8a5a45", 0.1);
    }
  });
}

// --- characters -------------------------------------------------------
// The rabbit from the logo. `squash` runs from -1 (stretched in the air) to
// 1 (landing), `ears` tilts them back while it moves.
function lemma(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  { squash = 0, ears = 0, blink = false, happy = false, turn = 0 } = {},
) {
  g.save();
  g.translate(x, y);
  g.scale(s * (1 + squash * 0.13), s * (1 - squash * 0.13));
  g.lineJoin = g.lineCap = "round";
  const body = "#a98bff",
    deep = "#8568e0",
    pale = "#efe8ff",
    pink = "#ffb0cf",
    w = 2.6;
  oval(g, 0, 1, 21, 5.5, "#07101a44");
  for (const side of [-1, 1]) {
    g.save();
    g.translate(side * 8 + turn * 2, -43);
    g.rotate(side * 0.16 + ears * 0.5);
    shape(
      g,
      "M-7 6C-11 -18 -7 -33 0 -34C7 -33 11 -18 7 6Z",
      side < 0 ? body : "#a083f7",
      ink,
      w,
    );
    shape(g, "M-3 2C-5.4 -14 -3.6 -26 0 -27C3.6 -26 5.4 -14 3 2Z", pink);
    g.restore();
  }
  shape(
    g,
    "M-15 -2C-19 -20 -10 -28 0 -28C10 -28 19 -20 15 -2C10 3 -10 3 -15 -2Z",
    body,
    ink,
    w,
  );
  shape(g, "M-8 -1C-10 -13 -5 -18 0 -18C5 -18 10 -13 8 -1Q0 2 -8 -1Z", pale);
  shape(
    g,
    "M-22 -31C-23 -48 -11 -54 0 -54C11 -54 23 -48 22 -31C21 -20 10 -17 0 -17C-10 -17 -21 -20 -22 -31Z",
    body,
    ink,
    w,
  );
  shape(g, "M10 -19C19 -22 22 -30 21 -38C24 -24 17 -17 5 -17Z", deep);
  shape(g, "M-9 -26C-8 -31 8 -31 9 -26C8 -19 -8 -19 -9 -26Z", pale);
  const eye = turn * 2.4;
  for (const side of [-1, 1]) {
    const ex = side * 10 + eye;
    if (blink || happy)
      shape(
        g,
        `M${ex - 4} -34Q${ex} ${happy ? -39 : -31} ${ex + 4} -34`,
        null,
        ink,
        2.4,
      );
    else {
      oval(g, ex, -35, 4, 5, ink);
      oval(g, ex - 1.3, -37, 1.5, 1.8, "#fff");
    }
    oval(g, side * 16 + eye * 0.4, -28, 3.4, 2, "#ff9dbd");
  }
  shape(g, `M${-2 + eye * 0.7} -29.5h4l-2 2.4Z`, ink);
  shape(
    g,
    `M${-4 + eye * 0.7} -25Q${eye * 0.7} -21.5 ${4 + eye * 0.7} -25`,
    null,
    ink,
    1.8,
  );
  for (const side of [-1, 1])
    shape(
      g,
      `M${side * 4} 1C${side * 4} -5 ${side * 15} -5 ${side * 15} 1Q${side * 9} 3 ${side * 4} 1Z`,
      pale,
      ink,
      2.2,
    );
  g.restore();
}
// Pip the owl. Wings beat only while he carries something.
function pip(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  { wing = 0, blink = false, letter = false } = {},
) {
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  g.lineJoin = g.lineCap = "round";
  const body = "#d79a63",
    deep = "#b57446",
    pale = "#fff0d2";
  for (const side of [-1, 1]) {
    g.save();
    g.scale(side, 1);
    g.translate(17, -24);
    g.rotate(wing);
    shape(
      g,
      "M-3 -9C10 -13 22 -8 25 1C17 5 16 12 4 14C-3 12 -6 0 -3 -9Z",
      deep,
      ink,
      2.4,
    );
    g.restore();
  }
  shape(
    g,
    "M-20 -47L-9 -42Q0 -45 9 -42L20 -47Q19 -37 21 -27C24 -8 14 0 0 0C-14 0 -24 -8 -21 -27Q-19 -37 -20 -47Z",
    body,
    ink,
    2.6,
  );
  shape(g, "M-11 -4C-14 -17 -7 -22 0 -22C7 -22 14 -17 11 -4Q0 1 -11 -4Z", pale);
  for (const [a, b] of [
    [-5, -14],
    [5, -14],
    [0, -9],
  ])
    shape(g, `M${a - 3} ${b}Q${a} ${b + 3} ${a + 3} ${b}`, null, deep, 1.6);
  for (const side of [-1, 1]) {
    oval(g, side * 9, -31, 9.4, 9.4, ink);
    oval(g, side * 9, -31, 7.6, 7.6, pale);
    if (blink)
      shape(
        g,
        `M${side * 9 - 5} -31Q${side * 9} -28 ${side * 9 + 5} -31`,
        null,
        ink,
        2.2,
      );
    else {
      oval(g, side * 8, -31, 4.2, 4.6, ink);
      oval(g, side * 8 - 1.4, -32.6, 1.5, 1.7, "#fff");
    }
  }
  shape(g, "M-3.6 -27H3.6L0 -21Z", "#ffc45c", ink, 1.6);
  if (letter) {
    shape(g, "M-13 -9H13V7H-13Z", "#fff6df", ink, 2);
    shape(g, "M-13 -9L0 1L13 -9", null, ink, 1.8);
    oval(g, 0, 1, 2.6, 2.6, "#ff7f8d");
  }
  g.restore();
}

// The same characters as inline SVG, for buttons and headings. A canvas would
// blur when the page is zoomed.
const face = {
  lemma: `<svg class="face" viewBox="-26 -84 52 70" aria-hidden="true"><g stroke="${ink}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"><path d="M-15 -37C-19 -61 -15 -76 -8 -77C-1 -76 3 -61 -1 -37ZM15 -37C19 -61 15 -76 8 -77C1 -76 -3 -61 1 -37Z" fill="#a98bff"/><path d="M-11 -42C-13 -58 -11.6 -69 -8 -70C-4.4 -69 -2.6 -58 -5 -42ZM11 -42C13 -58 11.6 -69 8 -70C4.4 -69 2.6 -58 5 -42Z" fill="#ffb0cf" stroke="none"/><path d="M-22 -31C-23 -48 -11 -54 0 -54C11 -54 23 -48 22 -31C21 -20 10 -17 0 -17C-10 -17 -21 -20 -22 -31Z" fill="#a98bff"/></g><path d="M-9 -26C-8 -31 8 -31 9 -26C8 -19 -8 -19 -9 -26Z" fill="#efe8ff"/><g fill="${ink}"><ellipse cx="-10" cy="-35" rx="4" ry="5"/><ellipse cx="10" cy="-35" rx="4" ry="5"/><path d="M-2 -29.5h4l-2 2.4Z"/></g><g fill="#fff"><ellipse cx="-11.3" cy="-37" rx="1.5" ry="1.8"/><ellipse cx="8.7" cy="-37" rx="1.5" ry="1.8"/></g><g fill="#ff9dbd"><ellipse cx="-16" cy="-28" rx="3.4" ry="2"/><ellipse cx="16" cy="-28" rx="3.4" ry="2"/></g><path d="M-4 -25Q0 -21.5 4 -25" fill="none" stroke="${ink}" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  pip: `<svg class="face" viewBox="-26 -50 52 54" aria-hidden="true"><path d="M-20 -47L-9 -42Q0 -45 9 -42L20 -47Q19 -37 21 -27C24 -8 14 0 0 0C-14 0 -24 -8 -21 -27Q-19 -37 -20 -47Z" fill="#d79a63" stroke="${ink}" stroke-width="2.8" stroke-linejoin="round"/><path d="M-11 -4C-14 -17 -7 -22 0 -22C7 -22 14 -17 11 -4Q0 1 -11 -4Z" fill="#fff0d2"/><g stroke="${ink}" stroke-width="2"><circle cx="-9" cy="-31" r="8.4" fill="#fff0d2"/><circle cx="9" cy="-31" r="8.4" fill="#fff0d2"/></g><g fill="${ink}"><ellipse cx="-8" cy="-31" rx="4.2" ry="4.6"/><ellipse cx="8" cy="-31" rx="4.2" ry="4.6"/></g><g fill="#fff"><circle cx="-9.4" cy="-32.6" r="1.6"/><circle cx="6.6" cy="-32.6" r="1.6"/></g><path d="M-3.6 -27H3.6L0 -21Z" fill="#ffc45c" stroke="${ink}" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
};
export const Flora = {
  hash,
  random,
  light,
  ink,
  oval,
  shape,
  at,
  halo,
  smooth,
  coast,
  scaled,
  species,
  speciesOf,
  leaves,
  tree,
  bare,
  plant,
  tuft,
  flower,
  stone,
  bush,
  twigs,
  crack,
  spark,
  rock,
  reeds,
  lemma,
  pip,
  face,
};
