// Reads a lesson aloud with a voice of the system. It reads what is on the page, in the
// order it stands there, and says a formula the way a person would.
import { Words } from "./words.ts";

// --- formulas in words -------------------------------------------------------------------
// plus, minus, times, over, equals, about, less than, greater than, at most, at least, is
// not, to the power of, squared, cubed, root of, sum, integral, infinity, degrees, to
const NAMES =
  "plus minus times over equals about less more most least not power squared cubed root sum integral infinity degrees to".split(
    " ",
  );
const said: Record<string, string> = {
  en: "plus|minus|times|over|equals|is about|is less than|is greater than|is at most|is at least|is not|to the power of|squared|cubed|the root of|the sum of|the integral of|infinity|degrees|to",
  de: "plus|minus|mal|durch|gleich|ist etwa|kleiner als|größer als|kleiner gleich|größer gleich|ungleich|hoch|hoch zwei|hoch drei|Wurzel aus|Summe von|Integral von|unendlich|Grad|nach",
  es: "más|menos|por|entre|igual a|es aproximadamente|menor que|mayor que|menor o igual que|mayor o igual que|distinto de|elevado a|al cuadrado|al cubo|raíz de|suma de|integral de|infinito|grados|a",
  fr: "plus|moins|fois|sur|égale|vaut environ|inférieur à|supérieur à|inférieur ou égal à|supérieur ou égal à|différent de|puissance|au carré|au cube|racine de|somme de|intégrale de|l’infini|degrés|vers",
  tr: "artı|eksi|çarpı|bölü|eşittir|yaklaşık|küçüktür|büyüktür|küçük eşittir|büyük eşittir|eşit değildir|üssü|kare|küp|karekök|toplam|integral|sonsuz|derece|gider",
};
const SIGNS: Record<string, string> = {
  "+": "plus",
  "-": "minus",
  "−": "minus",
  "*": "times",
  "·": "times",
  "/": "over",
  "=": "equals",
  "<": "less",
  ">": "more",
  "≤": "most",
  "≥": "least",
  "≈": "about",
  cdot: "times",
  times: "times",
  div: "over",
  approx: "about",
  sim: "about",
  le: "most",
  leq: "most",
  leqslant: "most",
  ge: "least",
  geq: "least",
  geqslant: "least",
  lt: "less",
  gt: "more",
  ne: "not",
  neq: "not",
  sum: "sum",
  int: "integral",
  infty: "infinity",
  circ: "degrees",
  to: "to",
  rightarrow: "to",
  Rightarrow: "to",
};
// Space, size and brackets that nobody pronounces.
const SILENT =
  /^(?:left|right|[bB]igg?[lr]?|q?quad|,|;|!|:| |displaystyle|textstyle|limits|mathbf|mathrm|mathit|mathcal|mathbb|boldsymbol|hat|bar|vec|tilde|overline|underline|dot|operatorname|ldots|dots|cdots|\{|\}|\||\\)$/;
function formula(tex: string, language = "en") {
  const list = (said[language] || said.en).split("|"),
    word = (name: string) => list[NAMES.indexOf(name)],
    tokens =
      tex
        .replace(/\{,\}/g, ",")
        .match(/\\[a-zA-Z]+|\\.|\d+(?:[.,]\d+)*|[^\s]/g) || [];
  let at = 0;
  // The words up to the end of a group.
  const group = (): string[] => {
    const out: string[] = [];
    while (at < tokens.length && tokens[at] !== "}") out.push(...atom(out));
    at++;
    return out;
  };
  const next = (): string[] => {
    if (at >= tokens.length) return [];
    // Without braces only the first digit belongs to it, as in \frac12.
    if (/^\d\d/.test(tokens[at]))
      tokens.splice(at, 1, tokens[at][0], tokens[at].slice(1));
    if (tokens[at] !== "{") return atom([]);
    at++;
    return group();
  };
  // Text keeps its spaces, so it comes from the source.
  const raw = () => {
    if (tokens[at] !== "{") return next();
    const parts: string[] = [];
    for (at++; at < tokens.length && tokens[at] !== "}"; at++)
      parts.push(tokens[at]);
    at++;
    return [parts.join("")];
  };
  function atom(before: string[]): string[] {
    const token = tokens[at++],
      name = token.replace(/^\\/, ""),
      command = token.length > 1 && token[0] === "\\";
    if (token === "{") return group();
    if (token === "^") {
      const up = next().join(" ");
      return up === "2"
        ? [word("squared")]
        : up === "3"
          ? [word("cubed")]
          : up === word("degrees")
            ? [up]
            : [word("power"), up];
    }
    if (token === "_") return next();
    if (/^\\[dt]?frac$/.test(token)) {
      const top = next(),
        below = next();
      // A pause shows how far the fraction reaches.
      return [
        top.join(" ") + (top.length > 1 ? "," : ""),
        word("over"),
        below.join(" ") + (below.length > 1 ? "," : ""),
      ];
    }
    if (name === "sqrt" && command) {
      if (tokens[at] === "[")
        while (tokens[at++] !== "]" && at < tokens.length);
      return [word("root"), ...next()];
    }
    if (
      command &&
      /^(?:text|textbf|textit|textrm|mathrm|operatorname)$/.test(name)
    )
      return raw();
    if (Object.hasOwn(SIGNS, command ? name : token))
      return [word(SIGNS[command ? name : token])];
    if (command && SILENT.test(name)) return [];
    if (command && name === "Omega" && /\d$/.test(before.at(-1) || ""))
      return ["Ohm"];
    return /^[\p{L}\p{N}%°.,]/u.test(command ? name : token) ? [name] : [];
  }
  const out: string[] = [];
  while (at < tokens.length) {
    if (tokens[at] === "}") at++;
    else out.push(...atom(out));
  }
  return out.filter(Boolean).join(" ").replace(/ ,/g, ",");
}

