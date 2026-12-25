import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./page.mjs";
await load("words", "material");
const lines = [
    "A database keeps records on the disk in pages of 8 KB.",
    "The buffer pool holds the pages that were read last in memory.",
    "A clock hand decides which page leaves the buffer pool.",
    "A B+ tree keeps its keys sorted, and every leaf has the same depth.",
    "A hash index finds one key fast but cannot scan a range.",
    "Two transactions deadlock when each waits for a lock of the other.",
    "The log is written before the page. After a crash it is replayed.",
    "A join combines the rows of two tables on a common column.",
    "Sorting more rows than fit in memory needs several passes.",
    "The optimizer estimates how many rows each step returns.",
  ].map((x) => (x + " ").repeat(9).trim()),
  script = {
    id: "s",
    name: "Databases.pdf",
    text: lines.map((x, i) => `[Page ${i + 1}] ${x}`).join("\n"),
  },
  captions = {
    id: "v",
    name: "Lecture 3",
    text:
      "[00:01:00] " + "Today we talk about trees and their depth. ".repeat(12),
  };
const find = async (question, lesson) =>
  Material.search([script, captions], question, lesson);

test("the passage that answers comes first", async () => {
  for (const [question, where] of [
    ["What happens when transactions are deadlocked?", "Page 6"],
    ["Which page does the clock throw out of the buffer?", "Page 3"],
    ["Why is every leaf in a B+ tree equally deep?", "Page 4"],
  ])
    assert.equal(
      (await find(question)).places[0].where,
      "Databases.pdf · " + where,
    );
});
test("a page that somebody names comes first", async () => {
  const { named, places } = await find("What does the figure on page 9 show?");
  assert.equal(named, 9);
  assert.equal(places[0].where, "Databases.pdf · Page 9");
  assert.equal((await find("Was zeigt Seite 2?")).places[0].number, 2);
});
test("the passages behind the lesson are there without a matching word", async () => {
  const { named, places } = await find("Hä?", [["s", 7]]);
  assert.equal(named, undefined);
  assert.deepEqual(
    places.map((x) => x.where),
    ["Databases.pdf · Page 8"],
  );
  assert.deepEqual((await find("Hä?")).places, []);
});
test("a long book does not flood the question", async () => {
  const book = {
    id: "b",
    name: "Book",
    text: Array.from(
      { length: 900 },
      (_, i) => `[Page ${i + 1}] Locks ${i} ${"and waiting ".repeat(80)}`,
    ).join("\n"),
  };
  const start = performance.now(),
    { places } = await Material.search([book], "Locks 431 waiting");
  assert.equal(places[0].number, 432);
  assert.ok(places.map((x) => x.text).join("").length <= 9000);
  assert.ok(performance.now() - start < 1500);
});
test("missing material does not stop the question", async () => {
  const { places } = await Material.search(
    [{ id: "gone", name: "Gone" }, script],
    "deadlock",
  );
  assert.equal(places[0].number, 6);
});
