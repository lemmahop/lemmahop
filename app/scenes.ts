// A small, data-only illustration language. Never evaluate model paths or markup.
import { Courses } from "./courses.ts";
import type { Course, Layer, LessonData, Scene } from "./types.ts";

const colors: Record<string, string> = {
  ink: "#392b43",
  cream: "#fff1c4",
  sun: "#ffca55",
  rose: "#f67586",
  sky: "#6ddbf6",
  leaf: "#89db8d",
  plum: "#ab8afa",
  orange: "#ff954b",
  sea: "#268990",
  snow: "#fffdf1",
};
const stamps = [
  "fox",
  "owl",
  "rabbit",
  "star",
  "crown",
  "key",
  "lens",
  "book",
  "balloon",
  "arrow",
  "mushroom",
  "fish",
  "coin",
];
function valid(s: any): s is Scene {
  return (
    !!s &&
    typeof s.cue === "string" &&
    s.cue.trim().length > 0 &&
    s.cue.length <= 160 &&
    Object.keys(s).length === 2 &&
    Array.isArray(s.layers) &&
    s.layers.length >= 1 &&
    s.layers.length <= 20 &&
    s.layers.every((row: unknown) => {
      if (!Array.isArray(row) || row.length > 42) return false;
      const [kind, color, ...args] = row;
      if (
        typeof color !== "string" ||
        !Object.hasOwn(colors, color) ||
        !args.every(Number.isFinite)
      )
        return false;
      if (kind === "line" || kind === "poly")
        return (
          args.length % 2 === 0 &&
          args.length >= (kind === "line" ? 4 : 6) &&
          args.every((n) => n >= 0 && n <= 100)
        );
      const n = stamps.includes(kind)
        ? 3
        : kind === "oval" || kind === "box"
          ? 4
          : 0;
      return (
        n > 0 &&
        (args.length === n ||
          (args.length === n + 1 && Math.abs(args[n]) <= 360)) &&
        args.slice(0, n).every((v, i) => v >= (i < 2 ? 0 : 1) && v <= 100)
      );
    })
  );
}
// Pictures for lessons that have none of their own yet. A word in the name decides.
// What no word fits gets one of the simple things at the end of the list.
const row = (words: string, ...layers: Layer[]) => ({
  words: !words ? null : new RegExp("(?:^|[^\\p{L}])(?:" + words + ")", "iu"),
  layers,
});
const motifs = [
  row(
    "pric|preis|cost|kost|money|geld|financ|finanz|profit|sales|econom|wirtschaft|invest|budget|market|markt",
    ...[1, 3, 2].flatMap((n, i) =>
      Array.from({ length: n }, (_, j): Layer => [
        "coin",
        "sun",
        20 + i * 30,
        80 - j * 16,
        31,
      ]),
    ),
  ),
  row(
    "metric|measur|mess|data|daten|statist|analy|kpi|number|zahl|probab|wahrsch|distribut|verteil",
    ["box", "cream", 50, 55, 92, 76],
    ["box", "rose", 26, 68, 15, 34],
    ["box", "sun", 50, 58, 15, 54],
    ["box", "sea", 74, 72, 15, 26],
  ),
  row(
    "customer|kund|user|nutzer|people|mensch|team|buyer|käufer|stakeholder|persona|social|sozial|society|gesellschaft|collab|zusammenarb|role|rolle",
    ["oval", "sky", 32, 82, 42, 46],
    ["oval", "cream", 32, 46, 29, 29],
    ["oval", "orange", 69, 84, 42, 42],
    ["oval", "cream", 69, 52, 27, 27],
  ),
  row(
    "goal|ziel|outcome|ergebnis|objective|focus|fokus|result|precis|position",
    ["oval", "rose", 50, 54, 78, 78],
    ["oval", "cream", 50, 54, 54, 54],
    ["oval", "rose", 50, 54, 30, 30],
    ["oval", "sun", 50, 54, 11, 11],
  ),
  row(
    "talk|gespräch|speak|sprech|sprach|language|interview|feedback|communic|kommunik|story|message|nachricht|negotiat|verhandl|explain|erklär",
    ["poly", "cream", 28, 54, 48, 58, 24, 82],
    ["oval", "cream", 42, 40, 72, 50],
    ["oval", "ink", 26, 40, 7, 7],
    ["oval", "ink", 42, 40, 7, 7],
    ["oval", "ink", 58, 40, 7, 7],
    ["oval", "sky", 74, 76, 40, 28],
  ),
  row(
    "code|program|function|funktion|software|python|rust|script|variable|algorithm|loop|schleife|api|server|web",
    ["box", "plum", 50, 55, 92, 72],
    ["box", "cream", 50, 61, 82, 52],
    ["line", "sea", 18, 48, 44, 48],
    ["line", "rose", 28, 60, 66, 60],
    ["line", "sea", 28, 72, 54, 72],
  ),
  row(
    "network|netz|graph|tree|baum|connect|verbind|relation|bezieh|system|model",
    ["line", "ink", 50, 24, 22, 74],
    ["line", "ink", 50, 24, 78, 74],
    ["line", "ink", 22, 74, 78, 74],
    ["oval", "sun", 50, 24, 28, 28],
    ["oval", "sky", 22, 74, 28, 28],
    ["oval", "rose", 78, 74, 28, 28],
  ),
  row(
    "test|experiment|hypoth|chem|lab|reaction|reaktion|valid",
    ["poly", "snow", 40, 14, 60, 14, 60, 42, 84, 90, 16, 90, 40, 42],
    ["poly", "leaf", 31, 62, 69, 62, 82, 88, 18, 88],
    ["oval", "cream", 44, 76, 9, 9],
    ["oval", "cream", 60, 70, 6, 6],
    ["line", "ink", 34, 14, 66, 14],
  ),
  row(
    "discover|entdeck|research|forsch|search|such|find|observ|beobacht|look|question|frage",
    ["box", "cream", 42, 52, 60, 76],
    ["line", "sea", 22, 32, 58, 32],
    ["line", "sea", 22, 46, 50, 46],
    ["lens", "sky", 64, 66, 62],
  ),
  row(
    "compar|vergleich|trade|versus|vs|balance|gleichgewicht|decision|entscheid|justice|recht|law|gesetz|ethic|ethik|differen|unterschied",
    ["line", "ink", 50, 90, 50, 20],
    ["line", "ink", 18, 34, 82, 26],
    ["oval", "sun", 18, 56, 34, 16],
    ["oval", "sky", 82, 48, 34, 16],
    ["line", "ink", 18, 34, 18, 50],
    ["line", "ink", 82, 26, 82, 42],
    ["box", "orange", 50, 90, 44, 10],
  ),
  row(
    "time|zeit|deadline|schedule|rhythm|memory|gedächt|remember|erinner|duration|dauer|speed|geschwind",
    ["oval", "cream", 50, 54, 80, 80],
    ["line", "ink", 50, 54, 50, 28],
    ["line", "rose", 50, 54, 70, 64],
    ["oval", "sun", 50, 54, 10, 10],
  ),
  row(
    "process|prozess|lifecycle|zyklus|roadmap|agile|develop|entwick|workflow|step|schritt|method|deliver|order|reihenfolge",
    ["line", "ink", 20, 34, 80, 34],
    ["line", "ink", 80, 34, 80, 74],
    ["line", "ink", 80, 74, 34, 74],
    ["box", "sky", 20, 34, 26, 24],
    ["box", "sun", 78, 34, 26, 24],
    ["box", "leaf", 78, 74, 26, 24],
    ["star", "rose", 26, 74, 30],
  ),
  row(
    "histor|geschicht|rome|rom|empire|reich|govern|regier|state|staat|politi|war|krieg|architect|institution",
    ["poly", "cream", 50, 14, 90, 38, 10, 38],
    ["box", "snow", 24, 62, 11, 44],
    ["box", "snow", 50, 62, 11, 44],
    ["box", "snow", 76, 62, 11, 44],
    ["box", "cream", 50, 88, 82, 10],
  ),
  row(
    "cell|zelle|bio|life|leben|plant|pflanz|gene|animal|tier|evolution|ecolog|ökolog|environment|umwelt|natur",
    ["line", "sea", 50, 92, 50, 44],
    ["oval", "leaf", 33, 58, 40, 22, 30],
    ["oval", "leaf", 67, 48, 40, 22, -30],
    ["oval", "sun", 50, 28, 30, 30],
  ),
  row(
    "health|gesund|medic|medizin|body|körper|heart|herz|immun|vaccin|impf|disease|krank|nutrition|ernähr",
    ["poly", "rose", 14, 48, 86, 48, 50, 90],
    ["oval", "rose", 32, 40, 40, 40],
    ["oval", "rose", 68, 40, 40, 40],
    ["box", "snow", 50, 52, 34, 11],
    ["box", "snow", 50, 52, 11, 34],
  ),
  row(
    "physic|physik|space|weltraum|planet|earth|erde|energy|energie|force|kraft|light|licht|wave|welle|quant|world|welt|global",
    ["oval", "sun", 50, 54, 94, 28, -18],
    ["oval", "plum", 50, 54, 62, 62],
    ["oval", "sky", 40, 42, 16, 12],
  ),
  row(
    "vision|strateg|mission|leader|führ|plan|win|gewinn|compet|wettbewerb|challenge",
    ["oval", "leaf", 50, 88, 70, 16],
    ["line", "ink", 36, 88, 36, 14],
    ["poly", "rose", 37, 14, 84, 28, 37, 44],
  ),
  row(
    "growth|wachs|scal|skalier|trend|increase|improv|verbesser|gradient|slope",
    ["poly", "sea", 8, 90, 38, 34, 64, 90],
    ["poly", "sky", 36, 90, 66, 18, 94, 90],
    ["poly", "snow", 57, 40, 66, 18, 75, 40, 66, 48],
  ),
  row(
    "secur|sicher|privac|datenschutz|access|zugriff|secret|encrypt|permission|risk|risik",
    ["key", "sun", 50, 54, 88, -35],
  ),
  // Without a word that fits.
  row(
    "idea|idee|insight|why|warum|creativ|kreativ|innovat|concept|begriff|value|wert",
    ["oval", "sun", 50, 42, 62, 62],
    ["box", "cream", 50, 78, 26, 14],
    ["box", "sea", 50, 89, 20, 9],
    ["line", "ink", 42, 70, 42, 48, 50, 56, 58, 48, 58, 70],
  ),
  row(
    "foundation|grundlag|basic|structur|struktur|module|modul|build|bau|block|package|paket|layer|schicht",
    ["box", "sky", 29, 78, 36, 28],
    ["box", "sun", 71, 78, 36, 28],
    ["box", "rose", 50, 48, 36, 28],
    ["star", "cream", 50, 20, 26],
  ),
  row(
    "path|weg|choos|wähl|journey|reise|direction|richtung|navigat|start|introduc|einführ",
    ["line", "ink", 50, 92, 50, 14],
    ["poly", "orange", 28, 20, 74, 20, 88, 31, 74, 42, 28, 42],
    ["poly", "cream", 72, 50, 28, 50, 14, 61, 28, 72, 72, 72],
  ),
  row(
    "",
    ["line", "ink", 50, 62, 44, 80, 52, 92],
    ["balloon", "rose", 50, 42, 82],
  ),
  row("read|les|book|buch|text|writ|schreib|note|literatur", [
    "book",
    "cream",
    50,
    56,
    90,
  ]),
  row(
    "",
    ["box", "cream", 50, 55, 88, 70],
    ["line", "rose", 20, 74, 38, 48, 56, 62, 78, 34],
    ["star", "sun", 78, 34, 24],
  ),
];
const free = motifs.filter((m, i) => !m.words || i >= motifs.length - 6);
const seed = (text: string) =>
  [...String(text)].reduce((n, ch) => (n * 31 + ch.codePointAt(0)!) >>> 0, 7);
