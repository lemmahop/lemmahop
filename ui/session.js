// What to do today. One short plan across all courses: first the ideas that are
// about to fade, then one new lesson. Pure functions of the courses and the time.
window.Session = (() => {
  const RECALL = 40,
    DAY = Memory.DAY;
  const today = (now) =>
    Memory.morning(now, new Date(now).getHours() < 4 ? -1 : 0);

  // All ideas whose recall is due, with what is needed to ask about them.
  function due(courses, now = Date.now()) {
    return courses.flatMap((c) =>
      Courses.areas(c).flatMap((area) =>
        area.lessons
          .filter((t) => Courses.done(c, t.id))
          .map((t) => ({
            course: c.id,
            path: area.source,
            lesson: t.id,
            m: Memory.get(c, t.id),
          }))
          .filter((x) => Memory.due(x.m, now))
          .map(({ m, ...x }) => ({ ...x, recall: Memory.recall(m, now) })),
      ),
    );
  }
  // More can be due than fits into a day, for example after a holiday. Then the
  // ideas that are still there come first. They can be kept with little effort,
  // while a forgotten one costs the same tomorrow. In a simulation over 200
  // learners this kept more than starting with the weakest.
  const choose = (rows, room) =>
    [...rows].sort((a, b) => b.recall - a.recall).slice(0, room);
  // Neighbours come from different courses or paths, so one answer does not
  // give away the next. Mixing unrelated subjects by itself has no reliable effect.
  function mix(rows) {
    const rest = [...rows],
      out = [];
    while (rest.length) {
      const last = out.at(-1);
      let at = rest.findIndex((x) => x.course !== last?.course);
      if (at < 0) at = rest.findIndex((x) => x.path !== last?.path);
      out.push(...rest.splice(Math.max(0, at), 1));
    }
    return out;
  }
  // The course somebody worked on last goes on first.
  function lastSeen(c) {
    let t = 0;
    for (const list of Object.values(c.evidence || {}))
      for (const e of list) if (e.time > t) t = e.time;
    return t;
  }
  function next(courses) {
    const open = courses
      .map((c) => ({ c, t: Courses.next(c) }))
      .filter((x) => x.t);
    open.sort((a, b) => lastSeen(b.c) - lastSeen(a.c));
    return open[0] && { course: open[0].c.id, lesson: open[0].t.id };
  }
  // What was already done today, from the evidence in the courses.
  function done(courses, now = Date.now()) {
    const from = today(now),
      recalls = new Set(),
      lessons = new Set();
    for (const c of courses)
      for (const [id, list] of Object.entries(c.evidence || {}))
        for (const e of list) {
          if (e.time < from || e.time > now) continue;
          if (e.type === "recall" && e.q !== "taught")
            recalls.add(c.id + "/" + id);
          else if (e.type === "quiz" && e.result) lessons.add(c.id + "/" + id);
        }
    return { recalls: recalls.size, lessons: lessons.size };
  }
  function plan(courses, now = Date.now(), minutes = 10) {
    const all = due(courses, now),
      room = Math.max(4, Math.round((minutes * 60 * 0.6) / RECALL)),
      was = done(courses, now),
      recalls = mix(choose(all, Math.max(0, room - was.recalls))),
      lesson = was.lessons ? null : next(courses),
      found =
        lesson &&
        Courses.find(
          courses.find((c) => c.id === lesson.course),
          lesson.lesson,
        ).lesson;
    return {
      recalls,
      lesson,
      more: lesson ? null : next(courses),
      waiting: all.length - recalls.length,
      done: was,
      minutes: Math.max(
        1,
        Math.round((recalls.length * RECALL) / 60) +
          (found ? Lesson.minutes(found) : 0),
      ),
      // The picture shows the whole day, what is done and what is left.
      items: [
        ...Array(was.recalls).fill({ kind: "recall" }),
        ...Array(was.lessons).fill({ kind: "lesson" }),
        ...recalls.map(() => ({ kind: "recall" })),
        ...(lesson ? [{ kind: "lesson" }] : []),
      ],
      finished: !recalls.length && !lesson && was.recalls + was.lessons > 0,
    };
  }
  // When the next recall is due, so a finished day can say when to come back.
  function upcoming(courses, now = Date.now()) {
    const days = new Map();
    for (const c of courses)
      for (const t of Courses.lessons(c)) {
        const m = Courses.done(c, t.id) && Memory.get(c, t.id);
        if (!m || m.due <= now) continue;
        const d = Math.round((Memory.morning(m.due, 0) - today(now)) / DAY);
        days.set(d, (days.get(d) || 0) + 1);
      }
    const first = Math.min(...days.keys());
    return days.size ? { days: first, count: days.get(first) } : null;
  }

  // --- rhythm ---------------------------------------------------------------------------
  // A week counts when enough days had some learning in them. Rest days are part
  // of the plan, so a single missed day never destroys anything.
  function rhythm(courses, goal = 4, now = Date.now()) {
    const active = new Set();
    for (const c of courses)
      for (const [day, a] of Object.entries(c.activity || {}))
        if (a?.items?.length) active.add(day);
    const base = new Date(today(now)),
      monday = new Date(base);
    monday.setHours(12, 0, 0, 0);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const shift = (d, n) => {
      const x = new Date(d);
      x.setDate(x.getDate() + n);
      return x;
    };
    const week = [...Array(7).keys()].map((i) => {
      const d = shift(monday, i);
      return {
        on: active.has(Journey.day(d)),
        now: Journey.day(d) === Journey.day(base),
        date: d,
      };
    });
    const count = (start) =>
      [...Array(7).keys()].filter((i) =>
        active.has(Journey.day(shift(start, i))),
      ).length;
    let weeks = count(monday) >= goal ? 1 : 0;
    for (let i = 1; count(shift(monday, -7 * i)) >= goal; i++) weeks++;
    return { week, days: week.filter((d) => d.on).length, goal, weeks };
  }
  return { due, choose, mix, next, done, plan, upcoming, rhythm };
})();
