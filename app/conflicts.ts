// Two devices changed the same thing in different ways. Only this one thing is a question.
// Everything else comes together by itself, and nothing somebody learned is ever asked about.
import { mergeProgress } from "./merge.ts";
import { tr } from "./words.ts";
import type { State } from "./types.ts";

export interface Conflict {
  // Where it is, for example courses, the course, name. Lists count by id.
  path: string[];
  // What does not apply right now. Nothing if one side deleted it.
  other?: unknown;
  // Whether what applies comes from this device.
  mine: boolean;
}
type Any = any;
const equal = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const named = (x: Any, id: string) => x?.id === id || x?.source === id;
export function get(data: Any, path: string[]): Any {
  let at = data;
  for (const key of path)
    at = Array.isArray(at) ? at.find((x) => named(x, key)) : at?.[key];
  return at;
}
// A copy with another value in this place. Without a value the place is empty.
export function put<T>(data: T, [key, ...rest]: string[], value: unknown): T {
  const node = data as Any;
  if (Array.isArray(node)) {
    const i = node.findIndex((x) => named(x, key)),
      next = rest.length ? put(node[i], rest, value) : value;
    if (i < 0)
      return (rest.length || next === undefined ? node : [...node, next]) as T;
    return node.flatMap((x, n) =>
      n !== i ? [x] : next === undefined ? [] : [next],
    ) as T;
  }
  const next = rest.length ? put(node?.[key], rest, value) : value,
    copy = { ...node, [key]: next };
  if (next === undefined) delete copy[key];
  return copy;
}

// What somebody learned or what the app noted. The latest counts, or whatever is there.
const QUIET = new Set([
  "evidence",
  "memory",
  "gaps",
  "skipped",
  "activity",
  "exams",
  "certificate",
  "talks",
  "taught",
  "fresh",
  "sheet",
  "cases",
  "scenery",
  "biomes",
  "preferences",
  "importSummary",
  "conceptPages",
  "owls",
  "started",
  "done",
]);
const quiet = ([top, , field, , leaf, ...more]: string[]) =>
  top !== "courses"
    ? top !== "note"
    : QUIET.has(field) ||
      (field === "areas" &&
        !!leaf &&
        !more.length &&
        !["name", "intro", "lessons"].includes(leaf));
const latest = (l: Any, r: Any) =>
  l === undefined || (r?.time || 0) > (l?.time || 0) ? r : l;
// The smallest thing that makes sense by itself. Half a lesson from each device does not.
function unit(path: string[]) {
  const field = path[2];
  if (path[0] !== "courses") return path.slice(0, 1);
  if (field === "areas") return path.slice(0, 6);
  if (["plan", "project", "boardCopy"].includes(field)) return path.slice(0, 3);
  return path.slice(0, 4);
}
const FIRST = ["step", "k", "score", "missed"] as const;

// Both states together, and what is left to ask.
export function combine(
  base: Partial<State>,
  mine: State,
  theirs: State,
): { data: State; open: Conflict[] } {
  const places = new Map<string, string[]>();
  let first = false;
  const version = (own: boolean): State =>
    mergeProgress(base, mine, theirs, (l, r, path) => {
      if (quiet(path)) {
        first ||= FIRST.includes(path[0] as Any);
        return path[0] === "reviews"
          ? [
              ...new Map(
                [...(r || []), ...(l || [])].map((x: Any) => [x.question, x]),
              ).values(),
            ]
          : latest(l, r);
      }
      const place = unit(path);
      places.set(place.join("\n"), place);
      return own ? (l ?? r) : (r ?? l);
    });
  let data = version(true);
  const theirWay = version(false),
    open: Conflict[] = [];
  // These four belong together.
  if (first)
    data = {
      ...data,
      step: mine.step,
      k: mine.k,
      score: mine.score,
      missed: mine.missed,
    };
  for (const path of places.values()) {
    const [l, r] = [get(mine, path), get(theirs, path)],
      gone = l === undefined || r === undefined,
      // A lesson is taken as a whole. Of a plan both sides keep what they added.
      whole = gone || path.length > 3,
      other = gone ? undefined : whole ? r : get(theirWay, path);
    if (whole) data = put(data, path, l ?? r);
    if (gone || !equal(get(data, path), other))
      open.push({
        path,
        ...(other === undefined ? {} : { other }),
        mine: l !== undefined,
      });
  }
  return { data, open };
}
// Without those that settled themselves, because another device decided or their place is gone.
export const left = (data: State, open: Conflict[] = []) =>
  open.filter(
    ({ path, other }) =>
      !equal(get(data, path), other) &&
      (path.length < 3 ||
        get(data, path.slice(0, path[2] === "areas" ? -1 : 2)) !== undefined),
  );

