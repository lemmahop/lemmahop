// Shows where the courses are: only here, on their way, or safe with the other devices.
// progress.ts says what happened, and every place that shows it is filled from here.
import { $, h, icon } from "./dom.ts";
import { Words, tr } from "./words.ts";

export type Stage =
  // No account. Nothing leaves this device, and nobody expects it to.
  | "here"
  | "checking"
  | "saving"
  // Any on this device has it, and the way to the others is not confirmed yet.
  | "sending"
  | "synced"
  | "offline"
  // The network of Any takes changes of this account only with a plan.
  | "plan"
  // Any has it but cannot say how far it came. That is so in older versions.
  | "saved"
  // Any does not have it.
  | "failed"
  // Everything is there, but two devices changed one thing in different ways.
  | "choice";
export interface Status {
  stage: Stage;
  // The space.
  name?: string;
  // Why it failed.
  reason?: string;
  // When the last change was confirmed.
  since?: number;
}
let now: Status = { stage: "here" };
const TROUBLE: Stage[] = ["failed", "choice", "plan"],
  SETTLED: Stage[] = ["here", "synced", "saved"];

function text({ stage, name = "", reason = "" }: Status): string {
  switch (stage) {
    case "here":
      return tr("Saved on this device");
    case "checking":
      return tr("Checking Any…");
    case "saving":
      return tr("Saving…");
    case "sending":
      return tr("Saved here and on its way to your other devices");
    case "synced":
      return tr("Everything is synced");
    case "offline":
      return tr("You are offline. It is saved here and synced later.");
    case "plan":
      return tr(
        "Saved here, but not on your other devices. Any needs a sync plan for this account.",
      );
    case "saved":
      return tr`Saved in Any · ${name}`;
    case "failed":
      return tr`Not synced · ${tr(reason)}`;
    case "choice":
      return tr("Synced, except for one difference. Choose what stays.");
  }
}
const picture = ({ stage }: Status) =>
  icon(
    TROUBLE.includes(stage)
      ? "cloudTrouble"
      : stage === "offline"
        ? "cloudOff"
        : ["synced", "saved"].includes(stage)
          ? "cloudDone"
          : "cloudUp",
  );
// "today at 14:32" or "24 December at 14:32"
function when(time: number) {
  const date = new Date(time),
    clock = date.toLocaleTimeString(Words.locale, {
      hour: "2-digit",
      minute: "2-digit",
    });
  return date.toDateString() === new Date().toDateString()
    ? tr`Last synced today at ${clock}`
    : tr`Last synced on ${date.toLocaleDateString(Words.locale, { day: "numeric", month: "long" })} at ${clock}`;
}

const line = $("#sync"),
  gear = $("#gear"),
  cloud = $<HTMLButtonElement>("#syncState"),
  // Each with whether it has been on the page yet.
  places = new Map<HTMLElement, boolean>();
function fill(place: HTMLElement) {
  place.dataset.stage = now.stage;
  place.replaceChildren(
    picture(now),
    h(
      "span",
      new Text(text(now)),
      now.since &&
        now.stage !== "synced" &&
        h("small", new Text(when(now.since))),
    ),
  );
}
function set(status: Status) {
  now = status;
  const { stage } = now,
    said = text(now);
  line.textContent = said;
  cloud.hidden = stage === "here";
  cloud.dataset.stage = stage;
  cloud.title = said;
  cloud.setAttribute("aria-label", said);
  cloud.replaceChildren(picture(now));
  gear.title = tr`Settings · ${said}`;
  gear.setAttribute("aria-label", gear.title);
  gear.dataset.sync = TROUBLE.includes(stage)
    ? "warning"
    : SETTLED.includes(stage)
      ? "ready"
      : "pending";
  for (const [place, seen] of places)
    if (seen && !place.isConnected) places.delete(place);
    else {
      places.set(place, place.isConnected);
      fill(place);
    }
}

export const SyncStatus = {
  set,
  text: () => text(now),
  stage: () => now.stage,
  // A line that stays up to date as long as it is on the page.
  line() {
    const place = h("span.syncLine", { role: "status" });
    fill(place);
    places.set(place, false);
    return place;
  },
};
