// Merge disjoint changes against the last acknowledged state. Conflicting
// edits to the same content always use the existing explicit resolution UI.
window.mergeProgress = (base, left, right) => {
  if (!base) return null;
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function merge(b, l, r, k, parent) {
    if (equal(l, r) || equal(b, r)) return l;
    if (equal(b, l)) return r;
    if (Array.isArray(l) && Array.isArray(r) && (!b || Array.isArray(b))) {
      if (
        ["started", "done", "items"].includes(k) &&
        [...l, ...r].every((t) => typeof t === "string") &&
        (!b || b.every((t) => typeof t === "string"))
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
        ].includes(k)
      ) {
        const id = k === "areas" ? "source" : "id";
        const byId = (arr) => new Map(arr.map((t) => [t[id], t]));
        const [old, a, z] = [b || [], l, r].map(byId);
        return [...new Set([...z.keys(), ...a.keys()])]
          .map((key) => merge(old.get(key), a.get(key), z.get(key), id, k))
          .filter(Boolean);
      }
    }
    const object = (x) => x && typeof x === "object" && !Array.isArray(x);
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
    // Skipped lessons, conversations with Lemma and their results: the latest
    // one counts.
    if (
      ["skipped", "talks", "taught"].includes(parent) &&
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
              : merge(b?.[key], l[key], r[key], key, k),
          ])
          .filter(([, v]) => v !== undefined),
      );
      if (Array.isArray(result.items) && typeof result.xp === "number")
        result.xp = result.items.reduce(
          (sum, id) => sum + (id.startsWith("review:") ? 5 : 10),
          0,
        );
      return result;
    }
    throw Error("Overlapping edits");
  }
  try {
    return merge(base, left, right, "");
  } catch {
    return null;
  }
};
