// The picture on the card of a course: a landscape of its own and one large thing that
// stands for the subject. So a course is found by its picture before its name is read.
import { Courses } from "./courses.ts";
import { Flora as F } from "./flora.ts";
import { Scenes } from "./scenes.ts";
import type { Course, Light, Scene } from "./types.ts";

type G = CanvasRenderingContext2D;
type Pt = [number, number];
type Pair = [far: string, near: string];
// The colours of one land at one time of day.
interface Tones {
  sky: Pair;
  // The sun or moon behind the thing. Its ink lines need something light.
  disc: string;
  ground: [far: string, middle: string, near: string];
}
interface Place {
  w: number;
  h: number;
  r: () => number;
  tones: Tones;
  p: ReturnType<typeof F.light>;
  theme: Light;
}
interface Land extends Record<Light, Tones> {
  // The far horizon from left to right, as shares of the width and of its height.
  far: [number, number][];
  // Sharp mountains instead of soft hills.
  sharp?: boolean;
  // What stands at a place on the near ground, at least one kind.
  grows(g: G, at: Place, size: number, n: number): void;
  // What is in the sky or on the horizon.
  extra?(g: G, at: Place): void;
}
const soft: Land["far"] = [
    [0, 0.5],
    [0.18, 0.9],
    [0.4, 0.45],
    [0.62, 0.8],
    [0.84, 0.4],
    [1, 0.75],
  ],
  dunes: Land["far"] = [
    [0, 0.75],
    [0.25, 0.4],
    [0.5, 0.65],
    [0.78, 0.95],
    [1, 0.55],
  ],
  peaks: Land["far"] = [
    [0, 0.5],
    [0.13, 1.15],
    [0.24, 0.6],
    [0.33, 0.9],
    [0.48, 0.35],
    [0.66, 0.75],
    [0.72, 0.6],
    [0.87, 1.35],
    [1, 0.55],
  ];
const line = (g: G, d: string, colour: string, width: number) =>
  F.shape(g, d, null, colour, width);
function cactus(g: G, s: number, colour: string, dark: string) {
  F.at(g, 0, 0, s, () => {
    g.lineCap = g.lineJoin = "round";
    F.oval(g, 4, 1, 17, 4, "#05111a30");
    for (const [c, dx] of [
      [dark, 1.5],
      [colour, -0.5],
    ] as const) {
      line(g, `M${dx} -3V-56`, c, 13);
      line(g, `M${dx} -22H${dx - 17}V-39`, c, 8);
      line(g, `M${dx} -30H${dx + 16}V-48`, c, 8);
    }
    F.oval(g, 0, -63, 4, 3, "#ff8fa0");
  });
}
function palm(g: G, s: number, turn: number, leaf: readonly string[]) {
  F.at(g, 0, 0, s, () => {
    g.scale(turn, 1);
    g.lineCap = "round";
    F.oval(g, 4, 1, 18, 4, "#05111a30");
    line(g, "M0 0Q-2 -34 14 -62", "#8b6a4f", 6);
    for (const [x, y, c] of [
      [-22, -58, 0],
      [44, -44, 0],
      [-10, -82, 1],
      [30, -88, 1],
      [50, -66, 2],
      [-18, -70, 2],
    ])
      F.shape(
        g,
        `M14 -63Q${(14 + x) / 2} ${Math.min(-63, y) - 16} ${x} ${y}Q${(14 + x) / 2 + 2} ${Math.min(-63, y) - 3} 14 -63Z`,
        leaf[c],
      );
    F.oval(g, 13, -59, 3.4, 3.4, "#6b4a3a");
    F.oval(g, 18, -60, 3.4, 3.4, "#80583f");
  });
}
const cloud = (g: G, x: number, y: number, s: number, colour: string) => {
  for (const [dx, dy, r] of [
    [-16, 2, 9],
    [-4, -3, 12],
    [11, 0, 10],
    [22, 4, 6],
  ])
    F.oval(g, x + dx * s, y + dy * s, r * s, r * 0.75 * s, colour);
};

