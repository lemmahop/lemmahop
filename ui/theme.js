// Runs before the first paint, so the page never flashes in the wrong colours.
window.Theme = (() => {
  const key = "lemmahop-theme",
    names = {
      auto: "Same as the system",
      dusk: "Dusk",
      day: "Day",
      jetbrains: "JetBrains Dark",
      darcula: "Darcula",
      intellij: "IntelliJ Light",
    },
    light = matchMedia("(prefers-color-scheme: light)");
  let choice = "auto";
  try {
    // Earlier versions wrote "dark" on every start, so only the two other
    // values show that somebody chose them.
    const before = { warm: "darcula", day: "intellij" }[
      localStorage.getItem("iris-theme")
    ];
    choice = localStorage.getItem(key) || before || "auto";
  } catch {}
  const listeners = [];
  const resolved = () =>
    choice === "auto" ? (light.matches ? "day" : "dusk") : choice;
  function apply() {
    document.documentElement.dataset.theme = resolved();
    for (const fn of listeners) fn();
  }
  light.addEventListener("change", apply);
  apply();
  return {
    names,
    get: () => choice,
    set(value) {
      choice = Object.hasOwn(names, value) ? value : "auto";
      try {
        localStorage.setItem(key, choice);
      } catch {}
      apply();
    },
    // The paintings know two lights. Every colour scheme uses one of them.
    light: () => (["day", "intellij"].includes(resolved()) ? "day" : "dusk"),
    onChange: (fn) => listeners.push(fn),
  };
})();
