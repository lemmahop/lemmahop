// Evidence stays in the course that produced it. Build a workspace concept index
// from those records so deleting a course also removes its contribution.
window.Journey = (() => {
  const day = (date = new Date()) =>
    [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
  const key = (name) =>
    "topic:" +
    name.normalize("NFKC").trim().toLowerCase().replace(/\s+/gu, " ");
  const index = (courses, lessons) => {
    const topics = new Map();
    for (const course of courses)
      for (const t of lessons(course)) {
        const id = key(t.concept || t.name);
        const node = topics.get(id) || {
          id,
          name: t.name,
          links: [],
          needs: new Set(),
          events: [],
        };
        node.links.push({ course: course.id, lesson: t.id });
        for (const need of t.requires || [])
          if (key(need) !== id) node.needs.add(key(need));
        const events = course.evidence?.[t.id] || [];
        node.events.push(
          ...events.map((e) => ({
            ...e,
            source: course.id + "/" + t.id,
            confusion:
              e.confusion ||
              (!e.result && t.choices?.[e.choice]
                ? "Check the reasoning behind “" +
                  t.choices[e.choice].slice(0, 100) +
                  "”"
                : undefined),
          })),
        );
        const pref = course.preferences?.[t.id];
        if (pref && (!node.preference || pref.time >= node.preference.time))
          node.preference = pref;
        if (!events.length && course.done.includes(t.id))
          node.events.push({ time: 0, result: true, type: "legacy" });
        topics.set(id, node);
      }
    for (const t of topics.values()) {
      t.events.sort((a, b) => a.time - b.time);
      t.style = t.preference?.style;
      const miss = t.events.findLastIndex((e) => !e.result);
      const wins = t.events.slice(miss + 1);
      // A retry is useful practice. Require a second context or a later recall
      // before treating the first corrected answer as independent evidence.
      const independent = new Set(
        wins
          .filter((e) => e.type !== "retry")
          .map((e) => e.source + "|" + day(new Date(e.time))),
      ).size;
      const repaired =
        independent >= 2 ||
        wins.some(
          (e) =>
            e.type === "recall" &&
            e.time > (t.events[miss]?.time ?? 0) + 3600000,
        );
      t.level = !t.events.length
        ? "new"
        : miss >= 0 && !repaired
          ? "review"
          : independent >= 2
            ? "confident"
            : "practiced";
      if (t.level === "review") t.confusion = t.events[miss].confusion;
    }
    return topics;
  };
  function record(c, id, result, type, choice, confusion) {
    const time = Date.now(),
      evidence = c.evidence || {},
      history = evidence[id] || [];
    const event = {
      time,
      ...(!result && typeof confusion === "string" && confusion.trim()
        ? { confusion: confusion.trim().slice(0, 140) }
        : {}),
      result,
      type,
      ...(choice !== undefined ? { choice } : {}),
    };
    const date = day(),
      activity = { ...c.activity },
      today = activity[date] || { xp: 0, items: [] };
    const item = (type === "recall" ? "review:" : "learn:") + id;
    if (result && !today.items.includes(item))
      activity[date] = {
        items: [...today.items, item],
        xp: today.xp + (type === "recall" ? 5 : 10),
      };
    return {
      ...c,
      activity,
      evidence: { ...evidence, [id]: [...history.slice(-19), event] },
    };
  }
  function interval(c, id, known) {
    if (!known) return 1;
    if (!c.owls?.cards?.[id]) return 2;
    const history = c.evidence?.[id] || [],
      prior = c.owls?.cards?.[id]?.interval || 1;
    const misses = history.slice(-4).filter((x) => !x.result).length;
    return Math.min(
      90,
      Math.max(
        1,
        Math.round(prior * (misses ? 1.35 : history.length >= 4 ? 2.5 : 2)),
      ),
    );
  }
  function stats(c, lessons, now = new Date()) {
    const daily = c.activity || {},
      date = day(now),
      count = daily[date]?.items.length || 0;
    let streak = 0,
      cursor = new Date(now);
    if (!count) cursor.setDate(cursor.getDate() - 1);
    while (daily[day(cursor)]?.items.length) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    }
    const xp = Object.values(daily).reduce((sum, d) => sum + d.xp, 0);
    const remaining = lessons.filter((t) => !c.done.includes(t.id));
    const due = lessons.filter(
      (t) =>
        c.done.includes(t.id) &&
        t.recall &&
        (c.owls?.cards?.[t.id]?.due || 0) <= +now,
    );
    const days = c.target?.deadline
      ? Math.ceil((Date.parse(c.target.deadline) - now) / 86400000)
      : null;
    const budget = Math.max(1, Math.floor((c.target?.minutes || 20) / 5));
    const pace = days > 0 ? Math.ceil(remaining.length / days) : 0;
    const quota = Math.min(
      remaining.length + due.length + count,
      Math.max(budget, pace),
    );
    const ready = lessons.filter(
      (t) =>
        c.done.includes(t.id) &&
        c.evidence?.[t.id]?.at(-1)?.result &&
        c.owls?.cards?.[t.id]?.due > +now,
    ).length;
    return {
      xp,
      count,
      streak,
      remaining,
      due,
      days,
      pace,
      budget,
      quota,
      ready,
    };
  }
  function context(c, graph) {
    const learned = [],
      weak = [];
    const support = [];
    for (const t of [...graph.values()].sort(
      (a, b) => (a.events.at(-1)?.time || 0) - (b.events.at(-1)?.time || 0),
    )) {
      if (t.style || t.confusion)
        support.push({
          topic: t.name,
          style: t.style,
          possibleConfusion: t.confusion,
        });
      if (t.level === "review") weak.push(t.name);
      else if (t.level !== "new") learned.push(t.name);
    }
    return {
      course: c.name,
      ...c.target,
      support: support.slice(-8),
      practiced: learned.slice(-20),
      needsReview: weak.slice(-15),
    };
  }
  return { day, key, index, record, stats, context, interval };
})();
