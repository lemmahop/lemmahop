// Mark any sentence of a lesson and ask Pip about exactly that.
(() => {
  const button = h(
    "button.primary#askPassage",
    { "aria-keyshortcuts": "Alt+Enter" },
    "Ask Pip about this",
  );
  let selection = null;
  // KaTeX renders MathML and visual glyphs. Send the original notation once,
  // even if a selection starts halfway through a formula.
  function textOf(fragment) {
    for (const node of fragment.querySelectorAll(".katex")) {
      const tex = node.querySelector("annotation")?.textContent;
      if (tex) node.replaceWith("$" + tex + "$");
    }
    for (const block of fragment.querySelectorAll("p,li,h1,h2,h3,br,td"))
      block.after("\n");
    return fragment.textContent.trim();
  }
  const element = (node) => (node.nodeType === 1 ? node : node.parentElement);
  function selected() {
    const sel = getSelection();
    if (!sel?.rangeCount || sel.isCollapsed) return null;
    const range = sel.getRangeAt(0).cloneRange(),
      start = element(range.startContainer),
      end = element(range.endContainer),
      root = start?.closest("#lesson .steps");
    if (
      !root ||
      !root.contains(end) ||
      !root.getClientRects().length ||
      start.closest("textarea,input,button,.cm-editor")
    )
      return null;
    const first = start.closest(".katex"),
      last = end.closest(".katex");
    if (first) range.setStartBefore(first);
    if (last) range.setEndAfter(last);
    const quote = textOf(range.cloneContents());
    if (!quote || quote.length > 5000) return null;
    const step = start.closest(".step"),
      around = step?.contains(end) ? textOf(step.cloneNode(true)) : "";
    return {
      range,
      quote,
      around: around === quote ? "" : around.slice(0, 2500),
    };
  }
  function position() {
    if (!selection) return;
    const box = selection.range.getBoundingClientRect();
    button.hidden = box.bottom <= 60 || box.top >= innerHeight;
    if (button.hidden) return;
    const x = box.left + (box.width - button.offsetWidth) / 2,
      y = box.top - button.offsetHeight - 10;
    button.style.left =
      Math.max(8, Math.min(x, innerWidth - button.offsetWidth - 8)) + "px";
    button.style.top =
      (y >= 64
        ? y
        : Math.min(box.bottom + 10, innerHeight - button.offsetHeight - 8)) +
      "px";
  }
  function update() {
    selection = selected();
    if (!selection) return button.remove();
    if (!button.isConnected) document.body.append(button);
    position();
  }
  document.addEventListener("selectionchange", update);
  document.addEventListener("scroll", position, true);
  window.addEventListener("resize", position);
  button.onmousedown = (e) => e.preventDefault();
  button.onclick = () => {
    if (!selection) return;
    const { quote, around } = selection;
    selection = null;
    button.remove();
    getSelection().removeAllRanges();
    Pip.open({ marked: quote, around });
  };
  document.addEventListener("keydown", (e) => {
    if (e.altKey && e.key === "Enter" && !e.isComposing && selection) {
      e.preventDefault();
      button.click();
    }
  });
})();
