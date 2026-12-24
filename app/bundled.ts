// Bundled courses are data. The same rules check them and what the tutor writes.
import { Words } from "./words.ts";
import tour from "../examples/lemmahop/course.json";
import tourSteps from "../examples/lemmahop/steps.json";
import tourOwn from "../examples/lemmahop/own.json";
import tourDe from "../examples/lemmahop/course.de.json";
import tourStepsDe from "../examples/lemmahop/steps.de.json";
import tourOwnDe from "../examples/lemmahop/own.de.json";
import learning from "../examples/learning/course.json";
import learningPath from "../examples/learning/learning.json";
import learningDe from "../examples/learning/course.de.json";
import learningPathDe from "../examples/learning/learning.de.json";
import chance from "../examples/chance/course.json";
import clues from "../examples/chance/clues.json";
import samples from "../examples/chance/examples.json";
import chanceDe from "../examples/chance/course.de.json";
import cluesDe from "../examples/chance/clues.de.json";
import samplesDe from "../examples/chance/examples.de.json";
export const bundledCourses = [
  // The same lessons with the same ids, so progress stays when the language changes.
  {
    ...(Words.language === "de"
      ? {
          manifest: tourDe,
          files: { "steps.json": tourStepsDe, "own.json": tourOwnDe },
        }
      : {
          manifest: tour,
          files: { "steps.json": tourSteps, "own.json": tourOwn },
        }),
    names: [tour.name, tourDe.name],
  },
  {
    ...(Words.language === "de"
      ? { manifest: learningDe, files: { "learning.json": learningPathDe } }
      : { manifest: learning, files: { "learning.json": learningPath } }),
    names: [learning.name, learningDe.name],
  },
  {
    ...(Words.language === "de"
      ? {
          manifest: chanceDe,
          files: { "clues.json": cluesDe, "examples.json": samplesDe },
        }
      : {
          manifest: chance,
          files: { "clues.json": clues, "examples.json": samples },
        }),
    names: [chance.name, chanceDe.name],
  },
];
