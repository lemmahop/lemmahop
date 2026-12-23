// The end of a path: explain it to Lemma. Each hidden key point is a stone in
// the brook. Lemma can only hop on when the main idea of a point came across.
// She asks about one point twice at most, and Pip explains what is still wrong. The names of the open ones show up
// after a while, because nobody can guess what a summary was meant to contain.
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
    end = h("button"),
    topics = h("div#topics", { hidden: true }),
    hint = h("button.quiet", "Give me a hint"),
    box = h("div.answerBox", area),
    controls = h("div.actions", { style: "margin-top:12px" }, go, end, hint);
  page.append(h("div.column", scene, said, topics, box, controls));
  const ASKED = 2, // questions about one point before Lemma lets it go
    SHOWN = 3; // messages before the open topics are named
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
      tr`Lemma has crossed ${done} of ${run.points.length} stones`,
    );
  }
  // The topics Lemma has heard about and those she still waits for. A tap asks
  // about one of them directly.
  function hints(on = run.hints) {
    run.hints = on;
    topics.hidden = !on;
    hint.hidden = on || !Tutor.ready();
    end.textContent = tr(
      on || !Tutor.ready() ? "Finish" : "That is all I know",
    );
    if (!on) return;
    const open = run.points.filter((p) => !p.hit).length;
    topics.replaceChildren(
      h(
        "small",
        open
          ? "Lemma would still like to hear about the open topics. One or two sentences each are enough."
          : "Lemma has heard about everything.",
      ),
      h(
        "div.actions",
        run.points.map((p) =>
          p.hit
            ? h("span.chip.known", "✓ ", math("span", p.name))
            : h("button.chip", { onclick: () => ask(p) }, math("span", p.name)),
        ),
      ),
    );
  }
  function ask(p) {
    if (run.busy || run.over) return;
    // One more follow-up is fine, since the learner chose the topic.
    p.asked = ASKED - 1;
    run.turns.push({ lemma: p.ask });
    say("lemma", p.ask);
    area.focus({ preventScroll: true });
  }
  // Kept with the course, so a conversation can be continued and read later.
  function keep(over = false) {
    const { course, path, points, turns } = run;
    Courses.update(course, (c) => ({
      ...c,
      talks: {
        ...c.talks,
        [path.source]: {
          time: Date.now(),
          turns: turns.slice(-40),
          hit: points.filter((p) => p.hit).map((p) => p.lesson),
          asked: Object.fromEntries(
            points.filter((p) => p.asked).map((p) => [p.lesson, p.asked]),
          ),
          over,
        },
      },
    }));
  }
  const speaker = (turn) => Object.keys(turn)[0];
  function transcript(turns) {
    const names = { lemma: "Lemma", learner: "You", pip: "Pip" };
    const copy = h("button.link", "Copy");
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(
          turns
            .map((t) => names[speaker(t)] + ": " + t[speaker(t)])
            .join("\n\n"),
        );
        copy.textContent = tr("Copied");
      } catch {
        copy.textContent = tr("Select the text to copy");
      }
    };
    return h(
      "details.lastTalk",
      h("summary", "Your last conversation"),
      turns.map((t) =>
        h(
          "p",
          h("strong", names[speaker(t)] + ": "),
          math("span", t[speaker(t)]),
        ),
      ),
      copy,
    );
  }
  function say(who, text) {
    const row =
      who === "pip"
        ? h(
            "div.feedback.plain.pipSays",
            Pip.portrait("pip", 32),
            h("div.prose", Blocks.prose(text)),
          )
        : who === "lemma"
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
      hints: false,
    };
    const last = c.talks?.[path.source],
      again = Tutor.ready() && last && !last.over && !data.fresh;
    if (again) {
      run.turns = [...last.turns];
      for (const p of run.points) {
        p.hit = last.hit.includes(p.lesson);
        p.asked = last.asked?.[p.lesson] || 0;
      }
    }
    said.replaceChildren();
    box.hidden = controls.hidden = false;
    area.value = "";
    area.disabled = go.disabled = end.disabled = false;
    if (!box.querySelector("button")) Pip.microphone(area, box);
    draw();
    if (again) {
      said.append(
        h(
          "small",
          "You continue where you left off. ",
          h(
            "button.link",
            {
              onclick: () =>
                show({ course: c.id, path: path.source, fresh: true }),
            },
            "Start over",
          ),
        ),
      );
      for (const t of run.turns)
        say(speaker(t) === "learner" ? "me" : speaker(t), t[speaker(t)]);
      hints(true);
      if (run.points.every((p) => p.hit)) review();
      return place();
    }
    if (last?.turns?.length) said.append(transcript(last.turns));
    hints(false);
    const first = Tutor.ready()
      ? tr`Hi! I heard you know something about “${path.name}”. I have no idea what that is. Can you explain it to me from the start?`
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
    // What she has asked about often enough. If nothing else is left, she stops.
    const numbers = run.points.map((_, i) => i + 1),
      open = (times) =>
        numbers.filter(
          (n) => !run.points[n - 1].hit && run.points[n - 1].asked >= times,
        ),
      letGo = open(ASKED);
    try {
      const r = await Tutor.json(
        {
          ...Prompts.lemma({
            topic: run.path.name,
            points: run.points.map((p) => p.point),
            turns: run.turns,
            asked: open(1),
            letGo,
          }),
          title: "Lemma",
        },
        (v) =>
          !Array.isArray(v?.covered) ||
          v.covered.length !== mine.points.length ||
          !v.say
            ? ["Return one boolean per hidden point and what you say."]
            : letGo.includes(v.about)
              ? [
                  `You asked about point ${v.about} again, but it is in "let_go". Ask about another open point, or thank them and ask nothing if there is none.`,
                ]
              : [],
      );
      if (mine !== run) return;
      row.remove();
      const before = run.points.filter((p) => p.hit).length;
      run.points.forEach((p, i) => (p.hit ||= r.covered[i]));
      const target = run.points[r.about - 1];
      if (target && !target.hit) target.asked = (target.asked || 0) + 1;
      // Pip explains what is wrong. Lemma does not know any better.
      if (r.note?.trim()) {
        run.turns.push({ pip: r.note.trim() });
        say("pip", r.note.trim());
      }
      run.turns.push({ lemma: r.say });
      say("lemma", r.say);
      keep();
      hints(
        run.hints ||
          letGo.length > 0 ||
          run.turns.filter((t) => t.learner).length >= SHOWN,
      );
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
    box.hidden = controls.hidden = topics.hidden = true;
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
          (p, i) =>
            // A stone she already stands on is not taken away again.
            (
              (p.hit ||= result.points[i] === "yes"),
              (p.partly = !p.hit && result.points[i] === "partly")
            ),
        );
    }
    const n = run.points.filter((p) => p.hit).length,
      half = run.points.filter((p) => p.partly).length,
      all = run.points.length;
    draw();
    if (run.turns.some((t) => t.learner)) keep(true);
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
            Memory.rate(
              Placement.confirm(next, p.lesson),
              p.lesson,
              Memory.GOOD,
            ),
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
            ? tr`Lemma made it over ${n} of ${all} stones`
            : "Lemma is still on the bank",
      ),
      half > 0 &&
        h(
          "p",
          half === 1
            ? "One more was halfway there."
            : tr`${half} more were halfway there.`,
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
            onclick: () =>
              show({
                course: run.course,
                path: run.path.source,
                fresh: true,
              }),
          },
          "Explain it again",
        ),
      ),
    );
    said.append(card);
    card.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  go.onclick = tell;
  // Nobody should learn only afterwards what was missing.
  end.onclick = () => {
    if (run.busy) return;
    if (Tutor.ready() && !run.hints && run.points.some((p) => !p.hit)) {
      hints(true);
      return topics.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
    review();
  };
  hint.onclick = () => {
    hints(true);
    topics.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };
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
