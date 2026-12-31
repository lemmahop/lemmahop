// A picture to look at closely: with two fingers, the wheel, the mouse or the keys.
// Everything lies on one sheet that grows and moves, so marks on it stay in their place.
import { h, icon } from "./dom.ts";
import type { Child } from "./dom.ts";
import type { Box } from "./shapes.ts";
import { tr } from "./words.ts";

const clamp = (x: number, low: number, high: number) =>
  Math.min(high, Math.max(low, x));
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export interface Stage {
  host: HTMLElement;
  sheet: HTMLElement;
  // 1 shows all of it.
  zoom(by: number, x?: number, y?: number): void;
  // Fills the view with one part of it, or shows all of it again.
  to(box?: Box | null, most?: number): void;
  level(): number;
}
const MOST = 12;
// `free` is a view of its own, where the wheel and a single finger belong to the picture.
// Otherwise it stands on a page, and those scroll the page.
export function stage(
  content: HTMLElement,
  ratio: number,
  { free = false, moved }: { free?: boolean; moved?: () => void } = {},
): Stage {
  const sheet = h("div.sheet", content),
    host = h("div.stage" + (free ? ".free" : ""), sheet);
  // How large, and which place of the picture is in the middle.
  let view = { k: 1, x: 0.5, y: 0.5 },
    frame = 0;
  const base = () => {
    const [w, tall] = [host.clientWidth, host.clientHeight],
      wide = Math.min(w, tall * ratio);
    return { w, tall, wide, high: wide / ratio };
  };
  function draw() {
    const { w, tall, wide, high } = base();
    if (!wide) return;
    view.k = clamp(view.k, 1, MOST);
    const [sw, sh] = [wide * view.k, high * view.k],
      // No empty space beside a picture that is larger than the view.
      hold = (at: number, size: number, room: number) =>
        size <= room ? 0.5 : clamp(at, room / size / 2, 1 - room / size / 2);
    view.x = hold(view.x, sw, w);
    view.y = hold(view.y, sh, tall);
    sheet.style.width = sw + "px";
    sheet.style.height = sh + "px";
    sheet.style.transform = `translate(${w / 2 - view.x * sw}px, ${tall / 2 - view.y * sh}px)`;
    host.classList.toggle("near", view.k > 1.01);
    moved?.();
  }
  function go(next: typeof view) {
    cancelAnimationFrame(frame);
    if (still() || !host.isConnected) {
      view = next;
      return draw();
    }
    const from = { ...view },
      start = performance.now();
    const tick = (now: number) => {
      const t = clamp((now - start) / 520, 0, 1),
        e = 1 - (1 - t) ** 3,
        k = from.k * (next.k / from.k) ** e,
        // The place moves as fast as the size changes, so the way looks straight.
        s = next.k === from.k ? e : (k - from.k) / (next.k - from.k),
        share = next.k === from.k ? e : (s * next.k) / k;
      view = {
        k,
        x: from.x + (next.x - from.x) * share,
        y: from.y + (next.y - from.y) * share,
      };
      draw();
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }
  // The place under the fingers stays there. x and y are from the corner of the view.
  function after(by: number, x?: number, y?: number) {
    const { w, tall, wide, high } = base(),
      k = clamp(view.k * by, 1, MOST),
      dx = (x ?? w / 2) - w / 2,
      dy = (y ?? tall / 2) - tall / 2;
    return {
      k,
      x: view.x + dx / (wide * view.k) - dx / (wide * k),
      y: view.y + dy / (high * view.k) - dy / (high * k),
    };
  }
  const jump = (next: typeof view) => {
    cancelAnimationFrame(frame);
    view = next;
    draw();
  };
  const pan = (dx: number, dy: number) => {
    const { wide, high } = base();
    jump({
      ...view,
      x: view.x - dx / (wide * view.k),
      y: view.y - dy / (high * view.k),
    });
  };
  const fingers = new Map<number, [number, number]>();
  let way = 0;
  host.addEventListener("pointerdown", (e) => {
    if (e.button || (e.target as Element).closest("button")) return;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 1) way = 0;
    if (free || view.k > 1.01 || fingers.size > 1)
      host.setPointerCapture(e.pointerId);
  });
  host.addEventListener("pointermove", (e) => {
    const last = fingers.get(e.pointerId);
    if (!last) return;
    const at: [number, number] = [e.clientX, e.clientY],
      [dx, dy] = [at[0] - last[0], at[1] - last[1]],
      other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      const box = host.getBoundingClientRect(),
        far = (p: [number, number]) =>
          Math.hypot(p[0] - other[0], p[1] - other[1]);
      if (far(last) > 10)
        jump(
          after(
            far(at) / far(last),
            (at[0] + other[0]) / 2 - box.left,
            (at[1] + other[1]) / 2 - box.top,
          ),
        );
    }
    way += Math.abs(dx) + Math.abs(dy);
    if (view.k > 1.01) pan(dx / fingers.size, dy / fingers.size);
    fingers.set(e.pointerId, at);
  });
  const release = (e: PointerEvent) => fingers.delete(e.pointerId);
  host.addEventListener("pointerup", release);
  host.addEventListener("pointercancel", release);
  // The end of a drag is not a press.
  host.addEventListener(
    "click",
    (e) => {
      if (way > 8) e.stopPropagation();
      way = 0;
    },
    true,
  );
  host.addEventListener(
    "wheel",
    (e) => {
      if (!free && !e.ctrlKey) return;
      e.preventDefault();
      const box = host.getBoundingClientRect(),
        unit = e.deltaMode === 1 ? 16 : 1;
      // Two fingers on a touchpad move it, a mouse wheel and pinching zoom.
      if (
        !e.ctrlKey &&
        (e.deltaX || (Math.abs(e.deltaY) < 40 && e.deltaMode === 0))
      )
        pan(-e.deltaX * unit, -e.deltaY * unit);
      else
        jump(
          after(
            Math.exp((-e.deltaY * unit) / (e.ctrlKey ? 140 : 420)),
            e.clientX - box.left,
            e.clientY - box.top,
          ),
        );
    },
    { passive: false },
  );
  if (free)
    host.addEventListener("dblclick", (e) => {
      const box = host.getBoundingClientRect();
      if (view.k > 1.01) go({ k: 1, x: 0.5, y: 0.5 });
      else go(after(3, e.clientX - box.left, e.clientY - box.top));
    });
  new ResizeObserver(draw).observe(host);
  return {
    host,
    sheet,
    level: () => view.k,
    zoom: (by, x, y) => go(after(by, x, y)),
    to(box, most = 5) {
      if (!box) return go({ k: 1, x: 0.5, y: 0.5 });
      const { w, tall, wide, high } = base(),
        [x, y, bw, bh] = box;
      go({
        // With some space around it, so one still sees where it is.
        k: clamp(
          0.62 *
            Math.min(
              w / (wide * Math.max(bw, 0.02)),
              tall / (high * Math.max(bh, 0.02)),
            ),
          1,
          Math.max(1, most),
        ),
        x: x + bw / 2,
        y: y + bh / 2,
      });
    },
  };
}

