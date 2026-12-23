// Add-ons bring what one subject needs and most learners do not: a programming
// language, a Python with more packages. Each one is a file in ui/plugins/ that calls
// Plugins.add(). Nothing else in the app knows an add-on by its name.
// How to write one is in docs/addons.md.
window.Plugins = (() => {
  const all = [];
  function add(plugin) {
    all.push(plugin);
    for (const [id, language] of Object.entries(plugin.languages || {}))
      Languages.all[id] = { ...language, plugin };
    plugin.onChange?.(changed);
  }
  const get = (id) => all.find((p) => p.id === id),
    // "on", "off" or "none", where this device cannot have it.
    on = (p) => p.state() === "on",
    off = (p) => p.state() === "off",
    declined = (p) => !!p.declined?.(),
    known = (ids) => [...new Set(ids || [])].map(get).filter(Boolean),
    looked = () => Promise.all(all.map((p) => p.looked));

  // --- what the rest of the app asks ----------------------------------------------------
  // The Python that an add-on brings, or null: { packages, kernel }.
  const python = () => all.find((p) => p.python && on(p))?.python || null;
  // The add-on that a coding task cannot do without.
  function needed(step) {
    const plugin = Languages.of(step)?.plugin;
    if (plugin) return plugin;
    const uses = (step?.uses || []).map(
      (u) => String(u).toLowerCase().replaceAll("-", "_").split(".")[0],
    );
    return uses.length
      ? all.find((p) => uses.every((u) => p.python?.brings.includes(u)))
      : undefined;
  }
  // For the tutor: what runs here, and what this learner could add for a course.
  const runs = () =>
    all
      .filter(on)
      .map((p) => p.runs)
      .filter(Boolean);
  const catalog = () =>
    all
      .filter((p) => off(p) && !declined(p))
      .map((p) => ({ id: p.id, if: p.when, adds: p.runs || p.about }));
  const rules = () => all.filter(on).flatMap((p) => p.rules || []);

  // --- offering one ------------------------------------------------------------------------
  // Beside a plan and in front of a task. An add-on that only needs a yes asks itself.
  function ask(p, { yes, no, later = "Not now" }) {
    if (p.ask) return p.ask({ yes, no, later });
    const box = h("section.addonAsk"),
      fill = () => {
        if (on(p)) return yes?.();
        box.replaceChildren(
          h("strong", "Add " + p.name + "?"),
          h("p", p.about),
          h(
            "div.actions",
            h(
              "button.primary",
              { onclick: () => p.open(fill) },
              p.busy?.() ? "Show the setup" : p.invite,
            ),
            h("button.quiet", { onclick: () => no?.() }, later),
          ),
        );
      };
    fill();
    // It may get ready while its own page is closed.
    listeners.add(function look() {
      if (!box.isConnected) listeners.delete(look);
      else if (!document.querySelector("dialog[open]")) fill();
    });
    return box;
  }
  // The offers for a plan. "again" plans once more with a wish.
  const offers = (ids, { answered, again }) =>
    known(ids)
      .filter((p) => off(p) && !declined(p))
      .map((p) => {
        const box = h("div.notice.addonOffer"),
          say = (...parts) => {
            box.replaceChildren(
              ...parts.map((x) =>
                typeof x === "string" ? h("p", { role: "status" }, x) : x,
              ),
            );
            answered?.();
          };
        box.append(
          ask(p, {
            yes: () => say(p.with),
            no: () =>
              say(
                p.without +
                  " You can add it later in the settings, under Add-ons.",
                h(
                  "button",
                  {
                    onclick: () =>
                      again(
                        p.name +
                          " is not there and will not be added. Plan the course without it.",
                      ),
                  },
                  "Plan again without " + p.name,
                ),
              ),
          }),
        );
        return box;
      });

  // --- the page in the settings -----------------------------------------------------------
  let dialog = null,
    after = null;
  const listeners = new Set();
  function changed() {
    if (dialog?.open) App.keepFocus(dialog, draw);
    for (const fn of listeners) fn();
  }
  function row(p, names) {
    return h(
      "li",
      h(
        "div",
        h("strong", p.name),
        h("p", p.about),
        names.length > 0 &&
          h("small", "For “" + names.slice(0, 3).join("”, “") + "”"),
      ),
      h("small.addonState", on(p) ? p.status?.() || "It is there." : ""),
      p.open &&
        h(
          "button" + (names.length && off(p) ? ".primary" : ""),
          {
            onclick: () => p.open(() => App.keepFocus(dialog, draw)),
            "aria-label": (on(p) ? "Change " : "Set up ") + p.name,
          },
          on(p) ? "Change" : p.busy?.() ? "Show the setup" : "Set up",
        ),
    );
  }
  function draw() {
    const rows = all
        .filter((p) => p.state() !== "none")
        .map((p) => ({
          p,
          names: Courses.all()
            .filter((c) => c.plan?.addons?.includes(p.id))
            .map((c) => c.name),
        })),
      list = (title, some) =>
        some.length
          ? [
              title && h("h3", title),
              h(
                "ul.addons",
                some.map(({ p, names }) => row(p, names)),
              ),
            ]
          : [],
      yours = rows.filter((x) => x.names.length),
      others = rows.filter((x) => !x.names.length);
    dialog.replaceChildren(
      ...[
        h(
          "div.dialogHead",
          h("h2", { id: "addonsTitle" }, "Add-ons"),
          h(
            "button.quiet.icon",
            { "aria-label": "Close", onclick: () => dialog.close() },
            icon("close"),
          ),
        ),
        h(
          "p",
          rows.length
            ? "Some subjects need something extra. Pip suggests it with the plan of a course, so you can ignore everything here until then."
            : "There is no add-on for this device yet.",
        ),
        ...list("For your courses", yours),
        ...list(yours.length && "More", others),
      ].filter(Boolean),
    );
  }
  function open(callback) {
    if (!dialog) {
      dialog = h("dialog#addons", {
        "aria-labelledby": "addonsTitle",
        tabIndex: -1,
      });
      dialog.onclose = () => {
        const done = after;
        after = null;
        done?.();
      };
      document.body.append(dialog);
    }
    after = callback || null;
    if (!dialog.open) dialog.showModal();
    draw();
    dialog.focus();
  }
  return {
    add,
    all: () => all,
    get,
    on,
    off,
    known,
    declined,
    looked,
    python,
    needed,
    runs,
    catalog,
    rules,
    ask,
    offers,
    open,
  };
})();
