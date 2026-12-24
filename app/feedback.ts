import { Updates } from "./updates.ts";
import { Words, tr } from "./words.ts";

const dialog = document.createElement("dialog");
dialog.id = "feedback";
dialog.setAttribute("aria-label", tr("Report an issue"));
// The picture shows the page behind this window.
dialog.setAttribute("data-html2canvas-ignore", "");
dialog.innerHTML = `
 <style>
 #feedback{width:min(660px,96vw);padding:20px;border:0;border-radius:20px;color:var(--text);max-height:92dvh}
 #feedback::backdrop{background:#15163699}
 #feedback canvas{display:block;max-height:40vh;max-width:100%;margin:auto;cursor:crosshair;touch-action:none;outline:1px solid var(--line)}
 #feedback input[required]{padding:10px;font:inherit;border:1px solid var(--line);margin-bottom:8px;border-radius:10px}
 #feedback p{font-size:14px;margin:10px 0}
 #feedback form>.row:first-child{margin-bottom:10px}
 #feedback form>label{display:block;margin-top:12px}
 #feedback .shot{margin-top:12px}
 #feedback output{overflow-wrap:anywhere}
 #feedback .row button{width:auto;padding:5px 12px}
 </style>
 <form>
 <div class="row"><strong>Report an issue</strong><button type="button" id="cancel">Close</button></div>
 <input required maxlength="120" placeholder="Issue title" aria-label="Issue title">
 <textarea rows="3" maxlength="5000" placeholder="What happened? What did you expect?" aria-label="Issue details"></textarea>
 <label><input type="checkbox"> Add a picture of this page</label>
 <p id="notice"></p>
 <div class="shot" hidden>
 <canvas tabindex="0" aria-label="Arrow annotation. Move with arrow keys. Press Enter to start and finish."></canvas>
 <div class="row"><p>Draw an arrow to what you mean. Drag, or use the arrow keys and Enter.</p><button id="undo" type="button">Undo</button></div>
 </div>
 <output></output>
 <button type="submit" class="primary"></button>
 </form>`;
Words.page(dialog);
document.body.append(dialog);
const el = <E extends Element = HTMLElement>(s: string) =>
  dialog.querySelector<E>(s)!;
const canvas = el<HTMLCanvasElement>("canvas"),
  ctx = canvas.getContext("2d")!,
  send = el<HTMLButtonElement>("[type=submit]"),
  tick = el<HTMLInputElement>("[type=checkbox]"),
  status = el<HTMLOutputElement>("output");
const desktop = !!window.__TAURI__?.core;
const repo = "https://github.com/lemmahop/lemmahop";
// Whoever may write to the repository sends a report from the app itself.
let direct = false,
  asked: Promise<void> | false | null = null;
function explain() {
  const shown = tick.checked && !!image;
  el(".shot").hidden = !shown;
  el("#notice").textContent = direct
    ? shown
      ? tr(
          "Creates an issue on GitHub with this picture. Everybody can see both there, so look for anything private first.",
        )
      : tr("Creates an issue on GitHub. Everybody can read it there.")
    : shown
      ? tr(
          "Opens a draft on GitHub and puts the picture into your downloads. Drag it into the draft. Once you submit the draft, everybody can see the picture, so look for anything private first.",
        )
      : tr(
          "Opens a draft on GitHub. Nothing is sent before you submit it there, and then everybody can read it.",
        );
  send.textContent = direct
    ? shown
      ? tr("Create GitHub issue with picture")
      : tr("Create GitHub issue")
    : tr("Open the draft");
}
type Point = [x: number, y: number];
// From its tail to its tip.
type Arrow = [x: number, y: number, tipX: number, tipY: number];
let image: HTMLCanvasElement | null,
  arrows: Arrow[] = [],
  start: Point | null,
  busy = false;
