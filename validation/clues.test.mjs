import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./page.mjs";
await load("words", "clues");

const clues = (n) =>
    Array.from({ length: n }, (_, i) => ({
      look: "Look " + i,
      shows: "It shows " + i,
    })),
  made = (against, n = 5) => ({
    title: "T",
    story: "S",
    question: "Q",
    ending: "E",
    clues: clues(n),
    answers: against.map((a, i) => ({ text: "A" + i, why: "W", against: a })),
  }),
  // As the app keeps it, clues count from 0.
  kept = (against, n = 5) => made(against, n);

test("a case has to be playable", () => {
  assert.deepEqual(Clues.problems(made([[], [1, 3], [1], [2]])), []);
  assert.match(Clues.problems(made([[], [1], [1], [1]]))[0], /One single clue/);
  assert.match(Clues.problems(made([[], [], [1], [2]]))[0], /2 answers/);
  assert.match(Clues.problems(made([[3], [1], [1], [2]]))[0], /Every answer/);
  assert.match(
    Clues.problems(made([[], [1], [2], [3], [4]]))[0],
    /It takes 4 clues/,
  );
  assert.match(
    Clues.problems(made([[], [1], [1], [2]], 7)).at(-1),
    /5 clues rule nothing out/,
  );
  assert.match(
    Clues.problems(made([[], [9], [1], [2]]))[0],
    /numbers of clues/,
  );
  for (const x of [null, {}, { clues: 3 }, { answers: [null] }])
    assert.ok(Clues.problems(x).length);
});
test("the shortest way and one look more", () => {
  const x = kept([[], [0, 2], [0], [1]]);
  assert.deepEqual(Clues.shortest(x), [0, 1]);
  assert.equal(Clues.looks(x), 3);
  assert.equal(Clues.right(x), 0);
  assert.deepEqual(Clues.open(x, [0]), [0, 3]);
});
test("an accusation counts for what is on the table", () => {
  const x = kept([[], [0, 2], [0], [1]]);
  assert.equal(Clues.verdict(x, [0, 1], 0).kind, "proven");
  assert.equal(Clues.verdict(x, [0], 0).kind, "lucky");
  assert.deepEqual(Clues.verdict(x, [2], 1), {
    kind: "seen",
    left: [0, 2, 3],
    clue: 2,
  });
  assert.deepEqual(Clues.verdict(x, [2], 3), {
    kind: "unseen",
    left: [0, 2, 3],
    clue: 1,
  });
});
test("a second reader has to see it the same way", () => {
  const x = kept([[], [0, 2], [0], [1]]);
  assert.deepEqual(Clues.doubts(x, [[], [0], [0, 3], [1]]), []);
  // Only what both of them found is left.
  assert.deepEqual(
    Clues.agree(x, [[], [0], [0, 3], [1]]).answers.map((a) => a.against),
    [[], [0], [0], [1]],
  );
  assert.match(Clues.doubts(x, [[3], [0], [0], [1]])[0], /clue 4 speaks/);
  assert.match(Clues.doubts(x, [[], [0], [0], []])[0], /answer 4 is still/);
});
test("shuffling changes the places and nothing else", () => {
  const x = kept([[], [0, 2], [0], [1]]);
  let n = 0;
  const y = Clues.shuffled(x, () => ((n += 0.37), n % 1));
  assert.notDeepEqual(y.clues, x.clues);
  const read = (z) =>
    Object.fromEntries(
      z.answers.map((a) => [
        a.text,
        a.against.map((i) => z.clues[i].look).sort(),
      ]),
    );
  assert.deepEqual(read(y), read(x));
});
