// Pip flies to what is meant and lights it up, as a teacher puts a finger on it: some
// words of an answer, a line of code, a part in a practice tool. What Pip says stands
// where it always does, so nobody misses anything who cannot see this.
import { $, h, math } from "./dom.ts";
import { Flora } from "./flora.ts";
import { tr } from "./words.ts";

// Where something is in the window right now, one box for each line it takes up. It is
// asked again when the page changes. No box means that it is not there (any more).
export interface Spot {
  rects: DOMRect[];
  // What else must stay visible. The text of the page is known anyway.
  others?: DOMRect[];
}
export type Place = () => Spot | Promise<Spot>;

const SIZE = 58,
  CANVAS = 96,
  still = () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  owl = h("canvas"),
  rings = h("div"),
  layer = h("div#flight", { "aria-hidden": "true", hidden: true }, rings, owl);
document.body.append(layer);

// --- finding words on the page -----------------------------------------------------------------
const BLOCK =
    "p,li,div,pre,td,th,h1,h2,h3,h4,button,label,summary,small,strong,textarea,svg",
  letter = /[\p{L}\p{N}_]/u;
// Signs that look alike are the same, and spaces do not count, because a line may be
// broken and code may be indented.
const alike = (text: string) =>
  [...text.replace(/[`$\u200b\ufeff]/g, "")]
    .map((c) =>
      /[“”„«»]/.test(c)
        ? '"'
        : /[‘’‚]/.test(c)
          ? "'"
          : /[−–—]/.test(c)
            ? "-"
            : c,
    )
    .join("");
interface Letters {
  text: string;
  // Behind each letter: where it is, and whether a space or a new block comes before.
  at: { node: Node; i: number }[];
  gap: boolean[];
}
function gather(
  parts: Iterable<{ node: Node; text: string; block?: boolean }>,
) {
  const all: Letters = { text: "", at: [], gap: [] };
  let gap = true;
  for (const { node, text, block } of parts) {
    if (block) gap = true;
    for (let i = 0; i < text.length; i++) {
      if (/[\s\u200b\ufeff]/.test(text[i])) {
        gap = true;
        continue;
      }
      const c = alike(text[i]);
      if (!c) continue;
      all.text += c;
      all.at.push({ node, i });
      all.gap.push(gap);
      gap = false;
    }
  }
  return all;
}
function* textOf(scope: Element) {
  const walker = document.createTreeWalker(
    scope,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    (n) => {
      if (n instanceof Element) {
        if (n.matches(".katex")) return NodeFilter.FILTER_ACCEPT;
        if (n.matches("script,style,select,.cm-gutters,[hidden]"))
          return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_SKIP;
      }
      return n.parentElement!.closest(".katex")
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT;
    },
  );
  let last: Element | null = null;
  while (walker.nextNode()) {
    const node = walker.currentNode,
      block = node.parentElement!.closest(BLOCK),
      fresh = block !== last;
    last = block;
    if (node instanceof Element)
      yield {
        node,
        text: node.querySelector("annotation")?.textContent || "",
        block: fresh,
      };
    else yield { node, text: (node as Text).data, block: fresh };
  }
}
function search(all: Letters, quote: string) {
  const seek = alike(quote).replace(/\s/g, "");
  if (!seek) return null;
  for (const [text, words] of [
    [all.text, seek],
    [all.text.toLowerCase(), seek.toLowerCase()],
  ])
    for (let i = text.indexOf(words); i >= 0; i = text.indexOf(words, i + 1)) {
      const end = i + words.length;
      // "n" is not the one in "and".
      if (
        letter.test(words[0]) &&
        i > 0 &&
        !all.gap[i] &&
        letter.test(text[i - 1])
      )
        continue;
      if (
        letter.test(words.at(-1)!) &&
        end < text.length &&
        !all.gap[end] &&
        letter.test(text[end])
      )
        continue;
      return [all.at[i], all.at[end - 1]] as const;
    }
  return null;
}
// What stands in a text field has no place of its own. A copy of the field has.
function inField(area: HTMLTextAreaElement, from: number, to: number) {
  const box = area.getBoundingClientRect(),
    look = getComputedStyle(area),
    copy = h("div"),
    mark = h("span", area.value.slice(from, to));
  for (const name of [
    "font",
    "letter-spacing",
    "line-height",
    "padding",
    "border",
    "box-sizing",
    "tab-size",
    "text-align",
    "word-spacing",
  ])
    copy.style.setProperty(name, look.getPropertyValue(name));
  copy.style.cssText += `;position:fixed;left:${box.left}px;top:${box.top - area.scrollTop}px;width:${box.width}px;visibility:hidden;white-space:pre-wrap;overflow-wrap:break-word`;
  copy.append(area.value.slice(0, from), mark, area.value.slice(to));
  document.body.append(copy);
  const rects = [...mark.getClientRects()].filter(
    (r) => r.bottom > box.top && r.top < box.bottom,
  );
  copy.remove();
  return rects;
}
function find(scope: Element, quote: string): DOMRect[] {
  for (const area of [scope, ...scope.querySelectorAll("textarea")])
    if (area instanceof HTMLTextAreaElement && area.checkVisibility()) {
      const found = search(
          gather([{ node: area, text: area.value, block: true }]),
          quote,
        ),
        rects = found ? inField(area, found[0].i, found[1].i + 1) : [];
      if (rects.length) return rects;
    }
  const found = search(gather(textOf(scope)), quote);
  if (!found) return [];
  const [a, b] = found,
    range = document.createRange();
  if (a.node instanceof Element) range.setStartBefore(a.node);
  else range.setStart(a.node, a.i);
  if (b.node instanceof Element) range.setEndAfter(b.node);
  else range.setEnd(b.node, b.i + 1);
  // A long line of code may be scrolled aside.
  const holder = (
      a.node instanceof Element ? a.node : a.node.parentElement!
    ).closest<HTMLElement>(".cm-scroller, pre"),
    first = range.getClientRects()[0];
  if (holder && first) {
    const r = holder.getBoundingClientRect();
    if (first.left < r.left || first.right > r.right)
      holder.scrollLeft += first.left - r.left - 40;
  }
  return [...range.getClientRects()];
}
// The words of `quote`, in the first of these parts of the page that has them.
export const words =
  (scopes: () => (Element | null | undefined)[], quote: string): Place =>
  () => {
    for (const scope of scopes())
      if (scope?.checkVisibility()) {
        const rects = find(scope, quote);
        if (rects.length) return { rects };
      }
    return { rects: [] };
  };

// --- flying ---------------------------------------------------------------------------------------
// One box for each line, a little larger than the words, in the coordinates of the page.
function lines(rects: DOMRect[]) {
  const rows: DOMRect[] = [];
  for (const r of rects) {
    if (r.width < 1 || r.height < 1) continue;
    const row = rows.at(-1);
    if (
      row &&
      Math.min(row.bottom, r.bottom) - Math.max(row.top, r.top) >
        Math.min(row.height, r.height) / 2
    ) {
      const left = Math.min(row.left, r.left),
        top = Math.min(row.top, r.top);
      rows[rows.length - 1] = new DOMRect(
        left,
        top,
        Math.max(row.right, r.right) - left,
        Math.max(row.bottom, r.bottom) - top,
      );
    } else rows.push(r);
  }
  return rows.map(
    (r) =>
      new DOMRect(
        r.x + scrollX - 5,
        r.y + scrollY - 3,
        r.width + 10,
        r.height + 6,
      ),
  );
}
const around = (rows: DOMRect[]) => {
  const left = Math.min(...rows.map((r) => r.left)),
    top = Math.min(...rows.map((r) => r.top));
  return new DOMRect(
    left,
    top,
    Math.max(...rows.map((r) => r.right)) - left,
    Math.max(...rows.map((r) => r.bottom)) - top,
  );
};
// What of the window is free between the bars, and beside or above the talk with Pip.
function free() {
  const at = (id: string) => {
      const el = $(id);
      return el?.checkVisibility() ? el.getBoundingClientRect() : null;
    },
    bar = at("#bar"),
    deck = at("#deck"),
    panel = $("#dock"),
    dock = at("#dock"),
    sheet = dock && panel.offsetLeft < 10;
  return {
    top: (bar?.bottom ?? 0) + 8,
    bottom:
      Math.min(
        deck?.top ?? innerHeight,
        // Where it will be. It may still be sliding in.
        sheet ? innerHeight - panel.offsetHeight : innerHeight,
      ) - 8,
    left: 6,
    right: (dock && !sheet ? panel.offsetLeft : document.body.clientWidth) - 6,
  };
}
// Beside, above or below: where Pip hides the least of what there is to read.
function seat(rows: DOMRect[], others: DOMRect[] = []) {
  const all = around(rows),
    last = rows.at(-1)!,
    first = rows[0],
    { left, right } = free(),
    middle = (r: DOMRect) => r.y + r.height / 2 - SIZE / 2,
    near: DOMRect[] = [],
    keep = (r: DOMRect) => {
      if (Math.abs(r.y + scrollY - all.y) < all.height + 200)
        near.push(new DOMRect(r.x + scrollX, r.y + scrollY, r.width, r.height));
    },
    walker = document.createTreeWalker($("#content"), NodeFilter.SHOW_TEXT);
  others.forEach(keep);
  for (const area of $("#content").querySelectorAll("textarea"))
    if (area.checkVisibility())
      inField(area, 0, area.value.length).forEach(keep);
  while (walker.nextNode()) {
    const el = walker.currentNode.parentElement!;
    if (!(walker.currentNode as Text).data.trim() || !el.checkVisibility())
      continue;
    const range = document.createRange();
    range.selectNodeContents(walker.currentNode);
    [...range.getClientRects()].forEach(keep);
  }
  const spots = (
    [
      [last.right + 4, middle(last)],
      [first.left - SIZE - 4, middle(first)],
      [first.right - SIZE / 2, first.top - SIZE + 5],
      [first.left - SIZE / 2, first.top - SIZE + 5],
      [last.right - SIZE / 2, last.bottom - 3],
      [last.left - SIZE / 2, last.bottom - 3],
      [right - SIZE, first.top - SIZE + 5],
      [right - SIZE, last.bottom - 3],
    ] as const
  ).map(([x, y], i) => {
    const px = Math.max(left, Math.min(right - SIZE, x)),
      hidden = near.reduce(
        (sum, r) =>
          sum +
          Math.max(0, Math.min(px + SIZE, r.right) - Math.max(px, r.left)) *
            Math.max(0, Math.min(y + SIZE, r.bottom) - Math.max(y, r.top)),
        0,
      ),
      // The gap to the light, sideways and up or down.
      away = Math.hypot(
        Math.max(0, px - all.right, all.left - px - SIZE),
        Math.max(0, y - all.bottom, all.top - y - SIZE),
      );
    return { x: px, y, cost: hidden + i * 8 + away * 2 };
  });
  return spots.reduce((a, b) => (b.cost < a.cost ? b : a));
}
const FOLDED = 1.15;
function paint(wing = FOLDED, tilt = 0, blink = false) {
  const scale = Math.min(3, devicePixelRatio || 1),
    g = owl.getContext("2d")!;
  if (owl.width !== CANVAS * scale) owl.width = owl.height = CANVAS * scale;
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.clearRect(0, 0, CANVAS, CANVAS);
  g.translate(CANVAS / 2, CANVAS / 2);
  g.rotate(tilt);
  Flora.pip(g, 0, 26, 1.08, { wing, blink });
}
// Each flight ends the one before, and each wish the ones that still look for a place.
let turn = 0,
  wishes = 0,
  now: { place: Place; at: { x: number; y: number }; busy: boolean } | null =
    null,
  blinks: number | undefined;
const put = (x: number, y: number) => {
  const by = (SIZE - CANVAS) / 2;
  owl.style.transform = `translate(${x + by}px,${y + by}px)`;
};
// Where Pip is otherwise.
function nest() {
  for (const face of document.querySelectorAll(
    "#dock header svg.face, #lesson .pipSays svg.face, #askPip svg.face",
  ))
    if (face.checkVisibility()) {
      const r = face.getBoundingClientRect();
      if (r.bottom > 0 && r.top < innerHeight)
        return {
          x: r.x + r.width / 2 - SIZE / 2 + scrollX,
          y: r.y + r.height / 2 - SIZE / 2 + scrollY,
        };
    }
  return { x: free().right - SIZE + scrollX, y: scrollY - SIZE };
}
function fly(
  from: { x: number; y: number },
  to: { x: number; y: number },
  mine: number,
  haste = 1,
) {
  const far = Math.hypot(to.x - from.x, to.y - from.y),
    time = Math.max(420, Math.min(1000, 380 + far * 0.6)) * haste,
    up = Math.min(150, 30 + far * 0.25),
    start = performance.now();
  return new Promise<boolean>((done) => {
    const frame = (t: number) => {
      if (mine !== turn) return done(false);
      const k = Math.max(0, Math.min(1, (t - start) / time)),
        e = k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2;
      put(
        from.x + (to.x - from.x) * e,
        from.y + (to.y - from.y) * e - up * 4 * e * (1 - e) * 0.6,
      );
      // The wings beat, and close when Pip sits down.
      const beat = Math.min(1, (1 - k) * 5);
      paint(
        FOLDED * (1 - beat) + beat * (-0.6 + Math.sin((t - start) / 34) * 0.75),
        Math.sign(to.x - from.x) * Math.min(0.24, far / 1500) * beat,
      );
      if (k < 1) requestAnimationFrame(frame);
      else done(true);
    };
    requestAnimationFrame(frame);
  });
}
const encircle = (rows: DOMRect[]) =>
  rings.replaceChildren(
    ...rows.map((r) =>
      h("i", {
        style: `left:${r.x}px;top:${r.y}px;width:${r.width}px;height:${r.height}px`,
      }),
    ),
  );
function rest() {
  clearTimeout(blinks);
  if (still()) return;
  const mine = turn;
  blinks = window.setTimeout(
    () => {
      if (mine !== turn) return;
      paint(FOLDED, 0, true);
      setTimeout(() => {
        if (mine !== turn) return;
        paint();
        rest();
      }, 130);
    },
    2200 + Math.random() * 3000,
  );
}
// Resolves once the page stands still.
const calm = () =>
  new Promise<void>((done) => {
    let last = NaN,
      quiet = 0,
      left = 90;
    const look = () => {
      quiet = scrollY === last ? quiet + 1 : 0;
      last = scrollY;
      if (quiet > 3 || !left--) done();
      else requestAnimationFrame(look);
    };
    look();
  });
// Pip flies there. False if there is no such place. With `stay` the page does not move
// for it, because there is something to read where it is. Then Pip comes only if the
// place is in view.
async function to(place: Place, stay = false): Promise<boolean> {
  const wish = ++wishes;
  if (stay) await calm();
  if (wish !== wishes) return false;
  let spot = await place();
  const rows = lines(spot.rects);
  if (wish !== wishes) return false;
  // On a phone the talk with Pip makes room for it.
  if (rows.length && !stay) document.body.classList.add("pointed");
  const { top, bottom } = free(),
    at = rows.length ? seat(rows, spot.others) : null,
    all = at && around([...rows, new DOMRect(at.x, at.y, SIZE, SIZE)]),
    seen =
      all && all.top - scrollY >= top - 4 && all.bottom - scrollY <= bottom + 4;
  if (!at || !all || (stay && !seen)) {
    home();
    return false;
  }
  const mine = ++turn,
    from = now?.at || nest();
  if (!seen)
    window.scrollTo({
      top: Math.max(
        0,
        all.y - Math.max(top + 12, (top + bottom - all.height) / 2),
      ),
      behavior: still() ? "auto" : "smooth",
    });
  now = { place, at, busy: true };
  layer.hidden = false;
  layer.classList.remove("lit");
  layer.classList.add("moving");
  encircle(rows);
  if (still()) {
    put(at.x, at.y);
    paint();
  } else {
    put(from.x, from.y);
    if (!(await fly(from, at, mine))) return true;
  }
  now.busy = false;
  layer.classList.remove("moving");
  layer.classList.add("lit");
  rest();
  // The page may have grown in the meantime.
  spot = await place();
  if (mine === turn) settle(spot);
  return true;
}
function settle({ rects, others }: Spot) {
  if (!now) return;
  const rows = lines(rects);
  if (!rows.length) return home();
  const at = seat(rows, others);
  encircle(rows);
  if (Math.hypot(at.x - now.at.x, at.y - now.at.y) < 1) return;
  now.at = at;
  put(at.x, at.y);
}
function home() {
  wishes++;
  if (!now) return;
  const mine = ++turn,
    { at, busy } = now;
  now = null;
  clearTimeout(blinks);
  layer.classList.remove("lit");
  const gone = () => {
    if (mine !== turn) return;
    layer.hidden = true;
    rings.replaceChildren();
  };
  if (still() || busy) return gone();
  layer.classList.add("moving");
  fly(at, nest(), mine, 0.7).then(gone);
}
let waiting = false;
const again = async () => {
  if (!now || now.busy || waiting) return;
  waiting = true;
  const mine = turn;
  await new Promise(requestAnimationFrame);
  if (mine === turn && now) {
    const spot = await now.place();
    if (mine === turn) settle(spot);
  }
  waiting = false;
};
new ResizeObserver(again).observe($("#content"));
addEventListener("resize", again);
// Whoever goes on working does not need the finger any more.
for (const type of ["pointerdown", "click", "input"])
  $("#content").addEventListener(type, home, true);

// --- in what Pip says -------------------------------------------------------------------------------
// <show>these words</show> are on the page. They become a button that sends Pip there.
const SHOW = /<show>([^]*?)<\/show>/g;
const strip = (text: string) => text.replace(/<\/?show>/g, "");
// The text with a stand-in for each place, so that nothing in it is read as formatting.
function hold(text: string) {
  const quotes: string[] = [];
  const held = text
    .replace(SHOW, (_, quote: string) =>
      quote.trim() ? `LHPLACE${quotes.push(quote.trim()) - 1}END` : "",
    )
    .replace(/<\/?(?:s|sh|sho|show)?$/, "");
  return { text: strip(held), quotes };
}
function chips(
  box: HTMLElement,
  quotes: string[],
  place: (quote: string) => Place,
) {
  if (!quotes.length) return box;
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT),
    nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) {
    if (!node.data.includes("LHPLACE")) continue;
    const code = node.parentElement!.closest<HTMLElement>("code"),
      whole = !!code && /^LHPLACE\d+END$/.test(code.textContent!),
      inCode = !!code && !whole;
    // The colours of a snippet are put in later and would take the button away.
    if (inCode) code.dataset.lang = "";
    (whole ? code : node).replaceWith(
      ...node.data.split(/LHPLACE(\d+)END/).map((part, i) => {
        if (!(i % 2)) return part;
        const quote = quotes[Number(part)],
          shown = quote.replace(/^`+|`+$/g, "");
        return h(
          "button.place",
          {
            type: "button",
            title: tr("Show me where"),
            async onclick(e) {
              const button = e.currentTarget;
              // Another part of the lesson is on the page by now.
              if (!(await to(place(quote))))
                button.replaceWith(...button.childNodes);
            },
          },
          inCode
            ? shown
            : whole || shown !== quote
              ? h("code.snippet", shown)
              : math("span", shown),
        );
      }),
    );
  }
  return box;
}
export const Flight = { to, home, words, hold, chips, strip };
