// All courses and what the learner did with them. No drawing happens here.
// Courses are plain data inside `state.courses`. Every field an earlier version
// wrote is still read, and everything new is an addition it can ignore.
window.Courses = (() => {
  const bundled = new Map();
  for (const { manifest, files, names = [] } of window.bundledCourses || [])
    bundled.set(manifest.id, { ...unpack(manifest, files), names });
  // Lesson ids come from the path and the position. They must never change,
  // because progress is stored under them.
  function unpack(manifest, files) {
    const seen = new Map();
    const areas = manifest.paths.map((path) => {
      const file = files[path.file];
      const lessons = file.lessons.map((row, i) => ({
        ...(row.steps ? Lesson.classic(row.steps) : {}),
        ...row,
        id: row.id || path.id + "-" + (i + 1),
        ...(row.intro
          ? { body: [row.intro, row.explanation, row.example] }
          : {}),
        scene: window.Scenes?.valid(row.scene) ? row.scene : undefined,
      }));
      const parent = seen.get(file.buildsOn) || "";
      for (const t of lessons) seen.set(t.name, t.id);
      const { lessons: _, buildsOn, ...rest } = file;
      return { ...rest, lessons, source: path.id, credit: path.title, parent };
    });
    return {
      id: manifest.id,
      name: manifest.name,
      about: manifest.about,
      credit: manifest.credit,
      areas,
      // Earlier versions only know the first two bundled courses.
      embed: !!manifest.embed,
    };
  }
  const start = (id) => {
    const b = bundled.get(id);
    return {
      id,
      name: b.name,
      pages: [],
      done: [],
      ...(b.embed ? { areas: b.areas } : {}),
    };
  };
  const first = "learning",
    lab = "iris";
  // Before courses existed there was only the flower lab with its own counter.
  const fresh = () =>
    state.step
      ? [{ ...start(lab), done: state.step === 2 ? ["neighbors"] : [] }]
      : [first, "sample-v1"].filter((id) => bundled.has(id)).map(start);
  // A course that comes with the app has its name in the language of the app, also
  // if it was started in another one. A name the learner gave stays.
  const named = new WeakMap();
  function name(c) {
    const b = bundled.get(c.id);
    if (!b || c.name === b.name || !b.names.includes(c.name)) return c;
    if (!named.has(c)) named.set(c, { ...c, name: b.name });
    return named.get(c);
  }
  const all = () => (state?.courses ?? fresh()).map(name);
  const get = (id) => all().find((c) => c.id === id);
  // Bundled lessons stay as they are. A rewritten one is kept beside them.
  const rewritten = (c, list) => {
    if (!c.rewrites) return list;
    return list.map((a) =>
      a.lessons.some((t) => c.rewrites[t.id])
        ? { ...a, lessons: a.lessons.map((t) => c.rewrites[t.id] || t) }
        : a,
    );
  };
  const areas = (c) => {
    const b = bundled.get(c.id);
    if (!b) return c.areas || [];
    const own = new Set(b.areas.map((a) => a.source));
    return [
      ...rewritten(c, b.areas),
      ...(c.areas || []).filter((a) => !own.has(a.source)),
    ];
  };
  const lessons = (c) => areas(c).flatMap((a) => a.lessons);
  function find(c, id) {
    for (const area of areas(c)) {
      const index = area.lessons.findIndex((t) => t.id === id);
      if (index >= 0) return { area, index, lesson: area.lessons[index] };
    }
    return null;
  }
  const listeners = new Set();
  const LIMIT = 8000000,
    size = (list) => new Blob([JSON.stringify(list)]).size;
  // Is there space for another lesson?
  const room = () => size(all()) < LIMIT - 60000;
  function save(list, commit = true) {
    if (size(list) > LIMIT)
      throw Error("Your courses are full. Delete one you no longer need.");
    const previous = state.courses;
    state.courses = list;
    try {
      if (commit) persist();
    } catch (error) {
      state.courses = previous;
      throw error;
    }
    for (const fn of listeners) fn();
  }
  function update(id, fn) {
    const c = get(id);
    if (!c) throw Error("This course is no longer here.");
    const next = fn(c);
    if (next !== c) save(all().map((x) => (x.id === id ? next : x)));
    return next;
  }
  function add(course) {
    const c = { id: crypto.randomUUID(), pages: [], done: [], ...course };
    save([...all(), c]);
    return c;
  }
  const remove = (id) => save(all().filter((c) => c.id !== id));
  const open = (id) => {
    if (!get(id)) save([...all(), start(id)]);
    return get(id);
  };
  // Examples that are not in the list, because it is an older profile or the
  // learner deleted them.
  const examples = () =>
    [...bundled.values()].filter((b) => b.id !== lab && !get(b.id));

  const done = (c, id) => c.done.includes(id);
  function status(c, t, now = Date.now()) {
    if (!done(c, t.id)) return "ahead";
    return Memory.due(Memory.get(c, t.id), now) ? "due" : "known";
  }
  // The first open lesson whose prerequisites in this course are learned. Falls
  // back to plain order, so an odd prerequisite can never lock a course.
  function next(c) {
    const open = lessons(c).filter((t) => !done(c, t.id));
    const names = new Map();
    for (const t of lessons(c))
      for (const name of [t.concept, t.name])
        if (name && !names.has(Journey.key(name)))
          names.set(Journey.key(name), t);
    return (
      open.find((t) =>
        (t.requires || []).every((need) => {
          const before = names.get(Journey.key(need));
          return !before || before.id === t.id || done(c, before.id);
        }),
      ) || open[0]
    );
  }
  function due(c, now = Date.now()) {
    return lessons(c).filter(
      (t) => done(c, t.id) && Memory.due(Memory.get(c, t.id), now),
    );
  }
  const graph = () => Journey.index(all(), lessons);
  let selected = null;
  const current = () => get(selected);
  const select = (id) => (selected = id);
  return {
    all,
    get,
    areas,
    lessons,
    find,
    save,
    update,
    add,
    remove,
    open,
    examples,
    done,
    status,
    next,
    due,
    graph,
    current,
    select,
    onChange: (fn) => listeners.add(fn),
    room,
    bundled: (id) => bundled.get(id),
    lab,
  };
})();

// The notebook, the whiteboard, the assignments and the question about a
// passage were written against this interface.
window.courseMap = {
  current: () => Courses.current(),
  hasCourse: (id) => !!Courses.get(id),
  refresh: () => App.redraw(),
  patch: (fn) => Courses.update(Courses.current()?.id, fn),
  returnToCourse: (id) => Courses.get(id) && App.go("course", { id }),
  outline: () => (Courses.current() ? Courses.lessons(Courses.current()) : []),
  knowledge: () => Courses.graph(),
  profile: () =>
    Courses.current()
      ? Journey.context(Courses.current(), Courses.graph())
      : {},
  assigned: (id) => Courses.all().some((c) => c.pages.some((p) => p.id === id)),
  add: (page) =>
    Courses.update(Courses.current()?.id, (c) => ({
      ...c,
      pages: [...c.pages, page],
    })),
  linkConcepts(root, topic) {
    const c = Courses.current();
    if (!c) return;
    window.linkConcepts(root, topic, [
      { name: c.name, local: true, lessons: Courses.lessons(c) },
      ...Courses.all()
        .filter((other) => other.id !== c.id)
        .map((other) => ({
          name: other.name,
          lessons: Courses.lessons(other),
        })),
    ]);
  },
};
