import test from "node:test";
import assert from "node:assert/strict";
globalThis.window = globalThis;
await import("../ui/words.js");
await import("../ui/formula.js");
await import("../ui/calculator.js");
const rows = (text) =>
  Calculator.sheet(text).map((r) => r.shown ?? (r.problem ? "?" : ""));
const one = (text) => rows(text)[0];

test("the question from the issue works line by line", () => {
  assert.deepEqual(
    rows("monthly = 8 customers * €25\nyearly = €120 / 12\nmonthly + yearly"),
    ["€200", "€10", "€210"],
  );
  assert.deepEqual(rows("Monthly: 8 x 25€\nYearly: 120€ / 12\nsum"), [
    "€200",
    "€10",
    "€210",
  ]);
});
test("arithmetic follows the usual order", () => {
  for (const [text, want] of [
    ["2 + 3 * 4", "14"],
    ["-2^2", "-4"],
    ["2^3^2", "512"],
    ["2^-1", "0.5"],
    ["8 / 2 / 2", "2"],
    ["2(3 + 4)", "14"],
    ["0.1 + 0.2", "0.3"],
    ["10 ÷ 4 × 2 =", "5"],
    ["sqrt(16) + max(1, 2, 3)", "7"],
    ["max((1 + 2), 2) * 2", "6"],
    ["7 mod 3", "1"],
    ["2 pi", "6.28318531"],
    ["1e3", "1,000"],
    ["0.0000001", "1e-7"],
  ])
    assert.equal(one(text), want, text);
});
test("percentages work as on a pocket calculator", () => {
  for (const [text, want] of [
    ["20% of 50", "10"],
    ["100 + 19%", "119"],
    ["8 * €25 - 10%", "€180"],
    ["10% + 5%", "15%"],
    ["50 * 10%", "5"],
  ])
    assert.equal(one(text), want, text);
  assert.deepEqual(rows("tax = 19%\n€100 + tax"), ["19%", "€119"]);
});
test("numbers are read the way people write them", () => {
  for (const [text, want] of [
    ["1,200 + 1", "1,201"],
    ["1,200.50", "1,200.5"],
    ["1.200,50", "1,200.5"],
    ["0,5 * 2", "1"],
    ["3,25", "3.25"],
    ["1.200", "1.2"],
    ["€0.5", "€0.50"],
  ])
    assert.equal(one(text), want, text);
});
test("currencies cancel and do not mix", () => {
  assert.equal(one("€300 / €50"), "6");
  assert.equal(one("€3 + $2"), "?");
  assert.equal(one("30 euros * 2"), "€60");
});
test("names may have spaces, change, and need a value first", () => {
  assert.deepEqual(
    rows("price = 5\nprice per year = price * 12\nprice per year + 1"),
    ["5", "60", "61"],
  );
  assert.deepEqual(rows("a = 1\na = a + 1\na"), ["1", "2", "2"]);
  assert.deepEqual(rows("b + 1\nb = 2"), ["?", "2"]);
});
test("totals use the block above and are not counted twice", () => {
  assert.deepEqual(rows("9\n\n1\n2\nsum\n4\ntotal\nprev * 2"), [
    "9",
    "",
    "1",
    "2",
    "3",
    "4",
    "7",
    "14",
  ]);
  assert.deepEqual(rows("2\n4\naverage"), ["2", "4", "3"]);
});
test("notes are quiet, unfinished or impossible lines never guess", () => {
  assert.deepEqual(rows("Revenue\n# 5 + 5\n4 // four"), ["", "", "4"]);
  for (const bad of [
    "8 *",
    "(2",
    "1 / 0",
    "10 apples 5 pears",
    "2 3",
    "5 + foo",
    "1.2.3",
    "constructor(1)",
    "2 )",
    "max(1",
    "= 3",
  ])
    assert.equal(one(bad), "?", bad);
});
