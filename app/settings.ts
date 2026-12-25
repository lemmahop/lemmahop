// What the buttons in the settings open.
import { App } from "./app.ts";
import { VimKeys } from "./code.ts";
import { $ } from "./dom.ts";
import { languageChoice } from "./language.ts";
import { Plugins } from "./plugins.ts";
import { courseTutor } from "./studio.ts";
import { Theme } from "./theme.ts";
import { Updates } from "./updates.ts";
import { Words, tr } from "./words.ts";

$("#help").onclick = () => {
  App.preferences(false);
  $<HTMLDialogElement>("#shortcuts").showModal();
};
$("#tutorSettings").onclick = () => {
  App.preferences(false);
  courseTutor.settings(() => $("#gear").focus());
};
$("#addonSettings").onclick = () => {
  App.preferences(false);
  Plugins.open(() => $("#gear").focus());
};
$("#updateSettings").onclick = () => {
  App.preferences(false);
  Updates.open(() => $("#gear").focus());
};
// Only on the website, see site/build.mjs.
if (!$("#legal").hidden)
  $<HTMLAnchorElement>("#legal").href +=
    (Words.language === "de" ? "de/" : "") + "imprint/";
$("#languageLabel").append(languageChoice({ id: "language" }));
const theme = $<HTMLSelectElement>("#theme");
for (const [value, label] of Object.entries(Theme.names))
  theme.add(new Option(tr(label), value));
theme.value = Theme.get();
theme.onchange = () => Theme.set(theme.value);
const vim = $<HTMLInputElement>("#vimKeys");
vim.checked = VimKeys.on();
vim.onchange = () => VimKeys.set(vim.checked);
