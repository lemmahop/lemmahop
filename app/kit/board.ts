// A board with parts and wires. Many subjects need one: circuits, logic, flow charts,
// networks, food webs. Placing, turning, wiring, touch and the keyboard are solved here
// once, so a tool only says what its parts look like and what they do.
import {
  ARROWS,
  choice,
  el,
  follow,
  number,
  point,
  say,
  svg,
} from "./parts.ts";
import type { Child } from "./parts.ts";

export interface Part {
  id: string;
  kind: string;
  x: number;
  y: number;
  // Quarter turns, clockwise.
  turn?: number;
  // Belongs to the task and stays where it is.
  fixed?: boolean;
  [value: string]: any;
}
export interface Wire {
  // "R1.0" is the first connection of the part R1.
  from: string;
  to: string;
}
export interface BoardState {
  parts: Part[];
  wires: Wire[];
}
interface Field {
  key: string;
  label: string;
  unit?: string;
  options?: (string | number | { value: string | number; label: string })[];
  min?: number;
  max?: number;
}
type Tone = "good" | "bad" | "warn" | "on";
// What is happening to a part right now. draw() gets it as well.
interface Live {
  say?: string;
  tone?: Tone;
  [more: string]: any;
}
interface Kind {
  name: string;
  // Width and height in cells, and where the connections are.
  size: [number, number];
  ports?: [number, number][];
  draw: (part: Part, live: Live) => Child;
  // The letters in front of the number, such as R for R1.
  mark?: string;
  fields?: Field[];
  // The values of a new one.
  values?: Record<string, unknown>;
  label?: (part: Part) => string;
  // False if it always stands upright.
  turns?: boolean;
}
type Offer = string | { kind: string; most?: number };
interface BoardOptions {
  kinds: Record<string, Kind>;
  state: BoardState;
  change: (state: BoardState) => unknown;
  // What learners can add. Nothing if it is empty.
  offer?: Offer[];
  size?: [number, number];
  locked?: boolean;
  // "arrows" if the direction of a wire matters, false if there are none.
  wires?: boolean | "arrows";
  live?: (state: BoardState) => {
    parts?: Record<string, Live>;
    // By their position in the list. "flow" lets something run along it.
    wires?: Record<number, { tone?: Tone; flow?: number }>;
  };
}
const CELL = 20,
  EDGE = 10;
const box = (kind: Kind, turn = 0): [number, number] =>
  turn % 2 ? [kind.size[1], kind.size[0]] : kind.size;
// Where a connection is on the board. A part turns around its middle.
function place(kind: Kind, part: Part, [px, py]: [number, number]) {
  const [w, h] = kind.size;
  let x = px - w / 2,
    y = py - h / 2;
  for (let i = 0; i < (part.turn || 0) % 4; i++) [x, y] = [-y, x];
  const [bw, bh] = box(kind, part.turn);
  return [part.x + bw / 2 + x, part.y + bh / 2 + y] as [number, number];
}

// --- the way of a wire ----------------------------------------------------------------------
// The shortest way over the grid with few corners, around the parts and not on top of
// the wires of another net.
const ways = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];
type Spot = [number, number];
function route(
  from: Spot,
  to: Spot,
  [cols, rows]: [number, number],
  blocked: Map<string, number>,
  taken: Map<string, string>,
  net: string,
): Spot[] {
  const id = (x: number, y: number, d: number) => (y * (cols + 1) + x) * 4 + d,
    cost = new Map<number, number>(),
    back = new Map<number, number>(),
    open: [number, number, number, number][] = [];
  for (let d = 0; d < 4; d++) {
    cost.set(id(from[0], from[1], d), 0);
    open.push([0, from[0], from[1], d]);
  }
  let end = -1;
  while (open.length) {
    let best = 0;
    for (let i = 1; i < open.length; i++)
      if (open[i][0] < open[best][0]) best = i;
    const [c, x, y, d] = open.splice(best, 1)[0],
      here = id(x, y, d);
    if (c > cost.get(here)!) continue;
    if (x === to[0] && y === to[1]) {
      end = here;
      break;
    }
    for (let n = 0; n < 4; n++) {
      if ((n + 2) % 4 === d && c) continue;
      const [nx, ny] = [x + ways[n][0], y + ways[n][1]];
      if (nx < 0 || ny < 0 || nx > cols || ny > rows) continue;
      const line = edge([x, y], [nx, ny]),
        other = taken.get(line),
        spot = nx + "," + ny,
        next =
          c +
          1 +
          (n === d || !c ? 0 : 1.2) +
          (nx === to[0] && ny === to[1] ? 0 : blocked.get(spot) || 0) +
          (other === undefined ? 0 : other === net ? -0.4 : 9),
        key = id(nx, ny, n);
      if (next < (cost.get(key) ?? Infinity)) {
        cost.set(key, next);
        back.set(key, here);
        open.push([next, nx, ny, n]);
      }
    }
  }
  const path: Spot[] = [];
  for (
    let at: number | undefined = end;
    at !== undefined && at >= 0;
    at = back.get(at)
  ) {
    const cell = at >> 2;
    path.unshift([cell % (cols + 1), Math.floor(cell / (cols + 1))]);
  }
  return path.length ? path : [from, to];
}
const edge = (a: Spot, b: Spot) =>
  a[0] < b[0] || a[1] < b[1] ? a + "|" + b : b + "|" + a;

