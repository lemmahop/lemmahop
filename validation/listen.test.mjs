import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./page.mjs";
await load("words", "listen");

test("formulas are said like a person says them", () => {
  for (const [tex, words] of [
    ["R = \\frac{U_V - U_F}{I}", "R equals U V minus U F, over I"],
    ["3{,}3 - 1{,}8 = 1{,}5", "3,3 minus 1,8 equals 1,5"],
    ["a^2 + b^2 = c^2", "a squared plus b squared equals c squared"],
    ["x^{n+1}", "x to the power of n plus 1"],
    ["\\sqrt{2} \\approx 1.41", "the root of 2 is about 1.41"],
    ["\\sqrt[3]{8} \\le 2", "the root of 8 is at most 2"],
    ["90^\\circ", "90 degrees"],
    ["I = 5\\,\\text{mA}", "I equals 5 mA"],
    [
      "300\\,\\Omega \\cdot \\left(1 + \\alpha\\right)",
      "300 Ohm times 1 plus alpha",
    ],
    ["\\sum_{i=1}^{n} i", "the sum of i equals 1 to the power of n i"],
    ["\\frac12", "1 over 2"],
  ])
    assert.equal(Listen.formula(tex, "en"), words, tex);
  assert.equal(Listen.formula("U = R \\cdot I", "de"), "U gleich R mal I");
  assert.equal(Listen.formula("x^2", "fr"), "x au carré");
});
test("a broken formula ends", () => {
  for (const tex of [
    "}",
    "{",
    "\\frac{1",
    "x^",
    "_",
    "\\sqrt[",
    "\\text{a",
    "\\",
  ])
    assert.equal(typeof Listen.formula(tex, "en"), "string");
});
test("long texts are cut between sentences, never in a number", () => {
  assert.deepEqual(
    Listen.sentences("It has 3.3 V. Is it enough? Yes: it is."),
    ["It has 3.3 V.", "Is it enough?", "Yes: it is."],
  );
  assert.deepEqual(Listen.sentences("No end"), ["No end"]);
});
test("the language of the text decides, not that of the app", () => {
  assert.equal(
    Listen.tongue("Der Strom ist nicht die Spannung, und das ist wichtig."),
    "de",
  );
  assert.equal(
    Listen.tongue("The current is not the voltage, and that is it."),
    "en",
  );
  assert.equal(
    Listen.tongue(
      "La corriente no es la tensión, y los dos son para el circuito.",
    ),
    "es",
  );
  assert.equal(Listen.tongue("42"), "en");
});