const lands: Land[] = [
  // A forest in its first light.
  {
    far: soft,
    dusk: {
      sky: ["#123a3c", "#3f7a62"],
      disc: "#cfe8b4",
      ground: ["#2b6650", "#23553f", "#1b4433"],
    },
    day: {
      sky: ["#bfe6d2", "#eff8dc"],
      disc: "#fffbe0",
      ground: ["#9ad3a4", "#74bb82", "#5aa56d"],
    },
    grows: (g, { p, r }, s, n) =>
      n % 3
        ? F.tree(g, "pine", s, p.leaf.deep, p.trunk)
        : F.tree(g, r() < 0.5 ? "oak" : "birch", s, p.leaf.green, p.trunk),
  },
  // A desert.
  {
    far: dunes,
    dusk: {
      sky: ["#5a2f4d", "#d9794f"],
      disc: "#ffdf9e",
      ground: ["#b9663f", "#9a4f38", "#7a3d34"],
    },
    day: {
      sky: ["#ffd9a8", "#fff1d2"],
      disc: "#fffdf0",
      ground: ["#f0bd7c", "#e5a363", "#d58d52"],
    },
    grows: (g, { theme }, s) =>
      cactus(
        g,
        s,
        theme === "day" ? "#5fa777" : "#4f8f6b",
        theme === "day" ? "#46885f" : "#35694f",
      ),
  },
  // Mountains in winter.
  {
    far: peaks,
    sharp: true,
    dusk: {
      sky: ["#24406b", "#86a9cf"],
      disc: "#f4f9ff",
      ground: ["#6f90b8", "#b9cfe4", "#dbe8f3"],
    },
    day: {
      sky: ["#a9cdf0", "#e8f3fc"],
      disc: "#ffffff",
      ground: ["#93b4d8", "#dfebf6", "#ffffff"],
    },
    grows: (g, { p }, s) =>
      F.tree(g, "pine", s, ["#4d7b93", "#7fa9bd", "#f2f9ff"], p.trunk),
    extra(g, { w, h, r }) {
      for (let i = 0; i < 46; i++)
        F.oval(g, r() * w, r() * h * 0.8, 1.3, 1.3, "#ffffffb0");
    },
  },
  // Amber trees.
  {
    far: soft,
    dusk: {
      sky: ["#4b3a2c", "#c08a3a"],
      disc: "#ffe9a8",
      ground: ["#a8702c", "#8a5728", "#6c4325"],
    },
    day: {
      sky: ["#ffe6a6", "#fff7dc"],
      disc: "#fffdf2",
      ground: ["#efc865", "#dfae4c", "#c9933f"],
    },
    grows: (g, { p }, s, n) =>
      F.tree(
        g,
        n % 2 ? "oak" : "birch",
        s,
        n % 3 ? p.leaf.amber : ["#8c3b26", "#c65a34", "#f08c55"],
        p.trunk,
      ),
  },
  // A clear night with a few lights.
  {
    far: soft,
    dusk: {
      sky: ["#15143d", "#4a3f8f"],
      disc: "#e9e3ff",
      ground: ["#352f74", "#292560", "#1e1b4a"],
    },
    day: {
      sky: ["#b9b4f2", "#e9e5ff"],
      disc: "#ffffff",
      ground: ["#a39ce0", "#8a82d0", "#746cbd"],
    },
    grows(g, { theme }, s) {
      const [a, b, c] =
        theme === "day"
          ? ["#5d55a8", "#7b73c6", "#a9a2e6"]
          : ["#211d55", "#393382", "#5b53b0"];
      F.tree(g, "pine", s, [a, b, c], ["#3a2f57", "#2b2345"]);
      F.halo(g, 15 * s, -8 * s, 18 * s, "#ffcf7aaa");
      F.oval(g, 15 * s, -8 * s, 3, 3.6, "#fff3c9");
    },
    extra(g, { w, h, r }) {
      for (let i = 0; i < 40; i++) {
        const size = 0.6 + r() * 1.1;
        F.oval(g, r() * w, r() * h * 0.6, size, size, "#fff6da");
      }
    },
  },
  // A beach.
  {
    far: [
      [0, 0.42],
      [0.5, 0.42],
      [1, 0.42],
    ],
    dusk: {
      sky: ["#0f5868", "#58b7b0"],
      disc: "#fff0c4",
      ground: ["#1d8a93", "#c9a873", "#ad8a5c"],
    },
    day: {
      sky: ["#a5e6ea", "#e4fbf4"],
      disc: "#fffef0",
      ground: ["#4cc3c9", "#f6e2b2", "#ecd094"],
    },
    grows: (g, { p, r }, s) =>
      palm(g, s * 1.1, r() < 0.5 ? 1 : -1, p.leaf.green),
    extra(g, { w, h, r }) {
      g.lineCap = "round";
      for (let i = 0; i < 12; i++)
        line(
          g,
          `M${r() * w} ${h * 0.6 + r() * h * 0.12}q5 -3 10 0t10 0`,
          "#ffffff80",
          1.6,
        );
    },
  },
  // A volcano.
  {
    far: [
      [0, 0.5],
      [0.1, 1.5],
      [0.18, 1.5],
      [0.34, 0.4],
      [0.5, 0.35],
      [0.8, 0.7],
      [1, 0.3],
    ],
    sharp: true,
    dusk: {
      sky: ["#3a1230", "#b23a48"],
      disc: "#ffc9a3",
      ground: ["#5c2140", "#431a35", "#30142a"],
    },
    day: {
      sky: ["#f6b3ae", "#ffe3d6"],
      disc: "#fff8f0",
      ground: ["#c0707c", "#a65868", "#8c4658"],
    },
    grows(g, { r }, s) {
      F.at(g, 0, 0, s, () => {
        F.oval(g, 2, 1, 20, 5, "#05111a38");
        const top = -22 - r() * 26;
        F.shape(g, `M-17 2L-9 ${top}L4 ${top - 8}L16 2Z`, "#241022");
        F.shape(g, `M-17 2L-9 ${top}L4 ${top - 8}L-2 2Z`, "#55304d");
        line(g, `M3 ${top * 0.7}L-1 ${top * 0.35}L5 -2`, "#ff8a45", 2.4);
      });
    },
    extra(g, { w, h }) {
      // Its far slope rises to 1.5 there.
      const x = w * 0.14,
        y = h * 0.66 - h * 0.24 * 1.5;
      F.halo(g, x, y, 34, "#ff9a4dcc");
      line(g, `M${x} ${y + 1}q-6 12 1 22t-3 24`, "#ff8a45", 4);
      cloud(g, x + 6, y - 14, 0.8, "#00000030");
    },
  },
  // Trees in bloom.
  {
    far: soft,
    dusk: {
      sky: ["#5a3566", "#dc8fae"],
      disc: "#ffe6ee",
      ground: ["#a45f8c", "#7f8a5c", "#5f6e4b"],
    },
    day: {
      sky: ["#f9cfe0", "#fff1f4"],
      disc: "#ffffff",
      ground: ["#eaa9c6", "#b5d592", "#9ac47b"],
    },
    grows: (g, { p }, s) => F.tree(g, "cherry", s, p.leaf.rose, p.trunk),
    extra(g, { w, h, r }) {
      for (let i = 0; i < 26; i++)
        F.oval(g, r() * w, r() * h, 2.4, 1.3, "#ffd3e0c0", r() * 3);
    },
  },
];

