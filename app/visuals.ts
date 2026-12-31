// Where a lesson comes from: the slide, the page or the minute of the video.
import { Deadlines } from "./deadlines.ts";
import { h, icon } from "./dom.ts";
import { Material } from "./material.ts";
import { Viewer } from "./viewer.ts";
import { tr } from "./words.ts";
import type { Course, LessonData, Page } from "./types.ts";

function videoId(text: string) {
  try {
    const u = new URL(
      String(text || "")
        .trim()
        .split(/\s/)[0],
    );
    if (u.protocol !== "https:") return;
    const id =
      u.hostname === "youtu.be"
        ? u.pathname.slice(1)
        : ["www.youtube.com", "m.youtube.com", "youtube.com"].includes(
              u.hostname,
            )
          ? u.searchParams.get("v")
          : null;
    if (id && /^[\w-]{11}$/.test(id)) return id;
  } catch {}
}
// Draws one page of the original PDF, which stays on this device.
async function page(id: string, number: number, width = 700) {
  const bytes = await Material.original(id);
  if (!bytes) return null;
  const task = await Deadlines.pdf(bytes);
  try {
    const doc = await task.promise,
      sheet = await doc.getPage(Math.min(number, doc.numPages)),
      natural = sheet.getViewport({ scale: 1 }),
      viewport = sheet.getViewport({
        scale: (width * Math.min(2, devicePixelRatio || 1)) / natural.width,
      }),
      canvas = h("canvas", {
        width: Math.ceil(viewport.width),
        height: Math.ceil(viewport.height),
        role: "img",
      });
    canvas.style.cssText = "width:100%;height:auto;border-radius:12px";
    await sheet.render({ canvasContext: canvas.getContext("2d")!, viewport })
      .promise;
    return canvas;
  } finally {
    await task.destroy();
  }
}
// A page that is on the screen can be looked at closely.
function closely(
  frame: HTMLElement,
  canvas: HTMLCanvasElement,
  source: Page,
  number: number,
) {
  const said = canvas.getAttribute("aria-label") || source.name,
    named = (el: HTMLCanvasElement) => {
      el.setAttribute("aria-label", said);
      el.setAttribute("role", "img");
      el.style.cssText = "";
      return el;
    };
  Viewer.closer(frame, () => {
    const copy = h("canvas", { width: canvas.width, height: canvas.height });
    copy.getContext("2d")!.drawImage(canvas, 0, 0);
    return {
      title: said,
      ratio: canvas.width / canvas.height,
      content: named(copy),
      source: h("small", new Text(said)),
      sharper: async () => {
        // An iPhone refuses larger pictures than 16 million points.
        const width = Math.min(
            3600,
            Math.sqrt((12e6 * canvas.width) / canvas.height),
          ),
          big = await page(
            source.id,
            number,
            width / Math.min(2, devicePixelRatio || 1),
          );
        return big && named(big);
      },
    };
  });
}
function media(box: HTMLElement, t: LessonData, c: Course) {
  const area = c.areas?.find((a) => a.lessons.some((l) => l.id === t.id)),
    source = c.pages.find(
      (p) => p.id === (t.pageId || area?.pageId || area?.source),
    ),
    label = t.reference || "",
    number = Number(label.match(/^(?:Slide|Page) (\d+)/)?.[1]);
  if (!source) return;
  const row = h(
    "div.actions",
    h(
      "small",
      tr`From ${source.name}${label && !/^Part/.test(label) ? " · " + label : ""}`,
    ),
  );
  box.append(row);
  if (source.slides?.[number]) {
    const src = "data:image/jpeg;base64," + source.slides[number],
      img = h("img", { alt: label, src, style: "border-radius:12px" }),
      frame = h("div", { style: "margin-top:12px" }, img);
    Viewer.closer(frame, () => ({
      title: label,
      ratio: img.naturalWidth / img.naturalHeight || 1,
      content: h("img", { alt: label, src }),
    }));
    box.append(frame);
  } else if (number)
    Material.original(source.id).then((bytes) => {
      if (!bytes || !row.isConnected) return;
      const show = h(
        "button",
        tr`Show the original ${label.startsWith("Slide") ? "slide" : "page"}`,
      );
      show.onclick = async () => {
        show.disabled = true;
        try {
          const canvas = await page(source.id, number, box.clientWidth || 700);
          canvas!.setAttribute("aria-label", source.name + ", " + label);
          const frame = h("div", canvas);
          closely(frame, canvas!, source, number);
          box.append(h("figure.figure", { style: "margin-top:12px" }, frame));
          show.remove();
        } catch {
          show.textContent = tr("The original could not be opened");
        }
      };
      row.append(show);
    });
  if (!source.video || !/^[\w-]{11}$/.test(source.video)) return;
  const start = /^\d+:\d\d:\d\d$/.test(label)
    ? label.split(":").reduce((n, x) => n * 60 + Number(x), 0)
    : 0;
  const open = h(
    "button",
    tr`Watch this part${start ? " · " + label.replace(/^00?:/, "") : ""}`,
  );
  // The video loads only after a click. Until then nothing reaches YouTube.
  open.onclick = () => {
    const frame = h("iframe", {
      title: t.name,
      allowFullscreen: true,
      sandbox: "allow-scripts allow-same-origin allow-presentation",
      src:
        "https://www.youtube-nocookie.com/embed/" +
        source.video +
        "?start=" +
        start,
    });
    frame.style.cssText =
      "width:100%;aspect-ratio:16/9;border:0;border-radius:12px;margin-top:12px";
    open.replaceWith(
      h(
        "a",
        {
          href:
            "https://www.youtube.com/watch?v=" + source.video + "&t=" + start,
          target: "_blank",
          rel: "noopener noreferrer",
        },
        "Open on YouTube",
      ),
    );
    box.append(frame);
  };
  row.append(open);
}
// One place of the material: the page itself if it is on this device, else its text.
async function open(source: Page, where: number | { at: number }) {
  const all = await Material.places(source).catch(() => []),
    at = typeof where === "number" ? undefined : where.at,
    found =
      typeof where === "number"
        ? all[where]
        : all.findLast((p) => p.number && p.number <= where.at),
    place = found && {
      ...found,
      ...(at
        ? {
            number: at,
            where: found.where.replace(/\d+(?:–\d+)?$/, String(at)),
          }
        : {}),
    },
    body = h("div.sourceText", { tabIndex: 0 }, place?.text || "Loading…"),
    dialog: HTMLDialogElement = h(
      "dialog#sourceReader",
      { "aria-label": place?.where || source.name },
      h(
        "div.row",
        h("h2", place?.where || source.name),
        h(
          "button.quiet.icon",
          { "aria-label": "Close", onclick: () => dialog.close() },
          icon("close"),
        ),
      ),
      body,
    );
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  if (!place)
    body.textContent = tr(
      "This is stored on another device. Connect the same Any space, or import the file again.",
    );
  const canvas =
    place?.number &&
    (await page(source.id, place.number, body.clientWidth || 700).catch(
      () => null,
    ));
  if (canvas) {
    canvas.setAttribute("aria-label", place.where);
    const frame = h("div", canvas);
    closely(frame, canvas, source, place.number!);
    body.replaceChildren(frame);
  }
}
// A page as a picture for the tutor, base64 without its header.
async function picture(id: string, number: number) {
  const canvas = await page(
      id,
      number,
      1200 / Math.min(2, devicePixelRatio || 1),
    ),
    data = canvas?.toDataURL("image/png").split(",")[1] || "";
  return data.length < 7e6 ? data : "";
}
export const Visuals = { videoId, media, page, open, picture };
