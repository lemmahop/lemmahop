import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./page.mjs";
await load("figures");
const W = 600,
  H = 800;
// Paints rectangles of ink onto an empty page.
const page = (...boxes) => {
  const ink = new Uint8Array(W * H);
  for (const [x, y, w, h] of boxes)
    for (let row = y; row < y + h; row++)
      ink.fill(1, row * W + x, row * W + x + w);
  return ink;
};
const line = (x, y, w, text = "words", h = 12) => ({ x, y, w, h, text });
const ink = (l) => [l.x, l.y, Math.round(l.w), l.h];
const find = (boxes, text = []) =>
  Figures.regions(page(...boxes, ...text.map(ink)), W, H, text).map((r) =>
    [r.x, r.y, r.x + r.w, r.y + r.h].map(Math.round),
  );
const near = (got, want, by = 14) =>
  assert.ok(
    got.length === want.length &&
      got.every((v, i) => Math.abs(v - want[i]) <= by),
    `${got} is not ${want}`,
  );
const paragraph = (y, lines = 5) =>
  Array.from({ length: lines }, (_, i) => line(60, y + i * 15, 480));

test("a page of text has no figure", () => {
  assert.deepEqual(find([], [...paragraph(80, 20), line(60, 420, 90)]), []);
  // Neither has a line under the title or a small logo.
  assert.deepEqual(
    find([
      [40, 60, 520, 3],
      [530, 20, 40, 30],
    ]),
    [],
  );
});
test("a graph comes with its labels and its caption, without the text around it", () => {
  const axes = [
      [200, 200, 3, 180],
      [200, 380, 220, 3],
      [300, 240, 60, 60],
    ],
    labels = [line(196, 388, 8, "0"), line(400, 388, 20, "100")],
    axis = line(260, 408, 90, "load in percent"),
    caption = [
      line(180, 430, 260, "Figure 1: Waiting time"),
      line(180, 445, 120, "and load."),
    ],
    text = [...paragraph(100), ...labels, axis, ...caption, ...paragraph(490)],
    found = find(axes, text);
  assert.equal(found.length, 1);
  near(found[0], [180, 200, 440, 457]);
  assert.ok(found[0][1] >= 172 && found[0][3] <= 490, String(found[0]));
});
test("two graphs next to each other stay two, many small ones become one", () => {
  const two = find([
    [60, 100, 200, 160],
    [340, 100, 200, 160],
  ]);
  assert.equal(two.length, 2);
  near(two[0], [60, 100, 260, 260]);
  const many = find(
    [0, 1, 2, 3].map((i) => [
      60 + (i % 2) * 260,
      100 + (i >> 1) * 200,
      180,
      120,
    ]),
  );
  assert.equal(many.length, 1);
  near(many[0], [60, 100, 500, 420]);
});
test("the bars of a slide template and a frame are no figures", () => {
  const found = find([
    [0, 740, 600, 60],
    [0, 0, 600, 40],
    [150, 300, 300, 200],
  ]);
  assert.equal(found.length, 1);
  near(found[0], [150, 300, 450, 500]);
  assert.deepEqual(
    find([
      [10, 10, 580, 2],
      [10, 10, 2, 780],
      [588, 10, 2, 780],
      [10, 788, 580, 2],
    ]),
    [],
  );
});

const spot = (at) => ({
    page: "p",
    at,
    box: [0, 0, 0.5, 0.5],
    ratio: 1,
    where: "S.pdf · Page " + at,
  }),
  offer = [1, 2].map((at) => ({ ...spot(at), words: "axis" })),
  show = (number) => ({
    type: "figure",
    kind: "original",
    number,
    shows: "A curve.",
  }),
  ask = (figure) => ({ type: "check", kind: "gap", prompt: "___", figure });
test("numbers become places and places become numbers", () => {
  const steps = Figures.place([show(2), ask(2), ask(1), show(9)], offer);
  assert.deepEqual(steps[0].from, spot(2));
  assert.equal(steps[1].figure.shows, "A curve.");
  assert.deepEqual(steps[1].figure.from, spot(2));
  // The lesson never showed number 1, and there is no number 9.
  assert.equal(steps[2].figure, undefined);
  assert.equal(steps[3].from, undefined);
  const back = Figures.number(steps, offer);
  assert.equal(back[0].number, 2);
  assert.equal(back[1].figure, 2);
  assert.ok(!JSON.stringify(back).includes('"page"'));
  // A card for later finds the figure among the steps, also after a repair.
  assert.deepEqual(
    Figures.place([ask(2)], offer, steps)[0].figure.from,
    spot(2),
  );
  // Somebody who does not know the numbers gets the description.
  assert.equal(Figures.number(steps)[1].figure.shows, "A curve.");
});