// How far a point is from a wire, in units of the drawing.
function away([x, y]: Spot, path: Spot[]) {
  let least = Infinity;
  for (let i = 1; i < path.length; i++) {
    const [ax, ay, bx, by] = [...path[i - 1], ...path[i]].map((n) => n * CELL),
      long = (bx - ax) ** 2 + (by - ay) ** 2 || 1,
      t = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long,
      at = Math.max(0, Math.min(1, t));
    least = Math.min(
      least,
      Math.hypot(x - ax - at * (bx - ax), y - ay - at * (by - ay)),
    );
  }
  return least;
}

// --- the board itself --------------------------------------------------------------------------
export function board(o: BoardOptions) {
  const [cols, rows] = o.size || [16, 10],
    wired = o.wires !== false,
    offers = (o.offer || []).map((x) =>
      typeof x === "string" ? { kind: x } : x,
    );
  for (const [id, k] of Object.entries(o.kinds)) {
    if ((k.size[0] + k.size[1]) % 2 && k.turns !== false && k.ports?.length)
      throw Error(
        `Part "${id}" can turn, so both numbers of its size have to be even or both odd. Or set turns: false.`,
      );
    for (const p of k.ports || [])
      if (!p.every(Number.isInteger))
        throw Error(`The ports of "${id}" have to be whole cells.`);
  }
  for (const p of [...offers, ...o.state.parts])
    if (!o.kinds[p.kind]) throw Error(`There is no kind of part "${p.kind}".`);
  let state = o.state,
    // The part or wire that was tapped, and the connection a new wire starts at.
    chosen = "",
    start = "",
    // While something is dragged.
    moving: Part | null = null,
    loose: Spot | null = null,
    // Where the wires run now, by their position in the list.
    lanes: Spot[][] = [],
    pressed = 0;
  const picture = svg("svg", {
      viewBox: `${-EDGE} ${-EDGE} ${cols * CELL + 2 * EDGE} ${rows * CELL + 2 * EDGE}`,
      class: "board",
      role: "group",
      "aria-label": say("Board"),
    }) as SVGSVGElement,
    palette = el("div", {
      class: "palette",
      role: "group",
      "aria-label": say("Parts"),
    }),
    details = el("div", { class: "details" }),
    all = el(
      "div",
      { class: "boardTool" },
      offers.length > 0 && !o.locked && palette,
      picture,
      !o.locked && details,
    );
  // Only as large as it has to be, so that a small board does not fill the screen.
  picture.style.maxWidth = cols * 46 + "px";

  const part = (id: string) => state.parts.find((p) => p.id === id),
    // The dragged one is drawn where the finger is.
    shown = () =>
      moving
        ? state.parts.some((p) => p.id === moving!.id)
          ? state.parts.map((p) => (p.id === moving!.id ? moving! : p))
          : [...state.parts, moving]
        : state.parts,
    name = (p: Part) => o.kinds[p.kind].name + " " + p.id;
  function set(next: BoardState) {
    state = next;
    o.change(state);
    draw();
  }
  const split = (key: string): [string, number] => {
    const at = key.lastIndexOf(".");
    return [key.slice(0, at), Number(key.slice(at + 1))];
  };
  function spot(key: string): Spot | null {
    const [id, n] = split(key),
      p = shown().find((x) => x.id === id),
      at = p && o.kinds[p.kind].ports?.[n];
    return p && at ? place(o.kinds[p.kind], p, at) : null;
  }
  const inside = (p: Part): Part => {
    const [w, h] = box(o.kinds[p.kind], p.turn);
    return {
      ...p,
      x: Math.max(0, Math.min(cols - w, Math.round(p.x))),
      y: Math.max(0, Math.min(rows - h, Math.round(p.y))),
    };
  };
  const free = (p: Part) => {
    const [w, h] = box(o.kinds[p.kind], p.turn);
    return !state.parts.some((q) => {
      if (q.id === p.id) return false;
      const [a, b] = box(o.kinds[q.kind], q.turn);
      return p.x < q.x + a && q.x < p.x + w && p.y < q.y + b && q.y < p.y + h;
    });
  };
  // Room for a finger between two connections, and for the wire that joins them.
  const roomy = (p: Part) => {
    const ends = (q: Part) =>
        (o.kinds[q.kind].ports || []).map((at) =>
          place(o.kinds[q.kind], q, at),
        ),
      mine = wired ? ends(p) : [];
    return !state.parts.some(
      (q) =>
        q.id !== p.id &&
        mine.some(([a, b]) =>
          ends(q).some(([x, y]) => Math.hypot(a - x, b - y) < 2),
        ),
    );
  };
  // The free place that is nearest to where it should be.
  function nearest(p: Part) {
    const spots: Part[] = [];
    for (let y = 0; y <= rows; y++)
      for (let x = 0; x <= cols; x++) spots.push({ ...p, x, y });
    const all = spots
      .filter((q) => {
        const same = inside(q);
        return same.x === q.x && same.y === q.y && free(q);
      })
      .sort(
        (a, b) =>
          Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y),
      );
    return all.find(roomy) || all[0];
  }
  const left = (offer: { kind: string; most?: number }) =>
    (offer.most ?? Infinity) -
    state.parts.filter((p) => p.kind === offer.kind && !p.fixed).length;
  function fresh(kind: string): Part {
    const k = o.kinds[kind],
      mark = k.mark || k.name[0].toUpperCase();
    let n = 1;
    while (part(mark + n)) n++;
    return { id: mark + n, kind, x: 0, y: 0, ...k.values };
  }
  function add(kind: string) {
    const [w, h] = o.kinds[kind].size,
      p = nearest({ ...fresh(kind), x: (cols - w) / 2, y: (rows - h) / 2 });
    if (!p) return;
    chosen = p.id;
    set({ ...state, parts: [...state.parts, p] });
  }
  function remove(id = chosen) {
    if (id.startsWith("wire:")) {
      const n = Number(id.slice(5));
      chosen = "";
      return set({ ...state, wires: state.wires.filter((_, i) => i !== n) });
    }
    const p = part(id);
    if (!p || p.fixed) return;
    chosen = "";
    set({
      parts: state.parts.filter((x) => x !== p),
      wires: state.wires.filter(
        (w) => ![w.from, w.to].some((x) => split(x)[0] === id),
      ),
    });
  }
  function turn(id = chosen) {
    const p = part(id);
    if (!p || p.fixed || o.kinds[p.kind].turns === false) return;
    // It turns around its middle, as far as the grid allows.
    const [w, h] = box(o.kinds[p.kind], p.turn),
      next = nearest({
        ...p,
        turn: ((p.turn || 0) + 1) % 4,
        x: Math.round(p.x + (w - h) / 2),
        y: Math.round(p.y + (h - w) / 2),
      });
    if (next) put(next);
  }
  const put = (p: Part) =>
    set({ ...state, parts: state.parts.map((x) => (x.id === p.id ? p : x)) });
  function connect(from: string, to: string) {
    start = "";
    loose = null;
    const same = (w: Wire) =>
      (w.from === from && w.to === to) ||
      (o.wires !== "arrows" && w.from === to && w.to === from);
    if (from === to || state.wires.some(same)) return draw();
    set({ ...state, wires: [...state.wires, { from, to }] });
  }
  // The connection next to a point.
  function near([x, y]: Spot, not = "") {
    let best = "",
      far = 1.1;
    for (const p of state.parts)
      (o.kinds[p.kind].ports || []).forEach((at, n) => {
        const [a, b] = place(o.kinds[p.kind], p, at),
          d = Math.hypot(a - x / CELL, b - y / CELL);
        if (d < far && p.id + "." + n !== not)
          [best, far] = [p.id + "." + n, d];
      });
    return best;
  }

  // What a finger at this place can mean, the most likely first. Areas that lie on top of
  // each other would hide something, so the distance decides and not what is drawn last.
  function under(e: PointerEvent): string[] {
    const [x, y] = point(picture, e),
      // A finger needs the same room on a small drawing.
      px = 1 / (picture.getScreenCTM()?.a || 1),
      bodies = state.parts
        .filter((p) => {
          const [w, h] = box(o.kinds[p.kind], p.turn);
          return (
            x >= p.x * CELL &&
            x <= (p.x + w) * CELL &&
            y >= p.y * CELL &&
            y <= (p.y + h) * CELL
          );
        })
        .map((p) => p.id),
      lines = lanes
        .map((path, i) => ({ path, key: "wire:" + i, d: away([x, y], path) }))
        // On top of a part it has to be the wire itself.
        .filter((l) => l.d <= (bodies.length ? 6 : Math.max(8, 12 * px)))
        .sort((a, b) => a.d - b.d),
      rest = [...lines.map((l) => l.key), ...bodies],
      port = wired ? near([x, y]) : "";
    if (!port) return rest;
    const [a, b] = spot(port)!,
      d = Math.hypot(a * CELL - x, b * CELL - y),
      // A short wire keeps its middle for itself.
      short = Math.min(
        ...lines
          .filter((l) => {
            const w = state.wires[Number(l.key.slice(5))];
            return w.from === port || w.to === port;
          })
          .map((l) => (l.path.length - 1) * CELL * 0.35),
      );
    // Whoever has begun a wire is looking for its other end.
    if (start || d <= Math.min(11, short)) return [port];
    return rest.length || d > 20 * px ? rest : [port];
  }

  // --- drawing ---------------------------------------------------------------------------------
  function draw() {
    const active = (document.activeElement as HTMLElement | null)?.dataset?.key,
      parts = shown(),
      live = o.live?.({ ...state, parts }) || {},
      // What it costs a wire to go there.
      blocked = new Map<string, number>(),
      taken = new Map<string, string>();
    for (const p of parts) {
      const [w, h] = box(o.kinds[p.kind], p.turn);
      for (let x = p.x; x <= p.x + w; x++)
        for (let y = p.y; y <= p.y + h; y++)
        // Along the border if there is no better way, and hardly ever through a part.
        {
          const wide = x > p.x && x < p.x + w,
            high = y > p.y && y < p.y + h,
            cost = (wide && high) || w < 2 || h < 2 ? 14 : wide || high ? 3 : 0,
            at = Math.round(x) + "," + Math.round(y);
          blocked.set(at, Math.max(cost, blocked.get(at) || 0));
        }
    }
    const up = new Map<string, string>(),
      root = (x: string): string => (up.has(x) ? root(up.get(x)!) : x);
    for (const w of state.wires)
      if (root(w.from) !== root(w.to)) up.set(root(w.from), root(w.to));
    lanes = state.wires.map(() => []);
    const wires = state.wires.map((w, i) => {
      const a = spot(w.from),
        b = spot(w.to);
      if (!a || !b) return null;
      const net = o.wires === "arrows" ? String(i) : root(w.from),
        path = route(a, b, [cols, rows], blocked, taken, net);
      for (let k = 1; k < path.length; k++)
        taken.set(edge(path[k - 1], path[k]), net);
      lanes[i] = path;
      return { path, net, i };
    });
    const picked = (i: number) => chosen === "wire:" + i,
      lay = (w: { path: Spot[]; i: number }) =>
        line(w.path, w.i, live.wires?.[w.i]);
    // A dot where three lines of one net meet, as in a drawing on paper.
    const meet = new Map<string, Set<string>>();
    for (const w of o.wires === "arrows" ? [] : wires)
      for (let k = 1; k < (w?.path.length || 0); k++) {
        const [a, b] = [String(w!.path[k - 1]), String(w!.path[k])];
        for (const [x, y] of [
          [a, b],
          [b, a],
        ])
          // Wires of two nets may cross. That is no connection, so no dot.
          meet.set(
            w!.net + "|" + x,
            (meet.get(w!.net + "|" + x) || new Set()).add(y),
          );
      }
    picture.replaceChildren(
      ...([
        o.locked ? null : grid(),
        ...wires.map((w) => w && !picked(w.i) && lay(w)),
        ...[...meet]
          .filter(([, ends]) => ends.size > 2)
          .map(([at]) => {
            const [x, y] = at
              .slice(at.lastIndexOf("|") + 1)
              .split(",")
              .map(Number);
            return svg("circle", {
              class: "joint",
              cx: x * CELL,
              cy: y * CELL,
              r: 3.4,
            });
          }),
        ...parts.map((p) => figure(p, live.parts?.[p.id] || {})),
        // A wire that was tapped shows its whole way, also across a part.
        ...wires.map((w) => w && picked(w.i) && lay(w)),
        start && loose ? rubber() : null,
        // On top, so that a wire never covers a connection.
        ...(wired ? parts.flatMap(sockets) : []),
      ].filter(Boolean) as Node[]),
    );
    choices();
    inspect();
    if (active)
      all
        .querySelector<HTMLElement>(`[data-key="${CSS.escape(active)}"]`)
        ?.focus({ preventScroll: true });
  }
  function grid() {
    const dots = [];
    for (let y = 0; y <= rows; y++)
      for (let x = 0; x <= cols; x++) dots.push(`M${x * CELL} ${y * CELL}h.01`);
    return svg("path", { class: "dots", d: dots.join("") });
  }
  const path = (spots: Spot[]) => {
    // Only the corners, a little round.
    const turns = spots.filter((p, i) => {
      const [a, b] = [spots[i - 1], spots[i + 1]];
      return (
        !a ||
        !b ||
        (a[0] - p[0]) * (b[1] - p[1]) !== (a[1] - p[1]) * (b[0] - p[0])
      );
    });
    return turns
      .map(([x, y], i) => {
        const [a, b] = [turns[i - 1], turns[i + 1]],
          to = (q: Spot) => {
            const d = Math.hypot(q[0] - x, q[1] - y) || 1,
              r = Math.min(0.3, d / 2);
            return `${(x + ((q[0] - x) / d) * r) * CELL} ${(y + ((q[1] - y) / d) * r) * CELL}`;
          };
        return !a
          ? `M${x * CELL} ${y * CELL}`
          : !b
            ? `L${x * CELL} ${y * CELL}`
            : `L${to(a)}Q${x * CELL} ${y * CELL} ${to(b)}`;
      })
      .join("");
  };
  function line(
    spots: Spot[],
    i: number,
    live: { tone?: Tone; flow?: number } = {},
  ) {
    const d = path(spots),
      key = "wire:" + i,
      w = state.wires[i],
      parts = [
        svg("path", { class: "wire", d }),
        live.flow
          ? svg("path", {
              class: "flow" + (live.flow < 0 ? " back" : ""),
              d,
              // Faster for more, but always slow enough to follow.
              style: `animation-duration:${Math.max(0.4, Math.min(4, 1 / Math.abs(live.flow))).toFixed(2)}s`,
            })
          : null,
      ];
    if (o.wires === "arrows" && spots.length > 1) {
      const [bx, by] = spots.at(-1)!,
        [ax, ay] = spots.at(-2)!,
        angle = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
      parts.push(
        svg("path", {
          class: "tip",
          d: "M0 0L-10 -5.5V5.5Z",
          transform: `translate(${(bx - Math.sign(bx - ax) * 0.25) * CELL} ${(by - Math.sign(by - ay) * 0.25) * CELL}) rotate(${angle})`,
        }),
      );
    }
    return svg(
      "g",
      {
        class: ["line", live.tone, chosen === key && "chosen"]
          .filter(Boolean)
          .join(" "),
        "data-key": key,
        ...(o.locked
          ? {}
          : {
              tabindex: 0,
              role: "button",
              "aria-label": say("Wire from {} to {}", w.from, w.to),
              // From a screen reader, which presses without a place.
              onclick: () => Date.now() - pressed > 500 && pick(key),
              onkeydown: keys,
            }),
      },
      !o.locked && svg("path", { class: "grip", d }),
      parts,
    );
  }
  // Where the words of a part have room: a value above it and what happens below it,
  // both next to it if it stands upright. At the edge of the board on the other side.
  function beside(
    p: Part,
    bw: number,
    bh: number,
    words: string[],
    silent: boolean,
  ) {
    if (bh > bw) {
      const long = 7.5 * Math.max(0, ...words.map((t) => t.length)) + 5,
        left =
          (cols - p.x - bw) * CELL + EDGE < long && p.x * CELL + EDGE >= long;
      return words.map((_, i) => ({
        x: left ? -5 : bw * CELL + 5,
        y: (bh * CELL) / 2 + 5 + (i - (words.length - 1) / 2) * 15,
        "text-anchor": left ? "end" : "start",
      }));
    }
    let up = 0,
      down = 0;
    return words.map((_, i) => {
      const roof = p.y * CELL + EDGE - up * 15 >= 17,
        floor = (rows - p.y - bh) * CELL + EDGE - down * 15 >= 17,
        above = i || silent ? !floor && roof : roof || !floor;
      return {
        x: (bw * CELL) / 2,
        y: above ? -5 - 15 * up++ : bh * CELL + 14 + 15 * down++,
        "text-anchor": "middle",
      };
    });
  }
  function figure(p: Part, live: Live) {
    const k = o.kinds[p.kind],
      [w, h] = k.size,
      [bw, bh] = box(k, p.turn),
      fixed = o.locked || p.fixed,
      value = k.label ? k.label(p) : "",
      // R1, as in every circuit diagram, so that a task can speak of it.
      text = [k.mark && !value.includes(p.id) && p.id, value]
        .filter(Boolean)
        .join(" "),
      words = [text, live.say].filter(Boolean) as string[],
      spots = beside(p, bw, bh, words, !text),
      g = svg(
        "g",
        {
          class: [
            "part",
            live.tone,
            chosen === p.id && "chosen",
            fixed && "fixed",
          ]
            .filter(Boolean)
            .join(" "),
          transform: `translate(${p.x * CELL} ${p.y * CELL})`,
          "data-key": p.id,
          ...(o.locked
            ? {}
            : {
                tabindex: 0,
                role: "button",
                "aria-label": [name(p), ...words].join(", "),
                onkeydown: keys,
              }),
        },
        svg("rect", {
          class: "ground",
          width: bw * CELL,
          height: bh * CELL,
          rx: 7,
        }),
        svg(
          "g",
          {
            class: "drawing",
            transform: `translate(${(bw * CELL) / 2} ${(bh * CELL) / 2}) rotate(${(p.turn || 0) * 90}) translate(${(-w * CELL) / 2} ${(-h * CELL) / 2})`,
          },
          k.draw(p, live),
        ),
        words.map((t, i) =>
          svg(
            "text",
            {
              class: i || !text ? "live" : "label",
              ...spots[i],
            },
            t,
          ),
        ),
      );
    if (!o.locked) g.style.touchAction = "none";
    return g;
  }
  // A finger is less steady than a mouse.
  const steady = (e: PointerEvent) => (e.pointerType === "touch" ? 10 : 6);
  // Moves a part, whether it comes from the board or from the row of parts.
  function hold(
    e: PointerEvent,
    { tap, part: get }: { tap?: () => void; part: () => Part | null },
  ) {
    const begin = point(picture, e);
    let p: Part | null = null,
      at: Spot = [0, 0];
    follow(
      () => picture,
      e,
      steady(e),
      () => {
        p = get();
        if (!p) return false;
        const [w, h] = box(o.kinds[p.kind], p.turn);
        at = part(p.id)
          ? [p.x - begin[0] / CELL, p.y - begin[1] / CELL]
          : [-w / 2, -h / 2];
      },
      (e) => {
        const [x, y] = point(picture, e);
        moving = inside({ ...p!, x: x / CELL + at[0], y: y / CELL + at[1] });
        draw();
      },
      (moved, cancelled) => {
        const last = moving;
        moving = null;
        if (!moved || !last) {
          if (!cancelled) tap?.();
          return;
        }
        const to = cancelled ? null : nearest(last);
        if (!to) return draw();
        chosen = to.id;
        if (part(to.id)) put(to);
        else set({ ...state, parts: [...state.parts, to] });
        attend(to.id);
      },
    );
  }
  function rubber() {
    const a = spot(start);
    return a
      ? svg("path", {
          class: "wire loose",
          d: `M${a[0] * CELL} ${a[1] * CELL}L${loose![0]} ${loose![1]}`,
        })
      : null;
  }
  function sockets(p: Part) {
    return (o.kinds[p.kind].ports || []).map((at, n) => {
      const [x, y] = place(o.kinds[p.kind], p, at),
        key = p.id + "." + n,
        used = state.wires.some((w) => w.from === key || w.to === key),
        g = svg(
          "g",
          {
            class: ["port", used && "used", start === key && "chosen"]
              .filter(Boolean)
              .join(" "),
            "data-key": key,
            transform: `translate(${x * CELL} ${y * CELL})`,
            ...(o.locked
              ? {}
              : {
                  tabindex: 0,
                  role: "button",
                  "aria-pressed": String(start === key),
                  "aria-label": say("{}, connection {}", name(p), n + 1),
                  onkeydown(e: KeyboardEvent) {
                    if (e.key !== "Enter" && e.key !== " ") return keys(e);
                    e.preventDefault();
                    tapPort(key);
                  },
                }),
          },
          !o.locked && svg("circle", { class: "grip", r: 14 }),
          svg("circle", { class: "socket", r: 4 }),
        );
      if (!o.locked) g.style.touchAction = "none";
      return g;
    });
  }
  // Tap one connection and then another one, or pull a wire between them.
  function tapPort(key: string) {
    if (start) return connect(start, key);
    chosen = "";
    start = key;
    draw();
  }
  function pull(key: string, e: PointerEvent) {
    follow(
      () => picture,
      e,
      steady(e),
      () => {
        start = key;
      },
      (e) => {
        loose = point(picture, e);
        const to = near(loose, key),
          at = to && spot(to);
        if (at) loose = [at[0] * CELL, at[1] * CELL];
        draw();
      },
      (moved, cancelled) => {
        if (!moved) {
          if (!cancelled) {
            tapPort(key);
            attend(key);
          }
          return;
        }
        const to = loose && !cancelled && near(loose, key);
        if (to) return connect(key, to);
        start = "";
        loose = null;
        draw();
      },
    );
  }
  // The keyboard goes on where the finger was, so Delete never hits a neighbour.
  const attend = (key: string) =>
    picture
      .querySelector<SVGElement>(`[data-key="${CSS.escape(key)}"]`)
      ?.focus({ preventScroll: true });
  function pick(key: string) {
    start = "";
    chosen = chosen === key ? "" : key;
    draw();
  }
  // After a tap, a browser would move the keyboard to whatever is drawn on top.
  picture.addEventListener("mousedown", (e) => e.preventDefault());
  picture.addEventListener("pointerdown", (e) => {
    if (o.locked || e.button) return;
    pressed = Date.now();
    // What somebody is typing counts before anything else happens.
    const field = document.activeElement;
    if (field instanceof HTMLInputElement) field.blur();
    let keys = under(e);
    if (!keys.length) {
      const own = (e.target as Element).closest<SVGElement>("[data-key]");
      keys = own ? [own.dataset.key!] : [];
    }
    if (!keys.length) {
      if (!chosen && !start) return;
      chosen = start = "";
      return draw();
    }
    const [first] = keys,
      body = keys.map(part).find((p) => p);
    if (!part(first) && !first.startsWith("wire:")) return pull(first, e);
    hold(e, {
      // Another tap at the same place takes what lies below it.
      tap() {
        const next = keys[keys.indexOf(chosen) + 1] || "";
        pick(next || chosen);
        if (next) attend(next);
      },
      part: () => (body && !body.fixed ? part(body.id) || null : null),
    });
  });
  function keys(e: KeyboardEvent) {
    const key = (e.currentTarget as HTMLElement).dataset.key!,
      p = part(key),
      by = ARROWS[e.key];
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Enter" || e.key === " ") pick(key);
    else if (e.key === "Delete" || e.key === "Backspace") remove(key);
    else if (e.key === "Escape" && (chosen || start)) {
      chosen = start = "";
      draw();
    } else if (/^r$/i.test(e.key)) turn(key);
    else if (by && p && !p.fixed) {
      // Over what is in the way, to the next place with room.
      const spots: Part[] = [];
      for (let n = 1; n <= Math.max(cols, rows); n++) {
        const q = { ...p, x: p.x + n * by[0], y: p.y + n * by[1] },
          same = inside(q);
        if (same.x !== q.x || same.y !== q.y) break;
        if (free(q)) spots.push(q);
      }
      const next = spots.find(roomy) || spots[0];
      if (next) put(next);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }

  // --- above and below it -----------------------------------------------------------------------
  function choices() {
    if (o.locked) return;
    palette.replaceChildren(
      ...offers.map((offer) => {
        const k = o.kinds[offer.kind],
          [w, h] = k.size,
          rest = left(offer),
          b = el(
            "button",
            {
              type: "button",
              disabled: rest <= 0,
              "data-key": "new:" + offer.kind,
              "aria-label": say("Add {}", k.name),
            },
            svg(
              "svg",
              {
                viewBox: `-3 -3 ${w * CELL + 6} ${h * CELL + 6}`,
                class: "part",
                "aria-hidden": "true",
              },
              k.draw({ id: "", kind: offer.kind, x: 0, y: 0, ...k.values }, {}),
            ),
            el("span", k.name),
            Number.isFinite(rest) && el("small", String(Math.max(0, rest))),
          );
        // A tap puts it in the middle. It can also be pulled onto the board.
        let pulled = false;
        b.addEventListener("click", () => {
          if (!pulled) add(offer.kind);
          pulled = false;
        });
        b.style.touchAction = "none";
        b.addEventListener("pointerdown", (e) => {
          if (e.button) return;
          hold(e, {
            part: () => {
              pulled = true;
              return rest > 0 ? fresh(offer.kind) : null;
            },
          });
        });
        return b;
      }),
    );
  }
  function inspect() {
    if (o.locked) return;
    const p = part(chosen),
      k = p && o.kinds[p.kind],
      act = (text: string, key: string, run: () => void) =>
        el("button", { type: "button", "data-key": key, onclick: run }, text);
    details.replaceChildren(
      ...([
        start && el("span", say("Now tap where the wire should go.")),
        // The sure way to a wire that is short or lies under others.
        ...(start ? state.wires : []).map((w, i) => {
          if (w.from !== start && w.to !== start) return null;
          const [id, n] = split(w.from === start ? w.to : w.from),
            other = part(id);
          return (
            other &&
            act(
              say(
                "Remove the wire to {}",
                (o.kinds[other.kind].ports || []).length > 1
                  ? say("{}, connection {}", name(other), n + 1)
                  : name(other),
              ),
              "do:cut" + i,
              () => {
                start = "";
                remove("wire:" + i);
              },
            )
          );
        }),
        p && el("strong", name(p)),
        !start &&
          !chosen &&
          state.parts.length > 0 &&
          wired &&
          el(
            "span",
            say("Tap two connections to wire them.") +
              (state.parts.some((p) => !p.fixed)
                ? " " + say("Tap a part to change it.")
                : ""),
          ),
        ...(p && !p.fixed ? k!.fields || [] : []).map((f) => {
          const value = p![f.key],
            save = (value: unknown) => put({ ...p!, [f.key]: value }),
            unit = f.unit ? " " + f.unit : "";
          if (f.options)
            return choice({
              label: f.label,
              options: f.options.map((x) =>
                typeof x === "object"
                  ? x
                  : {
                      value: x,
                      label: typeof x === "number" ? number(x, 6) + unit : x,
                    },
              ),
              value,
              change: save,
            });
          const input = el("input", {
            type: "number",
            step: "any",
            min: f.min,
            max: f.max,
            value: value,
            onchange() {
              const n = Number((input as HTMLInputElement).value);
              if (
                !Number.isFinite(n) ||
                (input as HTMLInputElement).value === ""
              )
                return draw();
              save(
                Math.max(f.min ?? -Infinity, Math.min(f.max ?? Infinity, n)),
              );
            },
          });
          return el(
            "label",
            { class: "choice" },
            el("span", f.label),
            input,
            f.unit,
          );
        }),
        p &&
          !p.fixed &&
          k!.turns !== false &&
          act(say("Turn"), "do:turn", () => turn()),
        (chosen.startsWith("wire:") || (p && !p.fixed)) &&
          act(say("Remove"), "do:remove", () => remove()),
      ].filter(Boolean) as Node[]),
    );
  }
  draw();
  return all;
}
