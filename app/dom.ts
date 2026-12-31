// Small helpers that every part of the page uses to build elements.
import { showMath } from "./math.ts";
import { Words, tr } from "./words.ts";

// The element must be there. $<HTMLInputElement>("#goal") tells which one it is.
export const $ = <E extends Element = HTMLElement>(selector: string): E =>
  document.querySelector<E>(selector)!;

// "button.primary#go" is a button, and ".row" is a div.
type Tag<S extends string> = S extends `${infer T}#${string}`
  ? Tag<T>
  : S extends `${infer T}.${string}`
    ? Tag<T>
    : S;
export type ElementOf<S extends string> =
  Tag<S> extends ""
    ? HTMLDivElement
    : Tag<S> extends keyof HTMLElementTagNameMap
      ? HTMLElementTagNameMap[Tag<S>]
      : HTMLElement;
export type Child =
  Node | string | number | boolean | null | undefined | readonly Child[];
type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
type Handlers<E> = {
  [K in keyof HTMLElementEventMap as `on${K}`]?: (
    event: HTMLElementEventMap[K] & {
      currentTarget: E;
      target: E extends Field ? E : HTMLElement;
    },
  ) => unknown;
};
type Maybe<T> = T | false | null | undefined;
export type Props<E extends Element = HTMLElement> = Handlers<E> & {
  [
    K in keyof Omit<
      E,
      keyof GlobalEventHandlers | "style" | "list" | "children" | "role"
    >
  ]?: Maybe<
    E[K] extends string
      ? E[K] | number
      : E[K] extends DOMTokenList
        ? string
        : E[K]
  >;
} & {
  [name: `aria-${string}`]: Maybe<string | boolean | number>;
  data?: Record<string, string | number | boolean>;
  role?: Maybe<string>;
  style?: Maybe<string>;
  list?: Maybe<string>;
  for?: string;
  open?: Maybe<boolean>;
  colspan?: number;
};

// h("button.primary#go", { onclick }, "Start") builds one element.
export function h<S extends string>(
  spec: S,
  props: Props<ElementOf<S>> | null | undefined,
  ...children: Child[]
): ElementOf<S>;
export function h<S extends string>(
  spec: S,
  ...children: Child[]
): ElementOf<S>;
export function h(
  spec: string,
  first?: Child | object,
  ...children: Child[]
): HTMLElement {
  const [, tag, rest] = spec.match(/^([a-z0-9]*)(.*)$/i)!,
    el = document.createElement(tag || "div");
  for (const [, mark, name] of rest.matchAll(/([.#])([\w-]+)/g))
    if (mark === "#") el.id = name;
    else el.classList.add(name);
  const isChild =
    !!first &&
    (typeof first !== "object" ||
      first instanceof Node ||
      Array.isArray(first));
  if (isChild) children.unshift(first as Child);
  for (const [key, value] of Object.entries(isChild || !first ? {} : first)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "data") Object.assign(el.dataset, value);
    else if (Words.names.includes(key)) el.setAttribute(key, tr(value));
    else if (key.startsWith("on") || key in el) (el as any)[key] = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  // Code is content. A word like "and" in it must stay what it is.
  const code = /^(code|pre)$/.test(tag);
  for (const child of children.flat(3) as Exclude<Child, readonly Child[]>[])
    if (child !== undefined && child !== null && child !== false)
      el.append((code ? child : tr(child)) as Node | string);
  return el;
}
// Text with $math$, mostly from a lesson, so it is not translated here. Always goes through KaTeX or textContent, never innerHTML.
export function math<S extends string>(
  spec: S,
  text: unknown,
  props?: Props<ElementOf<S>>,
): ElementOf<S> {
  const el = h(spec, props);
  showMath(el, String(text ?? ""));
  return el;
}
// A sentence with a part of its own in it, for example woven("Look at “{}” again", name).
// With more than one it says {1} and {2}. Their places depend on the language.
export function woven(text: string, ...parts: Node[]): Child[] {
  return tr(text)
    .split(/(\{\d?\})/)
    .map((x) => (/^\{\d?\}$/.test(x) ? parts[(+x[1] || 1) - 1] : x));
}
export const icon = (() => {
  const paths = {
    back: "M15 5l-7 7 7 7",
    next: "M9 5l7 7-7 7",
    close: "M6 6l12 12M18 6L6 18",
    gear: "M4 7h9M17 7h3M4 17h3M11 17h9M13 4v6M7 14v6",
    notes: "M6 4h9l4 4v12H6zM9 12h7M9 16h5",
    search: "M10.5 4.5a6 6 0 1 1 0 12 6 6 0 0 1 0-12M15 15l5 5",
    plus: "M12 5v14M5 12h14",
    minus: "M5 12h14",
    fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
    list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
    file: "M7 3h7l4 4v14H7zM14 3v5h4",
    play: "M8 5l11 7-11 7z",
    up: "M6 14l6-6 6 6",
    down: "M6 10l6 6 6-6",
    more: "M5 12h.01M12 12h.01M19 12h.01",
    calendar: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5",
    mic: "M12 4a3 3 0 013 3v4a3 3 0 01-6 0V7a3 3 0 013-3zM6 11a6 6 0 0012 0M12 17v3",
    send: "M5 12h13M12 5l7 7-7 7",
    trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
    pen: "M4 20l1-5L16 4l4 4L9 19zM14 6l4 4",
    code: "M9 7l-5 5 5 5M15 7l5 5-5 5",
    branch: "M7 4v16M7 14c8 0 10-3 10-8M14 8l3-3 3 3",
    leaf: "M5 19C5 9 11 5 19 5c0 9-5 14-13 13M5 19c3-6 6-8 9-9",
    tool: "M5 8h4.2a2.3 2.3 0 1 1 3.6 0H17v4.2a2.3 2.3 0 1 1 0 3.6V20H5z",
    home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z",
    cloudDone:
      "M7 18.5h10a4 4 0 0 0 .6-7.95 6 6 0 0 0-11.5 1A3.6 3.6 0 0 0 7 18.5zM9.4 14l1.9 1.9 3.5-3.7",
    cloudUp:
      "M7 18.5h10a4 4 0 0 0 .6-7.95 6 6 0 0 0-11.5 1A3.6 3.6 0 0 0 7 18.5zM12 16.2v-4.4M10 13.4l2-2 2 2",
    cloudOff:
      "M9.2 7.1a6 6 0 0 1 8.4 3.45A4 4 0 0 1 19.6 17.6M16.5 18.5H7a3.6 3.6 0 0 1-.9-6.95 6 6 0 0 1 .7-2.1M4 4l16.5 16.5",
    cloudTrouble:
      "M7 18.5h10a4 4 0 0 0 .6-7.95 6 6 0 0 0-11.5 1A3.6 3.6 0 0 0 7 18.5zM12 10.6v2.8M12 15.9h.01",
    link: "M10 14l4-4M9 9l-2 2a4 4 0 006 6l2-2M15 15l2-2a4 4 0 00-6-6L9 9",
    calculator:
      "M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8.5 7h7M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01",
    listen:
      "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11",
    refresh:
      "M5 12a7 7 0 0112-5l2 2M19 5v4h-4M19 12a7 7 0 01-12 5l-2-2M5 19v-4h4",
  };
  return (name: keyof typeof paths, label?: string) => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"),
      path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "i");
    if (label) {
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", label);
    } else svg.setAttribute("aria-hidden", "true");
    path.setAttribute("d", paths[name]);
    if (name === "more") path.setAttribute("stroke-width", "3.4");
    svg.append(path);
    return svg;
  };
})();
