import test from "node:test";
import assert from "node:assert/strict";
globalThis.window = globalThis;
const store = new Map(),
  line = {};
globalThis.localStorage = {
  getItem: (k) => store.get(k),
  setItem: (k, v) => store.set(k, v),
};
globalThis.document = {
  getElementById: (id) => (id === "lastUsage" ? line : null),
};
await import("../ui/words.js");
await import("../ui/usage.js");
const totals = () => JSON.parse(store.get("lemmahop-usage-1"));
test("Claude cache tokens are additional, Codex cached tokens are part of the input", () => {
  tutorUsage.record("claude", {
    input: 11,
    cacheRead: 20,
    cacheWrite: 6,
    output: 3,
    cost: 0.03,
  });
  assert.equal(totals().claude.tokens, 40);
  assert.equal(totals().claude.input, 37);
  assert.match(line.textContent, /\$0\.0300/);
  tutorUsage.record("codex", { input: 100, output: 12, cached: 80 });
  assert.equal(totals().codex.tokens, 112);
  assert.equal(totals().codex.read, 80);
  tutorUsage.record("router", {
    total_tokens: 30,
    prompt_tokens: 22,
    completion_tokens: 8,
  });
  assert.equal(totals().router.tokens, 30);
});
test("a reply without usage counts as a reply and shows that tokens are missing", () => {
  tutorUsage.record("codex", null);
  assert.equal(totals().codex.calls, 2);
  assert.equal(totals().codex.tokens, 112);
  assert.match(line.textContent, /Tokens unavailable/);
  tutorUsage.record("constructor", { input: 1 });
  assert.equal(totals().constructor?.calls, undefined);
});
test("limits are described in words", () => {
  assert.match(
    tutorUsage.limits([{ minutes: 10080, used: 10 }]),
    /Weekly · 10% used/,
  );
});
