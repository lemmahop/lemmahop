import test from "node:test";
import assert from "node:assert/strict";
globalThis.window = globalThis;
const store = new Map(),
  elements = new Map();
globalThis.localStorage = {
  getItem: (k) => store.get(k),
  setItem: (k, v) => store.set(k, v),
};
const row = {};
globalThis.document = {
  getElementById(id) {
    if (id === "usageTotals") return null;
    if (!elements.has(id)) elements.set(id, { dataset: {} });
    return elements.get(id);
  },
  querySelectorAll: (s) => (s === ".runUsage" ? [row] : []),
};
await import("../ui/usage.js");
test("background course usage excludes other chats and reports missing telemetry", () => {
  const meter = tutorUsage.run();
  tutorUsage.record("codex", { input: 20, output: 5 }, meter);
  tutorUsage.record("api", { total_tokens: 600 });
  assert.equal(meter.t.tokens, 25);
  tutorUsage.record("codex", null, meter);
  assert.match(row.textContent, /25 tokens \(partial\)/);
  assert.ok(!row.textContent.includes("$"));
  const totals = JSON.parse([...store.values()][0]);
  assert.equal(totals.api.tokens, 600);
  assert.equal(totals.codex.calls, 2);
});
test("provider totals and Claude cache components are counted once", () => {
  const meter = tutorUsage.run();
  tutorUsage.record(
    "claude",
    { input: 11, cacheRead: 20, cacheWrite: 6, output: 3, cost: 0.03 },
    meter,
  );
  assert.equal(meter.t.tokens, 40);
  assert.match(row.textContent, /\$0.0300/);
  tutorUsage.record(
    "router",
    { total_tokens: 30, prompt_tokens: 22, completion_tokens: 8 },
    meter,
  );
  assert.equal(meter.t.tokens, 70);
  assert.match(
    tutorUsage.limits([{ minutes: 10080, used: 10 }]),
    /Weekly · 10% used/,
  );
});
test("cached tokens are a subset of Codex input, Claude reads and writes are additional", () => {
  const meter = tutorUsage.run();
  tutorUsage.record("codex", { input: 100, output: 12, cached: 80 }, meter);
  tutorUsage.record(
    "claude",
    { input: 10, output: 5, cacheRead: 30, cacheWrite: 15 },
    meter,
  );
  assert.equal(meter.t.input, 155);
  assert.equal(meter.t.output, 17);
  assert.equal(meter.t.read, 110);
  assert.equal(meter.t.write, 15);
  assert.equal(meter.t.tokens, 172);
});