// --- the words of a page --------------------------------------------------------------------
const SKIP =
    "svg,canvas,input,textarea,select,output,kbd,pre,table,iframe,audio,video,script,style,[hidden],[aria-hidden=true],.cm-editor,.katex-html,.actions,.sources,button:not(.option),sup,li > code,figure > :not(.figTitle,.task,figcaption,.tour),.board,.stops > :not(.now),.tour > small",
  BLOCK = /^(?:block|flex|grid|list-item|table)$/;
interface Line {
  text: string;
  el: HTMLElement;
}
// Every paragraph, heading and option is a line of its own.
function lines(root: HTMLElement, language?: string): Line[] {
  const out: Line[] = [];
  let text = "",
    host = root;
  const end = () => {
    const line = text
      .replace(/([kM]?)[ΩΩ](?!\p{L})/gu, (_, k) =>
        k === "k" ? "Kiloohm" : k === "M" ? "Megaohm" : "Ohm",
      )
      .replace(/_{2,}|…{2,}/g, "…")
      .replace(/\s+/g, " ")
      .replace(/ (?=[.,;:!?])/g, "")
      .trim();
    text = "";
    if (/[\p{L}\p{N}]/u.test(line)) out.push({ text: line, el: host });
  };
  const walk = (node: Node) => {
    if (node instanceof Text) return void (text += node.data);
    if (!(node instanceof HTMLElement) || node.matches(SKIP)) return;
    if (node.matches(".katex")) {
      const tex = node.querySelector("annotation")?.textContent || "";
      text += " " + formula(tex, language) + " ";
      return;
    }
    const own = BLOCK.test(getComputedStyle(node).display),
      before = host;
    if (own) {
      end();
      host = node;
    }
    node.childNodes.forEach(walk);
    if (own) {
      end();
      host = before;
    }
  };
  walk(root);
  end();
  return out;
}
// Systems stop in the middle of a long text, so it goes to them in sentences.
function sentences(text: string, most = 220) {
  const out: string[] = [];
  for (const part of text.match(
    /[^.!?…:;]+(?:[.!?…:;]+(?=\s|$)|[.!?…:;]+|$)/g,
  ) || [text]) {
    const last = out.at(-1);
    if (last && (last + part).length < most && !/[.!?]$/.test(last.trim()))
      out[out.length - 1] += part;
    // “3.3” is one number.
    else if (last && /\d[.:]$/.test(last) && /^\d/.test(part))
      out[out.length - 1] += part;
    else out.push(part);
  }
  return out.map((x) => x.trim()).filter(Boolean);
}
// A course can be in another language than the app. Small words give it away.
const SMALL: Record<string, string> = {
  en: "the of and to is that it you with for are this what which",
  de: "der die das und ist nicht ein eine du mit den für auf wie wenn",
  es: "el los las que una es por con para del se cuando como más",
  fr: "le les des est une que pour dans du qui sur pas avec tu",
  tr: "bir ve bu için ile ne kadar daha olur gibi değil çok",
  it: "il che di è per una con non sono della quando come più",
  pt: "o os que uma é não com para do da quando como mais você",
  nl: "de het een van en is dat niet met voor op wat zijn je",
  pl: "i w na jest się nie to że z do jak co przez dla",
};
function tongue(text: string) {
  const words = text.toLowerCase().match(/\p{L}+/gu) || [],
    count = (list: string) => {
      const own = new Set(list.split(" "));
      return words.filter((w) => own.has(w)).length;
    },
    [best] = Object.entries(SMALL)
      .map(([language, list]) => ({ language, n: count(list) }))
      .sort((a, b) => b.n - a.n);
  return best.n > 2 ? best.language : Words.language;
}