// Every lesson of a path gets another picture as long as there are enough.
const chosen = new WeakMap<Course, Map<string, Scene>>();
function decorated(c: Course) {
  if (chosen.has(c)) return chosen.get(c)!;
  const found = new Map<string, Scene>();
  for (const area of Courses.areas(c) || []) {
    const used = new Set();
    for (const t of area.lessons) {
      if (own(c, t)) continue;
      const scene = subject(t);
      if (scene) {
        found.set(t.id, scene);
        continue;
      }
      const name = [t.name, t.concept].join(" "),
        turn = seed(area.source) + used.size,
        motif =
          motifs.find((m) => m.words?.test(name) && !used.has(m)) ||
          free
            .map((_, i) => free[(turn + i) % free.length])
            .find((m) => !used.has(m)) ||
          free[turn % free.length];
      used.add(motif);
      found.set(t.id, { cue: t.name, layers: motif.layers });
    }
  }
  chosen.set(c, found);
  return found;
}
// Diagrams for a few topics that older courses often have.
function subject(t: LessonData): Scene | null {
  const title = [t.name, t.concept].join(" ");
  const dot = (x: number, y: number, color: string): Layer => [
    "oval",
    color,
    x,
    y,
    13,
    13,
  ];
  const chart = (cue: string, ...layers: Layer[]): Scene => ({
    cue,
    layers: [["box", "cream", 50, 55, 92, 76], ...layers],
  });
  if (/\b(nearest[ -]neighbou?rs?|k-?nn|1-nn)\b/i.test(title))
    return chart(
      "The line connects the star to its closest example.",
      ["line", "ink", 50, 60, 66, 46],
      dot(22, 34, "rose"),
      dot(66, 46, "sky"),
      dot(80, 73, "sky"),
      dot(20, 73, "rose"),
      ["star", "sun", 50, 60, 24],
    );
  if (/\b(matrices|matrix|pixels?)\b/i.test(title))
    return chart(
      "Each square has a row and a column.",
      ...Array.from({ length: 9 }, (_, i): Layer => [
        "box",
        i === 4 ? "sun" : "sky",
        28 + 22 * (i % 3),
        33 + 22 * Math.floor(i / 3),
        19,
        19,
      ]),
    );
  if (/\b(linear regression|least squares line)\b/i.test(title))
    return chart(
      "The fitted line follows the trend in the observations.",
      ["line", "sea", 12, 80, 88, 30],
      dot(24, 62, "rose"),
      dot(43, 68, "rose"),
      dot(61, 38, "rose"),
      dot(79, 45, "rose"),
    );
  if (/\b(feature scaling|rescaling features)\b/i.test(title))
    return chart(
      "Scaling can bring features into a common range.",
      ["box", "sea", 18, 51, 12, 56],
      ["box", "rose", 33, 72, 12, 14],
      ["arrow", "sun", 51, 57, 23],
      ["box", "sea", 69, 59, 12, 40],
      ["box", "rose", 84, 59, 12, 40],
    );
  if (/\b(revenue|sales growth|profit growth|compound interest)\b/i.test(title))
    return {
      cue: "Stacks of coins represent different amounts.",
      layers: [1, 2, 4].flatMap((n, i) =>
        Array.from({ length: n }, (_, j): Layer => [
          "coin",
          "sun",
          20 + i * 30,
          80 - j * 16,
          31,
        ]),
      ),
    };
  return null;
}
// The picture that was drawn for this lesson.
function own(c: Course, t: LessonData): Scene | null {
  const choice = c.scenery?.[t.id];
  return valid(choice) ? choice : valid(t.scene) ? t.scene : null;
}
function resolve(c: Course, t: LessonData): Scene {
  return (
    own(c, t) ||
    decorated(c).get(t.id) ||
    subject(t) || {
      cue: t.name,
      layers: [["book", "cream", 50, 56, 90]],
    }
  );
}
// What stands for a whole course: what was drawn for it, or for its first lesson, or
// what a word in its name says.
const COVER = "course";
function cover(c: Course): Scene {
  const drawn = c.scenery?.[COVER],
    first = Courses.lessons(c)
      .map((t) => own(c, t))
      .find((s) => s);
  return valid(drawn)
    ? drawn
    : first || {
        cue: c.name,
        layers: (
          motifs.find((m) => m.words?.test(c.name)) ||
          free[seed(c.id) % free.length]
        ).layers,
      };
}
function paint(g: CanvasRenderingContext2D, s: Scene) {
  if (!valid(s)) return;
  g.save();
  g.beginPath();
  g.rect(0, 0, 100, 100);
  g.clip();
  g.lineCap = g.lineJoin = "round";
  const { ink, cream, sun, rose, snow } = colors;
  type Fill = string | null;
  type Style = [fill: Fill, stroke?: Fill, width?: number];
  function finish(fill: Fill, stroke: Fill = ink, w = 3) {
    if (fill) {
      g.fillStyle = fill;
      g.fill();
    }
    if (stroke) {
      g.strokeStyle = stroke;
      g.lineWidth = w;
      g.stroke();
    }
  }
  function oval(x: number, y: number, w: number, h: number, ...style: Style) {
    g.beginPath();
    g.ellipse(x, y, w / 2, h / 2, 0, 0, Math.PI * 2);
    finish(...style);
  }
  function path(d: string, ...style: Style) {
    const p = new Path2D(d);
    g.fillStyle = style[0]!;
    g.fill(p);
    g.strokeStyle = ink;
    g.lineWidth = 3;
    g.stroke(p);
  }
  function lines(a: number[], fill: Fill, stroke: Fill, w: number) {
    g.beginPath();
    for (let i = 0; i < a.length; i += 2) g.lineTo(a[i], a[i + 1]);
    if (fill) g.closePath();
    finish(fill, stroke, w);
  }
  for (const [k, col, ...a] of s.layers) {
    const c = colors[col];
    if (k === "line" || k === "poly") {
      lines(
        a,
        k === "poly" ? c : null,
        k === "poly" ? ink : c,
        k === "poly" ? 2 : 4,
      );
      continue;
    }
    g.save();
    g.translate(a[0], a[1]);
    const shape = k === "box" || k === "oval";
    g.rotate(((a[shape ? 4 : 3] || 0) * Math.PI) / 180);
    if (!shape) g.scale(a[2] / 100, a[2] / 100);
    switch (k) {
      case "box":
        g.beginPath();
        g.roundRect(-a[2] / 2, -a[3] / 2, a[2], a[3], 3);
        finish(c, ink, 2);
        break;
      case "oval":
        oval(0, 0, a[2], a[3], c, ink, 2);
        break;
      case "owl":
      case "fox":
      case "rabbit": {
        const y = k === "rabbit" ? 16 : 5;
        if (k === "rabbit")
          for (const sign of [-1, 1]) {
            oval(sign * 17, -20, 22, 56, c);
            oval(sign * 17, -20, 10, 38, rose, null);
          }
        else path("M-37 0L-42 -40L-14 -26Q0 -32 14 -26L42 -40L37 0Z", c);
        g.translate(0, y);
        path(
          "M-43 2Q-40 -35 0 -33Q40 -35 43 2L48 10Q25 33 0 32Q-25 33 -48 10Z",
          c,
        );
        path("M-40 7Q-20 -7 0 12Q20 -7 40 7Q0 51 -40 7Z", cream);
        for (const sign of [-1, 1]) {
          if (k === "owl") oval(sign * 17, -5, 32, 34, cream);
          oval(sign * 17, -4, 12, 16, ink, null);
          oval(sign * 17 - 2, -7, 4, 5, snow, null);
          oval(sign * 28, 9, 10, 5, rose, null);
        }
        path("M-6 7H6L0 14Z", k === "owl" ? sun : ink);
        break;
      }
      case "book":
        path(
          "M-47 -27Q-20 -36 0 -21Q20 -36 47 -27V36Q22 29 0 40Q-22 29 -47 36Z",
          c,
        );
        path(
          "M-41 -33Q-18 -40 0 -25Q18 -40 41 -33V23Q19 19 0 31Q-19 19 -41 23Z",
          cream,
        );
        lines([0, -24, 0, 30], null, ink, 3);
        break;
      case "star":
        path(
          "M0 -47L13 -15L47 -11L21 11L29 44L0 26L-29 44L-21 11L-47 -11L-13 -15Z",
          c,
        );
        break;
      case "crown":
        path("M-35 31L-47 -25L-19 -5L0 -40L19 -5L47 -25L35 31Z", c);
        oval(0, 7, 18, 21, rose);
        break;
      case "lens":
        lines([5, 6, 40, 41], null, ink, 17);
        lines([5, 6, 40, 41], null, sun, 10);
        oval(-11, -11, 68, 68, c, ink, 6);
        oval(-22, -23, 18, 12, snow, null);
        break;
      case "key":
        path("M-22 -6H48V15H36V6H26V18H15V6H-22Z", c);
        oval(-24, 0, 48, 48, c);
        oval(-24, 0, 20, 20, cream);
        break;
      case "balloon":
        lines([0, 24, -4, 38, 3, 47], null, ink, 3);
        oval(0, -11, 65, 74, c);
        oval(-12, -27, 12, 17, snow, null);
        break;
      case "arrow":
        path("M-46 -10H8V-32L47 0L8 32V10H-46Z", c);
        break;
      case "mushroom":
        path("M-12 -3Q-16 13 -25 36Q0 52 25 36Q16 13 12 -3Z", cream);
        path("M-47 4Q-39 -44 0 -44Q39 -44 47 4Q0 18 -47 4Z", c);
        oval(-16, -16, 17, 17, snow, null);
        oval(14, -24, 12, 12, snow, null);
        break;
      case "fish":
        path("M-48 -25L-24 -10Q16 -43 47 0Q16 43 -24 10L-48 25Z", c);
        oval(23, -5, 12, 12, ink);
        break;
      case "coin":
        oval(0, 0, 91, 91, c);
        oval(0, 0, 70, 70, c, cream, 5);
        path("M0 -25L18 0L0 25L-18 0Z", cream);
        break;
    }
    g.restore();
  }
  g.restore();
}
export const Scenes = { valid, own, resolve, cover, COVER, paint, motifs };
