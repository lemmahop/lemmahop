// The end of a path: explain it to Lemma. Each hidden key point is a stone in
// the brook. Lemma can only hop on when a point was explained well.
(() => {
  const page = $("#teach"),
    canvas = h("canvas", { role: "img" }),
    scene = h("div.hero", { style: "height:230px" }, canvas),
    said = h("div#talk", {
      role: "log",
      "aria-live": "polite",
      style: "padding:18px 0",
    }),
    area = h("textarea", {
      rows: 3,
      maxLength: 3000,
      "aria-label": "Your explanation",
      placeholder: "Explain it in your own words",
    }),
    go = h("button.primary", "Tell Lemma ", h("kbd", "↵")),
    end = h("button", "That is all I know"),
    box = h("div.answerBox", area),
    controls = h("div.actions", { style: "margin-top:12px" }, go, end);
  page.append(h("div.column", scene, said, box, controls));
  let run = null,
    brook = null;
  // The points come from the questions a lesson ends with, so they exist for
  // every lesson, also for those written by earlier versions.
  function gather(c, area) {
    const points = [];
    for (const t of area.lessons.filter((t) => Courses.done(c, t.id))) {
      const last = Lesson.cards(t).find((s) => s.kind === "explain");
      if (last)
        points.push({
          lesson: t.id,
          name: t.name,
          ask: last.prompt,
          point: last.answer,
        });
    }
    return points.slice(0, 7);
  }
  function draw(before) {
    brook ??= Brook.create(canvas);
    const done = run.points.filter((p) => p.hit).length;
    brook.show(
      {
        items: run.points.map(() => ({ kind: "lesson" })),
        done,
        theme: Theme.light(),
      },
      before,
    );
    canvas.setAttribute(
      "aria-label",
      `Lemma has crossed ${done} of ${run.points.length} stones`,
    );
  }
  function say(who, text) {
    const row =
      who === "lemma"
        ? h(
            "div",
            { style: "display:flex;gap:10px;align-items:flex-start" },
            Pip.portrait("lemma", 40),
            h("div.prose", Blocks.prose(text)),
          )
        : math("div.me", text);
    said.append(row);
    row.scrollIntoView({ block: "nearest", behavior: "smooth" });
    return row;
  }
  const wait = () => {
    const row = h(
      "div",
      { style: "display:flex;gap:10px" },
      Pip.portrait("lemma", 40),
      h("span.thinking", h("i"), h("i"), h("i")),
    );
    said.append(row);
    row.scrollIntoView({ block: "nearest" });
    return row;
  };
  function show(data) {
    if (!data) return place();
    Courses.select(data.course);
    const c = Courses.get(data.course),
      path = Courses.areas(c).find((a) => a.source === data.path);
    run = {
      course: c.id,
      path,
      points: gather(c, path),
      turns: [],
      step: 0,
      busy: false,
      over: false,
    };
    said.replaceChildren();
    box.hidden = controls.hidden = false;
    area.value = "";
    area.disabled = go.disabled = end.disabled = false;
    if (!box.querySelector("button")) Pip.microphone(area, box);
    draw();
    const first = Tutor.ready()
      ? `Hi! I heard you know something about “${path.name}”. I have no idea what that is. Can you explain it to me from the start?`
      : run.points[0]?.ask;
    run.turns.push({ lemma: first });
    say("lemma", first);
    area.focus({ preventScroll: true });
    return place();
  }
  const place = () =>
    run && {
      title: "Explain it to Lemma",
      over: run.path.name,
      back: () => App.go("course", { id: run.course }),
    };
  async function tell() {
    const text = area.value.trim();
    if (!text || run.busy || run.over) return;
    const mine = run;
    area.value = "";
    say("me", text);
    run.turns.push({ learner: text });
    if (!Tutor.ready()) return alone(text);
    run.busy = go.disabled = true;
    const row = wait();
    try {
      const r = await Tutor.json(
        {
          ...Prompts.lemma({
            topic: run.path.name,
            points: run.points.map((p) => p.point),
            turns: run.turns,
          }),
          title: "Lemma",
        },
        (v) =>
          Array.isArray(v?.covered) &&
          v.covered.length === mine.points.length &&
          v.say
            ? []
            : ["Return one boolean per hidden point and what you say."],
      );
      if (mine !== run) return;
      row.remove();
      const before = run.points.filter((p) => p.hit).length;
      run.points.forEach((p, i) => (p.hit ||= r.covered[i]));
      run.turns.push({ lemma: r.say });
      say("lemma", r.say);
      if (run.points.filter((p) => p.hit).length > before) draw(before);
      if (run.points.every((p) => p.hit))
        setTimeout(() => mine === run && review(), 900);
    } catch (e) {
      row.remove();
      run.turns.pop();
      area.value = text;
      said.append(h("div.notice", Tutor.explainError(e)));
    } finally {
      mine.busy = false;
      go.disabled = false;
      area.focus({ preventScroll: true });
    }
  }
  // Without a tutor Lemma asks the prepared questions and the learner compares.
  function alone() {
    const p = run.points[run.step],
      before = run.points.filter((x) => x.hit).length;
    const card = h(
      "div.feedback.plain",
      h("span.mark", "→"),
      h(
        "div",
        h("strong", "What a complete explanation says"),
        Blocks.prose(p.point),
        h(
          "div.actions",
          { style: "margin-top:10px" },
          ["I said that", "Part of it", "Not really"].map((label, i) =>
            h(
              "button",
              {
                onclick() {
                  p.hit = i === 0;
                  card.querySelector(".actions").remove();
                  if (p.hit) draw(before);
                  run.step++;
                  const next = run.points[run.step];
                  area.disabled = go.disabled = false;
                  if (!next) return review();
                  run.turns.push({ lemma: next.ask });
                  say("lemma", next.ask);
                  area.focus({ preventScroll: true });
                },
              },
              label,
            ),
          ),
        ),
      ),
    );
    area.disabled = go.disabled = true;
    said.append(card);
    card.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  async function review() {
    if (run.over || run.busy) return;
    run.over = true;
    const mine = run;
    box.hidden = controls.hidden = true;
    let result = null;
    if (Tutor.ready() && run.turns.some((t) => t.learner)) {
      const row = wait();
      try {
        result = await Tutor.json(
          {
            ...Prompts.lemmaReview({
              topic: run.path.name,
              points: run.points.map((p) => p.point),
              turns: run.turns,
            }),
            title: "Review of an explanation",
          },
          (v) =>
            Array.isArray(v?.points) && v.points.length === mine.points.length
              ? []
              : ["Return one rating per key point."],
        );
      } catch {}
      row.remove();
      if (mine !== run) return;
      if (result)
        run.points.forEach(
          (p, i) => (
            (p.hit = result.points[i] === "yes"),
            (p.partly = result.points[i] === "partly")
          ),
        );
    }
    const n = run.points.filter((p) => p.hit).length,
      all = run.points.length;
    draw();
    Courses.update(run.course, (c) => {
      let next = {
        ...c,
        taught: {
          ...c.taught,
          [run.path.source]: { time: Date.now(), points: n, of: all },
        },
      };
      // An explained idea counts as recalled. A gap brings the idea back sooner.
      for (const p of run.points)
        if (p.hit)
          next = Journey.record(
            Memory.rate(next, p.lesson, Memory.GOOD),
            p.lesson,
            true,
            "recall",
            undefined,
            undefined,
            { g: 3, q: "taught" },
          );
      if (result?.misconception) {
        const gap = run.points.find((p) => !p.hit);
        if (gap)
          next = Journey.record(
            next,
            gap.lesson,
            false,
            "studio",
            undefined,
            result.misconception,
          );
      }
      return next;
    });
    const card = h(
      "div.finish.enter",
      h(
        "h2",
        n === all
          ? "Lemma is across"
          : n
            ? `Lemma made it over ${n} of ${all} stones`
            : "Lemma is still on the bank",
      ),
      result?.next && h("p", result.next),
      h(
        "ul.points",
        { style: "width:100%;text-align:left" },
        run.points.map((p) =>
          h(
            "li",
            { data: { hit: p.hit ? "yes" : "no" } },
            h("span.mark", p.hit ? "✓" : p.partly ? "◐" : "○"),
            h(
              "div",
              math("strong", p.name),
              p.hit
                ? null
                : h(
                    "div",
                    Blocks.prose(p.point),
                    h(
                      "button.link",
                      {
                        onclick: () =>
                          App.go("lesson", {
                            course: run.course,
                            lesson: p.lesson,
                            read: true,
                          }),
                      },
                      "Read it again",
                    ),
                  ),
            ),
          ),
        ),
      ),
      h(
        "div.actions",
        h(
          "button.primary",
          { onclick: () => App.go("course", { id: run.course }) },
          "Back to the map",
        ),
        h(
          "button",
          {
            onclick: () => show({ course: run.course, path: run.path.source }),
          },
          "Explain it again",
        ),
      ),
    );
    said.append(card);
    card.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  go.onclick = tell;
  end.onclick = review;
  area.onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      tell();
    }
  };
  App.register("teach", {
    show,
    hide: () => (run = run && { ...run, over: true }),
  });
})();
