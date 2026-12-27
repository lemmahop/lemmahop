// The rules of a case. Several explanations are possible, every clue speaks against
// some of them, and only a few clues may be looked at. All of it can be worked out,
// so the app knows whether a case is fair and whether an answer was proven.
import type { Case } from "./types.ts";

type Draft = Pick<Case, "title" | "story" | "question" | "clues" | "answers">;

const right = (x: Pick<Case, "answers">) =>
  x.answers.findIndex((a) => !a.against.length);
// Explanations that these clues leave open.
const open = (x: Pick<Case, "answers">, seen: number[]) =>
  x.answers.flatMap((a, i) =>
    a.against.some((n) => seen.includes(n)) ? [] : [i],
  );
// The smallest set of clues that leaves only one explanation.
function shortest(x: Pick<Case, "answers" | "clues">): number[] {
  const all = x.clues.map((_, i) => i);
  let best: number[] | null = null;
  const go = (from: number, taken: number[]) => {
    if (best && taken.length >= best.length) return;
    if (open(x, taken).length === 1) return void (best = taken);
    for (let i = from; i < all.length; i++) go(i + 1, [...taken, i]);
  };
  go(0, []);
  return best || all;
}
// One look more than it takes, so a single wrong idea about what to look at is fine.
const looks = (x: Pick<Case, "answers" | "clues">) =>
  Math.min(x.clues.length - 1, shortest(x).length + 1);

const text = (v: unknown, most: number) =>
  typeof v === "string" && !!v.trim() && v.length <= most;
// What has to be repaired before somebody can play it, said to its writer. Numbers of
// clues begin with one there.
function problems(v: any): string[] {
  const out: string[] = [];
  if (!text(v?.title, 90)) out.push("The title is missing or too long.");
  if (!text(v?.story, 1100)) out.push("The story is missing or too long.");
  if (!text(v?.question, 240)) out.push("The question is missing or too long.");
  if (!text(v?.ending, 1100)) out.push("The ending is missing or too long.");
  const clues = Array.isArray(v?.clues) ? v.clues : [],
    answers = Array.isArray(v?.answers) ? v.answers : [];
  if (clues.length < 5 || clues.length > 7)
    out.push("There have to be 5 to 7 clues.");
  if (answers.length < 4 || answers.length > 5)
    out.push("There have to be 4 or 5 answers.");
  clues.forEach((c: any, i: number) => {
    if (!text(c?.look, 120) || !text(c?.shows, 420))
      out.push(`Clue ${i + 1} needs a short "look" and what it "shows".`);
  });
  answers.forEach((a: any, i: number) => {
    if (!text(a?.text, 200) || !text(a?.why, 520))
      out.push(`Answer ${i + 1} needs a short "text" and a "why".`);
    if (
      !Array.isArray(a?.against) ||
      a.against.some(
        (n: unknown) => !Number.isInteger(n) || !clues[(n as number) - 1],
      )
    )
      out.push(`"against" of answer ${i + 1} has to list numbers of clues.`);
  });
  if (out.length) return out;
  return unfair({
    clues,
    answers: answers.map((a: any) => ({
      ...a,
      against: a.against.map((n: number) => n - 1),
    })),
  });
}
function unfair(x: Pick<Case, "answers" | "clues">, idleOnes = 2): string[] {
  const free = x.answers.filter((a) => !a.against.length).length;
  if (free !== 1)
    return [
      free
        ? `${free} answers have no clue against them. That may only be true for the right one, and every other needs a clue that rules it out.`
        : "Every answer has a clue against it. Nothing may speak against the right one.",
    ];
  const n = shortest(x).length,
    idle = x.clues.filter((_, i) =>
      x.answers.every((a) => !a.against.includes(i)),
    ).length;
  return [
    ...(n < 2
      ? [
          "One single clue rules out all wrong answers. Spread it over several, so that at least two clues are needed.",
        ]
      : []),
    ...(n > 3
      ? [
          `It takes ${n} clues to rule out all wrong answers. Three have to be enough.`,
        ]
      : []),
    ...(idle > idleOnes
      ? [`${idle} clues rule nothing out. At most two may lead nowhere.`]
      : []),
  ];
}
// A second reader has seen everything but not the solution. Only what both of them
// find speaks against an answer.
function agree<T extends Pick<Case, "answers" | "clues">>(
  x: T,
  read: number[][],
): T {
  return {
    ...x,
    answers: x.answers.map((a, i) => ({
      ...a,
      against: a.against.filter((n) => read[i]?.includes(n)),
    })),
  };
}
// Where the reader disagrees so much that the case does not work any more.
function doubts(x: Pick<Case, "answers" | "clues">, read: number[][]) {
  const at = right(x),
    out: string[] = [];
  if (read[at]?.length)
    out.push(
      `Somebody who did not know the solution found that clue ${read[at].map((n) => n + 1).join(" and ")} speaks against the right answer (${at + 1}). Change the clue or the answer, so that it fits.`,
    );
  x.answers.forEach((a, i) => {
    if (i !== at && !a.against.some((n) => read[i]?.includes(n)))
      out.push(
        `Somebody who did not know the solution found that answer ${i + 1} is still possible after clue ${a.against.map((n) => n + 1).join(" and ")}. Make a clue contradict it clearly, with something the lessons taught.`,
      );
  });
  // A clue more that leads nowhere is no reason to write it anew.
  return out.length ? out : unfair(agree(x, read), 3);
}
// What an accusation is worth with these clues on the table.
//   proven: right, and nothing else was left
//   lucky:  right, but others would still fit
//   seen:   wrong, and a clue that is open already says so
//   unseen: wrong, but nothing seen so far rules it out
function verdict(x: Pick<Case, "answers">, seen: number[], pick: number) {
  const left = open(x, seen);
  if (pick === right(x))
    return { kind: left.length === 1 ? "proven" : "lucky", left } as const;
  const against = x.answers[pick].against,
    clue = against.find((n) => seen.includes(n));
  return clue === undefined
    ? ({ kind: "unseen", left, clue: against[0] } as const)
    : ({ kind: "seen", left, clue } as const);
}
// Neither the place of an answer nor that of a clue gives anything away.
function shuffled<T extends Draft>(x: T, random = Math.random): T {
  const order = (n: number) => {
      const all = [...Array(n).keys()];
      for (let i = n - 1; i > 0; i--) {
        const k = Math.floor(random() * (i + 1));
        [all[i], all[k]] = [all[k], all[i]];
      }
      return all;
    },
    clues = order(x.clues.length);
  return {
    ...x,
    clues: clues.map((i) => x.clues[i]),
    answers: order(x.answers.length)
      .map((i) => x.answers[i])
      .map((a) => ({ ...a, against: a.against.map((n) => clues.indexOf(n)) })),
  };
}
export const Clues = {
  right,
  open,
  shortest,
  looks,
  problems,
  unfair,
  agree,
  doubts,
  verdict,
  shuffled,
};
