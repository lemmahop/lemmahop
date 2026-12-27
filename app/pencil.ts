// A tap with the Apple Pencil on an iPad. It often slips a little, and then WebKit makes
// no click of it, so that buttons do nothing. Here every short tap becomes one.
const PRESS =
    "button,a[href],summary,label,[role=button],input[type=checkbox],input[type=radio]",
  SLIP = 24;
let down: { target: Element; press: Element; x: number; y: number } | null =
  null;
// The click of WebKit, should it come although the tap was answered here.
let answered: { press: Element; until: number } | null = null;

const pen = (e: TouchEvent) => {
  const touch = e.changedTouches[0] as Touch & { touchType?: string };
  return e.changedTouches.length === 1 && touch.touchType === "stylus"
    ? touch
    : null;
};
document.addEventListener(
  "touchstart",
  (e) => {
    const touch = pen(e),
      target = e.target as Element,
      press = target.closest?.(PRESS);
    down =
      touch && press && e.touches.length === 1
        ? { target, press, x: touch.clientX, y: touch.clientY }
        : null;
  },
  { capture: true, passive: true },
);
document.addEventListener(
  "touchend",
  (e) => {
    const touch = pen(e),
      tap = down;
    down = null;
    if (!touch || !tap || e.defaultPrevented) return;
    const { clientX, clientY } = touch,
      under = document.elementFromPoint(clientX, clientY);
    if (
      Math.hypot(clientX - tap.x, clientY - tap.y) > SLIP ||
      !under ||
      !tap.press.contains(under)
    )
      return;
    // Otherwise WebKit may send its own click as well.
    if (e.cancelable) e.preventDefault();
    answered = null;
    tap.target.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        composed: true,
        detail: 1,
        view: window,
        clientX,
        clientY,
      }),
    );
    answered = { press: tap.press, until: Date.now() + 500 };
  },
  { capture: true, passive: false },
);
document.addEventListener("touchcancel", () => (down = null), true);
document.addEventListener(
  "click",
  (e) => {
    if (
      !e.isTrusted ||
      !answered ||
      Date.now() > answered.until ||
      !answered.press.contains(e.target as Node)
    )
      return;
    answered = null;
    e.preventDefault();
    e.stopImmediatePropagation();
  },
  true,
);
