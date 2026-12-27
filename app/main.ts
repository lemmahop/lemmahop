// Starts the app. Whatever adds itself to the page is loaded here, everything else
// by the file that uses it.
import "@fontsource/young-serif/latin.css";
import "@fontsource/young-serif/latin-ext.css";
import "@fontsource-variable/atkinson-hyperlegible-next/index.css";
import "./translate.ts";
import "./settings.ts";
import "./plugins/pytorch.ts";
import "./plugins/rust.ts";
import "./concepts.ts";
import "./teach.ts";
import "./passage.ts";
import "./pencil.ts";
import "./create.ts";
import "./project.ts";
import "./case.ts";
import "./cheat.ts";
import "./exam.ts";
import "./course.ts";
import "./today.ts";
import "./day.ts";
import "./remind.ts";
import "./mind.ts";
import "./notebook.ts";
import "./assignments.ts";
import "./feedback.ts";
import "./parts.ts";
import { App } from "./app.ts";
import { $ } from "./dom.ts";
import { persist, state } from "./state.ts";
import { Workspace } from "./workspace.ts";
import { Writer } from "./writer.ts";

const notes = $<HTMLTextAreaElement>("#notes textarea");
notes.oninput = () => {
  state.note = notes.value;
  persist();
};
// Loads the saved state, draws the page and starts syncing if connected.
Workspace.refresh();
App.go("today", undefined, { focus: false });
Writer.pump();
