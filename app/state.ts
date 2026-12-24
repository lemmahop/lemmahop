// Everything the learner did, as it is saved. progress.ts loads it and is the only one that replaces it.
import type { State } from "./types.ts";
export let state: State;
export function setState(next: State) {
  state = next;
}

let save = () => {};
// Saves what changed in the state.
export const persist = () => save();
export const onPersist = (fn: () => void) => (save = fn);
