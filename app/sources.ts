// What the tutor looked up. A model can also name an address from memory that never
// existed. So only an address that its web search returned becomes a link, and the
// others leave nothing but their words.
import { Courses } from "./courses.ts";
import { h } from "./dom.ts";
import type { Child } from "./dom.ts";
import { Visuals } from "./visuals.ts";
import { tr } from "./words.ts";
import type { WebPage } from "./types.ts";

// ⁅⁆ stands for a link that leaves nothing.
const MARK = /⁅(\d+)⁆/g,
  OWN = /[ \t]*\[\[([\d,;\s]+)\]\]/g,
  // An address may contain pairs of round brackets.
  LINK =
    /\[((?:[^[\]]|\[[^\]]*\])*)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)(?:\s+"[^"]*")?\)/g,
  BOTH = RegExp(OWN.source + "|" + LINK.source, "g"),
  // "Sources:" and a list, which some tutors add at the end.
  TAIL =
    /\n+[#*_ ]*(?:Sources?|Quellen?|References)[*_: ]*\n(?:\s*(?:[-*]|\d+[.)])?\s*.*https?:\/\/.*\n?)+\s*$/i;
function clean(address: string) {
  const url = new URL(address);
  for (const name of [...url.searchParams.keys()])
    if (name.startsWith("utm_")) url.searchParams.delete(name);
  return url.href;
}
const same = (address: string) =>
  clean(address).replace(/#.*$/, "").replace(/\/$/, "");
const host = (address: string) =>
  new URL(address).hostname.replace(/^www\./, "");
// Some searches return no title, or only the name of the site. The address says more
// then: "arxiv.org/pdf/2005.14165".
function name(p: WebPage) {
  if (p.own) return p.title;
  const title = (p.title || "").trim(),
    site = host(p.url);
  if (title && title.replace(/^www\./, "") !== site) return title;
  const all = site + new URL(p.url).pathname.replace(/\/$/, "");
  return all.length > 60 ? all.slice(0, 59) + "…" : all;
}

// Brackets inside code are code.
const prose = (text: string, change: (part: string) => string) =>
  text
    .split(/(```[^]*?(?:```|$)|`[^`\n]*`)/)
    .map((part, i) => (i % 2 ? part : change(part)))
    .join("");

// The text with a mark such as ⁅1⁆ instead of each link, and the pages behind them.
// The tutor names a passage of the learner's material by its number, as [[2]].
export function cite(text: string, pages: WebPage[] = [], own: WebPage[] = []) {
  const known = new Map(
      pages
        .filter((p) => URL.canParse(p.url))
        .map((p) => [same(p.url), p] as const),
    ),
    used = new Map<string, WebPage>();
  const place = (address: string) => {
    if (!URL.canParse(address) || !known.has(same(address))) return 0;
    const key = same(address),
      page = known.get(key)!;
    if (!used.has(key))
      used.set(key, { url: clean(page.url), title: page.title });
    return [...used.keys()].indexOf(key) + 1;
  };
  const mine = (n: number) => {
    if (!own[n - 1]) return "";
    if (!used.has("own " + n)) used.set("own " + n, own[n - 1]);
    return `⁅${[...used.keys()].indexOf("own " + n) + 1}⁆`;
  };
  const tail = text.match(TAIL)?.[0] || "";
  text = prose(text.slice(0, text.length - tail.length), (part) =>
    part
      // Both in one go, so the numbers follow the order of reading.
      .replace(
        BOTH,
        (all, numbers?: string, label?: string, address?: string) => {
          if (numbers)
            return own.length
              ? numbers.split(/\D+/).map(Number).map(mine).join("") || "⁅⁆"
              : all;
          const n = place(address!),
            // "github.com" or "1" says nothing next to the number.
            empty = /^(?:\d+|(?:[\w-]+\.)+[a-z]{2,}|source|quelle)$/i.test(
              label!.trim(),
            );
          return (empty ? "" : label) + (n ? `⁅${n}⁆` : empty ? "⁅⁆" : "");
        },
      )
      .replace(
        /\((?:\s|[,;])*(?:⁅\d*⁆(?:\s|[,;])*)+\)/g,
        (m) => (m.match(MARK) || []).join("") || "⁅⁆",
      )
      .replace(/[ \t]+(?=⁅)|⁅⁆/g, "")
      .replace(/(⁅\d+⁆)\1+/g, "$1"),
  ).trim();
  for (const [, , address] of tail.matchAll(LINK)) place(address);
  return { text, sources: [...used.values()].slice(0, 12) };
}
// A text that is still arriving. An unfinished link stays hidden, and so do the
// numbers of the learner's material.
const growing = (text: string, own = false) =>
  prose(
    cite(text.replace(/\(?\[{1,2}[^\]\n]*(?:\](?:\([^)\s]*)?)?$/, "")).text,
    (part) => (own ? part.replace(OWN, "") : part),
  );
const plain = (text: string) => text.replace(MARK, "");
const link = (page: WebPage, inside: Child) => {
  if (page.own) {
    const [id, i] = page.own,
      // Gone if somebody removed it.
      source = Courses.page(id);
    return source
      ? h(
          "button.link",
          { title: page.title, onclick: () => Visuals.open(source, i) },
          inside,
        )
      : h("span", { title: page.title }, inside);
  }
  return h(
    "a",
    {
      href: page.url,
      title: page.title || page.url,
      target: "_blank",
      rel: "noreferrer",
    },
    inside,
  );
};
const safe = (pages: WebPage[] = []) =>
  pages.filter(
    (p) => p?.own || (/^https?:\/\//.test(p?.url) && URL.canParse(p.url)),
  );
// Turns the marks in a drawn text into links.
function number(box: HTMLElement, pages: WebPage[] = []) {
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT),
    nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) {
    if (!node.data.includes("⁅")) continue;
    node.replaceWith(
      ...node.data.split(/(⁅\d+⁆)/).map((part) => {
        const n = +(part.match(/^⁅(\d+)⁆$/)?.[1] || 0),
          page = safe(pages.slice(n - 1, n))[0];
        return n ? (page ? h("sup.cite", link(page, String(n))) : "") : part;
      }),
    );
  }
  return box;
}
function list(pages?: WebPage[]) {
  const found = safe(pages);
  return found.length
    ? h(
        "ol.sources",
        { "aria-label": "Sources" },
        found.map((p) => {
          const label = name(p);
          return h(
            "li",
            link(p, label),
            !p.own &&
              !label.startsWith(host(p.url)) && [" ", h("small", host(p.url))],
          );
        }),
      )
    : null;
}
// Folded in at the end of a lesson.
const folded = (pages?: WebPage[]) => {
  const all = list(pages);
  return all
    ? h(
        "details.recap",
        h("summary", tr`Looked up for this lesson · ${all.children.length}`),
        all,
      )
    : null;
};
export const Sources = { cite, growing, plain, number, list, folded };
