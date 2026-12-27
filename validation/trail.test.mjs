// Where somebody is in a lesson, from the records of several devices, and how those
// records travel. Every device here has its own storage and its own Any.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { script } from "./page.mjs";
const pure = vm.createContext({});
vm.runInContext(await script(["trail"]), pure);
const { walk, drafts, id } = pure;
const plain = (x) => JSON.parse(JSON.stringify(x));
// A text, two questions, a text and the question from memory.
const BEATS = [0, 1, 2, 3, 4],
  KINDS = [undefined, "choice", "gap", undefined, "explain"];
const look = (rows) => walk(rows, BEATS, KINDS, true);
const row = (id, data) => ({ id, data: JSON.stringify(data) });
const place = (device, at, more) =>
  row(id.place(device), { round: 0, at, ...more });
const went = (mark, n, more, round = 0) =>
  row(id.answer(round, mark), {
    n,
    kind: KINDS[mark[0]],
    result: "right",
    mark: "right",
    ...more,
  });
const MISS = { result: "wrong", mark: "missed" };

test("nobody has begun", () => {
  const t = look([]);
  assert.deepEqual(plain([t.round, t.begun, t.at, t.line.length]), [
    0,
    false,
    0,
    5,
  ]);
});
test("the device that has come furthest counts, in any order", () => {
  const rows = [place("a", [1, 0]), place("b", [3, 0]), went([1, 0], 0)];
  for (const r of [rows, [...rows].reverse()]) {
    assert.equal(look(r).at, 3);
    assert.equal(look(r).answers.get("1,0").result, "right");
  }
});
test("what was missed comes again before the question from memory", () => {
  const rows = [
    went([1, 0], 0, MISS),
    went([2, 0], 1, MISS),
    went([1, 1], 2, MISS),
    place("a", [1, 2]),
  ];
  const t = look(rows);
  const line = [
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 0],
    [1, 1],
    [2, 1],
    [1, 2],
    [4, 0],
  ];
  assert.deepEqual(plain(t.line), line);
  assert.equal(t.at, 6);
  // Not a third time.
  const all = look([...rows, went([1, 2], 3, MISS)]);
  assert.deepEqual(plain(all.line), line);
});
test("an explanation that was rated badly is not asked again in the lesson", () => {
  const rated = went([1, 0], 0, { result: "said", mark: "missed", grade: 2 });
  assert.equal(look([rated, place("a", [2, 0])]).line.length, 5);
});
test("answers from two devices without a connection are both there", () => {
  const a = [went([1, 0], 0, MISS), place("a", [2, 0])],
    b = [went([2, 0], 0, MISS), place("b", [3, 0])];
  const [x, y] = [look([...a, ...b]), look([...b, ...a])];
  assert.deepEqual(plain(x.line), plain(y.line));
  assert.deepEqual([x.at, x.answers.size, x.line.length], [3, 2, 7]);
});
test("a new round starts at the beginning, and old answers stay away", () => {
  const rows = [
    went([1, 0], 0, MISS),
    place("a", [4, 0]),
    row(id.place("b"), { round: 1, at: [0, 0] }),
  ];
  const t = look(rows);
  assert.deepEqual(
    [t.round, t.at, t.answers.size, t.line.length],
    [1, 0, 0, 5],
  );
});
test("an answer to a question that was written again does not count", () => {
  const t = look([
    went([1, 0], 0, { ...MISS, kind: "order" }),
    place("a", [2, 0]),
  ]);
  assert.deepEqual([t.answers.size, t.line.length, t.at], [0, 5, 2]);
});
test("a place that is gone is the one after the last answer", () => {
  const t = look([went([1, 0], 0), went([2, 0], 1), place("a", [1, 1])]);
  assert.equal(t.at, 3);
});
test("damaged records are passed over", () => {
  const t = look([
    { id: "p.x", data: "{" },
    row("p.y", { round: 0, at: "far" }),
    { id: "0.a1.0", data: "null" },
    place("a", [1, 0]),
  ]);
  assert.deepEqual([t.at, t.answers.size], [1, 0]);
});

