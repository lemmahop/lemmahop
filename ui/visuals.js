window.Visuals = (() => {
  function element(tag, text) {
    const e = document.createElement(tag);
    if (text) e.textContent = text;
    return e;
  }
  function chart(box, { title, values, labels, unit }) {
    const frame = element("figure");
    frame.className = "conceptGraphic";
    frame.append(element("figcaption", title));
    const max = Math.max(...values) || 1;
    values.forEach((v, i) => {
      const row = element("div", labels[i] + " · " + v + " " + unit),
        bar = element("div");
      bar.style.cssText =
        "background:var(--mint);height:10px;border-radius:10px";
      bar.style.width = (v / max) * 100 + "%";
      row.append(bar);
      frame.append(row);
    });
    box.append(frame);
  }
  function experiment(box, { title, kind }) {
    const frame = element("figure");
    frame.className = "conceptGraphic";
    const canvas = element("canvas"),
      g = canvas.getContext("2d"),
      slider = element("input"),
      out = element("output"),
      label = element("label");
    canvas.width = 680;
    canvas.height = 260;
    slider.type = "range";
    slider.min = 1;
    slider.max = 100;
    slider.value = 50;
    label.textContent = {
      conditional: "Cases that match both events",
      gaussian: "Standard deviation",
      line: "Slope",
      quadratic: "Quadratic coefficient",
    }[kind];
    label.append(slider);
    frame.append(element("figcaption", title), canvas, label, out);
    box.append(frame);
    slider.oninput = () => {
      const n = +slider.value;
      g.clearRect(0, 0, 680, 260);
      if (kind === "conditional") {
        slider.max = 60;
        const both = Math.min(n, 60);
        for (let i = 0; i < 100; i++) {
          g.fillStyle = i < both ? "#6ac9ac" : i < 60 ? "#8875c9" : "#81889755";
          g.beginPath();
          g.arc(
            30 + (i % 20) * 32,
            30 + Math.floor(i / 20) * 50,
            12,
            0,
            2 * Math.PI,
          );
          g.fill();
        }
        out.textContent =
          "Keep 60 of 100 cases. " +
          both +
          " match both events. P(Y | X) = " +
          both +
          "/60 ≈ " +
          (both / 60).toFixed(2);
      } else {
        const a = kind === "gaussian" ? 0.3 + n / 40 : (n - 50) / 20;
        const f = (x) =>
          kind === "gaussian"
            ? Math.exp(-0.5 * (x / a) ** 2) / (Math.sqrt(2 * Math.PI) * a)
            : kind === "line"
              ? a * x
              : a * x * x;
        const origin = kind === "gaussian" ? 234 : 130;
        g.lineWidth = 2;
        g.strokeStyle = "#808797";
        g.beginPath();
        g.moveTo(20, origin);
        g.lineTo(660, origin);
        g.moveTo(340, 10);
        g.lineTo(340, 250);
        g.stroke();
        g.beginPath();
        g.strokeStyle = "#62cda8";
        g.lineWidth = 5;
        for (let x = -320; x <= 320; x++)
          g.lineTo(
            340 + x,
            origin - f(x / 64) * (kind === "gaussian" ? 155 : 24),
          );
        g.stroke();
        out.textContent =
          (kind === "gaussian"
            ? "σ = " + a.toFixed(2)
            : "y = " + a.toFixed(2) + (kind === "line" ? "x" : "x²")) +
          " · f(1) = " +
          f(1).toFixed(3);
      }
      canvas.setAttribute("aria-label", out.textContent);
    };
    slider.oninput();
  }
  function videoId(text) {
    try {
      const u = new URL(text.trim().split(/\s/)[0]);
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
  function media(box, t, c) {
    const area = c.areas?.find((a) => a.lessons.some((l) => l.id === t.id));
    const page = c.pages.find((p) => p.id === (area?.pageId || area?.source));
    const slide = Number(t.reference?.match(/^Slide (\d+)/)?.[1]);
    if (page?.slides?.[slide]) {
      const img = element("img");
      img.alt = t.reference;
      img.style.maxWidth = "100%";
      img.src = "data:image/jpeg;base64," + page.slides[slide];
      box.append(img);
    }
    const video = page?.video;
    if (!video || !/^[\w-]{11}$/.test(video)) return;
    const start = /^\d+:\d\d:\d\d$/.test(t.reference)
      ? t.reference.split(":").reduce((n, x) => n * 60 + Number(x), 0)
      : 0;
    const open = element(
      "button",
      "Watch on YouTube" + (start ? " · " + t.reference : ""),
    );
    open.onclick = () => {
      const frame = element("iframe");
      frame.title = t.name;
      frame.allowFullscreen = true;
      frame.style.cssText = "width:100%;aspect-ratio:16/9;border:0";
      frame.sandbox = "allow-scripts allow-same-origin allow-presentation";
      frame.src =
        "https://www.youtube-nocookie.com/embed/" + video + "?start=" + start;
      const link = element("a", "Open on YouTube ↗");
      link.href = "https://www.youtube.com/watch?v=" + video + "&t=" + start;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      open.replaceWith(frame, link);
    };
    box.append(open);
  }
  return { chart, experiment, videoId, media };
})();
