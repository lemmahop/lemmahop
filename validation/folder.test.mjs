import test from "node:test";
import assert from "node:assert/strict";
globalThis.window = globalThis;
await import("../ui/folder.js");
const file = (path, text) =>
  Object.assign(new Blob([text]), {
    name: path.split("/").at(-1),
    webkitRelativePath: "repo/" + path,
  });
test("local imports outrank unrelated files, excluding secrets and build outputs", async () => {
  const rows = await FolderStudy.scan(
    [
      file("main.ts", 'import {start} from "./src/start"'),
      file("src/start.ts", "export function start() {}"),
      file("a.js", "// unrelated"),
      file("node_modules/vendor/index.js", "ignore"),
      file(".env", "hidden"),
      file(".git/config", "hidden"),
      file("config.ini", "api_key = example-secret"),
      file("a.png", "\0raw"),
    ],
    () => true,
  );
  assert.deepEqual(
    rows.map((r) => r.path),
    ["main.ts", "src/start.ts", "a.js"],
  );
});
test("only selected sources can become course material", () => {
  const files = FolderStudy.pack([{ path: "x.txt", text: "hello" }]);
  const parse = (ids) =>
    FolderStudy.parse(
      JSON.stringify({ courses: [{ name: "A", goal: "B", files: ids }] }),
      files,
    );
  for (const bad of [[0], [1, 2], ["1"], [], ["../file"]])
    assert.throws(() => parse(bad));
  assert.deepEqual(parse([1, 1]).courses[0].files, files);
});
test("large multilingual selections fit the request budget", () => {
  const files = FolderStudy.pack(
    Array.from({ length: 50 }, (_, i) => ({
      path: i + ".txt",
      text: "測試".repeat(3000),
    })),
  );
  assert.ok(new Blob([FolderStudy.prompt(files, [])]).size < 99000);
});
