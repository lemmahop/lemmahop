// Never load remote images or enable raw HTML from imported assignments.
import MarkdownIt from "markdown-it";
import { showMath } from "./math.ts";
const reader = new MarkdownIt({ html: false, linkify: false }).disable([
  "image",
  "link",
  "autolink",
]);
export const readMarkdown = (box: HTMLElement, text: string) => {
  const tokens: string[] = [];
  const safe = text.replace(
    /(?<!\\)(?:\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g,
    (m) => "LHFORMULA" + (tokens.push(m) - 1) + "END",
  );
  box.innerHTML = reader.render(safe);
  for (const code of box.querySelectorAll(":not(pre) > code"))
    code.className = "snippet";
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const n of nodes) {
    if (!n.data.includes("LHFORMULA")) continue;
    n.data = n.data.replace(
      /LHFORMULA(\d+)END/g,
      (s, i: number) => tokens[i] ?? s,
    );
    if (!n.parentElement!.closest("pre,code")) {
      const span = document.createElement("span");
      showMath(span, n.data);
      n.replaceWith(span);
    }
  }
};
