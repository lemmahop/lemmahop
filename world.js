import { autoDetectRenderer, Container, Sprite, Texture } from "pixi.js";

// Allocate one cell per path, in append order. Search near the parent first.
// No placement depends on subsequent paths, completion or device dimensions.
const W = 1000,
  H = 650;
function layout(paths, shapes) {
  const cells = new Map(),
    topics = new Map(),
    links = [];
  let previous;
  for (const path of paths) {
    const anchor = topics.get(path.parent) || previous;
    let col = 0,
      row = 0;
    if (anchor) {
      const { cell } = anchor;
      // Bend the main trail at intervals. Keep the first connection to the east.
      const turn = [2, 4, 5, 8].includes(cells.size % 10);
      outer: for (let radius = 1; ; radius++) {
        for (let d = 0; d < radius; d++) {
          for (const [a, b] of [
            [radius - d, d],
            [-d, radius - d],
            [d - radius, -d],
            [d, d - radius],
          ]) {
            col = cell.col + (turn ? -b : a);
            row = cell.row + (turn ? a : b);
            if (!cells.has(col + "," + row)) break outer;
          }
        }
      }
    }
    const points = shapes(path);
    const cell = {
      path,
      col,
      row,
      x: col * W,
      y: row * H,
      points,
    };
    cells.set(col + "," + row, cell);
    path.lessons.forEach((topic, i) => {
      const [x, y] = points[i];
      previous = { cell, x: cell.x + x, y: cell.y + y, id: topic.id };
      topics.set(topic.id, previous);
      if (!i && anchor) links.push([anchor, previous]);
    });
  }
  return { cells, links };
}

