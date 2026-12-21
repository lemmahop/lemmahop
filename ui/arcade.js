const theme = $("#theme");
theme.value = localStorage.getItem("iris-theme") || "dark";
function applyTheme() {
  document.documentElement.dataset.theme = theme.value;
  localStorage.setItem("iris-theme", theme.value);
}
theme.onchange = applyTheme;
applyTheme();
function showShortcuts() {
  if (!$("#preferences").hidden) $("#gear").click();
  $("#shortcuts").showModal();
}
$("#help").onclick = showShortcuts;
document.addEventListener("keydown", (e) => {
  if (
    e.key !== "?" ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.repeat ||
    e.isComposing ||
    $("dialog[open]") ||
    e.target.closest(
      "input:not([type=range]), textarea, select, [contenteditable]",
    )
  )
    return;
  e.preventDefault();
  showShortcuts();
});
function reward() {
  $("#msg").classList.add("win");
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  $("#reply g").animate(
    [
      { transform: "translateY(0)" },
      { transform: "translateY(-13px) rotate(-4deg)" },
      { transform: "translateY(2px)" },
      { transform: "translateY(0)" },
    ],
    { duration: 480, easing: "ease-out" },
  );
  $("#xp").animate(
    [
      { transform: "scale(1)" },
      { transform: "scale(1.2)" },
      { transform: "scale(1)" },
    ],
    350,
  );
}
document.addEventListener("keydown", (e) => {
  if (
    e.ctrlKey ||
    e.altKey ||
    e.metaKey ||
    e.shiftKey ||
    e.repeat ||
    e.isComposing ||
    $("dialog[open]")
  )
    return;
  if (e.key === "Escape") {
    e.target.blur();
    return;
  }
  if (
    e.target.closest(
      "textarea,input:not([type=range]),select,[contenteditable]",
    )
  )
    return;
  if (e.key.toLowerCase() === "t") {
    e.preventDefault();
    if ($("#preferences").hidden) $("#gear").click();
    theme.focus();
    return;
  }
  if ($("#iris").hidden && (e.key.toLowerCase() !== "l" || $("#course").hidden))
    return;
  const target = {
    k: "#k",

    l: "#openLibrary",
    d: "#iris details summary",
    n: "#notes textarea",
  }[e.key.toLowerCase()];
  if (target) {
    e.preventDefault();
    if (e.key.toLowerCase() === "n") $("#notes").open = true;
    $(target).focus();
    if (target === "#openLibrary" || target === "#iris details summary")
      $(target).click();
  } else if (["1", "2"].includes(e.key) && state.step < 2) {
    e.preventDefault();
    const button = $("#answers").children[+e.key - 1];
    button.focus();
    button.classList.add("pushed");
    setTimeout(() => button.classList.remove("pushed"), 110);
    button.click();
  }
});

// Keep native keyboard and screen-reader behavior. Track the pointer between
// stops while the experiment always uses the nearest valid neighbor count.
(() => {
  const slider = $("#k"),
    rail = $(".rail");
  let pointer;
  function drag(e) {
    if (e.pointerId !== pointer) return;
    const rect = rail.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const k = 1 + 2 * Math.round(2 * x);
    if (k !== +slider.value) {
      slider.value = k;
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    }
    rail.style.setProperty("--drag", 100 * x + "%");
  }
  slider.onpointerdown = (e) => {
    if (e.button !== 0 || pointer !== undefined) return;
    e.preventDefault();
    pointer = e.pointerId;
    slider.focus({ preventScroll: true });
    slider.setPointerCapture(pointer);
    rail.classList.add("held");
    drag(e);
  };
  slider.onpointermove = drag;
  slider.onlostpointercapture = (e) => {
    if (e.pointerId !== pointer) return;
    pointer = undefined;
    rail.classList.remove("held");
    rail.style.removeProperty("--drag");
  };
})();
