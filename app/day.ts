// Tells the page that a new day has begun while the app stayed open. There are two of
// them: the calendar turns at midnight, and the day of learning at four in the morning.
import { Journey } from "./journey.ts";
import { Memory } from "./memory.ts";

const stamp = () => Journey.day() + "|" + Memory.morning(Date.now(), 0);
let known = stamp();
function look() {
  const now = stamp();
  if (now === known) return;
  known = now;
  window.dispatchEvent(new Event("newday"));
}
setInterval(look, 30000);
// A computer that slept through the night, or a window that was out of sight.
for (const type of ["focus", "pageshow"]) window.addEventListener(type, look);
document.addEventListener("visibilitychange", look);
