// The frame around every view: navigation, settings and notes.
import { $, h, icon, math } from "./dom.ts";
import { Words, tr } from "./words.ts";

const views: Record<string, View> = {},
  typing = (target: EventTarget | null): target is HTMLElement =>
    target instanceof Element &&
    !!target.closest(
      "input:not([type=range],[type=checkbox],[type=radio]),textarea,select,[contenteditable],upmade-engine",
    );
let current = "today",
  parent: (() => unknown) | null = null;
// A view is { show(data), hide(), keys(event), back }. Views draw themselves
// into their own section and never touch another one.
// What a view tells the frame when it is shown.
type Place = {
  title?: string;
  over?: string;
  back?: (() => unknown) | null;
} | void;
export interface View {
  show(data?: any): Place;
  hide?(): unknown;
  keys?(event: KeyboardEvent): unknown;
}
const register = (name: string, view: View) => (views[name] = view);
function go(
  name: string,
  data?: any,
  { focus = true }: { focus?: boolean } = {},
) {
  if (current !== name) views[current]?.hide?.();
  current = name;
  document.body.dataset.view = name;
  for (const id of Object.keys(views)) $("#" + id).hidden = id !== name;
  parent = null;
  const place = views[name].show(data) || {};
  place.title = tr(place.title);
  parent = place.back || null;
  $("#back").hidden = !parent;
  $("#brand").hidden = !!parent;
  const where = $("#where");
  where.hidden = !place.title;
  where.replaceChildren();
  if (place.title) {
    where.append(math("span", place.title));
    if (place.over) where.prepend(h("small", place.over));
  }
  document.title = place.title
    ? place.title.replace(/\$/g, "") + " · Lemmahop"
    : "Lemmahop";
  for (const b of $("#places").querySelectorAll("button"))
    if (b.dataset.view === name) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  if (focus) {
    window.scrollTo(0, 0);
    const heading = $("#" + name + " h1");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }
}
const back = () => parent?.();
function redraw() {
  if (views[current]) go(current, undefined, { focus: false });
}
// Redraws a part of the page and returns to the same button afterwards.
function keepFocus(box: HTMLElement, draw: () => void) {
  const old = document.activeElement,
    name = (el: Element) =>
      el.getAttribute("aria-label") ||
      (el.closest("label") || el).textContent.trim();
  draw();
  if (!old || old === document.body || old.isConnected) return;
  if (document.activeElement !== document.body) return;
  [...box.querySelectorAll<HTMLElement>(old.tagName)]
    .find((el) => name(el) === name(old))
    ?.focus({ preventScroll: true });
}
function toast(text: string, action?: { label: string; run: () => unknown }) {
  const box = h("div", text);
  if (action)
    box.append(
      h(
        "button.link",
        {
          onclick() {
            box.remove();
            action.run();
          },
        },
        action.label,
      ),
    );
  $("#toasts").append(box);
  setTimeout(() => box.remove(), action ? 9000 : 4200);
}
// Ask before anything that cannot be undone.
function confirm({
  title,
  text,
  action,
  other = "Cancel",
  danger,
}: {
  title: string;
  text: string;
  action: string;
  other?: string;
  danger?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    const dialog: HTMLDialogElement = h(
      "dialog",
      { "aria-label": title },
      h("h2", title),
      h("p", text),
      h(
        "div.actions",
        h(
          "button" + (danger ? ".danger" : ".primary"),
          { onclick: () => dialog.close("yes") },
          action,
        ),
        h(
          "button.quiet",
          { onclick: () => dialog.close(), autofocus: true },
          other,
        ),
      ),
    );
    dialog.onclose = () => {
      dialog.remove();
      resolve(dialog.returnValue === "yes");
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}
// One small menu at a time, next to the button that opened it.
export type MenuItem = [label: string, run: () => unknown, danger?: boolean];
function menu(anchor: HTMLElement, items: MenuItem[]) {
  document.querySelector(".menu")?.remove();
  const box = h("div.menu", { role: "menu" });
  for (const [label, run, danger] of items)
    box.append(
      h(
        "button" + (danger ? ".danger" : ""),
        {
          role: "menuitem",
          onclick() {
            close();
            run();
          },
        },
        label,
      ),
    );
  function close() {
    box.remove();
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("keydown", key, true);
  }
  const outside = (e: PointerEvent) =>
    !box.contains(e.target as Node) && close();
  function key(e: KeyboardEvent) {
    const all = [...box.querySelectorAll("button")],
      at = all.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") {
      close();
      anchor.focus();
    } else if (e.key === "ArrowDown") all[(at + 1) % all.length].focus();
    else if (e.key === "ArrowUp")
      all[(at + all.length - 1) % all.length].focus();
    else if (e.key === "Tab") return close();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  document.body.append(box);
  const r = anchor.getBoundingClientRect();
  box.style.left =
    Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8)) + "px";
  // Below the button, or above it, or wherever a low window has room.
  const top =
    r.bottom + box.offsetHeight + 12 < innerHeight
      ? r.bottom + 6
      : r.top - box.offsetHeight - 6;
  box.style.top =
    Math.max(8, Math.min(top, innerHeight - box.offsetHeight - 8)) + "px";
  box.style.position = "fixed";
  document.addEventListener("pointerdown", outside, true);
  document.addEventListener("keydown", key, true);
  box.querySelector("button")?.focus();
}

