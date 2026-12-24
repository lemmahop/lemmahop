// Loads parts of the page without a browser. What they need from other parts comes
// from the global variables of the test, so a test can put anything in their place.
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const home = resolve(dirname(fileURLToPath(import.meta.url)), "../app");

// One script with the named files, for example "lesson" or "plugins/rust".
export async function script(names, app = home) {
  const wanted = new Set(names.map((n) => resolve(app, n + ".ts")));
  const { outputFiles } = await build({
    stdin: {
      contents:
        names.map((n, i) => `import * as m${i} from "./${n}.ts";`).join("\n") +
        `\nfor (const part of [${names.map((_, i) => "m" + i)}])
          for (const name in part)
            Object.defineProperty(globalThis, name, {
              get: () => part[name],
              configurable: true,
              enumerable: true,
            });`,
      resolveDir: app,
      loader: "ts",
    },
    bundle: true,
    write: false,
    sourcemap: "inline",
    plugins: [
      {
        name: "parts from the test",
        setup(b) {
          b.onResolve({ filter: /^\..*\.ts$/ }, ({ path, resolveDir }) => {
            const file = resolve(resolveDir, path);
            return {
              path: file,
              namespace: wanted.has(file) ? "file" : "test",
            };
          });
          b.onLoad({ filter: /./, namespace: "test" }, ({ path }) => {
            const found = readFileSync(path, "utf8").matchAll(
              /^export (?:async )?(?:const|let|function|class) ([\w$]+)/gm,
            );
            return {
              contents: `module.exports = { __esModule: true, ${[
                // A function with several signatures is found more than once.
                ...new Set([...found].map(([, n]) => n)),
              ]
                .map((n) => `get ${n}() { return globalThis.${n}; }`)
                .join(", ")} };`,
            };
          });
        },
      },
    ],
  });
  return outputFiles[0].text;
}

export async function load(...names) {
  globalThis.window = globalThis;
  vm.runInThisContext(await script(names), { filename: names.join("+") });
}
