// A clock that runs while Pip works, so that nobody takes long work for a stopped one.
import { h } from "./dom.ts";

function text(start: number) {
  const s = Math.max(0, Math.floor((Date.now() - start) / 1000));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}
// Read aloud it would be a new sentence every second.
export const since = (start: number) =>
  h(
    "span.since",
    { data: { start: String(start) }, "aria-hidden": "true" },
    text(start),
  );
setInterval(() => {
  for (const el of document.querySelectorAll<HTMLElement>(".since"))
    el.textContent = text(Number(el.dataset.start));
}, 1000);
