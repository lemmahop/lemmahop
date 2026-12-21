// Pip's position tracks completed work. Wing beats only indicate activity.
window.createFlight = (dialog, job) => {
  const panel = dialog.querySelector("#flight");
  const owl = panel.querySelector("canvas");
  const bar = panel.querySelector("progress");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let frame, timer, startTime, structured;
  function animate(t = 0) {
    cancelAnimationFrame(frame);
    if (
      !timer ||
      !dialog.open ||
      !dialog.hasAttribute("data-flight") ||
      document.hidden
    )
      return;
    const ctx = owl.getContext("2d");
    ctx.clearRect(0, 0, 180, 120);
    drawPip(
      ctx,
      90,
      60 + (motion.matches ? 0 : 6 * Math.sin(t / 430)),
      2,
      motion.matches ? 0 : t,
    );
    if (!motion.matches) frame = requestAnimationFrame(animate);
  }
  motion.addEventListener("change", () => animate());
  document.addEventListener("visibilitychange", () => animate());
  function clock() {
    const s = Math.floor((Date.now() - startTime) / 1000);
    panel.querySelector("time").textContent =
      Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }
  function stop() {
    delete dialog.dataset.flight;
    clearInterval(timer);
    timer = null;
    cancelAnimationFrame(frame);
  }
  function note(msg) {
    if (!structured) panel.querySelector("h2").textContent = msg;
  }
  function start(msg) {
    stop();
    clearPaths();
    dialog.dataset.flight = "";
    dialog.scrollTop = 0;
    structured = false;
    startTime = Date.now();
    clock();
    timer = setInterval(clock, 1000);
    panel.querySelector("small").textContent = "Course tutor";
    note(msg);
    bar.removeAttribute("value");
    panel.querySelector(".sky").style.setProperty("--distance", "0%");
    job.textContent = msg;
    animate();
  }
  function step(phase, name, index, total, done = index, max = total) {
    structured = true;
    const label = phase + " " + (index + 1) + " of " + total;
    panel.querySelector("small").textContent = label;
    panel.querySelector("h2").textContent = name;
    bar.max = max;
    bar.value = done;
    panel
      .querySelector(".sky")
      .style.setProperty("--distance", (100 * done) / max + "%");
    job.textContent = phase.split(" ")[0] + " " + (index + 1) + "/" + total;
    job.title = label + " · " + name + " · Show progress";
  }
  // Keep the open lesson independent of progress updates and the final preview.
  const available = panel.querySelector("#readyPaths");
  const reader = document.createElement("dialog");
  reader.id = "draftLesson";
  reader.setAttribute("closedby", "closerequest");
  reader.setAttribute("aria-label", "Study draft lessons");
  document.body.append(reader);
  function clearPaths() {
    available.replaceChildren();
    delete job.dataset.ready;
    reader.close();
    reader.replaceChildren();
  }
  // Break dense prose only at sentence boundaries. Leave math delimiters intact.
  function readingParagraphs(text) {
    if (text.length < 500 || !Intl.Segmenter || /[$\\]/.test(text))
      return [text];
    const sentences = new Intl.Segmenter(undefined, {
      granularity: "sentence",
    });
    const paragraphs = [];
    let current = "";
    for (const { segment, index } of sentences.segment(text)) {
      if (current.length >= 260 && text.length - index >= 140) {
        paragraphs.push(current);
        current = "";
      }
      current += segment;
    }
    return [...paragraphs, current];
  }
  function publish(path, passed, foreground = true, automatic = false) {
    if (foreground) {
      job.dataset.ready = " · " + (available.childElementCount + 1) + " ready";
      const open = document.createElement("button");
      open.textContent = "Study · " + path.name + " →";
      open.onclick = () => studyPath();
      available.append(open);
    }
    function studyPath(index = 0) {
      const close = document.createElement("button");
      close.textContent = "← Back";
      const toolbar = document.createElement("div");
      toolbar.className = "readerBar";
      const counter = document.createElement("span");
      close.onclick = () => reader.close();
      const title = document.createElement("strong");
      title.textContent = path.name;
      toolbar.append(close, title, counter);
      const intro = document.createElement("p");
      showMath(intro, path.intro);
      const info = document.createElement("small");
      info.textContent = path.audit?.after?.length
        ? "The reviewer flagged this draft. Check the preview before adding it."
        : automatic
          ? "Your progress saves with the course."
          : "Draft progress stays on this device until you add the paths.";
      const lesson = document.createElement("div");
      lesson.className = "readerPage";
      reader.replaceChildren(toolbar, lesson);
      function study(i) {
        const t = path.lessons[i];
        const heading = document.createElement("h3");
        counter.textContent = i + 1 + " / " + path.lessons.length;
        heading.tabIndex = -1;
        heading.textContent = t.name;
        lesson.replaceChildren(heading);
        Travel.attachAnswers(lesson, t);
        if (i === 0 && path.intro) lesson.append(intro.cloneNode(true));
        for (const [part, text] of t.body.entries()) {
          if (part === 2) {
            const label = document.createElement("small");
            label.textContent = "Worked example";
            lesson.append(label);
          }
          for (const paragraph of readingParagraphs(text)) {
            const p = document.createElement("p");
            showMath(p, paragraph);
            lesson.append(p);
          }
        }
        courseMap.linkConcepts(lesson, t);
        lessonExtras(t, lesson);
        const question = document.createElement("p");
        showMath(question, t.question);
        question.className = "readerQuestion";
        lesson.append(question, info);
        const feedback = document.createElement("p");
        feedback.setAttribute("role", "status");
        if (t.choices) {
          const choices = document.createElement("div");
          for (const j of Teaching.order(t)) {
            const button = document.createElement("button");
            showMath(button, t.choices[j]);
            button.dataset.choice = String(j);
            button.onclick = () => {
              if (j === t.correct) {
                passed.add(t.id);
                try {
                  passed.persist?.();
                } catch {
                  info.textContent =
                    "Storage is full. This checkmark may be lost on restart.";
                }
                Teaching.celebrate(button);
                feedback.className = "quizWhy";
                showMath(feedback, "✓ " + (t.why || "Correct"));
                next.focus({ preventScroll: true });
                feedback.scrollIntoView({ block: "nearest", behavior: motion.matches ? "instant" : "smooth" });
              } else
                showMath(feedback, t.errors?.[j] || t.hint || "Try again.");
            };
            choices.append(button);
          }
          lesson.append(choices);
          if (passed.has(t.id)) {
            choices.hidden = true;
            showMath(feedback, "✓ " + (t.why || "Correct"));
          }
        }
        lesson.append(feedback);
        const next = document.createElement("button");
        next.className = "primary";
        next.textContent =
          i + 1 < path.lessons.length ? "Next lesson →" : "Back to paths";
        next.onclick = () => {
          if (i + 1 === path.lessons.length) return reader.close();
          study(i + 1);
          reader.scrollTop = 0;
          lesson.firstElementChild.focus({ preventScroll: true });
        };
        lesson.append(next);
      }
      study(index);
      reader.showModal();
      lesson.firstElementChild.focus({ preventScroll: true });
      reader.scrollTop = 0;
    }
    return studyPath;
  }
  function finishReading() {
    if (reader.open)
      return new Promise((resolve) =>
        reader.addEventListener("close", resolve, { once: true }),
      );
  }
  return { start, note, step, stop, animate, publish, finishReading };
};
