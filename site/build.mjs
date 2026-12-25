// Builds the landing page and the browser version next to it:
//   pnpm run build:ui && node site/build.mjs [folder]
// LEMMAHOP_SITE is the public address, LEMMAHOP_REPO the repository with the releases.
import { buildSync } from "esbuild";
import {
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { legal } from "./legal.mjs";
import { OPERATOR } from "./operator.mjs";
import { LANGUAGES, LEGAL, folder, page } from "./page.mjs";

const here = dirname(fileURLToPath(import.meta.url)),
  main = join(here, ".."),
  out = process.argv[2] || join(here, "out"),
  repo = process.env.LEMMAHOP_REPO || "lemmahop/lemmahop",
  [owner, name] = repo.split("/"),
  site = (
    process.env.LEMMAHOP_SITE || `https://${owner}.github.io/${name}`
  ).replace(/\/*$/, "/"),
  operator = OPERATOR.account === owner && OPERATOR;

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "fonts"), { recursive: true });
for (const language of LANGUAGES) {
  const own = folder(language),
    place = join(out, own),
    root = own ? "../" : "./";
  mkdirSync(place, { recursive: true });
  writeFileSync(
    join(place, "index.html"),
    page({ language, repo, site, root, operator }),
  );
  if (!operator || !LEGAL.includes(language)) continue;
  mkdirSync(join(place, "imprint"));
  writeFileSync(
    join(place, "imprint/index.html"),
    legal({
      language,
      root: own ? "../../" : "../",
      site,
      source: `https://github.com/${repo}`,
      operator,
    }),
  );
}
for (const file of ["site.css", "pictures"])
  cpSync(join(here, file), join(out, file), { recursive: true });
buildSync({
  entryPoints: [join(here, "site.ts")],
  outfile: join(out, "site.js"),
  bundle: true,
  minify: true,
  logLevel: "warning",
});
for (const [name, file] of [
  ["@fontsource/young-serif", "young-serif-latin-400-normal.woff2"],
  ["@fontsource/young-serif", "young-serif-latin-ext-400-normal.woff2"],
  [
    "@fontsource-variable/atkinson-hyperlegible-next",
    "atkinson-hyperlegible-next-latin-wght-normal.woff2",
  ],
  [
    "@fontsource-variable/atkinson-hyperlegible-next",
    "atkinson-hyperlegible-next-latin-ext-wght-normal.woff2",
  ],
])
  cpSync(
    join(main, "node_modules", name, "files", file),
    join(out, "fonts", file),
  );
cpSync(join(main, "ui"), join(out, "app"), { recursive: true });
if (operator) {
  // The settings of the browser version lead to the imprint, too.
  const file = join(out, "app/index.html"),
    before = readFileSync(file, "utf8"),
    after = before.replace('id="legal" hidden', 'id="legal" href="../"');
  if (before === after)
    throw Error("ui/index.html has no place for the imprint");
  writeFileSync(file, after);
} else
  console.log(
    `No imprint, because site/operator.mjs is for ${OPERATOR.account} and not for ${owner}`,
  );
// GitHub Pages would leave out files that start with an underscore.
writeFileSync(join(out, ".nojekyll"), "");
console.log(`${out} is ready for ${site}`);
