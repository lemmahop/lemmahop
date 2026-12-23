// The frame around every view: navigation, settings, notes and small helpers.
const $ = (selector) => document.querySelector(selector);
let state;
const persist = () => window.Progress.change();

// h("button.primary#go", { onclick }, "Start") builds one element.
window.h = (spec, props, ...children) => {
  const [, tag, rest] = spec.match(/^([a-z0-9]*)(.*)$/i),
    el = document.createElement(tag || "div");
  for (const [, mark, name] of rest.matchAll(/([.#])([\w-]+)/g))
    if (mark === "#") el.id = name;
    else el.classList.add(name);
  if (
    props &&
    (typeof props !== "object" || props.nodeType || Array.isArray(props))
  ) {
    children.unshift(props);
    props = null;
  }
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "data") Object.assign(el.dataset, value);
    else if (Words.names.includes(key)) el.setAttribute(key, tr(value));
    else if (key.startsWith("on") || key in el) el[key] = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  // Code is content. A word like "and" in it must stay what it is.
  const say = /^(code|pre)$/.test(tag) ? (x) => x : tr;
  for (const child of children.flat(3))
    if (child !== undefined && child !== null && child !== false)
      el.append(say(child));
  return el;
};
// Text with $math$, mostly from a lesson, so it is not translated here. Always goes through KaTeX or textContent, never innerHTML.
window.math = (spec, text, props) => {
  const el = h(spec, props);
  if (window.showMath) showMath(el, String(text ?? ""));
  else el.textContent = text;
  return el;
};
window.icon = (() => {
  const paths = {
    back: "M15 5l-7 7 7 7",
    close: "M6 6l12 12M18 6L6 18",
    gear: "M4 7h9M17 7h3M4 17h3M11 17h9M13 4v6M7 14v6",
    notes: "M6 4h9l4 4v12H6zM9 12h7M9 16h5",
    plus: "M12 5v14M5 12h14",
    minus: "M5 12h14",
    fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
    list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
    file: "M7 3h7l4 4v14H7zM14 3v5h4",
    play: "M8 5l11 7-11 7z",
    up: "M6 14l6-6 6 6",
    down: "M6 10l6 6 6-6",
    more: "M5 12h.01M12 12h.01M19 12h.01",
    calendar: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5",
    mic: "M12 4a3 3 0 013 3v4a3 3 0 01-6 0V7a3 3 0 013-3zM6 11a6 6 0 0012 0M12 17v3",
    send: "M5 12h13M12 5l7 7-7 7",
    trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
    pen: "M4 20l1-5L16 4l4 4L9 19zM14 6l4 4",
    code: "M9 7l-5 5 5 5M15 7l5 5-5 5",
    branch: "M7 4v16M7 14c8 0 10-3 10-8M14 8l3-3 3 3",
    leaf: "M5 19C5 9 11 5 19 5c0 9-5 14-13 13M5 19c3-6 6-8 9-9",
    home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z",
    link: "M10 14l4-4M9 9l-2 2a4 4 0 006 6l2-2M15 15l2-2a4 4 0 00-6-6L9 9",
    calculator:
      "M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8.5 7h7M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01",
    refresh:
      "M5 12a7 7 0 0112-5l2 2M19 5v4h-4M19 12a7 7 0 01-12 5l-2-2M5 19v-4h4",
  };
  return (name, label) => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"),
      path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "i");
    if (label) {
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", label);
    } else svg.setAttribute("aria-hidden", "true");
    path.setAttribute("d", paths[name]);
    if (name === "more") path.setAttribute("stroke-width", "3.4");
    svg.append(path);
    return svg;
  };
})();

document.documentElement.lang = Words.language;
Words.page(document.body);
window.App = (() => {
  const views = {},
    typing = (target) =>
      !!target?.closest?.(
        "input:not([type=range],[type=checkbox],[type=radio]),textarea,select,[contenteditable],upmade-engine",
      );
  let current = "today",
    parent = null;
  // A view is { show(data), hide(), keys(event), back }. Views draw themselves
  // into their own section and never touch another one.
  const register = (name, view) => (views[name] = view);
  function go(name, data, { focus = true } = {}) {
    if (current !== name) views[current]?.hide?.();
    current = name;
    document.body.dataset.view = name;
    for (const id of Object.keys(views)) $("#" + id).hidden = id !== name;
    parent = null;
    const place = views[name].show(data) || {};
    place.title = tr(place.title);
    parent = place.back || null;
    $("#back").hidden = !parent;
    $("#brand").hidden = !!parent;
    const where = $("#where");
    where.hidden = !place.title;
    where.replaceChildren();
    if (place.title) {
      where.append(math("span", place.title));
      if (place.over) where.prepend(h("small", place.over));
    }
    document.title = place.title
      ? place.title.replace(/\$/g, "") + " · Lemmahop"
      : "Lemmahop";
    for (const b of $("#places").children)
      if (b.dataset.view === name) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    if (focus) {
      window.scrollTo(0, 0);
      const heading = $("#" + name + " h1");
      if (heading) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
    }
  }
  const back = () => parent?.();
  function redraw() {
    if (views[current]) go(current, undefined, { focus: false });
  }
  // Redraws a part of the page and returns to the same button afterwards.
  function keepFocus(box, draw) {
    const old = document.activeElement,
      name = (el) => el.getAttribute("aria-label") || el.textContent.trim();
    draw();
    if (!old || old === document.body || old.isConnected) return;
    if (document.activeElement !== document.body) return;
    [...box.querySelectorAll(old.tagName)]
      .find((el) => name(el) === name(old))
      ?.focus({ preventScroll: true });
  }
  function toast(text, action) {
    const box = h("div", text);
    if (action)
      box.append(
        h(
          "button.link",
          {
            onclick() {
              box.remove();
              action.run();
            },
          },
          action.label,
        ),
      );
    $("#toasts").append(box);
    setTimeout(() => box.remove(), action ? 9000 : 4200);
  }
  // Ask before anything that cannot be undone.
  function confirm({ title, text, action, danger }) {
    return new Promise((resolve) => {
      const dialog = h(
        "dialog",
        { "aria-label": title },
        h("h2", title),
        h("p", text),
        h(
          "div.actions",
          h(
            "button" + (danger ? ".danger" : ".primary"),
            { onclick: () => dialog.close("yes") },
            action,
          ),
          h(
            "button.quiet",
            { onclick: () => dialog.close(), autofocus: true },
            "Cancel",
          ),
        ),
      );
      dialog.onclose = () => {
        dialog.remove();
        resolve(dialog.returnValue === "yes");
      };
      document.body.append(dialog);
      dialog.showModal();
    });
  }
  // One small menu at a time, next to the button that opened it.
  function menu(anchor, items) {
    document.querySelector(".menu")?.remove();
    const box = h("div.menu", { role: "menu" });
    for (const [label, run, danger] of items)
      box.append(
        h(
          "button" + (danger ? ".danger" : ""),
          {
            role: "menuitem",
            onclick() {
              close();
              run();
            },
          },
          label,
        ),
      );
    function close() {
      box.remove();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", key, true);
    }
    const outside = (e) => !box.contains(e.target) && close();
    function key(e) {
      const all = [...box.children],
        at = all.indexOf(document.activeElement);
      if (e.key === "Escape") {
        close();
        anchor.focus();
      } else if (e.key === "ArrowDown") all[(at + 1) % all.length].focus();
      else if (e.key === "ArrowUp")
        all[(at + all.length - 1) % all.length].focus();
      else if (e.key === "Tab") return close();
      else return;
      e.preventDefault();
      e.stopPropagation();
    }
    document.body.append(box);
    const r = anchor.getBoundingClientRect();
    box.style.left =
      Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8)) + "px";
    // Below the button, or above it, or wherever a low window has room.
    const top =
      r.bottom + box.offsetHeight + 12 < innerHeight
        ? r.bottom + 6
        : r.top - box.offsetHeight - 6;
    box.style.top =
      Math.max(8, Math.min(top, innerHeight - box.offsetHeight - 8)) + "px";
    box.style.position = "fixed";
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", key, true);
    box.firstChild.focus();
  }

  // On an iPhone the keyboard slides over the page without making it smaller.
  // What is fixed to the bottom moves up by the part that is covered.
  const seen = window.visualViewport;
  function keyboard() {
    const covered = innerHeight - seen.height - seen.offsetTop;
    document.documentElement.style.setProperty(
      "--keyboard",
      (seen.scale === 1 && covered > 80 ? Math.round(covered) : 0) + "px",
    );
  }
  seen?.addEventListener("resize", keyboard);
  seen?.addEventListener("scroll", keyboard);

  // Settings, notes, shortcuts
  function preferences(open) {
    $("#preferences").hidden = !open;
    $("#gear").setAttribute("aria-expanded", String(open));
  }
  function notes(open = $("#notesPanel").hidden) {
    $("#notesPanel").hidden = !open;
    document.body.classList.toggle("noted", open);
    $("#notesButton").setAttribute("aria-expanded", String(open));
    if (open) $("#notes textarea").focus();
  }
  $("#back").append(icon("back"));
  $("#gear").append(icon("gear"));
  $("#notesButton").append(icon("notes"));
  $("#closeNotes").append(icon("close"));
  $("#back").onclick = back;
  $("#gear").onclick = () => preferences($("#preferences").hidden);
  $("#notesButton").onclick = () => notes();
  $("#closeNotes").onclick = () => {
    notes(false);
    $("#notesButton").focus();
  };
  $("#help").onclick = () => {
    preferences(false);
    $("#shortcuts").showModal();
  };
  $("#tutorSettings").onclick = () => {
    preferences(false);
    courseTutor.settings(() => $("#gear").focus());
  };
  $("#addonSettings").onclick = () => {
    preferences(false);
    Plugins.open(() => $("#gear").focus());
  };
  $("#updateSettings").onclick = () => {
    preferences(false);
    Updates.open(() => $("#gear").focus());
  };
  // Only on the website, see site/build.mjs.
  if (!$("#legal").hidden)
    $("#legal").href += (Words.language === "de" ? "de/" : "") + "imprint/";
  $("#languageLabel").append(Words.choice({ id: "language" }));
  for (const [value, label] of Object.entries(Theme.names))
    $("#theme").add(new Option(tr(label), value));
  $("#theme").value = Theme.get();
  $("#theme").onchange = () => Theme.set($("#theme").value);
  for (const [view, label, name] of [
    ["today", "Today", "home"],
    ["mind", "What you know", "leaf"],
  ])
    $("#places").append(
      h(
        "button.quiet",
        { data: { view }, onclick: () => go(view), "aria-label": label },
        icon(name),
        h("span.label", " " + label),
      ),
    );
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!e.target.closest("#preferences,#gear")) preferences(false);
    },
    true,
  );
  $("#report").addEventListener("click", () => preferences(false));
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.isComposing || $("dialog[open]")) return;
    if (e.key === "Escape") {
      if (!$("#preferences").hidden) {
        preferences(false);
        $("#gear").focus();
      } else if (typing(e.target)) e.target.blur();
      else if (!$("#notesPanel").hidden) $("#closeNotes").click();
      else if (!views[current]?.keys?.(e)) back();
      return;
    }
    if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "?") {
      e.preventDefault();
      return $("#help").onclick();
    }
    if (e.shiftKey || e.repeat) return;
    if (e.key.toLowerCase() === "n") {
      e.preventDefault();
      return notes(true);
    }
    views[current]?.keys?.(e);
  });
  return {
    register,
    go,
    back,
    redraw,
    toast,
    keepFocus,
    confirm,
    menu,
    notes,
    typing,
    view: () => current,
  };
})();
