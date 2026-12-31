// A program that is put together with a finger. Its pieces lie below it. A tap puts one at
// the end of the marked line or takes it back, and every piece can also be dragged.
import { paintCode } from "./code.ts";
import { h } from "./dom.ts";
import { Pieces } from "./pieces.ts";
import type { Plan } from "./pieces.ts";

interface Drag {
  piece: number;
  ghost: HTMLElement;
  dx: number;
  dy: number;
  // Where it would land: which open line, and before which of its pieces.
  to: { row: number; at: number } | null;
}
// How far a finger moves by itself during a tap.
const SHAKE = 8;
export function build(
  plan: Plan,
  {
    lang,
    changed,
    start,
  }: { lang: string; changed: () => void; start?: number[][] | null },
) {
  const sizes = plan.lines
      .filter((l) => l.fixed === undefined)
      .map((l) => l.size),
    rows: number[][] = start?.map((r) => [...r]) || sizes.map(() => []),
    order = shuffled(plan.pieces.length);
  let now = next(0),
    trouble = 0,
    locked = false,
    drag: Drag | null = null;
  // The first line from here on that misses something.
  function next(from: number) {
    const open = (i: number) => rows[i].length < sizes[i];
    for (let i = from; i < rows.length; i++) if (open(i)) return i;
    for (let i = 0; i < from; i++) if (open(i)) return i;
    return Math.min(from, rows.length - 1);
  }
  const program = h("div.program", {
      role: "group",
      "aria-label": "Your code",
    }),
    bank = h("div.chips.bank", { role: "group", "aria-label": "Pieces" }),
    caret = h("i.caret", { "aria-hidden": "true" }),
    el = h("div.build", program, bank);
  const placed = (piece: number) => rows.some((r) => r.includes(piece));
  function put(piece: number, row: number, at = rows[row].length) {
    for (const r of rows) {
      const i = r.indexOf(piece);
      if (i < 0) continue;
      r.splice(i, 1);
      if (r === rows[row] && i < at) at--;
    }
    rows[row].splice(at, 0, piece);
    now = rows[row].length >= sizes[row] ? next(row) : row;
    done();
  }
  function take(piece: number) {
    rows.forEach((r, i) => {
      if (!r.includes(piece)) return;
      r.splice(r.indexOf(piece), 1);
      now = i;
    });
    done();
  }
  function done() {
    trouble = 0;
    draw();
    changed();
  }
  function button(piece: number) {
    const b = h(
      "button.piece",
      { type: "button", disabled: locked, data: { piece } },
      paintCode(h("code"), plan.pieces[piece], lang),
    );
    let from: PointerEvent | null = null,
      moved = false;
    b.onpointerdown = (e) => {
      if (locked || !e.isPrimary || e.button) return;
      from = e;
      moved = false;
      b.setPointerCapture(e.pointerId);
    };
    b.onpointermove = (e) => {
      if (!from) return;
      if (
        !drag &&
        Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) > SHAKE
      ) {
        const box = b.getBoundingClientRect(),
          ghost = b.cloneNode(true) as HTMLElement;
        moved = true;
        ghost.classList.add("held");
        ghost.style.width = box.width + "px";
        document.body.append(ghost);
        b.classList.add("away");
        drag = {
          piece,
          ghost,
          dx: from.clientX - box.left,
          dy: from.clientY - box.top,
          to: null,
        };
      }
      if (drag) move(e);
    };
    b.onpointerup = () => {
      const d = drag;
      from = null;
      if (!d) return;
      end();
      if (d.to) put(piece, d.to.row, d.to.at);
      else if (placed(piece)) take(piece);
      else draw();
    };
    b.onpointercancel = () => {
      from = null;
      if (!drag) return;
      end();
      draw();
    };
    b.onclick = () => {
      // The end of a drag is no tap.
      if (moved) return void (moved = false);
      const keys = b === document.activeElement;
      if (placed(piece)) take(piece);
      else put(piece, now);
      if (keys)
        (
          bank.querySelector<HTMLElement>("button") ||
          program.querySelector<HTMLElement>("button")
        )?.focus({ preventScroll: true });
    };
    return b;
  }
  function end() {
    drag?.ghost.remove();
    caret.remove();
    drag = null;
  }
  function move(e: PointerEvent) {
    const d = drag!;
    d.ghost.style.left = e.clientX - d.dx + "px";
    d.ghost.style.top = e.clientY - d.dy + "px";
    caret.remove();
    d.to = null;
    const lines = [...program.querySelectorAll<HTMLElement>(".codeLine.open")],
      row = lines.findIndex((l) => {
        const r = l.getBoundingClientRect();
        return e.clientY >= r.top && e.clientY <= r.bottom;
      });
    if (row < 0) return;
    const there = [...lines[row].querySelectorAll<HTMLElement>(".piece")],
      // A long line goes on below, so the height counts before the side.
      at = there.findIndex((b) => {
        const r = b.getBoundingClientRect();
        return (
          e.clientY < r.top ||
          (e.clientY <= r.bottom && e.clientX < r.left + r.width / 2)
        );
      });
    d.to = { row, at: at < 0 ? there.length : at };
    lines[row].insertBefore(caret, there[d.to.at] || null);
  }
  function draw() {
    let n = 0;
    program.replaceChildren(
      ...plan.lines.map((line, i) => {
        const bad = trouble === i + 1;
        if (line.fixed !== undefined)
          return h(
            "div.codeLine",
            { data: bad ? { bad: "yes" } : {} },
            paintCode(h("code"), line.fixed || " ", lang),
          );
        const row = n++;
        return h(
          "div.codeLine.open",
          {
            data: bad ? { bad: "yes" } : {},
            "aria-current": !locked && row === now ? "true" : null,
            style: `padding-left:calc(${line.indent.replace(/\t/g, "    ").length}ch + 8px)`,
            onclick(e) {
              if (locked || (e.target as Element).closest("button")) return;
              now = row;
              draw();
            },
          },
          rows[row].map(button),
        );
      }),
    );
    bank.replaceChildren(...order.filter((i) => !placed(i)).map(button));
    bank.hidden = locked;
  }
  draw();
  return {
    el,
    text: () => Pieces.text(plan, rows),
    empty: () => rows.every((r) => !r.length),
    ready: () => rows.every((r) => r.length > 0),
    // The line where the program stopped, counted from 1.
    show(line: number) {
      trouble = line;
      draw();
    },
    trouble: () => program.querySelector("[data-bad]"),
    lock() {
      locked = true;
      end();
      draw();
    },
  };
}
const shuffled = (n: number) => {
  const list = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
};
