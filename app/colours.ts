// Which colours the learner chose. first-paint.ts needs this before the page appears.
export const key = "lemmahop-theme",
  names = {
    auto: "Same as the system",
    dusk: "Dusk",
    day: "Day",
    jetbrains: "JetBrains Dark",
    darcula: "Darcula",
    intellij: "IntelliJ Light",
  },
  light = matchMedia("(prefers-color-scheme: light)");
export function chosen() {
  try {
    // Earlier versions wrote "dark" on every start, so only the two other
    // values show that somebody chose them.
    const before = new Map([
      ["warm", "darcula"],
      ["day", "intellij"],
    ]).get(localStorage.getItem("iris-theme") ?? "");
    return localStorage.getItem(key) || before || "auto";
  } catch {
    return "auto";
  }
}
export const resolved = (choice: string) =>
  choice === "auto" ? (light.matches ? "day" : "dusk") : choice;
