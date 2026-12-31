// Things in a picture: outlines, and where a finger landed. Everything is a share of the
// width or the height of the picture, so it holds at every size.
import type { Mark } from "./types.ts";

export type Point = [number, number];
// Left, top, width and height.
export type Box = [number, number, number, number];

const holds = (outline: Point[], [x, y]: Point) => {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [ax, ay] = outline[i],
      [bx, by] = outline[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax)
      inside = !inside;
  }
  return inside;
};
// How far it is to the outline, in widths of the picture.
function far(outline: Point[], [x, y]: Point, ratio: number) {
  let least = Infinity;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [ax, ay] = [outline[j][0], outline[j][1] / ratio],
      [bx, by] = [outline[i][0], outline[i][1] / ratio],
      [px, py] = [x, y / ratio],
      long = (bx - ax) ** 2 + (by - ay) ** 2,
      t = long
        ? Math.min(
            1,
            Math.max(0, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / long),
          )
        : 0;
    least = Math.min(
      least,
      Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay)),
    );
  }
  return least;
}
const area = (outline: Point[]) =>
  Math.abs(
    outline.reduce((sum, [x, y], i) => {
      const [nx, ny] = outline[(i + 1) % outline.length];
      return sum + x * ny - nx * y;
    }, 0),
  ) / 2;
function bounds(marks: Mark[]): Box {
  const all = marks.flatMap((m) => m.outline),
    xs = all.map((p) => p[0]),
    ys = all.map((p) => p[1]),
    [x, y] = [Math.min(...xs), Math.min(...ys)];
  return [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
}
// A finger is wider than a small part.
const NEAR = 0.022;
// What lies under it. The smallest thing counts, because larger ones can hold others.
function hit(marks: Mark[], at: Point, ratio = 1): Mark | undefined {
  const under = marks.filter((m) => holds(m.outline, at));
  if (under.length)
    return under.sort((a, b) => area(a.outline) - area(b.outline))[0];
  const near = marks
    .map((m) => ({ m, d: far(m.outline, at, ratio) }))
    .sort((a, b) => a.d - b.d)[0];
  return near && near.d < NEAR ? near.m : undefined;
}
const point = (p: any): p is Point =>
  Array.isArray(p) &&
  p.length === 2 &&
  p.every((n) => Number.isFinite(n) && n >= 0 && n <= 1);
const valid = (m: any): m is Mark =>
  !!m &&
  typeof m.name === "string" &&
  point(m.at) &&
  Array.isArray(m.outline) &&
  m.outline.length >= 3 &&
  m.outline.length <= 40 &&
  m.outline.every(point);
export const Shapes = { holds, far, area, bounds, hit, valid, point };
