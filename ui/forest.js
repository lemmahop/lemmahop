// Accessible lesson controls follow the active path in the Pixi world.
window.forest = (() => {
  const get = (id) => document.getElementById(id);
  const frame = get("mapView"),
    terrain = get("terrain"),
    route = get("route"),
    picker = get("pathPicker"),
    directory = get("directory"),
    pip = get("pip");
  const shape = Trails.shape;
  const el = (tag, text, fn) => {
    const a = document.createElement(tag);
    a.textContent = text;
    if (fn) a.onclick = fn;
    return a;
  };
  const toggle = (id, fn) => (get(id).onclick = fn);
  const media = matchMedia("(prefers-reduced-motion: reduce)");
  let motion =
    localStorage.getItem("forest-motion") !== "off" && !media.matches;
  let day = localStorage.getItem("forest-day") === "yes";
  let course,
    area,
    paths,
    points,
    handlers,
    session,
    focusIndex = 0,
    flight,
    round,
    post;
  const status = (t) =>
    course.done.includes(t.id) ? 2 : course.started?.includes(t.id) ? 1 : 0;
  const labels = ["Unexplored", "In progress", "Mastered"];
  const symbols = ["○", "◐", "✓"];
  const world = createWorld(frame, terrain, (a) => jump(a));
  function paint() {
    world.repaint(course, day);
    get("timeOfDay").textContent = day ? "Dusk" : "Day";
    get("flies").setAttribute("aria-pressed", String(motion));
    get("motes").hidden = !motion || day || !!post;
  }
  for (const [x, y] of [
    [6, 46],
    [9, 44],
    [7, 49],
    [62, 84],
    [58, 82],
    [61, 79],
  ]) {
    const b = el("span", "");
    b.style.left = x + "%";
    b.style.top = y + "%";
    b.style.animationDelay = -x * 0.61 + "s";
    get("motes").append(b);
  }
  frame.addEventListener("keydown", (e) => {
    if (post || !area) return;
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[
      e.key
    ];
    if (d) {
      e.preventDefault();
      const index = Math.max(0, Math.min(points.length - 1, focusIndex + d));
      highlight(index);
      (route.children[index].disabled ? frame : route.children[index]).focus({
        preventScroll: true,
      });
    } else if (e.key === "Enter" && e.target === frame)
      route.children[focusIndex].click();
    else if (e.key === "+" || e.key === "-")
      world.zoom(e.key === "+" ? 1.35 : 1 / 1.35);
  });
  // Fill the app window without entering OS fullscreen or changing the lesson layer.
  const forest = get("forest");
  const expand = get("fullMap");
  function setFullMap(full) {
    forest.classList.toggle("fullMap", full);
    expand.textContent = full ? "← Course" : "⛶ Full map";
    expand.title = full ? "Back to course (Esc)" : "Full map (F)";
  }
  function toggleFullMap() {
    const full = !forest.classList.contains("fullMap");
    setFullMap(full);
    localStorage.setItem(session + ":full", String(full));
    browse(false);
    if (full) frame.focus({ preventScroll: true });
    else {
      expand.focus({ preventScroll: true });
      forest.scrollIntoView({ block: "start" });
    }
  }
  expand.onclick = toggleFullMap;
  document.addEventListener(
    "keydown",
    (e) => {
      if (
        !area ||
        !frame.clientWidth ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.repeat ||
        e.isComposing ||
        document.querySelector("dialog[open]")
      )
        return;
      if (e.key === "Escape" && !directory.hidden) {
        browse(false);
        get("overview").focus();
      } else if (
        e.target.closest(
          "input,textarea,select,[contenteditable],details[open]",
        )
      )
        return;
      else if (
        e.key.toLowerCase() === "f" ||
        (e.key === "Escape" && forest.classList.contains("fullMap"))
      ) {
        e.preventDefault();
        toggleFullMap();
      }
    },
    true,
  );
  toggle("minus", () => world.zoom(1 / 1.35));
  toggle("plus", () => world.zoom(1.35));
  toggle("fit", () => world.fit());
  toggle("timeOfDay", () => {
    day = !day;
    localStorage.setItem("forest-day", day ? "yes" : "no");
    paint();
  });
  toggle("flies", () => {
    motion = !motion;
    localStorage.setItem("forest-motion", motion ? "on" : "off");
    paint();
  });
  function browse(open) {
    directory.hidden = !open;
    get("overview").setAttribute("aria-expanded", String(open));
    if (open) {
      get("findStop").value = "";
      search();
      get("findStop").focus();
    }
  }
  function jump(a, t) {
    browse(false);
    post = null;
    handlers.visit(a.source, t?.id);
  }
  function search() {
    const query = get("findStop").value.trim().toLowerCase(),
      list = get("forestMatches");
    list.replaceChildren();
    paths.forEach((a) =>
      a.lessons.forEach((t) => {
        if (![t.name, a.name].join(" ").toLowerCase().includes(query)) return;
        list.append(
          el("button", symbols[status(t)] + " " + t.name + " · " + a.name, () =>
            jump(a, t),
          ),
        );
      }),
    );
    if (!list.children.length) list.textContent = "No matching topics.";
  }
  get("findStop").oninput = search;
  toggle("overview", () => browse(directory.hidden));
  picker.onchange = () => jump(paths[picker.selectedIndex]);
  toggle("prevPath", () => jump(paths[picker.selectedIndex - 1]));
  toggle("nextPath", () => jump(paths[picker.selectedIndex + 1]));
  toggle("locate", () => {
    const dest =
      [area, ...paths].find((a) => a.lessons.some((t) => status(t) < 2)) ||
      area;
    jump(dest, dest.lessons.find((t) => status(t) < 2) || dest.lessons[0]);
  });
  function highlight(i, scroll = true) {
    focusIndex = i;
    const t = area.lessons[i],
      s = status(t),
      b = route.children[i];
    for (const node of route.children)
      node.classList.toggle("here", node === b);
    if (scroll) world.center(points[i]);
    const box = get("mapFocus");
    box.replaceChildren();
    if (post) return;
    const copy = el("div", "");
    copy.append(
      el("small", b.disabled ? "Locked" : labels[s]),
      el("h2", t.name),
    );
    box.append(copy);
    if (!b.disabled) {
      const read = el(
        "button",
        s === 2 ? "Revisit" : s ? "Continue →" : "Start lesson →",
        () => handlers.read(t, i),
      );
      read.className = "primary";
      box.append(read);
      if (s === 2 && t.why) {
        const why = el("details", "");
        why.append(el("summary", "Why?"));
        const p = el("p", "");
        showMath(p, t.why);
        why.append(p);
        box.append(why);
      }
    } else {
      const start = area.lessons.findIndex((x) => status(x) !== 2);
      box.append(
        el("button", "Start at " + area.lessons[start].name, () =>
          highlight(start),
        ),
      );
    }
    for (const a of paths.filter((x) => x.parent === t.id))
      box.append(el("button", "Branch → " + a.name, () => jump(a)));
    if (area.draftRead) return;
    const decor = el("details", "");
    decor.append(el("summary", "Scenery"));
    const options = el("div", "");
    options.className = "forestTools";
    const scene = Scenes.resolve(course, t);
    if (scene && scene.cue !== t.name) decor.append(el("p", scene.cue));
    function setDrawings(changes) {
      course = handlers.patch((c) => {
        const scenery = { ...c.scenery };
        const savedDrawings = [...(c.savedDrawings || [])];
        for (const [id, drawing] of changes) {
          if (
            Scenes.valid(scenery[id]) &&
            !savedDrawings.some((s) => s.cue === scenery[id].cue)
          )
            savedDrawings.push(scenery[id]);
          if (drawing) scenery[id] = drawing;
          else delete scenery[id];
        }
        return { ...c, scenery, savedDrawings: savedDrawings.slice(-50) };
      });
      paint();
      highlight(i, false);
    }
    decor.append(
      el("button", "Illustrate landmarks", () =>
        Scenes.edit(course, area, t, setDrawings),
      ),
    );
    const initial = scene ? null : course.scenery?.[t.id];
    for (const key of ForestPlan.assets) {
      const button = el("button", key, () => {
        setDrawings(new Map([[t.id, key]]));
        get("mapFocus").querySelector("details:last-child").open = true;
      });
      button.setAttribute("aria-pressed", String(key === initial));
      options.append(button);
    }
    const label = el("label", "Path biome ");
    const select = el("select", "");
    select.add(new Option("Automatic", ""));
    for (const type of ForestPlan.biomes) select.add(new Option(type, type));
    select.value = course.biomes?.[area.source] || "";
    select.onchange = () => {
      course = handlers.patch((c) => ({
        ...c,
        biomes: { ...c.biomes, [area.source]: select.value },
      }));
      paint();
    };
    label.append(select);
    decor.append(
      label,
      options,
      badges.editor(t, course, (badge) => {
        course = handlers.patch((c) => ({
          ...c,
          badges: { ...c.badges, [t.id]: badge },
        }));
        paint();
      }),
    );
    box.append(decor);
  }
  // A dated review queue. Never grant completion for a self-rated recall.
  function today() {
    return new Date().toDateString();
  }
  function review() {
    const bar = get("morning");
    bar.replaceChildren();
    pip.hidden = !post;
    const list = paths
      .filter((a) => !a.draftRead)
      .flatMap((a) =>
        a.lessons
          .filter((t) => status(t) === 2 && t.recall && t.answer)
          .map((t) => ({ a, t })),
      );
    if (!list.length) return;
    if (!post) {
      const done = course.owls?.date === today();
      const due = list.filter(
        ({ t }) => (course.owls?.cards?.[t.id]?.due || 0) <= Date.now(),
      );
      const later = localStorage.getItem(session + "-later") === today();
      const prompt = !done && due.length && !later;
      bar.append(
        el(
          "span",
          prompt
            ? "Pip’s morning flight · " +
                Math.min(5, due.length) +
                (due.length === 1 ? " letter" : " letters")
            : "Owl post",
        ),
      );
      bar.append(
        el(
          "button",
          prompt ? "Fly with Pip" : done ? "Fly again" : "Review",
          () => {
            post = (due.length ? due : list).slice(0, 5);
            round = 0;
            fly();
          },
        ),
      );
      if (prompt)
        bar.append(
          el("button", "Later", () => {
            localStorage.setItem(session + "-later", today());
            review();
          }),
        );
      return;
    }
    const { t } = post[round];
    const prompt = el("div", "");
    showMath(prompt, t.recall);
    bar.append(
      el("small", "OWL POST · " + (round + 1) + " / " + post.length),
      prompt,
    );
    const reveal = el("button", "Open letter", () => {
      reveal.remove();
      const ans = el("div", "");
      showMath(ans, t.answer);
      bar.append(ans);
      for (const known of [false, true])
        bar.append(
          el("button", known ? "Got it" : "Review tomorrow", () => {
            const last = round + 1 >= post.length;
            course = handlers.patch((c) => {
              const interval = Journey.interval(c, t.id, known);
              c = Journey.record(c, t.id, known, "recall");
              const due = new Date();
              due.setHours(0, 0, 0, 0);
              due.setDate(due.getDate() + interval);
              return {
                ...c,
                owls: {
                  date: last ? today() : c.owls?.date,
                  cards: { ...c.owls?.cards, [t.id]: { interval, due: +due } },
                },
              };
            });
            if (last) endFlight();
            else {
              round++;
              fly();
            }
          }),
        );
    });
    bar.append(
      reveal,
      el("button", "Later", () => {
        localStorage.setItem(session + "-later", today());
        endFlight();
      }),
    );
    reveal.focus({ preventScroll: true });
  }
  function endFlight() {
    post = null;
    pip.hidden = true;
    highlight(focusIndex, false);
    paint();
    review();
  }
  function fly() {
    const { a, t } = post[round];
    const old = points[focusIndex];
    handlers.visit(a.source, t.id, true);
    const dest = points[focusIndex];
    const start = performance.now();
    cancelAnimationFrame(flight);
    const tick = (now) => {
      if (!post) return;
      const f = motion ? Math.min(1, (now - start) / 930) : 1;
      const x = old[0] + (dest[0] - old[0]) * f,
        y = old[1] + (dest[1] - old[1]) * f - Math.sin(f * Math.PI) * 84;
      pip.style.left = x / 10 + "%";
      pip.style.top = y / 6.5 + "%";
      const ctx = pip.getContext("2d");
      ctx.clearRect(0, 0, 172, 96);
      drawPip(ctx, 86, 48, 2, now);
      if (f < 1) flight = requestAnimationFrame(tick);
    };
    tick(start);
    get("morning").scrollIntoView({ block: "nearest" });
  }
  function show(c, all, a, actions, target, reward, flying = false) {
    if (!flying) {
      post = null;
      cancelAnimationFrame(flight);
    }
    const changed = area?.source !== a?.source || course?.id !== c.id;
    course = c;
    paths = all;
    area = a;
    handlers = actions;
    session = irisProgress.scope() + ":forest:" + c.id;
    setFullMap(!!a && localStorage.getItem(session + ":full") === "true");
    browse(false);
    route.replaceChildren();
    get("forest").hidden = !area;
    if (!area) return world.leave();
    picker.replaceChildren(
      ...paths.map(
        (path, i) =>
          new Option(
            i + 1 + " · " + (path.draftRead ? "Draft · " : "") + path.name,
            path.source,
          ),
      ),
    );
    picker.value = a.source;
    get("prevPath").disabled = picker.selectedIndex === 0;
    get("nextPath").disabled = picker.selectedIndex === paths.length - 1;
    points = shape(a);
    const next = a.lessons.findIndex((t) => status(t) !== 2);
    a.lessons.forEach((t, i) => {
      const s = status(t),
        b = el("button", "", () => {
          if (post) return;
          handlers.read(t, i);
        });
      b.className = "stop";
      b.disabled = !a.draftRead && next >= 0 && i > next && s !== 2;
      b.style.left = points[i][0] / 10 + "%";
      b.style.top = points[i][1] / 6.5 + "%";
      const label = el("span", ""),
        icon = el("b", symbols[s]);
      label.append(icon, el("strong", t.name));
      b.append(label);
      b.dataset.state = s;
      label.dataset.number = i + 1;
      const description = [
        t.name,
        b.disabled ? "Locked" : labels[s],
        ...paths.filter((x) => x.parent === t.id).map((x) => x.name),
      ].join(" · ");
      b.setAttribute("aria-label", description);
      b.title = description;
      b.onfocus = () => {
        if (!post) highlight(i, false);
      };
      if (i === next) b.setAttribute("aria-current", "step");
      if (reward === t.id) b.classList.add("won");
      route.append(b);
    });
    const index = a.lessons.findIndex((t) => t.id === target);
    focusIndex = index >= 0 ? index : Math.max(next, 0);
    world.load(course, paths, area, shape, day, points[focusIndex], changed);
    paint();
    highlight(focusIndex, false);
    review();
  }
  return {
    show,
    leave() {
      world.leave();
      post = null;
      cancelAnimationFrame(flight);
    },
  };
})();
