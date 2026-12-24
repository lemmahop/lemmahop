// The colours of the page and everybody who needs to know when they change.
import { chosen, key, light, names, resolved } from "./colours.ts";

let choice = chosen();
const listeners: (() => void)[] = [];
function apply() {
  document.documentElement.dataset.theme = resolved(choice);
  for (const fn of listeners) fn();
}
light.addEventListener("change", apply);
apply();
export const Theme = {
  names,
  get: () => choice,
  set(value: string) {
    choice = Object.hasOwn(names, value) ? value : "auto";
    try {
      localStorage.setItem(key, choice);
    } catch {}
    apply();
  },
  // The paintings know two lights. Every colour scheme uses one of them.
  light: () =>
    ["day", "intellij"].includes(resolved(choice)) ? "day" : "dusk",
  onChange: (fn: () => void) => listeners.push(fn),
};