// On an iPhone the keyboard slides over the page without making it smaller.
// What is fixed to the bottom moves up by the part that is covered.
const seen = window.visualViewport;
function keyboard() {
  if (!seen) return;
  const covered = innerHeight - seen.height - seen.offsetTop;
  document.documentElement.style.setProperty(
    "--keyboard",
    (seen.scale === 1 && covered > 80 ? Math.round(covered) : 0) + "px",
  );
}
seen?.addEventListener("resize", keyboard);
seen?.addEventListener("scroll", keyboard);

// Settings, notes, shortcuts
function preferences(open: boolean) {
  $("#preferences").hidden = !open;
  $("#gear").setAttribute("aria-expanded", String(open));
}
function notes(open = $("#notesPanel").hidden) {
  $("#notesPanel").hidden = !open;
  document.body.classList.toggle("noted", open);
  $("#notesButton").setAttribute("aria-expanded", String(open));
  if (open) $("#notes textarea").focus();
}
$("#back").append(icon("back"));
$("#gear").append(icon("gear"));
$("#notesButton").append(icon("notes"));
$("#closeNotes").append(icon("close"));
$("#back").onclick = back;
$("#gear").onclick = () => preferences($("#preferences").hidden);
$("#notesButton").onclick = () => notes();
$("#closeNotes").onclick = () => {
  notes(false);
  $("#notesButton").focus();
};
for (const [view, label, name] of [
  ["today", "Today", "home"],
  ["mind", "What you know", "leaf"],
] as const)
  $("#places").append(
    h(
      "button.quiet",
      { data: { view }, onclick: () => go(view), "aria-label": label },
      icon(name),
      h("span.label", " " + label),
    ),
  );
document.addEventListener(
  "pointerdown",
  (e) => {
    if (!(e.target as Element).closest("#preferences,#gear"))
      preferences(false);
  },
  true,
);
$("#report").addEventListener("click", () => preferences(false));
document.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || e.isComposing || $("dialog[open]")) return;
  if (e.key === "Escape") {
    if (!$("#preferences").hidden) {
      preferences(false);
      $("#gear").focus();
    } else if (typing(e.target)) e.target.blur();
    else if (!$("#notesPanel").hidden) $("#closeNotes").click();
    // Pip goes before the page does.
    else if ($("#closePip") && !$("#dock").hidden) $("#closePip").click();
    else if (!views[current]?.keys?.(e)) back();
    return;
  }
  if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "?") {
    e.preventDefault();
    return $("#help").click();
  }
  // On many keyboards the slash needs Shift.
  if (e.key === "/") {
    e.preventDefault();
    go("mind");
    return $("#search")?.focus();
  }
  if (e.shiftKey || e.repeat) return;
  if (e.key.toLowerCase() === "n") {
    e.preventDefault();
    return notes(true);
  }
  views[current]?.keys?.(e);
});
export const App = {
  register,
  go,
  back,
  redraw,
  toast,
  keepFocus,
  confirm,
  menu,
  notes,
  preferences,
  typing,
  view: () => current,
};
