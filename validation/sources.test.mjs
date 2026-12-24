import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./page.mjs";
await load("sources");
const page = (url, title = "") => ({ url, title }),
  blog = page("https://blog.rust-lang.org/2026/12/24/Rust-1.101.0/", "Rust"),
  wiki = page("https://en.wikipedia.org/wiki/Mean_(statistics)", "Mean");

test("links to pages the search returned become numbers", () => {
  const { text, sources } = Sources.cite(
    "Rust 1.101 is new ([blog.rust-lang.org](https://blog.rust-lang.org/2026/12/24/Rust-1.101.0?utm_source=openai)). A [mean](https://en.wikipedia.org/wiki/Mean_(statistics)) is a sum shared. Rust again [1](https://blog.rust-lang.org/2026/12/24/Rust-1.101.0/#notes).",
    [wiki, blog, page("https://example.org/unused")],
  );
  assert.equal(
    text,
    "Rust 1.101 is new⁅1⁆. A mean⁅2⁆ is a sum shared. Rust again⁅1⁆.",
  );
  assert.deepEqual(sources, [blog, wiki]);
});
test("an invented address leaves only its words", () => {
  const { text, sources } = Sources.cite(
    "A [study from 2019](https://example.org/made-up) says so ([example.org](https://example.org/made-up)).",
    [blog],
  );
  assert.equal(text, "A study from 2019 says so.");
  assert.deepEqual(sources, []);
});
test("a list of sources at the end counts and is taken off", () => {
  const { text, sources } = Sources.cite(
    "Rust 1.101 is new.\n\nSources:\n- [Rust](https://blog.rust-lang.org/2026/12/24/Rust-1.101.0/)\n- [Nothing](https://example.org/no)\n",
    [blog],
  );
  assert.equal(text, "Rust 1.101 is new.");
  assert.deepEqual(sources, [blog]);
});
test("other brackets, formulas and lists stay as they are", () => {
  for (const text of [
    "The interval [0, 1] and $f(x) = [x]$ (see above).",
    "- one (1)\n- two [2]\n\nSources of error: a, b",
    "`a[0](1)` runs.",
  ])
    assert.equal(Sources.cite(text, [blog]).text, text);
});
test("a link that is still arriving stays hidden", () => {
  const whole = "New ([rust](https://blog.rust-lang.org/x)) today";
  for (let n = 4; n <= whole.length; n++)
    assert.doesNotMatch(Sources.growing(whole.slice(0, n)), /http|\]/);
  assert.equal(Sources.growing(whole), "New (rust) today");
});
test("marks do not go back to the tutor", () => {
  assert.equal(Sources.plain("Yes⁅1⁆, no⁅12⁆."), "Yes, no.");
});
