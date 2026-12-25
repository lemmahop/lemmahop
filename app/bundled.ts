// Bundled courses are data. The same rules check them and what the tutor writes.
import { Words } from "./words.ts";
import type { CourseFile, Manifest } from "./courses.ts";

// esbuild puts every file of examples/ into the app, but only the ones that are asked
// for are read. A new language needs nothing but its files.
declare function require(file: string): any;
const own = (language: string) => (language === "en" ? "" : "." + language);
function read<T>(course: string, file: string, language: string): T {
  try {
    return require(`../examples/${course}/${file}${own(language)}.json`);
  } catch {
    return require(`../examples/${course}/${file}.json`);
  }
}
// The same lessons with the same ids, so progress stays when the language changes.
export const bundledCourses = ["lemmahop", "learning", "chance"].map((id) => {
  const manifest = read<Manifest>(id, "course", Words.language);
  return {
    manifest,
    files: Object.fromEntries(
      manifest.paths.map(({ file }) => [
        file,
        read<CourseFile>(id, file.replace(".json", ""), Words.language),
      ]),
    ),
    // A course with one of these names was not renamed by the learner.
    names: Words.all().map(([l]) => read<Manifest>(id, "course", l).name),
  };
});
