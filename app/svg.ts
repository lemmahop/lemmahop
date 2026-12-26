// Makes a drawing from elsewhere fit into the app. It keeps shapes and letters, drops
// everything a program, a tracker or an editor left in the file, cuts off the empty
// margin, and lets a black drawing take the colour of the lines around it, so that a
// symbol also works on a dark page.

export interface Drawing {
  svg: string;
  // Width by height.
  ratio: number;
  // Only ink on paper. Everything else keeps its colours and stands on a light ground.
  plain: boolean;
}
export const INK = "currentColor",
  PAPER = "var(--paper,#fff)";
const NS = "http://www.w3.org/2000/svg",
  SHAPES =
    "svg g path rect circle ellipse line polyline polygon text tspan defs use symbol linearGradient radialGradient stop clipPath marker".split(
      " ",
    ),
  // What an editor keeps for itself.
  SILENT = "title desc metadata style script namedview".split(" "),
  PLACES =
    "d x y x1 y1 x2 y2 cx cy r rx ry fx fy dx dy width height points transform viewBox preserveAspectRatio offset gradientUnits gradientTransform spreadMethod clipPathUnits markerWidth markerHeight markerUnits refX refY orient rotate textLength lengthAdjust pathLength".split(
      " ",
    ),
  LOOKS =
    "fill fill-opacity fill-rule overflow stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset opacity display visibility clip-path clip-rule stop-color stop-opacity marker-start marker-mid marker-end font-size font-weight font-style text-anchor dominant-baseline letter-spacing color".split(
      " ",
    ),
  UNITS: Record<string, number> = {
    "": 1,
    px: 1,
    pt: 4 / 3,
    pc: 16,
    in: 96,
    mm: 96 / 25.4,
    cm: 96 / 2.54,
  };
const length = (s: string | null) => {
  const [, n, unit] = /^\s*([\d.]+)\s*([a-z]*)\s*$/i.exec(s || "") || [],
    by = UNITS[(unit || "").toLowerCase()];
  return n && by ? Number(n) * by : 0;
};