// --- in words ------------------------------------------------------------------------
export interface Told {
  course: string;
  what: string;
  // Pairs of what applies and what does not.
  parts: [now: string, other: string][];
  // Whether both can stay, one below the other.
  both: boolean;
}
const FIELDS: Record<string, string> = {
  name: "Name of the course",
  goal: "Goal",
  background: "What you know already",
  manner: "How Pip should teach you",
  minutes: "Minutes",
  deadline: "Deadline",
  retention: "Recalls",
  plan: "Plan",
  project: "Project",
  boardCopy: "Whiteboard",
};
const MUTE = new Set(["id", "time", "device", "source", "original", "size"]);
function text(value: Any): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "object") return String(value);
  for (const key of ["name", "text", "prompt", "say", "title", "question"])
    if (typeof value[key] === "string" && value[key]) return value[key];
  for (const x of Object.values(value)) {
    const found = typeof x === "object" ? text(x) : "";
    if (found) return found;
  }
  return "";
}
// Where two values differ, up to three places.
function differences(a: Any, b: Any): [string, string][] {
  const out: [string, string][] = [];
  const walk = (x: Any, y: Any, key = "") => {
    if (out.length > 2 || MUTE.has(key) || equal(x, y)) return;
    if (x && y && typeof x === "object" && typeof y === "object")
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)]))
        walk(x[k], y[k], k);
    else if (text(x) || text(y)) out.push(around(text(x), text(y)));
  };
  walk(a, b);
  return out;
}
// Long texts from shortly before the first difference on.
function around(a: string, b: string): [string, string] {
  let at = 0;
  while (at < Math.min(a.length, b.length) && a[at] === b[at]) at++;
  const from = at < 60 ? 0 : a.lastIndexOf(" ", at - 40) + 1,
    cut = (s: string) =>
      (from ? "…" : "") +
      s.slice(from, from + 220).trim() +
      (s.length > from + 220 ? "…" : "");
  return [cut(a), cut(b)];
}
export function tell(data: State, { path, other }: Conflict): Told {
  const now = get(data, path),
    course = path[0] === "courses" ? get(data, path.slice(0, 2)) : undefined,
    name = text(now ?? other),
    field = path[2],
    leaf = path.at(-1)!,
    lesson =
      field === "rewrites" || (field === "areas" && path.length > 5)
        ? tr`Lesson “${name}”`
        : "",
    what =
      path[0] === "note"
        ? tr("Field notes")
        : path.length === 2
          ? tr("The whole course")
          : lesson ||
            (field === "areas" && path.length < 5 && name) ||
            (FIELDS[field === "target" ? leaf : field] &&
              tr(FIELDS[field === "target" ? leaf : field])) ||
            (field === "areas" ? tr("Name of the path") : name || field),
    // A share reads better than 0.9.
    shown = (v: Any) =>
      field === "retention" ? Math.round(v * 100) + " %" : v,
    gone = now === undefined || other === undefined;
  return {
    course: course?.name || (path.length === 2 ? name : ""),
    what,
    parts: gone
      ? [
          [now, other].map((x) =>
            tr(x === undefined ? "Deleted" : "Still there, with changes"),
          ) as [string, string],
        ]
      : differences(shown(now), shown(other)),
    both: path[0] === "note",
  };
}