const draft = (device, n, text, saw) =>
  row(id.draft(0, [2, 0], device), { n, text, ...(saw ? { saw } : {}) });
const mine = (rows, device) => drafts(rows, 0, [2, 0], device);
test("the last draft counts, whoever wrote it", () => {
  const rows = [draft("a", 1, "ha"), draft("b", 2, "half", { a: 1 })];
  assert.equal(mine(rows, "a").now.text, "half");
  assert.equal(mine(rows, "a").other, null);
  assert.equal(mine(rows, "b").now.text, "half");
  assert.deepEqual(plain(mine(rows, "a").saw), { b: 2 });
  assert.equal(mine(rows, "a").next, 3);
});
test("two drafts that do not know each other are both kept", () => {
  const rows = [draft("a", 1, "one"), draft("b", 4, "two")];
  assert.equal(mine(rows, "a").now.text, "one");
  assert.equal(mine(rows, "a").other.text, "two");
  assert.equal(mine(rows, "b").now.text, "two");
  assert.equal(mine(rows, "b").other.text, "one");
  // What was not looked at yet is not marked as seen.
  assert.deepEqual(plain(mine(rows, "a").saw), {});
  assert.equal(mine([], "a").now, null);
});

// --- how they travel ---------------------------------------------------------------
const source = await script(["records"]);
const tick = (ms = 20) => new Promise((ok) => setTimeout(ok, ms));
function account() {
  const rows = new Map(),
    ears = new Set();
  return { home: "one", rows, ears, news: (n) => ears.forEach((e) => e(n)) };
}
function device(any, disk = new Map()) {
  const me = { off: false, sent: [], disk },
    on = {};
  const storage = new Proxy(
    {
      getItem: (k) => disk.get(k) ?? null,
      setItem: (k, v) => void disk.set(k, String(v)),
      removeItem: (k) => void disk.delete(k),
    },
    {
      ownKeys: () => [...disk.keys()],
      getOwnPropertyDescriptor: () => ({
        enumerable: true,
        configurable: true,
      }),
    },
  );
  const context = vm.createContext({
    localStorage: storage,
    crypto,
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 15)).unref(),
    clearTimeout,
    document: { hidden: false, addEventListener: (n, f) => (on[n] = f) },
    window: { addEventListener: (n, f) => (on[n] = f) },
  });
  vm.runInContext(source, context);
  me.link = (space = "s") => ({
    space,
    async send(op, data) {
      if (me.off) throw Error("offline");
      me.sent.push([op, data]);
      if (op === "typing")
        return any.news({ from: data.device, text: data.data });
      if (op === "records")
        return {
          home: any.home,
          records: [...any.rows]
            .filter(([, r]) => r.about === data.about)
            .map(([id, r]) => ({ id, data: r.data })),
        };
      for (const r of data.records)
        any.rows.set(r.id, { about: data.about, data: r.data });
      any.news(null);
      return { home: any.home };
    },
    hear: (about, told) =>
      new Promise((ok, no) => {
        if (me.off) return no(Error("offline"));
        any.ears.add(told);
        me.end = () => (any.ears.delete(told), ok());
        told(null);
      }),
    leave: () => me.end?.(),
  });
  me.open = (course = "c") => {
    me.changed = 0;
    me.typed = [];
    return context.Records.open(course, "l", {
      changed: () => me.changed++,
      typing: (t) => me.typed.push(t),
    });
  };
  me.Records = context.Records;
  me.name = context.name;
  me.on = on;
  return me;
}
const has = (lesson) =>
  Object.fromEntries(lesson.rows().map((r) => [r.id, r.data]));

