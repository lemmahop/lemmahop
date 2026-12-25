// Text with formulas between dollar signs and code between backticks.
import katex from "katex";
import "katex/dist/katex.min.css";

// In many languages there is a space in 50 %. No line ends there.
const whole = (text: string) => text.replace(/(\d) (?=%)/g, "$1\u00a0");
export const showMath = (el: HTMLElement, text: string) => {
  el.replaceChildren();
  const formula =
    /`([^`\n]+)`|(?<!\\)(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\((.+?)\\\)|\$([^$\n]+?)\$)/g;
  let end = 0;
  for (const match of text.matchAll(formula)) {
    el.append(whole(text.slice(end, match.index)));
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
  }
  el.append(whole(text.slice(end)));
  return end > 0;
};
