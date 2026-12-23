// How well does the test for the starting point work? Simulated learners know the
// beginning of a course with some gaps. They sometimes slip and sometimes guess.
//   node validation/placement-simulation.mjs
import fs from "node:fs";
import vm from "node:vm";
globalThis.window = globalThis;
globalThis.state = {};
globalThis.App = { redraw() {} };
for (const name of [
  "words",
  "journey",
  "memory",
  "formula",
  "lesson",
  "courses",
  "placement",
])
  vm.runInThisContext(
    fs.readFileSync(new URL(`../ui/${name}.js`, import.meta.url), "utf8"),
  );
let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  RUNS = 1500;
const knowledge = { nothing: [0, 0], some: [0.2, 0.6], most: [0.7, 1] };
console.log(
  "| Lessons | Slip / guess | Knows | Questions | Known | Skipped rightly | Skipped wrongly |\n| --- | --- | --- | --- | --- | --- | --- |",
);
for (const size of [8, 15, 28])
  for (const [slip, guess] of [
    [0.1, 0.05],
    [0.2, 0.15],
  ])
    for (const [name, [low, high]] of Object.entries(knowledge)) {
      const sum = { asked: 0, known: 0, right: 0, wrong: 0 };
      for (let run = 0; run < RUNS; run++) {
        const list = [];
        for (let n = 1; n <= size; n++) {
          const any = () => 1 + Math.floor(random() * (n - 1)),
            needs = n > 1 ? [random() < 0.7 ? n - 1 : any()] : [];
          if (n > 1 && random() < 0.3) needs.push(any());
          list.push({ n, id: "" + n, needs: [...new Set(needs)] });
        }
        const edge = (low + (high - low) * random()) * size,
          knows = new Set(
            list.filter((t) => t.n <= edge && random() > 0.1).map((t) => t.n),
          );
        const questions = Placement.targets(list).map((lesson) => ({
          lesson,
          uses: [
            ...new Set([
              ...list[lesson - 1].needs.filter(() => random() < 0.8),
              ...(lesson > size / 2
                ? [1 + Math.floor(random() * (lesson - 1))]
                : []),
            ]),
          ],
        }));
        let state = Placement.begin(list),
          q;
        while ((q = Placement.pick(state, questions))) {
          const able = [q.lesson, ...q.uses].every((n) => knows.has(n));
          state = Placement.answer(
            state,
            q,
            random() < (able ? 1 - slip : guess),
          );
        }
        sum.asked += state.asked.length;
        sum.known += knows.size;
        for (const t of Placement.skippable(state))
          sum[knows.has(t.n) ? "right" : "wrong"]++;
      }
      const mean = (x) => (x / RUNS).toFixed(1);
      console.log(
        `| ${size} | ${slip * 100} % / ${guess * 100} % | ${name} | ${mean(sum.asked)} | ${mean(sum.known)} | ${mean(sum.right)} | ${mean(sum.wrong)} |`,
      );
    }