// A picture of a lesson, wherever it is from.
export interface Picture {
  shows: string;
  ratio: number;
  // Its own element each time, and null if this device does not have it.
  load(): Promise<HTMLElement | null>;
  // As data, for the tutor.
  data(): Promise<string>;
  source: () => Child;
  sharper?: () => Promise<HTMLElement | null>;
  kind: string;
}
export interface Look {
  title: string;
  ratio: number;
  // Its own element for this view.
  content: HTMLElement;
  // Where it is from.
  source?: Node | null;
  // Something finer than what is on the page, once somebody looks closer.
  sharper?: () => Promise<HTMLElement | null>;
}
// The picture alone, as large as the window.
function open({ title, ratio, content, source, sharper }: Look) {
  const level = h("output", "100 %"),
    view = stage(content, ratio, {
      free: true,
      moved() {
        level.textContent = Math.round(view.level() * 100) + " %";
        less.disabled = view.level() < 1.01;
        more.disabled = view.level() > MOST - 0.01;
        if (view.level() > 1.3) finer();
      },
    }),
    key = (label: string, name: Parameters<typeof icon>[0], act: () => void) =>
      h(
        "button.quiet.icon",
        { "aria-label": label, title: tr(label), onclick: act },
        icon(name),
      ),
    less = key("Zoom out (−)", "minus", () => view.zoom(1 / 1.5)),
    more = key("Zoom in (+)", "plus", () => view.zoom(1.5)),
    dialog: HTMLDialogElement = h(
      "dialog.viewer",
      { "aria-label": title },
      view.host,
      h(
        "div.viewerBar",
        source || h("span"),
        h(
          "div.row",
          less,
          level,
          more,
          key("Show all of it (0)", "fit", () => view.to()),
          key("Close", "close", () => dialog.close()),
        ),
      ),
    );
  let asked = false;
  function finer() {
    if (asked || !sharper) return;
    asked = true;
    sharper().then(
      (better) => better && content.replaceWith(better),
      () => {},
    );
  }
  dialog.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const move = (x: number, y: number) => () =>
        view.level() > 1.01 && nudge(x, y),
      acts: Record<string, () => void> = {
        "+": () => view.zoom(1.5),
        "=": () => view.zoom(1.5),
        "-": () => view.zoom(1 / 1.5),
        0: () => view.to(),
        ArrowLeft: move(1, 0),
        ArrowRight: move(-1, 0),
        ArrowUp: move(0, 1),
        ArrowDown: move(0, -1),
      },
      act = acts[e.key];
    if (!act) return;
    e.preventDefault();
    act();
  });
  // The same way as two fingers on a touchpad.
  const nudge = (x: number, y: number) =>
    view.host.dispatchEvent(
      new WheelEvent("wheel", {
        deltaX: -x * 70 || (y ? 0.001 : 0),
        deltaY: -y * 70,
        cancelable: true,
      }),
    );
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  return view;
}
// A picture on a page opens with a press on it, or with the button in its corner.
function closer(frame: HTMLElement, look: () => Look | null) {
  const show = () => {
    const what = look();
    if (what) open(what);
  };
  frame.classList.add("closer");
  for (const picture of frame.querySelectorAll("img, canvas"))
    picture.addEventListener("click", show);
  frame.append(
    h(
      "button.icon.look",
      { "aria-label": "Look closer", title: tr("Look closer"), onclick: show },
      icon("fit"),
    ),
  );
}
export const Viewer = { stage, open, closer };