// --- the voice ---------------------------------------------------------------------------------
const synth = window.speechSynthesis as SpeechSynthesis | undefined,
  KEY = "lemmahop-listen",
  SPEEDS = [1, 1.25, 1.5, 0.8];
let on = false,
  speed = 1,
  run = 0,
  // Told when it begins and ends.
  busy = false,
  changed = () => {};
try {
  const old = JSON.parse(localStorage.getItem(KEY) || "null");
  on = !!old?.on;
  if (SPEEDS.includes(old?.speed)) speed = old.speed;
} catch {}
const keep = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ on, speed }));
  } catch {}
};
// The app on Linux has the voices of the desktop. Those of its web view speak English
// at best.
interface Voice {
  name: string;
  lang: string;
  module?: string;
  web?: SpeechSynthesisVoice;
}
const invoke = window.__TAURI__?.core.invoke;
let desktop: Voice[] = [];
const all = (): Voice[] => [
  ...desktop,
  ...(synth?.getVoices() || []).map((web) => ({
    name: web.name,
    lang: web.lang,
    web,
  })),
];
// Some voices send the text to their maker, so one on the device comes first. Among
// those the better ones carry it in their name.
function voice(language: string) {
  const good = (v: Voice) =>
    (v.web && !v.web.localService ? 0 : 16) +
    (/natural|premium|enhanced|neural|piper/i.test(v.name + v.module) ? 8 : 0) +
    (/flite|espeak/.test(v.module || "") ? 0 : 2) +
    (v.module ? 2 : 0) +
    (v.web?.default ? 1 : 0) +
    (/^(?:..|en.(?:us|gb))$/i.test(v.lang) ? 0.5 : 0);
  return all()
    .filter((v) => v.lang.toLowerCase().split(/[-_]/)[0] === language)
    .sort((a, b) => good(b) - good(a))[0];
}
const possible = () => !!all().length;
const hush = () => {
  synth?.cancel();
  if (desktop.length) invoke!("hush").catch(() => {});
};
function say(text: string, v: Voice, done: () => void) {
  if (!v.web)
    return void invoke!("say", {
      text,
      name: v.name,
      lang: v.lang,
      module: v.module,
      speed,
    }).then(done, done);
  const words = new SpeechSynthesisUtterance(text);
  words.voice = v.web;
  words.lang = v.lang;
  words.rate = speed;
  words.onend = words.onerror = done;
  synth!.speak(words);
}
function stop() {
  run++;
  if (busy) hush();
  for (const el of document.querySelectorAll(".spoken"))
    el.classList.remove("spoken");
  if (busy) {
    busy = false;
    changed();
  }
}
// Reads these elements one after the other. The line that is read is marked. Returns
// the language if no voice speaks it.
function read(els: HTMLElement[], { follow = false } = {}) {
  stop();
  if (!possible()) return;
  const mine = run,
    language = tongue(els.map((el) => el.textContent).join(" ")),
    speaker = voice(language),
    rows = els
      .flatMap((el) => lines(el, language))
      .flatMap(({ text, el }) =>
        sentences(text).map((part) => ({ text: part, el })),
      );
  if (!speaker) return language;
  if (!rows.length) return;
  busy = true;
  changed();
  const next = (i: number) => {
    if (mine !== run) return;
    const row = rows[i],
      before = rows[i - 1];
    if (before && before.el !== row?.el) before.el.classList.remove("spoken");
    if (!row) return stop();
    if (!row.el.isConnected) return next(i + 1);
    row.el.classList.add("spoken");
    if (follow && before?.el !== row.el) {
      const { top, bottom } = row.el.getBoundingClientRect();
      if (top < 90 || bottom > innerHeight - 140)
        row.el.scrollIntoView({
          block: "center",
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "auto"
            : "smooth",
        });
    }
    say(row.text, speaker, () => next(i + 1));
  };
  next(0);
}
export const Listen = {
  formula,
  lines,
  sentences,
  tongue,
  possible,
  read,
  stop,
  on: () => on,
  busy: () => busy,
  onChange: (fn: () => void) => (changed = fn),
  speed: () => speed,
  toggle() {
    on = !on;
    keep();
    if (!on) stop();
    return on;
  },
  faster() {
    speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    keep();
    return speed;
  },
  // Some systems find their voices only after a while.
  onVoices(fn: () => void) {
    synth?.addEventListener?.("voiceschanged", fn);
    invoke?.("voices").then(
      (list) => {
        if (!Array.isArray(list) || !list.length) return;
        desktop = list;
        fn();
      },
      () => {},
    );
  },
};
