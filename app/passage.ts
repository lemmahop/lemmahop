// Mark any sentence of a lesson and ask Pip about exactly that.
import { h } from "./dom.ts";
import { Pip } from "./pip.ts";

const button = h(
  "button.primary#askPassage",
  { "aria-keyshortcuts": "Alt+Enter" },
  "Ask Pip about this",
);
type Marked = ReturnType<typeof selected>;
let selection: Marked = null,
  // A tap on the button can take the selection away before the click arrives.
  pressed: Marked = null;
// Fingers and pencils get a menu of the system as well. It opens above or below the
// selection as it likes, and nothing of the page can cover it. So the button keeps
// this far away from the selection.
const touch = matchMedia("(pointer: coarse)"),
  MENU = 110;
// KaTeX renders MathML and visual glyphs. Send the original notation once,
// even if a selection starts halfway through a formula.
function textOf(fragment: DocumentFragment | Element) {
  for (const node of fragment.querySelectorAll(".katex")) {
    const tex = node.querySelector("annotation")?.textContent;
    if (tex) node.replaceWith("$" + tex + "$");
  }
  for (const block of fragment.querySelectorAll("p,li,h1,h2,h3,br,td"))
    block.after("\n");
  return fragment.textContent.trim();
}
const element = (node: Node) =>
  node.nodeType === 1 ? (node as Element) : node.parentElement;
function selected() {
  const sel = getSelection();
  if (!sel?.rangeCount || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0).cloneRange(),
    start = element(range.startContainer),
    end = element(range.endContainer),
    root = start?.closest("#lesson .steps");
  if (
    !root ||
    !root.contains(end) ||
    !root.getClientRects().length ||
    start!.closest("textarea,input,button,.cm-editor")
  )
    return null;
  const first = start!.closest(".katex"),
    last = end!.closest(".katex");
  if (first) range.setStartBefore(first);
  if (last) range.setEndAfter(last);
  const quote = textOf(range.cloneContents());
  if (!quote || quote.length > 5000) return null;
  const step = start!.closest(".step"),
    around = step?.contains(end)
      ? textOf(step!.cloneNode(true) as Element)
      : "";
  return {
    range,
    quote,
    around: around === quote ? "" : around.slice(0, 2500),
  };
}
function position() {
  if (!selection) return;
  const box = selection.range.getBoundingClientRect();
  button.hidden = box.bottom <= 60 || box.top >= innerHeight;
  if (button.hidden) return;
  const { offsetWidth: w, offsetHeight: h } = button;
  let x = box.left + (box.width - w) / 2,
    y = box.top - h - 10;
  if (touch.matches) {
    // At the bottom, or at the top when what is marked is down there.
    const deck = document.querySelector("#deck")?.getBoundingClientRect(),
      low = (deck?.height ? Math.min(deck.top, innerHeight) : innerHeight) - h,
      high = 72;
    x = (innerWidth - w) / 2;
    y =
      low - 16 - box.bottom < MENU && box.top - high - h > low - 16 - box.bottom
        ? high
        : low - 16;
  } else if (y < 64) y = Math.min(box.bottom + 10, innerHeight - h - 8);
  button.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + "px";
  button.style.top = y + "px";
}
function update() {
  selection = selected();
  if (!selection && pressed) return;
  if (!selection) return button.remove();
  if (!button.isConnected) document.body.append(button);
  position();
}
document.addEventListener("selectionchange", update);
document.addEventListener("scroll", position, true);
window.addEventListener("resize", position);
button.onmousedown = (e) => e.preventDefault();
button.onpointerdown = () => (pressed = selection);
// The click comes right after the finger is lifted, if it comes.
for (const type of ["pointerup", "pointercancel"] as const)
  button.addEventListener(type, () =>
    setTimeout(() => {
      pressed = null;
      update();
    }, 400),
  );
button.onclick = () => {
  const marked = selection || pressed;
  if (!marked) return;
  const { quote, around } = marked;
  selection = pressed = null;
  button.remove();
  getSelection()!.removeAllRanges();
  Pip.open({ marked: quote, around });
};
document.addEventListener("keydown", (e) => {
  if (e.altKey && e.key === "Enter" && !e.isComposing && selection) {
    e.preventDefault();
    button.click();
  }
});
