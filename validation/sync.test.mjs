// The real progress.ts and merge.ts on simulated devices of one account. Every
// device has its own Any. Two of them that saved the same settings key while
// apart keep only one of the values, like the real one does.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { script } from "./page.mjs";
const source = await script(["words", "merge", "state", "progress"]);
const copy = (x) => JSON.parse(JSON.stringify(x));
let clock = 0;

function device({ quota = Infinity, old = false } = {}) {
  const disk = new Map(),
    spaces = {},
    me = { writes: 0, disk, quota };
  const any = (space) => (spaces[space] ??= { row: null, at: 0 });
  const call = (space) => async (op, data) => {
    const here = any(space);
    if (op === "resume") return here.row && copy(here.row);
    assert.equal(op, "checkpoint");
    assert.equal(data.version, here.row?.version ?? null);
    // The same fields that core/src/lib.rs accepts.
    const { step, score, k, missed, reviews, courses, saves } = data.progress;
    here.row = copy({
      version: "v" + ++clock,
      note: data.note,
      progress: { step, score, k, missed, reviews, courses, saves },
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
      courseMap: { refresh() {} },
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
  me.connect = async (space) => {
    me.space = space;
    const target = { network: "n", account: "a", space, name: space };
    me.page.Progress.connect(target, call(space));
    await me.sync();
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
test("real contradictions still ask", async () => {
  for (const [button, name] of [
    ["useRemote", "Desktop"],
    ["useLocal", "Phone"],
  ]) {
    const [phone, desktop] = await pair();
    phone.edit(([c]) => void (c.name = "Phone"));
    await phone.sync();
    desktop.edit(([c]) => void (c.name = "Desktop"));
    await desktop.sync();
    meet(phone, desktop, desktop);
    await phone.sync();
    assert.ok(phone.asks());
    phone.page.resolve.onclick({ target: { id: button, matches: () => true } });
    await settle(phone, desktop);
    for (const d of [phone, desktop]) {
      assert.ok(!d.asks());
      assert.equal(d.page.state.courses[0].name, name);
    }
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
