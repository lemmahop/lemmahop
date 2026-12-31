// The real progress.ts and merge.ts on simulated devices of one account. Every
// device has its own Any. Two of them that saved the same settings key while
// apart keep only one of the values, like the real one does.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { script } from "./page.mjs";
const source = await script([
  "words",
  "merge",
  "conflicts",
  "state",
  "progress",
]);
const copy = (x) => JSON.parse(JSON.stringify(x));
let clock = 0;

function device({ quota = Infinity, old = false } = {}) {
  const disk = new Map(),
    spaces = {},
    me = { writes: 0, disk, quota };
  const any = (space) => (spaces[space] ??= { row: null, at: 0 });
  const call = (space) => async (op, data) => {
    const here = any(space);
    if (me.offline) throw Error("Cannot reach Any on port 1.");
    if (op === "resume") return here.row && copy(here.row);
    assert.equal(op, "checkpoint");
    if (me.full) throw Error("HTTP 413");
    assert.equal(data.version, here.row?.version ?? null);
    // The same fields that core/src/lib.rs accepts.
    const { step, score, k, missed, reviews, courses, saves, pace } =
      data.progress;
    here.row = copy({
      version: "v" + ++clock,
      note: data.note,
      progress: { step, score, k, missed, reviews, courses, saves, pace },
    });
    here.at = clock;
    me.writes++;
    return { version: here.row.version };
  };
  me.open = async (space = "s") => {
    const elements = {},
      node = () => ({
        dataset: {},
        setAttribute() {},
        addEventListener() {},
        replaceChildren() {},
        append() {},
        querySelector: node,
      });
    const page = {
      structuredClone,
      crypto,
      setInterval() {},
      setTimeout() {},
      clearTimeout() {},
      addEventListener() {},
      tutorHistory: { workspace() {} },
      Travel: { sync() {}, connect() {} },
      SyncStatus: { set() {}, text: () => "", stage: () => "checking" },
      courseMap: { refresh() {} },
      Choice: { open() {}, sum: () => "" },
      showMath() {},
      $: (name) => (elements[name] ??= node()),
      draftCodec: {
        encode: JSON.stringify,
        decode: (text) => (text ? JSON.parse(text) : null),
      },
      localStorage: {
        removeItem: (key) => disk.delete(key),
        getItem: (key) => disk.get(key) ?? null,
        setItem(key, value) {
          const used = [...disk].reduce(
            (sum, [k, v]) => sum + (k === key ? 0 : v.length),
            0,
          );
          if (used + value.length > me.quota) throw Error("QuotaExceeded");
          disk.set(key, value);
        },
      },
    };
    page.window = page;
    page.document = {
      querySelector: page.$,
      addEventListener() {},
      readyState: "complete",
    };
    vm.createContext(page);
    vm.runInContext(source, page);
    page.resolve = page.$("#resolve");
    me.page = page;
    await me.connect(space);
  };
  me.connect = async (space, moving) => {
    me.space = space;
    const target =
      space && Object({ network: "n", account: "a", space, name: space });
    me.page.Progress.connect(target, space && call(space), null, moving);
    await me.sync();
  };
  me.stop = async () => {
    me.space = null;
    await me.page.Progress.takeBack();
  };
  me.here = () => JSON.parse(disk.get("iris-v1") || "null");
  me.note = (text) => {
    me.page.state.note = text;
    me.page.Progress.change();
  };
  me.sync = async () => {
    await new Promise((done) => setImmediate(done));
    await me.page.Progress.retry();
  };
  me.edit = (fn) => {
    const courses = copy(me.page.state.courses || [{ id: "c", done: [] }]);
    me.page.state.courses = fn(courses) || courses;
    me.page.Progress.change();
  };
  me.learn = async (...ids) => {
    me.edit(([c]) => void c.done.push(...ids));
    await me.sync();
  };
  me.done = () => [...(me.page.state.courses?.[0]?.done || [])].sort();
  me.asks = () => me.page.resolve.hidden === false;
  me.questions = () => copy(me.page.Progress.questions());
  me.answer = async (way, n = 0) => {
    me.page.Progress.questions()[n].settle(way);
    await me.sync();
  };
  me.any = any;
  // An earlier version takes what is in Any and drops the fields it does not know.
  me.oldSave = (fn, space = "s") => {
    const here = any(space),
      row = copy(here.row);
    delete row.progress.saves;
    fn(row.progress.courses, row);
    here.row = { ...row, version: "v" + ++clock };
    here.at = clock;
  };
  return me;
}
// Two devices see each other. `wins` decides which value of the key stays.
function meet(a, b, wins, space = "s") {
  const [x, y] = [a.any(space), b.any(space)],
    from = wins ? wins.any(space) : x.at >= y.at ? x : y;
  for (const to of [x, y]) Object.assign(to, copy(from));
}
// Everyone online until nobody writes any more.
async function settle(...devices) {
  for (let round = 0; round < 8; round++) {
    const before = devices.map((d) => d.writes).join();
    for (const d of devices) {
      await d.sync();
      for (const other of devices) if (other !== d) meet(d, other);
    }
    if (round && before === devices.map((d) => d.writes).join()) return;
  }
  assert.fail("The devices keep overwriting each other");
}
async function pair(options) {
  const phone = device(options),
    desktop = device();
  await phone.open();
  await phone.learn("a");
  meet(phone, desktop);
  await desktop.open();
  await settle(phone, desktop);
  assert.deepEqual(desktop.done(), ["a"]);
  return [phone, desktop];
}
const all = (devices, done) => {
  for (const d of devices) {
    assert.deepEqual(d.done(), done);
    assert.ok(!d.asks());
  }
};