window.createWorld = (frame, terrain, visit) => {
  const canvas = document.getElementById("woods"),
    stage = new Container(),
    cache = new Map();
  let renderer,
    active,
    course,
    cells,
    links,
    day,
    x = 0,
    y = 0,
    z = 1;
  const labels = document.getElementById("nearby");
  const width = () => frame.clientWidth,
    height = () => frame.clientHeight;
  const fit = () => Math.min(width() / W, height() / H);
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const minZoom = () => Math.max(0.16, width() / 6500, height() / 4500);
  function clear() {
    for (const sprite of cache.values())
      sprite.destroy({ texture: true, textureSource: true });
    cache.clear();
  }
  function draw() {
    if (!active || !width()) return;
    const w = width(),
      h = height();
    const left = x - w / (2 * z),
      top = y - h / (2 * z);
    terrain.style.width = W * z + "px";
    terrain.style.height = H * z + "px";
    terrain.style.transform =
      "translate(" +
      (active.x - left) * z +
      "px," +
      (active.y - top) * z +
      "px)";
    frame.classList.toggle("compact", z < 0.65);
    document.getElementById("minus").disabled = z <= minZoom();
    document.getElementById("plus").disabled = z >= 2.6;
    if (!renderer) return;
    if (renderer.width !== w || renderer.height !== h) renderer.resize(w, h);
    stage.position.set(-left * z, -top * z);
    stage.scale.set(z);
    const lod = z < 0.37 ? 0.25 : z < 0.65 ? 0.5 : z > 1.45 ? 1.5 : 1;
    const visible = new Set(),
      shown = new Set();
    for (
      let row = Math.floor(top / H);
      row <= Math.floor((top + h / z) / H);
      row++
    ) {
      for (
        let col = Math.floor(left / W);
        col <= Math.floor((left + w / z) / W);
        col++
      ) {
        const id = col + "," + row,
          cell = cells.get(id);
        const key =
          id +
          ":" +
          lod +
          ":" +
          (cell?.path.lessons
            .map((t) =>
              course.done.includes(t.id)
                ? 2
                : course.started?.includes(t.id)
                  ? 1
                  : 0,
            )
            .join("") || "");
        let sprite = cache.get(key);
        if (!sprite) {
          const tile = document.createElement("canvas");
          const list = cell?.path.lessons || [];
          const states = list.map((t) =>
            course.done.includes(t.id)
              ? 2
              : course.started?.includes(t.id)
                ? 1
                : 0,
          );
          const assets = list.map((t) =>
            ForestPlan.assets.indexOf(course.scenery?.[t.id]),
          );
          paintForest(
            tile,
            course.id,
            cell?.points || [],
            states,
            assets,
            day,
            col,
            row,
            lod,
            links,
            cells,
            course.biomes,
            list.map((t) => course.badges?.[t.id]?.lines),
            list.map((t) => Scenes.resolve(course, t)),
          );
          sprite = new Sprite(Texture.from(tile));
          sprite.position.set(col * W, row * H);
          sprite.width = W;
          sprite.height = H;
          stage.addChild(sprite);
        }
        cache.delete(key);
        cache.set(key, sprite);
        visible.add(key);
        if (cell && cell !== active) {
          shown.add(id);
          let b = labels.querySelector('[data-cell="' + id + '"]');
          if (!b) {
            b = document.createElement("button");
            b.dataset.cell = id;
            b.textContent = cell.path.name + " →";
            b.onclick = () => visit(cell.path);
            labels.append(b);
          }
          b.style.left = (cell.x + 500 - left) * z + "px";
          b.style.top = (cell.y + 65 - top) * z + "px";
          b.style.maxWidth = Math.min(245, 930 * z) + "px";
        }
      }
    }
    for (const b of [...labels.children])
      if (!shown.has(b.dataset.cell)) b.remove();
    for (const [key, sprite] of cache) {
      sprite.visible = visible.has(key);
      if (!sprite.visible && cache.size > Math.max(12, visible.size + 3)) {
        cache.delete(key);
        sprite.destroy({ texture: true, textureSource: true });
      }
    }
    renderer.render(stage);
  }
  autoDetectRenderer({
    canvas,
    preference: ["webgl", "canvas"],
    resolution: 1,
    events: { enabled: false },
    roundPixels: false,
  }).then((r) => {
    renderer = r;
    draw();
  });
  function move(dx, dy) {
    x += dx / z;
    y += dy / z;
    draw();
  }
  function zoom(factor, px = width() / 2, py = height() / 2) {
    const next = clamp(z * factor, minZoom(), 2.6);
    x += (px - width() / 2) * (1 / z - 1 / next);
    y += (py - height() / 2) * (1 / z - 1 / next);
    z = next;
    draw();
  }
  let selectedPoint, lastWidth, lastHeight;
  function center(point, reset = false) {
    selectedPoint = point;
    lastWidth = width();
    lastHeight = height();
    if (!active) return;
    if (reset) z = Math.max(fit(), 0.67);
    x = active.x + (W * z <= width() + 1 ? 500 : point[0]);
    y = active.y + (H * z <= height() + 1 ? 325 : point[1] - 45);
    draw();
  }
  const keys = new Set(),
    fingers = new Map();
  let tick, last;
  function glide(now) {
    if (!width() || document.querySelector("dialog[open]")) return stop();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const dx = Number(keys.has("d")) - Number(keys.has("a"));
    const dy = Number(keys.has("s")) - Number(keys.has("w"));
    const distance = (dt * 560) / (Math.hypot(dx, dy) || 1);
    move(dx * distance, dy * distance);
    if (keys.size) tick = requestAnimationFrame(glide);
  }
  function stop() {
    keys.clear();
    fingers.clear();
    cancelAnimationFrame(tick);
  }
  window.addEventListener("blur", stop);
  document.addEventListener("visibilitychange", stop);
  document.addEventListener("keydown", (e) => {
    if (
      !active ||
      !width() ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      e.isComposing ||
      document.querySelector("dialog[open]") ||
      e.target.closest("input,textarea,select,[contenteditable]")
    )
      return;
    const k = e.key.toLowerCase();
    if (
      k === " " &&
      (e.target === frame ||
        e.target === document.body ||
        terrain.contains(e.target))
    ) {
      e.preventDefault();
      document.getElementById("locate").click();
      return;
    }
    if (!["w", "a", "s", "d"].includes(k)) return;
    e.preventDefault();
    if (!keys.size) {
      frame.focus({ preventScroll: true });
      last = performance.now();
      tick = requestAnimationFrame(glide);
    }
    keys.add(k);
  });
  window.addEventListener("keyup", (e) => {
    keys.delete(e.key.toLowerCase());
    if (!keys.size) cancelAnimationFrame(tick);
  });
  frame.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const rect = frame.getBoundingClientRect();
      zoom(
        Math.exp(-clamp(e.deltaY * (e.deltaMode ? 16 : 1) * 0.002, -0.5, 0.5)),
        e.clientX - rect.left,
        e.clientY - rect.top,
      );
    },
    { passive: false },
  );
  function gesture() {
    const [a, b = a] = fingers.values(),
      rect = frame.getBoundingClientRect();
    return [
      (a.x + b.x) / 2 - rect.left,
      (a.y + b.y) / 2 - rect.top,
      Math.hypot(a.x - b.x, a.y - b.y),
    ];
  }
  frame.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest("button")) return;
    frame.focus({ preventScroll: true });
    frame.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, e);
  });
  frame.addEventListener("pointermove", (e) => {
    if (!fingers.has(e.pointerId)) return;
    const [u, v, d] = gesture();
    fingers.set(e.pointerId, e);
    const [a, b, r] = gesture();
    x += (u - a) / z;
    y += (v - b) / z;
    zoom(d && r ? r / d : 1, a, b);
  });
  for (const type of ["lostpointercapture", "pointercancel", "pointerup"])
    frame.addEventListener(type, (e) => fingers.delete(e.pointerId));
  new ResizeObserver(() => {
    if (active && width() && (width() !== lastWidth || height() !== lastHeight))
      center(selectedPoint, true);
  }).observe(frame);
  return {
    load(c, paths, path, shapes, light, point, reset) {
      const world = layout(paths, shapes);
      cells = world.cells;
      links = world.links;
      active = [...cells.values()].find((a) => a.path === path);
      terrain.dataset.cell = active.col + "," + active.row;
      labels.replaceChildren();
      // Immutable updates to a single lesson only change that tile's key.
      if (
        course?.id !== c.id ||
        course.areas !== c.areas ||
        course.biomes !== c.biomes ||
        course.scenery !== c.scenery ||
        course.badges !== c.badges ||
        day !== light
      )
        clear();
      course = c;
      day = light;
      center(point, reset);
    },
    repaint(c, light) {
      if (day !== light || course !== c) {
        course = c;
        day = light;
        clear();
        draw();
      }
    },
    center,
    zoom,
    fit() {
      x = active.x + 500;
      y = active.y + 325;
      z = fit();
      draw();
    },
    leave() {
      stop();
      active = null;
      clear();
      labels.replaceChildren();
    },
  };
};
