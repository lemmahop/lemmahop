// Runs before the first paint, so the page never flashes in the wrong colours.
import { chosen, resolved } from "./colours.ts";

document.documentElement.dataset.theme = resolved(chosen());
