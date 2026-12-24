import {
  defineCustomElementUpmadeEngine,
  UpmadeBrushTool,
  UpmadeTextTool,
  UpmadeLineTool,
  UpmadeSelectionTool,
  UpmadeEraserTool,
  UpmadeText,
  darkTheme,
  lightTheme,
  UpmadePath,
  IndexedDBSyncProvider,
} from "@upmade/engine/dist/components";
import katex from "katex";
import "katex/dist/katex.min.css";
import "@fontsource/young-serif/latin.css";
import "@fontsource/young-serif/latin-ext.css";
import "@fontsource-variable/atkinson-hyperlegible-next/index.css";
import "./code.js";
defineCustomElementUpmadeEngine();
window.makeBoard = (container, id, theme) => {
  const board = document.createElement("upmade-engine");
  board.themes = [darkTheme, lightTheme];
  board.theme = theme;
  board.editorId = id;
  board.syncConfig = { providers: [IndexedDBSyncProvider], appStateId: id };
  board.tools = Object.entries({
    selection: UpmadeSelectionTool,
    brush: UpmadeBrushTool,
    text: UpmadeTextTool,
    line: UpmadeLineTool,
    eraser: UpmadeEraserTool,
  }).map(([name, tool]) => ({ name, tool }));
  board.addEventListener("isEngineReady", async () => {
    await board.setActiveTool("brush");
    board.dataset.ready = "yes";
  });
  board.drawCopy = async (paths) => {
    const point = await board.screenToWorld(50, 60);
    const copies = paths.map(
      (line) =>
        new UpmadePath({
          points: line.map(([x, y]) => [x * 2.5, y * 1.5]),
          translateX: point.x + Math.min(...line.map((p) => p[0])) * 2.5,
          translateY: point.y + Math.min(...line.map((p) => p[1])) * 1.5,
          strokeWidth: 3,
        }),
    );
    await board.addObjects(copies);
    await board.selectObjects(copies);
  };
  board.pin = async (text) => {
    const point = await board.screenToWorld(45, 50);
    const item = await board.addObject(
      new UpmadeText({
        text,
        translateX: point.x,
        translateY: point.y,
        fontSize: 18,
        width: 250,
      }),
    );
    await board.selectObjects([item]);
  };
  container.replaceChildren(board);
  return board;
};
window.showMath = (el, text) => {
  el.replaceChildren();
  const formula =
    /(?<!\\)(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\((.+?)\\\)|\$([^$\n]+?)\$)/g;
  let end = 0;
  for (const match of text.matchAll(formula)) {
    el.append(text.slice(end, match.index));
    const span = document.createElement("span");
    try {
      katex.render(
        match.slice(1).find((t) => t !== undefined),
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

// Bundled courses are data. The same rules check them and what the tutor writes.
import tour from "../examples/lemmahop/course.json";
import tourSteps from "../examples/lemmahop/steps.json";
import tourOwn from "../examples/lemmahop/own.json";
import tourDe from "../examples/lemmahop/course.de.json";
import tourStepsDe from "../examples/lemmahop/steps.de.json";
import tourOwnDe from "../examples/lemmahop/own.de.json";
import learning from "../examples/learning/course.json";
import learningPath from "../examples/learning/learning.json";
import learningDe from "../examples/learning/course.de.json";
import learningPathDe from "../examples/learning/learning.de.json";
import chance from "../examples/chance/course.json";
import clues from "../examples/chance/clues.json";
import samples from "../examples/chance/examples.json";
import chanceDe from "../examples/chance/course.de.json";
import cluesDe from "../examples/chance/clues.de.json";
import samplesDe from "../examples/chance/examples.de.json";
window.bundledCourses = [
  // The same lessons with the same ids, so progress stays when the language changes.
  {
    ...(window.Words?.language === "de"
      ? {
          manifest: tourDe,
          files: { "steps.json": tourStepsDe, "own.json": tourOwnDe },
        }
      : {
          manifest: tour,
          files: { "steps.json": tourSteps, "own.json": tourOwn },
        }),
    names: [tour.name, tourDe.name],
  },
  {
    ...(window.Words?.language === "de"
      ? { manifest: learningDe, files: { "learning.json": learningPathDe } }
      : { manifest: learning, files: { "learning.json": learningPath } }),
    names: [learning.name, learningDe.name],
  },
  {
    ...(window.Words?.language === "de"
      ? {
          manifest: chanceDe,
          files: { "clues.json": cluesDe, "examples.json": samplesDe },
        }
      : {
          manifest: chance,
          files: { "clues.json": clues, "examples.json": samples },
        }),
    names: [chance.name, chanceDe.name],
  },
];

// Compress large local drafts before WebView storage. Legacy plain JSON stays readable.
import { zlibSync, unzlibSync, strToU8, strFromU8 } from "fflate";
window.draftCodec = {
  encode(value) {
    const text = JSON.stringify(value);
    if (text.length < 180000) return text;
    return "z1:" + btoa(strFromU8(zlibSync(strToU8(text), { level: 1 }), true));
  },
  decode(text) {
    if (!text) return null;
    return JSON.parse(
      text.startsWith("z1:")
        ? strFromU8(unzlibSync(strToU8(atob(text.slice(3)), true)))
        : text,
    );
  },
};

// Never load remote images or enable raw HTML from imported assignments.
import MarkdownIt from "markdown-it";
const reader = new MarkdownIt({ html: false, linkify: false }).disable([
  "image",
  "link",
  "autolink",
]);
window.readMarkdown = (box, text) => {
  const tokens = [];
  const safe = text.replace(
    /(?<!\\)(?:\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g,
    (m) => "LHFORMULA" + (tokens.push(m) - 1) + "END",
  );
  box.innerHTML = reader.render(safe);
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes) {
    if (!n.data.includes("LHFORMULA")) continue;
    n.data = n.data.replace(/LHFORMULA(\d+)END/g, (s, i) => tokens[i] ?? s);
    if (!n.parentElement.closest("pre,code")) {
      const span = document.createElement("span");
      showMath(span, n.data);
      n.replaceWith(span);
    }
  }
};
