// Merge disjoint changes against the last acknowledged state. Conflicting
// edits to the same content are nobody's to decide here. Without a way to settle them
// there is no result. conflicts.ts turns them into questions.
export const mergeProgress = (
  base: any,
  left: any,
  right: any,
  settle?: (left: any, right: any, path: string[]) => any,
): any => {
  if (!base) return null;
  const equal = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);
  function merge(
    b: any,
    l: any,
    r: any,
    k: string,
    parent = "",
    path: string[] = [],
  ): any {
    if (equal(l, r) || equal(b, r)) return l;
    if (equal(b, l)) return r;
    if (Array.isArray(l) && Array.isArray(r) && (!b || Array.isArray(b))) {
      if (
        ["started", "done", "items", "addons"].includes(k) &&
        [...l, ...r].every((t) => typeof t === "string") &&
        (!b || b.every((t: unknown) => typeof t === "string"))
      )
        // A lesson can also be taken back, after a skipped idea was missed.
        return [...new Set([...l, ...r])].filter(
          (t) => !b?.includes(t) || (l.includes(t) && r.includes(t)),
        );
      if (
        [
          "courses",
          "areas",
          "lessons",
          "paths",
          "pages",
          "assignments",
          "datasets",
          "tools",
          "library",
        ].includes(k)
      ) {
        const id = k === "areas" ? "source" : "id";
        const byId = (arr: any[]) => new Map(arr.map((t) => [t[id], t]));
        const [old, a, z] = [b || [], l, r].map(byId);
        return [...new Set([...z.keys(), ...a.keys()])]
          .map((key) =>
            merge(old.get(key), a.get(key), z.get(key), id, k, [...path, key]),
          )
          .filter(Boolean);
      }
    }
    if (k === "exams" && Array.isArray(l) && Array.isArray(r))
      return [...new Map([...r, ...l].map((e) => [e.time, e])).values()].sort(
        (x, y) => x.time - y.time,
      );
    const object = (x: any) => x && typeof x === "object" && !Array.isArray(x);
    // Two devices answered the same idea. Every answer happened, so keep them
    // all, and continue from the memory that was updated last.
    if (parent === "evidence" && Array.isArray(l) && Array.isArray(r))
      return [
        ...new Map(
          [...r, ...l].map((e) => [e.time + "|" + e.type, e]),
        ).values(),
      ]
        .sort((x, y) => x.time - y.time)
        .slice(-20);
    if (parent === "memory" && object(l) && object(r))
      return l.last >= r.last ? l : r;
    // A practice tool was changed on two devices, or removed on one of them.
    if (["tools", "library"].includes(parent) && (object(l) || object(r)))
      return !r || (l && l.time >= r.time) ? l : r;
    // Two devices drew a picture for the same lesson. Both keep the same one.
    if (parent === "scenery" && l && r)
      return JSON.stringify(l) < JSON.stringify(r) ? l : r;
    // Skipped lessons, conversations with Lemma and their results, gaps in what
    // somebody knows, new questions, lines on the cheat sheet, cases: the latest one counts.
    if (
      [
        "skipped",
        "talks",
        "taught",
        "gaps",
        "fresh",
        "sheet",
        "cases",
      ].includes(parent) &&
      object(l) &&
      object(r)
    )
      return l.time >= r.time ? l : r;
    // The certificate with more skills, then the one with the seal.
    if (k === "certificate" && object(l) && object(r)) {
      const [a, z] =
        r.ideas.length > l.ideas.length ||
        (r.ideas.length === l.ideas.length && r.seal && !l.seal)
          ? [r, l]
          : [l, r];
      return { ...a, name: a.name || z.name };
    }
    if (k === "project" && object(l) && object(r)) {
      // Two different projects do not mix. The one that was started last counts.
      if (l.id !== r.id) return (l.time || 0) >= (r.time || 0) ? l : r;
      if (l.finished && r.finished && l.finished !== r.finished) {
        const finished = Math.min(l.finished, r.finished);
        return merge(
          b,
          { ...l, finished },
          { ...r, finished },
          k,
          parent,
          path,
        );
      }
    }
    if (parent === "project") {
      if (k === "look" && object(l) && object(r))
        return l.time >= r.time ? l : r;
      // A milestone that one device saw reached stays reached.
      if (k === "steps" && Array.isArray(l) && Array.isArray(r))
        return l.map((s) => {
          const other = r.find((x) => x.id === s.id);
          return !other || s.done ? s : other;
        });
    }
    // A suggestion for the plan is written on one device. The newer one counts.
    if (k === "proposal" && parent === "plan" && object(l) && object(r))
      return l.time >= r.time ? l : r;
    if (parent === "cards" && object(l) && object(r))
      return l.due >= r.due ? l : r;
    if (object(l) && object(r) && (!b || object(b))) {
      const result = Object.fromEntries(
        [...new Set([...Object.keys(l), ...Object.keys(r)])]
          .map((key) => [
            key,
            // The points of a day follow from its items, see below.
            key === "xp" && Array.isArray(l.items) && Array.isArray(r.items)
              ? l.xp
              : merge(b?.[key], l[key], r[key], key, k, [...path, key]),
          ])
          .filter(([, v]) => v !== undefined),
      );
      if (Array.isArray(result.items) && typeof result.xp === "number")
        result.xp = result.items.reduce(
          (sum: number, id: string) =>
            sum + (id.startsWith("review:") ? 5 : 10),
          0,
        );
      return result;
    }
    if (settle) return settle(l, r, path);
    throw Error("Overlapping edits");
  }
  try {
    const all = merge(base, left, right, ""),
      [a, z] = [left?.pace, right?.pace],
      pace = !a || z?.time > a.time ? z : a;
    // How often and how long somebody wants to learn. Earlier versions drop it.
    return pace && all ? { ...all, pace } : all;
  } catch {
    return null;
  }
};
