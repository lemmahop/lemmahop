// How somebody can answer where they are right now. A lesson is the same on every device.
// What changes is the way to do its tasks: a finger puts pieces together, a keyboard types,
// and who sits on a train can say nothing out loud.
const TAP = "lemmahop-ways-tap",
  QUIET = "lemmahop-ways-quiet",
  HOUR = 60 * 60 * 1000;
const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
};
// A finger is what this device is mostly used with.
const finger = () =>
  typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
// Whether tasks are put together instead of typed. A tablet can have a keyboard, so what
// was chosen on this device counts.
const tapping = () => finger() && read(TAP) !== "no";
const tap = (yes: boolean) => write(TAP, yes ? null : "no");
// For an hour nothing asks them to speak. A train ride ends, and nobody has to think of it.
const quiet = (now = Date.now()) => {
  const until = Number(read(QUIET)) || 0;
  return until > now && until <= now + HOUR;
};
const hush = (yes: boolean, now = Date.now()) =>
  write(QUIET, yes ? String(now + HOUR) : null);
export const Ways = { finger, tapping, tap, quiet, hush };