for (const winner of ["phone", "desktop"])
  test(`lessons saved apart are kept when the ${winner} wins`, async () => {
    const [phone, desktop] = await pair();
    await phone.learn("p1");
    await phone.learn("p2");
    await desktop.learn("d");
    meet(phone, desktop, winner === "phone" ? phone : desktop);
    await settle(phone, desktop);
    all([phone, desktop], ["a", "d", "p1", "p2"]);
    // Nobody writes again without a reason.
    const writes = phone.writes + desktop.writes;
    await settle(phone, desktop);
    assert.equal(phone.writes + desktop.writes, writes);
  });
test("three devices that saved apart all keep their lessons", async () => {
  for (const order of [
    [0, 1, 2],
    [2, 0, 1],
    [1, 2, 0],
  ]) {
    const [phone, desktop] = await pair(),
      tablet = device();
    meet(phone, tablet);
    await tablet.open();
    await phone.learn("p");
    await desktop.learn("d");
    await tablet.learn("t");
    const [x, y, z] = order.map((i) => [phone, desktop, tablet][i]);
    meet(x, y, x);
    await y.sync();
    await y.learn("later");
    // The third one overwrites both without having seen them.
    meet(y, z, z);
    meet(x, z, z);
    await settle(x, y, z);
    all([x, y, z], ["a", "d", "later", "p", "t"]);
  }
});
test("a restart between the save and the other version loses nothing", async () => {
  for (const winner of [0, 1]) {
    const both = await pair();
    await both[0].learn("p");
    await both[1].learn("d");
    await both[0].open();
    meet(...both, both[winner]);
    await both[0].open();
    await both[1].open();
    await settle(...both);
    all(both, ["a", "d", "p"]);
  }
});
test("unsaved changes and an overwritten save merge after a restart", async () => {
  const [phone, desktop] = await pair();
  await phone.learn("p");
  phone.edit(([c]) => void c.done.push("unsaved"));
  await desktop.learn("d");
  meet(phone, desktop, desktop);
  await phone.open();
  await settle(phone, desktop);
  all([phone, desktop], ["a", "d", "p", "unsaved"]);
});
test("another workspace in between changes nothing", async () => {
  const [phone, desktop] = await pair();
  await phone.learn("p");
  await phone.connect("other");
  assert.deepEqual(phone.done(), []);
  await phone.learn("elsewhere");
  await desktop.learn("d");
  meet(phone, desktop, desktop);
  await phone.connect("s");
  await settle(phone, desktop);
  all([phone, desktop], ["a", "d", "p"]);
  await phone.connect("other");
  assert.deepEqual(phone.done(), ["elsewhere"]);
});
test("a new device takes over what is there without writing", async () => {
  const [phone] = await pair(),
    tablet = device();
  meet(phone, tablet);
  await tablet.open();
  all([tablet], ["a"]);
  assert.equal(tablet.writes, 0);
});
test("devices with an earlier version take part", async () => {
  const phone = device(),
    old = device();
  await phone.open();
  await phone.learn("a");
  meet(phone, old);
  // It has seen everything. What it removes or renames stays that way.
  old.oldSave((courses, row) => {
    courses[0].done = ["b"];
    courses[0].name = "Renamed";
    row.note = "Written there";
  });
  meet(phone, old);
  await phone.sync();
  all([phone], ["b"]);
  assert.equal(phone.page.state.note, "Written there");
  // Now both save apart, and the earlier version wins.
  await phone.learn("p");
  old.oldSave(([c]) => void c.done.push("o"));
  meet(phone, old, old);
  await phone.sync();
  all([phone], ["b", "o", "p"]);
  // Progress from before the update has no history at all.
  const later = device();
  later.any("s").row = copy(old.any("s").row);
  later.oldSave(([c]) => void delete c.saves);
  meet(phone, later, later);
  await phone.sync();
  all([phone], ["b", "o", "p"]);
});
const learned = (c, day, id) => {
  c.done.push(id);
  c.activity = {
    ...c.activity,
    [day]: { xp: 10, items: ["learn:" + id] },
  };
};
test("only what contradicts is asked, and nothing learned is lost either way", async () => {
  for (const [way, name] of [
    ["other", "Desktop"],
    ["keep", "Phone"],
  ]) {
    const [phone, desktop] = await pair();
    phone.edit(([c]) => {
      c.name = "Phone";
      learned(c, "2026-12-28", "p");
    });
    await phone.sync();
    desktop.edit(([c]) => {
      c.name = "Desktop";
      learned(c, "2026-12-29", "d");
    });
    await desktop.sync();
    meet(phone, desktop, desktop);
    // The answers of both are together at once. The question can wait, also for a restart.
    await settle(phone, desktop);
    assert.ok(phone.asks() && !desktop.asks());
    assert.deepEqual(phone.questions(), [
      {
        course: "Phone",
        what: "Name of the course",
        parts: [["Phone", "Desktop"]],
        both: false,
        mine: true,
      },
    ]);
    await phone.learn("later");
    await phone.open();
    assert.ok(phone.asks());
    await phone.answer(way);
    await settle(phone, desktop);
    all([phone, desktop], ["a", "d", "later", "p"]);
    for (const d of [phone, desktop]) {
      assert.equal(d.page.state.courses[0].name, name);
      assert.deepEqual(Object.keys(d.page.state.courses[0].activity).sort(), [
        "2026-12-28",
        "2026-12-29",
      ]);
    }
  }
});
test("a lesson that both devices rewrote stays whole", async () => {
  const [phone, desktop] = await pair(),
    lesson = (text, more) => ({ id: "l", name: "Load", text, ...more }),
    course = (l, more) => (list) => [
      ...list.filter((c) => c.id !== "x"),
      {
        id: "x",
        name: "X",
        done: [],
        areas: [{ source: "s", lessons: [l] }],
        ...more,
      },
    ];
  phone.edit(course(lesson("old", { hint: "h" })));
  await phone.sync();
  await settle(phone, desktop);
  phone.edit(course(lesson("from the phone", { hint: "h", why: "w" })));
  await phone.sync();
  desktop.edit(course(lesson("from the desktop"), { target: { goal: "g" } }));
  await desktop.sync();
  meet(phone, desktop, desktop);
  await settle(phone, desktop);
  const one = () =>
    copy(
      phone.page.state.courses.find((c) => c.id === "x").areas[0].lessons[0],
    );
  assert.deepEqual(one(), lesson("from the phone", { hint: "h", why: "w" }));
  assert.equal(
    phone.page.state.courses.find((c) => c.id === "x").target.goal,
    "g",
  );
  const [q] = phone.questions();
  assert.deepEqual(
    [q.what, q.parts[0]],
    ["Lesson “Load”", ["from the phone", "from the desktop"]],
  );
  await phone.answer("other");
  await settle(phone, desktop);
  assert.deepEqual(one(), lesson("from the desktop"));
});
test("a course deleted here and used there is a question, and it stays until then", async () => {
  for (const way of ["keep", "other"]) {
    const [phone, desktop] = await pair();
    phone.edit((list) => [...list, { id: "x", name: "X", done: [] }]);
    await phone.sync();
    await settle(phone, desktop);
    phone.edit((list) => list.filter((c) => c.id !== "x"));
    await phone.sync();
    desktop.edit((list) => learned(list[1], "2026-12-29", "d"));
    await desktop.sync();
    meet(phone, desktop, desktop);
    await settle(phone, desktop);
    const [q] = phone.questions();
    assert.deepEqual(
      [q.what, q.parts, q.mine],
      ["The whole course", [["Still there, with changes", "Deleted"]], false],
    );
    await phone.answer(way);
    await settle(phone, desktop);
    for (const d of [phone, desktop])
      assert.equal(
        d.page.state.courses.some((c) => c.id === "x"),
        way === "keep",
      );
  }
});
test("two different notes can both stay", async () => {
  const [phone, desktop] = await pair();
  phone.offline = true;
  phone.note("From the phone");
  await phone.sync();
  desktop.note("From the desktop");
  await desktop.sync();
  meet(phone, desktop, desktop);
  phone.offline = false;
  await settle(phone, desktop);
  assert.equal(phone.questions()[0].both, true);
  await phone.answer("both");
  await settle(phone, desktop);
  for (const d of [phone, desktop])
    assert.equal(d.page.state.note, "From the phone\n\nFrom the desktop");
});
test("a question is gone once another device has the same answer", async () => {
  const [phone, desktop] = await pair();
  phone.edit(([c]) => void (c.name = "Phone"));
  await phone.sync();
  desktop.edit(([c]) => void (c.name = "Desktop"));
  await desktop.sync();
  meet(phone, desktop, desktop);
  await settle(phone, desktop);
  assert.ok(phone.asks());
  desktop.edit(([c]) => void (c.name = "Desktop"));
  await desktop.sync();
  await settle(phone, desktop);
  assert.ok(!phone.asks());
});
test("the goal for the week is the same everywhere, the latest counts", async () => {
  const [phone, desktop] = await pair(),
    aim = (d, days, time) => {
      d.page.state.pace = { days, minutes: 10, time };
      d.page.Progress.change();
    };
  aim(phone, 3, 5);
  await phone.sync();
  aim(desktop, 5, 9);
  await desktop.sync();
  meet(phone, desktop, phone);
  await settle(phone, desktop);
  for (const d of [phone, desktop]) assert.equal(d.page.state.pace.days, 5);
  // An earlier version leaves it out.
  phone.oldSave(([c], row) => {
    delete row.progress.pace;
    c.done.push("old");
  });
  meet(phone, desktop, phone);
  await settle(phone, desktop);
  for (const d of [phone, desktop]) {
    assert.equal(d.page.state.pace.days, 5);
    assert.ok(d.done().includes("old"));
  }
});
test("deleted lessons and courses stay deleted", async () => {
  const [phone, desktop] = await pair();
  phone.edit((list) => [...list, { id: "gone", done: ["x"] }]);
  await phone.sync();
  await settle(phone, desktop);
  // Many saves without news from the other device.
  for (let i = 0; i < 40; i++) await desktop.learn("d" + i);
  await settle(phone, desktop);
  await desktop.learn("last");
  phone.edit((list) => {
    list[0].done = list[0].done.filter((id) => id !== "a");
    return list.filter((c) => c.id !== "gone");
  });
  await phone.sync();
  for (const wins of [phone, desktop]) meet(phone, desktop, wins);
  await settle(phone, desktop);
  for (const d of [phone, desktop]) {
    assert.deepEqual(
      Array.from(d.page.state.courses, (c) => c.id),
      ["c"],
    );
    assert.ok(!d.done().includes("a") && d.done().includes("last"));
  }
  // Without any course left there is still a history.
  phone.edit(() => []);
  await phone.sync();
  meet(phone, desktop, phone);
  await settle(phone, desktop);
  assert.equal(desktop.page.state.courses.length, 0);
});
test("full device storage costs the history first, never lessons", async () => {
  const [phone, desktop] = await pair();
  phone.edit(([c]) => void (c.text = "x".repeat(5000)));
  await phone.sync();
  await settle(phone, desktop);
  // Enough for one copy of the course, but not for two.
  phone.disk.clear();
  phone.quota = 8000;
  await phone.open();
  await phone.learn("p");
  await desktop.learn("d");
  meet(phone, desktop, desktop);
  await phone.open();
  await settle(phone, desktop);
  all([phone, desktop], ["a", "d", "p"]);
  // Not even one copy. The merged version is shown and saved in Any anyway.
  await phone.learn("p2");
  await desktop.learn("d2");
  phone.quota = 100;
  meet(phone, desktop, desktop);
  await settle(phone, desktop);
  all([phone, desktop], ["a", "d", "d2", "p", "p2"]);
});
test("three devices in any order end up with every lesson", async () => {
  let seed = 7;
  const random = (n) =>
    ((seed = (seed * 1103515245 + 12345) % 2147483648) % 1009) % n;
  for (let run = 0; run < 150; run++) {
    const [phone, desktop] = await pair(),
      tablet = device(),
      devices = [phone, desktop, tablet],
      expected = ["a"];
    meet(phone, tablet);
    await tablet.open();
    for (let i = 0; i < 15; i++) {
      const d = devices[random(3)],
        what = random(6);
      if (what < 3) {
        expected.push("l" + i);
        d.edit(([c]) => void c.done.push("l" + i));
        if (what) await d.sync();
      } else if (what === 3) await d.open();
      else meet(d, devices[random(3)]);
    }
    await settle(...devices);
    all(devices, expected.sort());
  }
});

