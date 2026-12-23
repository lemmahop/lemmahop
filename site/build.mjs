// Builds the landing page and the browser version next to it:
//   pnpm run build:ui && node site/build.mjs [folder]
// LEMMAHOP_SITE is the public address, LEMMAHOP_REPO the repository with the releases.
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LANGUAGES, page } from "./page.mjs";

const here = dirname(fileURLToPath(import.meta.url)),
  main = join(here, ".."),
  out = process.argv[2] || join(here, "out"),
  repo = process.env.LEMMAHOP_REPO || "lukas-mertens/lemmahop",
  [owner, name] = repo.split("/"),
  site = (
    process.env.LEMMAHOP_SITE || `https://${owner}.github.io/${name}`
  ).replace(/\/*$/, "/");

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "fonts"), { recursive: true });
for (const language of LANGUAGES) {
  const first = language === LANGUAGES[0],
    folder = first ? out : join(out, language);
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, "index.html"),
    page({ language, repo, site, root: first ? "./" : "../" }),
  );
}
for (const file of ["site.css", "site.js", "pictures"])
  cpSync(join(here, file), join(out, file), { recursive: true });
for (const [name, file] of [
  ["@fontsource/young-serif", "young-serif-latin-400-normal.woff2"],
  [
    "@fontsource-variable/atkinson-hyperlegible-next",
    "atkinson-hyperlegible-next-latin-wght-normal.woff2",
  ],
])
  cpSync(
    join(main, "node_modules", name, "files", file),
    join(out, "fonts", file),
  );
cpSync(join(main, "ui"), join(out, "app"), { recursive: true });
// GitHub Pages would leave out files that start with an underscore.
writeFileSync(join(out, ".nojekyll"), "");
console.log(`${out} is ready for ${site}`);
