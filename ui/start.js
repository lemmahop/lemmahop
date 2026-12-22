// The last script. Everything is registered, so the app can open.
(() => {
  const notes = $("#notes textarea");
  notes.oninput = () => {
    state.note = notes.value;
    persist();
  };
  // Loads the saved state, draws the page and starts syncing if connected.
  Workspace.refresh();
  App.go("today", undefined, { focus: false });
  Writer.pump();
})();