// The browser knows all the ways to write a colour.
let pen: CanvasRenderingContext2D | null = null;
function colour(text: string) {
  pen ||= document.createElement("canvas").getContext("2d")!;
  pen.fillStyle = "#010203";
  pen.fillStyle = text;
  const hex = /^#(..)(..)(..)$/.exec(String(pen.fillStyle));
  if (!hex || pen.fillStyle === "#010203") return null;
  const [r, g, b] = hex.slice(1).map((x) => parseInt(x, 16));
  return {
    grey: Math.max(r, g, b) - Math.min(r, g, b) < 26,
    light: (r * 0.3 + g * 0.59 + b * 0.11) / 255,
  };
}
// Null if it needs something that is not kept. Then a picture of it is better.
export function clean(text: string, prefix = "p"): Drawing | null {
  if (text.length > 400000) return null;
  const doc = new DOMParser().parseFromString(text, "image/svg+xml"),
    from = doc.documentElement as unknown as SVGSVGElement;
  if (from.localName !== "svg" || doc.querySelector("parsererror")) return null;
  // Rules for classes become attributes.
  const rules: CSSStyleRule[] = [];
  for (const style of doc.querySelectorAll("style"))
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(style.textContent || "");
      for (const r of sheet.cssRules)
        if (r instanceof CSSStyleRule) rules.push(r);
    } catch {
      return null;
    }
  let works = true,
    plain = true,
    count = 0;
  const own = (s: string) =>
      prefix + "-" + s.replace(/[^\w.-]/g, "_").slice(0, 60),
    link = (s: string) => {
      const id = /^\s*(?:url\(\s*)?["']?#([^"')]+)["']?\)?\s*$/.exec(s)?.[1];
      return id && own(id);
    };
  const looks = (el: SVGElement) => {
    const found: Record<string, string> = {};
    for (const k of LOOKS) {
      const v = el.getAttribute(k);
      if (v !== null) found[k] = v;
    }
    const take = (style: CSSStyleDeclaration) => {
      for (const k of LOOKS) {
        const v = style.getPropertyValue(k);
        if (v) found[k] = v;
      }
    };
    for (const r of rules)
      try {
        if (el.matches(r.selectorText)) take(r.style);
      } catch {}
    if (el.style) take(el.style);
    return found;
  };
  function copy(el: Element): SVGElement | null {
    if (++count > 6000) works = false;
    if (!works || el.namespaceURI !== NS || SILENT.includes(el.localName))
      return null;
    // A link is only a group here.
    const tag = el.localName === "a" ? "g" : el.localName;
    if (!SHAPES.includes(tag)) {
      works = false;
      return null;
    }
    const out = document.createElementNS(NS, tag);
    if (el.id) out.id = own(el.id);
    for (const k of PLACES) {
      const v = el.getAttribute(k);
      if (v !== null) out.setAttribute(k, v);
    }
    const target =
      el.getAttribute("href") ||
      el.getAttributeNS("http://www.w3.org/1999/xlink", "href");
    if (target) {
      const id = link(target);
      if (id) out.setAttribute("href", "#" + id);
      else if (tag === "use") works = false;
    }
    for (const [k, v] of Object.entries(looks(el as SVGElement))) {
      if (/url\(/i.test(v)) {
        const id = link(v);
        if (id) out.setAttribute(k, `url(#${id})`);
        continue;
      }
      if (["fill", "stroke", "stop-color", "color"].includes(k)) {
        const c = colour(v);
        if (c && (!c.grey || (c.light > 0.35 && c.light < 0.85))) plain = false;
      }
      if (/[<>{};\\]/.test(v)) continue;
      out.setAttribute(k, v);
    }
    if (tag.endsWith("Gradient")) plain = false;
    for (const child of el.childNodes)
      if (child.nodeType === 3) {
        if (["text", "tspan"].includes(tag))
          out.append(child.textContent!.replace(/\s+/g, " "));
      } else if (child.nodeType === 1) {
        const next = copy(child as Element);
        if (next) out.append(next);
      }
    return out;
  }
  const out = copy(from) as SVGSVGElement | null;
  if (!out || !works) return null;
  for (const k of ["x", "y", "width", "height", "preserveAspectRatio"])
    out.removeAttribute(k);
  const view = (from.getAttribute("viewBox") || "")
      .split(/[\s,]+/)
      .map(Number)
      .slice(0, 4),
    page =
      view.length === 4 && view.every(Number.isFinite) && view[2] && view[3]
        ? view
        : [
            0,
            0,
            length(from.getAttribute("width")),
            length(from.getAttribute("height")),
          ];
  // Measured on the page, out of sight. Nothing in it can load or run any more.
  const stage = document.createElement("div");
  stage.style.cssText =
    "position:fixed;left:-9999px;top:0;width:600px;height:600px;visibility:hidden";
  stage.append(out);
  document.body.append(stage);
  let box = page;
  try {
    if (page[2] && page[3]) out.setAttribute("viewBox", page.join(" "));
    // A white sheet below the drawing would hide what the symbol stands on.
    if (plain)
      for (const r of out.querySelectorAll(
        ":scope > rect, :scope > g > rect",
      )) {
        const b = (r as SVGGraphicsElement).getBBox(),
          fill = r.getAttribute("fill"),
          line = r.getAttribute("stroke");
        if (
          page[2] &&
          b.width >= page[2] * 0.98 &&
          b.height >= page[3] * 0.98 &&
          fill &&
          (colour(fill)?.light || 0) > 0.85 &&
          (!line || line === "none")
        )
          r.remove();
      }
    const b = out.getBBox();
    if (!(b.width > 0 || b.height > 0)) return null;
    const margin = Math.max(b.width, b.height) * 0.04,
      // Never more than the page showed.
      [x, y, right, bottom] = [
        b.x - margin,
        b.y - margin,
        b.x + b.width + margin,
        b.y + b.height + margin,
      ].map((v, i) => {
        if (!page[2] || !page[3]) return v;
        const [low, high] = [page[i % 2], page[i % 2] + page[2 + (i % 2)]];
        return Math.min(high, Math.max(low, v));
      });
    if (right > x && bottom > y)
      box = [x, y, right - x, bottom - y].map((v) => Number(v.toPrecision(6)));
  } finally {
    stage.remove();
  }
  if (!(box[2] > 0 && box[3] > 0)) return null;
  out.setAttribute("viewBox", box.join(" "));
  if (plain) {
    for (const el of [out, ...out.querySelectorAll("*")])
      for (const k of ["fill", "stroke", "color"]) {
        const c = colour(el.getAttribute(k) || "");
        if (c) el.setAttribute(k, c.light > 0.6 ? PAPER : INK);
      }
    if (!out.getAttribute("fill")) out.setAttribute("fill", INK);
    out.removeAttribute("color");
  }
  out.setAttribute("font-family", "sans-serif");
  out.setAttribute("xmlns", NS);
  const svg = new XMLSerializer().serializeToString(out);
  return { svg, ratio: Number((box[2] / box[3]).toFixed(4)), plain };
}
// For an <img>, which knows no colours of the page around it.
export const painted = (
  { svg, plain }: Drawing,
  ink = "#1c2b24",
  paper = "#fff",
) =>
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    plain ? svg.replaceAll(INK, ink).replaceAll(PAPER, paper) : svg,
  );