test("a record and what is typed reach the other device, and not the own one", async () => {
  const any = account(),
    a = device(any),
    b = device(any);
  for (const d of [a, b]) d.Records.connect("k", d.link());
  const x = a.open(),
    y = b.open();
  await tick();
  x.put([{ id: "p.a", data: "1" }]);
  x.typing("hal");
  await tick();
  assert.deepEqual(has(y), { "p.a": "1" });
  assert.deepEqual([a.typed, b.typed], [[], ["hal"]]);
  // The one who wrote it is not told about it, and nothing is written twice.
  assert.deepEqual([a.changed, b.changed], [0, 1]);
  x.put([{ id: "p.a", data: "1" }]);
  await tick();
  assert.equal(a.sent.filter(([op]) => op === "record").length, 1);
  x.close();
  x.typing("half");
  await tick();
  assert.deepEqual(b.typed, ["hal"]);
});
test("without a connection everything is kept and sent later", async () => {
  const any = account(),
    a = device(any),
    b = device(any);
  a.off = true;
  for (const d of [a, b]) d.Records.connect("k", d.link());
  const x = a.open(),
    y = b.open();
  x.put([{ id: "p.a", data: "far" }]);
  y.put([{ id: "p.b", data: "near" }]);
  await tick();
  assert.equal(any.rows.size, 1);
  // It also survives a restart.
  const again = device(any, a.disk);
  again.Records.connect("k", again.link());
  const z = again.open();
  await tick(60);
  assert.deepEqual(has(y), { "p.a": "far", "p.b": "near" });
  assert.deepEqual(has(z), has(y));
  assert.equal(
    JSON.parse([...a.disk].find(([k]) => k.startsWith("lemmahop-lesson:"))[1])
      .open.length,
    0,
  );
});
test("records without Any stay here, and come along when syncing starts", async () => {
  const any = account(),
    a = device(any);
  a.Records.connect("here", null);
  a.open().put([{ id: "p.a", data: "1" }]);
  await tick();
  assert.equal(any.rows.size, 0);
  // This is what progress.ts does when somebody starts to sync.
  for (const [k, v] of [...a.disk])
    if (k.includes(":here:"))
      (a.disk.delete(k), a.disk.set(k.replace(":here:", ":k:"), v));
  a.Records.connect("k", a.link());
  await tick();
  assert.equal(any.rows.size, 1);
});
test("the same course in another space has its own records", async () => {
  const any = account(),
    a = device(any);
  for (const s of ["s", "t"]) {
    a.Records.connect(s, a.link(s));
    a.open().put([{ id: "p.a", data: s }]);
    await tick();
  }
  assert.deepEqual(
    [...any.rows.values()].map((r) => r.data),
    ["s", "t"],
  );
  assert.equal(new Set([...any.rows.values()].map((r) => r.about)).size, 2);
});
test("in another space only what is missing there is sent again", async () => {
  const any = account(),
    a = device(any);
  a.Records.connect("k", a.link());
  const x = a.open();
  x.put([
    { id: "p.a", data: "1" },
    { id: "p.b", data: "1" },
  ]);
  await tick();
  const [first] = any.rows.keys(),
    { about } = any.rows.get(first);
  any.home = "two";
  any.rows.clear();
  any.rows.set(first, { about, data: "2" });
  // Sending something shows it, also without opening the lesson again.
  x.put([{ id: "p.c", data: "1" }]);
  await tick(60);
  assert.deepEqual(has(x), { "p.a": "2", "p.b": "1", "p.c": "1" });
  assert.deepEqual(
    [...any.rows.values()].map((r) => r.data),
    ["2", "1", "1"],
  );
  const n = a.sent.length;
  await tick(60);
  assert.equal(a.sent.length, n);
});
test("names are simple and differ", () => {
  const { name } = device(account()),
    all = new Set();
  for (let i = 0; i < 20000; i++) all.add(name("space\ncourse:l" + i));
  assert.equal(all.size, 20000);
  assert.match(name("Ünï/../"), /^l[0-9a-f]{32}$/);
  assert.equal(name("x"), name("x"));
});
