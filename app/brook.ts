// Today's session as a picture: one stepping stone per activity. The scene is
// the plan, so its length and colours always match what the button starts.
import { Flora } from "./flora.ts";
import type { Light } from "./types.ts";

const F = Flora;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
function ridge(w: number, y: number, rise: number, seed: string, n = 9) {
  const r = F.random(seed),
    pts: [number, number][] = [];
  for (let i = -1; i <= n + 1; i++) pts.push([(i / n) * w, y - r() * rise]);
  return pts;
}
export interface BrookModel {
  items: { kind: "lesson" | "recall" }[];
  done: number;
  theme: Light;
  // How far down the sun or the moon stands, for a sky with words in it.
  light?: () => number | undefined;
}
interface Spot {
  x: number;
  y: number;
  bank?: boolean;
  item?: BrookModel["items"][number];
}
function create(canvas: HTMLCanvasElement) {
  const g = canvas.getContext("2d")!;
  let view: BrookModel = { items: [], done: 0, theme: "dusk" },
    backdrop: HTMLCanvasElement,
    key = "",
    place = 0,
    run: { from: number; to: number; start: number; pace: number } | null =
      null,
    frame: number | null = null,
    blink = 0;
  const size = () => [canvas.clientWidth || 900, canvas.clientHeight || 280];
  // Index 0 is the left bank, n + 1 the right bank.
  function spots(w: number, h: number) {
    const n = view.items.length,
      left = Math.max(74, w * 0.115),
      right = w - Math.max(84, w * 0.12),
      y = h - 52;
    const list: Spot[] = [{ x: left, y: y - 20, bank: true }];
    for (let i = 0; i < n; i++) {
      const t = (i + 1) / (n + 1);
      list.push({
        x: left + 34 + (right - left - 68) * t,
        y: y + 6 + Math.sin(t * Math.PI) * 12 + (i % 2 ? 8 : -6),
        item: view.items[i],
      });
    }
    list.push({ x: right, y: y - 22, bank: true });
    return list;
  }
  function scenery(w: number, h: number, ratio: number) {
    const c = document.createElement("canvas");
    c.width = w * ratio;
    c.height = h * ratio;
    const g = c.getContext("2d")!,
      day = view.theme === "day",
      p = F.light(view.theme),
      r = F.random("brook");
    g.scale(ratio, ratio);
    const horizon = h - 116,
      sky = g.createLinearGradient(0, 0, 0, horizon + 20);
    p.sky.forEach((colour, i) =>
      sky.addColorStop([0, 0.42, 0.78, 1][i], colour),
    );
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    const mx = w * 0.78,
      my = view.light?.() ?? h * 0.24;
    F.halo(
      g,
      mx,
      my,
      day ? 120 : 92,
      day ? "#fff2c4" : "#ffe9c9",
      day ? 0.9 : 0.42,
    );
    F.oval(
      g,
      mx,
      my,
      day ? 25 : 21,
      day ? 25 : 21,
      day ? "#fff4cf" : "#fff0d6",
    );
    if (day)
      for (const [x, y, s] of [
        [0.64, 0.1, 0.75],
        [0.93, 0.33, 0.85],
      ])
        for (const [a, b, q] of [
          [-22, 3, 15],
          [0, -4, 20],
          [23, 4, 14],
        ])
          F.oval(
            g,
            w * x + a * s,
            h * y + b * s,
            q * 1.5 * s,
            q * 0.72 * s,
            "#ffffffb8",
          );
    else {
      F.oval(g, mx - 6, my - 4, 4.4, 3.6, "#e8d4bb");
      F.oval(g, mx + 6, my + 6, 3, 2.5, "#e8d4bb");
      for (let i = 0; i < 46; i++) {
        g.globalAlpha = 0.25 + r() * 0.6;
        const s = 0.6 + r() * 0.9;
        F.oval(g, r() * w, r() * horizon * 0.72, s, s, "#fff3dc");
      }
      g.globalAlpha = 1;
    }
    p.hills.forEach((colour, i) => {
      const y = horizon - 36 + i * 19,
        pts = ridge(w, y, 52 - i * 12, "hill" + i, 6 + i * 2);
      const d = F.smooth([...pts, [w * 1.3, h * 1.4], [-w * 0.3, h * 1.4]]);
      F.shape(g, d, colour);
      if (i) {
        const q = F.random("pines" + i);
        for (let k = 0; k < w / (i === 1 ? 26 : 34); k++) {
          const x = q() * w,
            j = Math.min(
              pts.length - 2,
              Math.max(0, Math.floor((x / w) * (6 + i * 2) + 1)),
            ),
            [a, b] = [pts[j], pts[j + 1]],
            top = a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0] || 1);
          const tall = (i === 1 ? 11 : 19) * (0.7 + q() * 0.7);
          F.shape(
            g,
            `M${x - tall * 0.34} ${top + 6}L${x} ${top - tall}L${x + tall * 0.34} ${top + 6}Z`,
            colour,
          );
        }
      }
    });
    // Water between two banks.
    const top = h - 92,
      water = g.createLinearGradient(0, top, 0, h);
    water.addColorStop(0, day ? "#a9dbe0" : "#3b5a72");
    water.addColorStop(1, day ? "#83c3cb" : "#1c3a4a");
    g.fillStyle = water;
    g.fillRect(0, top, w, h - top);
    g.lineCap = "round";
    for (let i = 0; i < w / 17; i++) {
      const y = top + 7 + r() * (h - top - 12),
        x = r() * w,
        l = 8 + r() * 32;
      g.globalAlpha = day ? 0.55 : 0.12 + r() * 0.14;
      F.shape(g, `M${x} ${y}h${l}`, null, day ? "#ffffff" : "#f1c79b", 1.7);
    }
    g.globalAlpha = 1;
    // The light lies on the water below the moon.
    for (let i = 0; i < 9; i++) {
      g.globalAlpha = 0.5 - i * 0.045;
      F.oval(
        g,
        mx + (r() - 0.5) * 14,
        top + 7 + i * 8.6,
        17 - i + r() * 8,
        1.5,
        day ? "#fffdf0" : "#ffe3bb",
      );
    }
    g.globalAlpha = 1;
    const tones = p.ground.woodland,
      L = Math.max(74, w * 0.115) + 38,
      R = w - Math.max(84, w * 0.12) - 40;
    for (const [edge, sign] of [
      [L, -1],
      [R, 1],
    ]) {
      const far = sign < 0 ? -80 : w + 80,
        bank = (dy: number, dx: number) =>
          F.smooth([
            [far, top - 26 + dy],
            [edge + sign * 84, top - 18 + dy],
            [edge + sign * 24 + dx, top + 2 + dy],
            [edge + dx, top + 34 + dy],
            [edge + sign * 30 + dx, h + 20],
            [far, h + 40],
          ]);
      F.shape(g, bank(11, -sign * 3), p.cliff[1]);
      F.shape(g, bank(5, -sign * 1), p.cliff[0]);
      F.shape(g, bank(0, 0), tones[0]);
      F.shape(g, bank(-7, sign * 7), tones[1]);
    }
    const plants: [number, number, string, number][] = [
      [L - 116, top - 12, "oak", 1.0],
      [L - 58, top - 15, "birch", 0.8],
      [L - 150, top + 10, "pine", 0.95],
      [R + 62, top - 15, "pine", 0.8],
      [R + 148, top - 8, "cherry", 0.98],
    ];
    for (const [x, y, kind, s] of plants.sort((a, b) => a[1] - b[1]))
      F.at(g, x, y, 1, () => F.tree(g, kind, s, F.leaves(p, kind), p.trunk));
    F.reeds(g, L - 2, top + 42, 0.9, p.leaf.green);
    F.reeds(g, R + 8, top + 40, 0.8, p.leaf.green);
    F.rock(g, L - 108, h - 16, 1, view.theme);
    F.bush(g, R + 118, h - 14, 1.1, p.leaf.green);
    for (const [x, y, k] of [
      [L - 84, h - 22, 0],
      [L - 70, h - 14, 1],
      [R + 74, h - 12, 2],
      [R + 92, h - 24, 0],
    ])
      F.flower(g, x, y, ["#ffb0cf", "#fff6dc", "#b9a2ff"][k], 1.3);
    return c;
  }
  function lantern(
    g: CanvasRenderingContext2D,
    x: number,
    y: number,
    lit: boolean,
  ) {
    F.shape(
      g,
      `M${x} ${y}V${y - 58}Q${x} ${y - 70} ${x - 12} ${y - 70}`,
      null,
      "#4d3a45",
      4,
    );
    if (lit) F.halo(g, x - 13, y - 54, 52, "#ffcf7a", 0.85);
    F.shape(
      g,
      `M${x - 20} ${y - 65}h14l3 18h-20Z`,
      lit ? "#ffe3a1" : "#8d8272",
      F.ink,
      2.2,
    );
    F.shape(g, `M${x - 22} ${y - 66}h18`, null, F.ink, 3);
  }
  function draw(now = performance.now()) {
    frame = null;
    const [w, h] = size(),
      ratio = Math.min(2, devicePixelRatio || 1),
      next = [w, h, ratio, view.theme, view.light?.()].join();
    if (next !== key) {
      key = next;
      canvas.width = w * ratio;
      canvas.height = h * ratio;
      backdrop = scenery(w, h, ratio);
    }
    const list = spots(w, h),
      n = list.length - 1,
      end = Math.min(
        n,
        view.items.length && view.done >= view.items.length ? n : view.done,
      );
    let busy = false,
      pose: Parameters<typeof F.lemma>[4] = {
        blink: now > blink && now < blink + 130,
      },
      at = place,
      lift = 0;
    if (run) {
      const legs = Math.abs(run.to - run.from) || 1,
        t = Math.max(0, Math.min(1, (now - run.start) / (legs * run.pace))),
        u = t * legs,
        leg = Math.min(legs - 1, Math.floor(u)),
        part = u - leg;
      at = run.from + Math.sign(run.to - run.from) * u;
      lift = Math.sin(part * Math.PI) * 30;
      pose = {
        squash: part < 0.12 || part > 0.88 ? 0.8 : -0.7,
        ears: 0.25,
        turn: 1,
      };
      if (t >= 1) {
        place = run.to;
        at = place;
        lift = 0;
        run = null;
      }
      busy = true;
    } else if (view.items.length && place === n) pose.happy = true;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(backdrop, 0, 0);
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    lantern(
      g,
      list[n].x + 40,
      list[n].y + 10,
      view.items.length > 0 && at >= n - 0.02,
    );
    list.forEach((s, i) => {
      if (s.bank) return;
      const lesson = s.item?.kind !== "recall",
        size = lesson ? 23 : 16,
        past = i <= at + 0.02;
      if (!past)
        F.halo(g, s.x, s.y, size * 1.9, lesson ? "#b9a2ff" : "#ffc46b", 0.5);
      F.stone(g, s.x, s.y, size, view.theme, past ? 0.9 : 0);
      if (!past)
        F.shape(
          g,
          `M${s.x - size} ${s.y - 1}a${size} ${size * 0.53} 0 1 0 ${size * 2} 0a${size} ${size * 0.53} 0 1 0 ${-size * 2} 0`,
          null,
          lesson ? "#b9a2ff" : "#ffc46b",
          2.6,
        );
    });
    const a = list[Math.floor(at)],
      b = list[Math.min(n, Math.floor(at) + 1)],
      part = at - Math.floor(at);
    F.lemma(
      g,
      a.x + (b.x - a.x) * part,
      a.y + (b.y - a.y) * part - lift + 3,
      0.92,
      pose,
    );
    if (!run && Math.abs(place - end) >= 1) {
      const legs = Math.abs(end - place);
      if (reduced()) place = end;
      else
        run = {
          from: place,
          to: end,
          start: now + 260,
          pace: Math.max(120, Math.min(300, 1900 / legs)),
        };
      busy = true;
    }
    if (busy) request();
  }
  function request() {
    if (!frame && canvas.isConnected) frame = requestAnimationFrame(draw);
  }
  new ResizeObserver(request).observe(canvas);
  const life = setInterval(() => {
    if (!canvas.isConnected) return clearInterval(life);
    if (document.hidden || !canvas.offsetParent || reduced() || run) return;
    blink = performance.now();
    request();
    setTimeout(request, 150);
  }, 3900);
  return {
    // `from` lets a finished session replay the crossing once.
    show(next: BrookModel, from?: number) {
      const moved = next.items.length !== view.items.length;
      view = next;
      if (from !== undefined) place = from;
      else if (moved) place = Math.min(next.items.length + 1, next.done);
      run = null;
      request();
    },
  };
}
export const Brook = { create };