// Every course asks for the land that belongs to its id. If one of the courses before it
// lives there, it takes the next free one. So two that look alike are far apart.
function landOf(c: Course): Land {
  const last: number[] = [];
  for (const x of Courses.all()) {
    let i = F.hash(x.id) % lands.length;
    while (last.includes(i)) i = (i + 1) % lands.length;
    if (x.id === c.id) return lands[i];
    last.push(i);
    if (last.length > lands.length - 2) last.shift();
  }
  return lands[F.hash(c.id) % lands.length];
}
// The thing itself, cut out, so that everyone stands on the ground and is as large.
const cut = new WeakMap<Scene, HTMLCanvasElement>();
function thing(s: Scene): HTMLCanvasElement {
  const known = cut.get(s);
  if (known) return known;
  const size = 360,
    whole = document.createElement("canvas"),
    out = document.createElement("canvas"),
    g = whole.getContext("2d", { willReadFrequently: true })!;
  whole.width = whole.height = size;
  g.scale(size / 100, size / 100);
  Scenes.paint(g, s);
  const { data } = g.getImageData(0, 0, size, size);
  let [x0, y0, x1, y1] = [size, size, 0, 0];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      if (data[(y * size + x) * 4 + 3] > 40) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x + 1);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y + 1);
      }
  out.width = Math.max(1, x1 - x0);
  out.height = Math.max(1, y1 - y0);
  out.getContext("2d")!.drawImage(whole, -x0, -y0);
  cut.set(s, out);
  return out;
}
function outline(land: Land, w: number, base: number, height: number) {
  const points = land.far.map(([x, y]): [number, number] => [
    x * w,
    base - y * height,
  ]);
  if (!land.sharp) {
    const p = F.smooth(points, false);
    p.lineTo(w, base + 200);
    p.lineTo(0, base + 200);
    return p;
  }
  return new Path2D(
    "M" +
      points.map(([x, y]) => x + " " + y).join("L") +
      `L${w} ${base + 200}L0 ${base + 200}Z`,
  );
}
// Two branches of laurel that hold the light behind the thing.
function laurel(g: G, x: number, y: number, r: number, theme: Light) {
  const [stem, dark, bright] =
    theme === "day"
      ? ["#a8741c", "#c98f2b", "#e9b74f"]
      : ["#b98a35", "#d9a441", "#ffd982"];
  g.lineCap = "round";
  for (const side of [-1, 1])
    F.at(g, x, y, 1, () => {
      g.scale(side, 1);
      const spot = (a: number): Pt => [Math.sin(a) * r, Math.cos(a) * r];
      const [a, b, c] = [0.35, 1.4, 2.45].map(spot),
        bend = 2 * r - Math.hypot((a[0] + c[0]) / 2, (a[1] + c[1]) / 2);
      line(
        g,
        `M${a}Q${(b[0] / r) * bend} ${(b[1] / r) * bend} ${c}`,
        stem,
        r * 0.03,
      );
      for (let i = 0; i < 8; i++) {
        const at = 0.5 + i * 0.27,
          [px, py] = spot(at),
          size = r * (0.17 - i * 0.008);
        // Along the branch, and a little to its outside or inside.
        for (const [turn, colour] of [
          [-0.6, dark],
          [0.6, bright],
        ] as const) {
          const way = -at + turn,
            [dx, dy] = [Math.cos(way) * size, Math.sin(way) * size];
          F.oval(g, px + dx, py + dy, size, size * 0.38, colour, way);
        }
      }
    });
}
// It is still known a month later.
function rosette(g: G, x: number, y: number, r: number) {
  for (const [dx, colour] of [
    [-0.5, "#c94f5d"],
    [0.5, "#e8707a"],
  ] as const)
    F.shape(
      g,
      `M${x + dx * r * 0.2} ${y}L${x + dx * r * 1.9} ${y + r * 1.8}L${x + dx * r * 0.9} ${y + r * 1.55}L${x + dx * r * 0.2} ${y + r * 1.9}Z`,
      colour,
    );
  const round = (points: number, inner: number, size: number) =>
    "M" +
    Array.from({ length: points * 2 }, (_, i) => {
      const a = (i / points) * Math.PI - Math.PI / 2,
        k = size * (i % 2 ? inner : 1);
      return x + Math.cos(a) * k + " " + (y + Math.sin(a) * k);
    }).join("L") +
    "Z";
  F.shape(g, round(14, 0.88, r), "#e3ae4a");
  F.oval(g, x, y, r * 0.74, r * 0.74, "#fff0c2");
  F.shape(g, round(5, 0.45, r * 0.56), "#c48a26");
}
// A completed course stands in golden light.
export interface Won {
  sealed: boolean;
}
function paint(
  canvas: HTMLCanvasElement,
  c: Course,
  theme: Light,
  won?: Won | false,
) {
  const w = canvas.clientWidth || 300,
    h = canvas.clientHeight || 160,
    ratio = Math.min(2, devicePixelRatio || 1),
    g = canvas.getContext("2d")!,
    land = landOf(c),
    tones = land[theme],
    r = F.random(c.id + "/cover"),
    at: Place = { w, h, r, tones, p: F.light(theme), theme },
    middle = w / 2;
  canvas.width = w * ratio;
  canvas.height = h * ratio;
  g.scale(ratio, ratio);
  const sky = g.createLinearGradient(0, 0, 0, h * 0.75);
  sky.addColorStop(0, tones.sky[0]);
  sky.addColorStop(1, tones.sky[1]);
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  F.shape(g, outline(land, w, h * 0.66, h * 0.24), tones.ground[0]);
  land.extra?.(g, at);
  // The light behind the thing, in front of the horizon like in a stage set.
  const light = won ? "#ffe08a" : tones.disc;
  F.halo(g, middle, h * 0.5, h * (won ? 1.1 : 0.72), light + "66");
  F.oval(g, middle, h * 0.5, h * 0.41, h * 0.41, light);
  const hill = (y: number, rise: number, colour: string) =>
    F.shape(
      g,
      `M0 ${h}V${y + rise}Q${w * 0.25} ${y - rise * 0.6} ${middle} ${y}T${w} ${y + rise * 0.2}V${h}Z`,
      colour,
    );
  hill(h * 0.76, h * 0.05, tones.ground[1]);
  // Both sides, never in front of the thing.
  const room = middle - h * 0.47,
    each = Math.max(1, Math.round(room / 34));
  const spots = [-1, 1]
    .flatMap((side) =>
      Array.from({ length: each }, (_, i) => ({
        x: middle + side * (h * 0.47 + ((i + 0.25 + r() * 0.6) / each) * room),
        y: h * (0.8 + r() * 0.13),
      })),
    )
    .sort((a, b) => a.y - b.y);
  for (const [n, { x, y }] of spots.entries())
    F.at(g, x, y, 1, () =>
      land.grows(g, at, (h / 160) * (0.42 + (y / h - 0.78) * 2.2), n),
    );
  hill(h * 0.93, h * -0.03, tones.ground[2]);
  if (won) laurel(g, middle, h * 0.5, h * 0.43, theme);
  const it = thing(Scenes.cover(c)),
    size = Math.min((h * 0.74) / it.height, (h * 0.9) / it.width),
    [wide, high] = [it.width * size, it.height * size];
  F.oval(g, middle, h * 0.925, wide * 0.5, h * 0.03, "#05111a40");
  g.drawImage(it, middle - wide / 2, h * 0.935 - high, wide, high);
  if (won && won.sealed) rosette(g, w - h * 0.2, h * 0.2, h * 0.12);
}
export const Cover = { paint };
