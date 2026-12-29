// Text with formulas between dollar signs and code between backticks.
import katex from "katex";
import "katex/dist/katex.min.css";

// A number and its unit stay on one line. After a formula the space comes first.
const UNIT =
  /(^|\d) (?=(?:[µmkMGcdhn]?(?:V|A|W|Ω|Hz|F|H|m|g|s|l|L|J|N|Pa|B|bit|mol)|K|min|h|°[CF]?|%|€)(?![\p{L}\p{N}]))/gu;
const units = (text: string) => text.replace(UNIT, "$1\u00a0");
export const showMath = (el: HTMLElement, text: string) => {
  el.replaceChildren();
  el.classList.remove("formulas");
  const formula =
    /`([^`\n]+)`|(?<!\\)(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\((.+?)\\\)|\$([^$\n]+?)\$)/g;
  let end = 0;
  for (const match of text.matchAll(formula)) {
    el.append(units(text.slice(end, match.index)));
    end = match.index + match[0].length;
    if (match[1]) {
      const code = document.createElement("code");
      code.className = "snippet";
      code.textContent = match[1];
      el.append(code);
      continue;
    }
    const span = document.createElement("span");
    try {
      katex.render(
        match.slice(2).find((t) => t !== undefined)!,
        span,
        {
          displayMode: Boolean(match[2] || match[3]),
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
    el.classList.add("formulas");
  }
  el.append(units(text.slice(end)));
  return end > 0;
};
