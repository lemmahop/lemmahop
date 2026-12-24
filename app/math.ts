// Text with formulas between dollar signs.
import katex from "katex";
import "katex/dist/katex.min.css";

export const showMath = (el: HTMLElement, text: string) => {
  el.replaceChildren();
  const formula =
    /(?<!\\)(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\((.+?)\\\)|\$([^$\n]+?)\$)/g;
  let end = 0;
  for (const match of text.matchAll(formula)) {
    el.append(text.slice(end, match.index));
    const span = document.createElement("span");
    try {
      katex.render(
        match.slice(1).find((t) => t !== undefined)!,
        span,
        {
          displayMode: Boolean(match[1] || match[2]),
          throwOnError: false,
          trust: false,
          maxExpand: 200,
          maxSize: 10,
        },
      );
    } catch {
      span.textContent = match[0];
    }
    el.append(span);
    end = match.index + match[0].length;
  }
  el.append(text.slice(end));
  return end > 0;
};
