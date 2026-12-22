// Where a lesson comes from: the slide, the page or the minute of the video.
window.Visuals = (() => {
  function videoId(text) {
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
  async function page(id, number, width = 700) {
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
      await sheet.render({ canvasContext: canvas.getContext("2d"), viewport })
        .promise;
      return canvas;
    } finally {
      await task.destroy();
    }
  }
  function media(box, t, c) {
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
        "From " +
          source.name +
          (label && !/^Part/.test(label) ? " · " + label : ""),
      ),
    );
    box.append(row);
    if (source.slides?.[number])
      box.append(
        h("img", {
          alt: label,
          src: "data:image/jpeg;base64," + source.slides[number],
          style: "max-width:100%;border-radius:12px;margin-top:12px",
        }),
      );
    else if (number)
      Material.original(source.id).then((bytes) => {
        if (!bytes || !row.isConnected) return;
        const show = h(
          "button",
          "Show the original " + (label.startsWith("Slide") ? "slide" : "page"),
        );
        show.onclick = async () => {
          show.disabled = true;
          try {
            const canvas = await page(
              source.id,
              number,
              box.clientWidth || 700,
            );
            canvas.setAttribute("aria-label", source.name + ", " + label);
            box.append(
              h("figure.figure", { style: "margin-top:12px" }, canvas),
            );
            show.remove();
          } catch {
            show.textContent = "The original could not be opened";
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
      "Watch this part" + (start ? " · " + label.replace(/^00?:/, "") : ""),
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
  return { videoId, media, page };
})();
