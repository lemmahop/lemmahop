// A picture of what a tool draws, for a tutor who looks at its own work. Only the
// drawings, because a browser does not hand out pictures of anything else.
const KEEP = [
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-dasharray",
  "stroke-linecap",
  "stroke-linejoin",
  "opacity",
  "font-family",
  "font-size",
  "font-weight",
  "text-anchor",
  "dominant-baseline",
  "display",
  "visibility",
];
export function picture(root: Element) {
  const all = [...root.querySelectorAll("svg")].filter((s) => {
    const { width, height } = s.getBoundingClientRect();
    return width > 90 && height > 60 && !s.parentElement?.closest("svg");
  });
  return all.slice(0, 3).map((s) => {
    const out = s.cloneNode(true) as SVGSVGElement,
      from = [s, ...s.querySelectorAll("*")],
      to = [out, ...out.querySelectorAll("*")],
      { width, height } = s.getBoundingClientRect();
    from.forEach((x, i) => {
      const style = getComputedStyle(x);
      to[i].setAttribute(
        "style",
        KEEP.map((k) => k + ":" + style.getPropertyValue(k)).join(";"),
      );
    });
    out.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    out.setAttribute("width", String(width));
    out.setAttribute("height", String(height));
    return {
      svg: new XMLSerializer().serializeToString(out),
      width,
      height,
      ground: getComputedStyle(document.documentElement).getPropertyValue(
        "--paper",
      ),
    };
  });
}