function lock(on: boolean) {
  busy = on;
  for (const control of dialog.querySelectorAll<
    HTMLButtonElement | HTMLInputElement | HTMLTextAreaElement
  >("button,input,textarea"))
    control.disabled = on;
  if (!on && image) paint();
}
function paint(extra: Arrow[] = []) {
  ctx.drawImage(image!, 0, 0);
  ctx.lineCap = "round";
  for (const [x, y, a, b] of [...arrows, ...extra]) {
    const t = Math.atan2(b - y, a - x),
      l = Math.min(24, Math.hypot(a - x, b - y) * 0.5);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(a, b);
    for (const angle of [t + 0.55, t - 0.55]) {
      ctx.moveTo(a, b);
      ctx.lineTo(a - l * Math.cos(angle), b - l * Math.sin(angle));
    }
    for (const [color, width] of [
      ["white", 8],
      ["#eb2451", 5],
    ] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    }
  }
  el<HTMLButtonElement>("#undo").disabled = !arrows.length;
}
function point(e: PointerEvent): Point {
  const r = canvas.getBoundingClientRect();
  return [
    ((e.clientX - r.left) * canvas.width) / r.width,
    ((e.clientY - r.top) * canvas.height) / r.height,
  ];
}
let cursor: Point;
function aim() {
  paint(start ? [[...start, ...cursor]] : []);
  ctx.beginPath();
  ctx.arc(...cursor, 7, 0, Math.PI * 2);
  ctx.strokeStyle = "#eb2451";
  ctx.lineWidth = 3;
  ctx.stroke();
}
canvas.onfocus = () => {
  cursor = [canvas.width / 2, canvas.height / 2];
  aim();
};
canvas.onblur = () => {
  start = null;
  paint();
};
canvas.onkeydown = (e) => {
  if (busy) return;
  const direction = (
    {
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
    } as Record<string, Point>
  )[e.key];
  if (direction) {
    e.preventDefault();
    cursor = cursor.map((n, i) =>
      Math.min(
        i ? canvas.height : canvas.width,
        Math.max(0, n + direction[i] * (e.shiftKey ? 1 : 12)),
      ),
    ) as Point;
  } else if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    if (start) {
      arrows.push([...start, ...cursor]);
      start = null;
    } else start = cursor.slice() as Point;
  } else return;
  aim();
};
canvas.onpointerdown = (e) => {
  if (!e.isPrimary || busy) return;
  canvas.setPointerCapture(e.pointerId);
  start = point(e);
};
canvas.onpointermove = (e) => {
  if (start && e.isPrimary) paint([[...start, ...point(e)]]);
};
canvas.onpointerup = (e) => {
  if (!start || !e.isPrimary) return;
  arrows.push([...start, ...point(e)]);
  start = null;
  paint();
};
canvas.onpointercancel = () => {
  start = null;
  paint();
};
el("#undo").onclick = () => {
  arrows.pop();
  paint();
};
el("#cancel").onclick = () => dialog.close();
dialog.oncancel = (e) => {
  if (busy) e.preventDefault();
};
// html2canvas stops at color(srgb …), which is what color-mix() computes to.
function plainColors(doc: Document) {
  const names = [
    "color",
    "background-color",
    "background-image",
    "box-shadow",
    "text-shadow",
    "text-decoration-color",
    "-webkit-text-stroke-color",
    ...["top", "right", "bottom", "left"].map((s) => `border-${s}-color`),
  ];
  const part = (v: string) => Math.round(Math.min(1, Math.max(0, +v)) * 255);
  for (const node of doc.querySelectorAll<HTMLElement>("*")) {
    const style = doc.defaultView!.getComputedStyle(node);
    for (const name of names) {
      const value = style.getPropertyValue(name);
      if (!value.includes("color(srgb ")) continue;
      node.style?.setProperty(
        name,
        value.replace(
          /color\(srgb (\S+) (\S+) ([^\s)]+)(?: \/ ([^\s)]+))?\)/g,
          (_, r: string, g: string, b: string, a: string | number = 1) =>
            `rgba(${part(r)}, ${part(g)}, ${part(b)}, ${a})`,
        ),
        "important",
      );
    }
  }
}
function open() {
  if (
    busy ||
    dialog.open ||
    document.querySelector("#backup:not([hidden]), #restore:not([hidden])")
  )
    return;
  // A picture needs a new yes in every report.
  image = null;
  tick.checked = false;
  status.textContent = "";
  asked ??=
    desktop &&
    window
      .__TAURI__!.core.invoke("feedback_direct")
      .catch(() => false)
      .then((yes) => {
        direct = yes === true;
        explain();
      });
  explain();
  dialog.showModal();
  el("input").focus();
}
async function capture() {
  lock(true);
  status.textContent = tr("Taking the picture…");
  try {
    const page = await html2canvas(document.body, {
      scale: 1,
      x: scrollX,
      y: scrollY,
      width: innerWidth,
      height: innerHeight,
      logging: false,
      backgroundColor: "#f8f7f1",
      onclone: (doc: Document) => {
        doc
          .querySelectorAll<HTMLInputElement>("input[type=password]")
          .forEach((field) => {
            field.value = "";
            field.removeAttribute("value");
          });
        doc.querySelectorAll("textarea").forEach((field) => {
          field.value = "";
          field.textContent = "";
          field.placeholder = tr("Hidden for feedback");
        });
        doc.querySelectorAll(".cm-editor").forEach((field) => {
          field.textContent = tr("Hidden for feedback");
        });
        plainColors(doc);
      },
    });
    page.toDataURL();
    canvas.width = page.width;
    canvas.height = page.height;
    arrows = [];
    start = null;
    image = page;
    status.textContent = "";
  } catch (err) {
    tick.checked = false;
    status.textContent = tr`Could not take the picture. ${err}`;
  } finally {
    lock(false);
    explain();
    tick.focus();
  }
}
tick.onchange = () => (tick.checked && !image ? capture() : explain());
document.querySelector<HTMLElement>("#report")!.onclick = open;
document.addEventListener("keydown", (e) => {
  if (
    e.repeat ||
    e.isComposing ||
    e.ctrlKey ||
    e.altKey ||
    e.metaKey ||
    !e.shiftKey ||
    e.key.toLowerCase() !== "b" ||
    (e.target as Element).closest("input,textarea,[contenteditable]")
  )
    return;
  e.preventDefault();
  open();
});
el("form").onsubmit = async (e) => {
  e.preventDefault();
  const title = el<HTMLInputElement>("input").value.trim(),
    version = Updates.version(),
    body =
      el<HTMLTextAreaElement>("textarea").value +
      (version ? `\n\nLemmahop ${version}` : "");
  if (!title || busy) return;
  let png = null;
  if (tick.checked) {
    paint();
    png = canvas.toDataURL();
  }
  if (!desktop) {
    if (png) {
      const link = document.createElement("a");
      link.download = "lemmahop.png";
      link.href = png;
      link.click();
    }
    window.open(
      repo + "/issues/new?" + new URLSearchParams({ title, body }),
      "_blank",
      "noopener,noreferrer",
    );
    return;
  }
  lock(true);
  status.textContent = tr("Sending…");
  try {
    const reply = await window.__TAURI__!.core.invoke(
      direct ? "feedback" : "feedback_draft",
      { title, body, image: png && png.split(",")[1] },
    );
    if (direct) {
      el<HTMLFormElement>("form").reset();
      dialog.close();
      document.querySelector("#report")!.textContent = tr`Sent #${reply} · ⇧B`;
    } else
      status.textContent = reply
        ? tr`The picture is here: ${reply}`
        : tr("The draft is open in your browser.");
  } catch (err) {
    status.textContent = tr(String(err));
  } finally {
    lock(false);
  }
};