// --- starting and stopping to sync --------------------------------------------------
const TAKE = { notes: true },
  LEAVE = { notes: false };
// Someone who learned without an account.
async function alone(...ids) {
  const d = device();
  await d.open(null);
  await d.learn(...ids);
  return d;
}
test("courses from this device come along into the space", async () => {
  const d = await alone("a", "b");
  d.edit(
    (all) => void all.push({ id: "own", name: "Mine", done: [], plan: 1 }),
  );
  await d.connect("s", LEAVE);
  all([d], ["a", "b"]);
  assert.deepEqual(
    d.any("s").row.progress.courses.map((c) => c.id),
    ["c", "own"],
  );
  assert.equal(d.here(), null);
  // Another computer of the same account has them, too.
  const other = device();
  meet(d, other);
  await other.open();
  all([other], ["a", "b"]);
});
test("nothing leaves this device before Any has saved it", async () => {
  const d = await alone("a");
  d.offline = true;
  await d.connect("s", LEAVE);
  assert.deepEqual(d.here().courses[0].done, ["a"]);
  // The app is closed and opened again, and somebody learns before Any is back.
  await d.open("s");
  assert.deepEqual(d.here().courses[0].done, ["a"]);
  d.offline = false;
  await d.sync();
  await d.learn("b");
  all([d], ["a", "b"]);
  assert.deepEqual(d.any("s").row.progress.courses[0].done, ["a", "b"]);
  assert.equal(d.here(), null);
});
test("a course that is removed before the first save does not come back", async () => {
  const d = await alone("a");
  d.edit((all) => void all.push({ id: "own", done: ["x"] }));
  d.full = true;
  await d.connect("s", LEAVE);
  assert.equal(d.page.state.courses.length, 2);
  d.edit((all) => all.slice(0, 1));
  await d.sync();
  d.full = false;
  await d.sync();
  assert.equal(d.any("s").row.progress.courses.length, 1);
  assert.equal(d.here(), null);
});
test("a space that has the same course already gets both", async () => {
  const [phone, desktop] = await pair(),
    d = await alone("d");
  const memory = (c, last, words) => (c.memory = { idea: { last, words } });
  phone.edit(([c]) => void memory(c, 5, "older"));
  await phone.sync();
  d.edit(([c]) => void memory(c, 9, "newer"));
  meet(phone, d);
  await d.connect("s", LEAVE);
  await settle(phone, desktop, d);
  all([phone, desktop, d], ["a", "d"]);
  assert.equal(phone.page.state.courses[0].memory.idea.words, "newer");
});
test("who stops keeps everything, and who starts again loses nothing", async () => {
  const [phone, desktop] = await pair();
  await desktop.learn("d");
  desktop.edit((all) => void all.push({ id: "own", done: ["x"], goal: "old" }));
  await settle(phone, desktop);
  await desktop.stop();
  all([desktop], ["a", "d"]);
  assert.equal(desktop.here().courses.length, 2);
  // Both go on alone.
  await phone.learn("p");
  desktop.edit((all) => {
    all[0].done.push("alone");
    all[1].goal = "new";
  });
  all([desktop], ["a", "alone", "d"]);
  assert.ok(!JSON.stringify(desktop.any("s").row).includes("alone"));
  meet(phone, desktop);
  await desktop.connect("s", LEAVE);
  await settle(phone, desktop);
  all([phone, desktop], ["a", "alone", "d", "p"]);
  // What was changed or removed in the meantime counts, not the older version.
  assert.equal(phone.page.state.courses[1].goal, "new");
  assert.equal(desktop.here(), null);
  await desktop.stop();
  desktop.edit((all) => all.slice(0, 1));
  await desktop.connect("s", LEAVE);
  await settle(phone, desktop);
  assert.equal(phone.page.state.courses.length, 1);
});
test("who stops without a connection keeps what was not sent", async () => {
  const [phone, desktop] = await pair();
  desktop.offline = true;
  await desktop.learn("d");
  await desktop.stop();
  all([desktop], ["a", "d"]);
  await phone.learn("p");
  desktop.offline = false;
  meet(phone, desktop);
  await desktop.connect("s", LEAVE);
  await settle(phone, desktop);
  all([phone, desktop], ["a", "d", "p"]);
});
test("who starts again without taking anything along finds the space as it is", async () => {
  const [phone, desktop] = await pair();
  await desktop.stop();
  await desktop.learn("alone");
  await desktop.connect("s");
  await settle(phone, desktop);
  all([phone, desktop], ["a"]);
  assert.deepEqual(desktop.here().courses[0].done, ["a", "alone"]);
  // It can still come along later.
  await desktop.connect("s", LEAVE);
  await settle(phone, desktop);
  all([phone, desktop], ["a", "alone"]);
  assert.equal(desktop.here(), null);
});
test("choosing the other version does not lose what came along", async () => {
  const [phone, desktop] = await pair();
  desktop.offline = true;
  desktop.edit(([c]) => void (c.name = "Desktop"));
  desktop.disk.set(
    "iris-v1",
    JSON.stringify({ note: "", courses: [{ id: "own", done: ["x"] }] }),
  );
  await phone.edit(([c]) => void (c.name = "Phone"));
  await phone.sync();
  meet(phone, desktop, phone);
  desktop.offline = false;
  await desktop.connect("s", LEAVE);
  assert.ok(desktop.asks());
  await desktop.answer("other");
  await settle(phone, desktop);
  assert.deepEqual(
    phone.page.state.courses.map((c) => c.name || c.id),
    ["Phone", "own"],
  );
  assert.equal(desktop.here(), null);
});
test("notes only come along if the learner wants that", async () => {
  const d = await alone("a");
  d.note("Mine");
  await d.connect("s", LEAVE);
  assert.equal(d.any("s").row.note, "");
  assert.equal(d.here().note, "Mine");
  await d.stop();
  assert.equal(d.page.state.note, "Mine");
  all([d], ["a"]);
  await d.connect("s", TAKE);
  assert.equal(d.any("s").row.note, "Mine");
  assert.equal(d.here(), null);
  // The second time they are there already.
  await d.stop();
  await d.connect("s", TAKE);
  assert.equal(d.any("s").row.note, "Mine");
});
test("too little space to stop changes nothing", async () => {
  const d = await alone("a");
  await d.connect("s", LEAVE);
  // Room for one copy, not for two.
  d.quota = [...d.disk]
    .filter(([key]) => !key.endsWith(":past"))
    .reduce((sum, [, text]) => sum + text.length, 40);
  await assert.rejects(d.stop(), /too little space/);
  d.quota = Infinity;
  await d.learn("b");
  assert.deepEqual(d.any("s").row.progress.courses[0].done, ["a", "b"]);
});
