import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./page.mjs";
await load("words", "memory", "journey", "deadlines");
const scan = (text) => Deadlines.candidates([{ text, location: "PDF" }]);
const auto = (text) =>
  Deadlines.resolve(scan(text).filter((v) => v.automatic)).due;
test("German, English and ISO submission dates retain local civil time", () => {
  assert.equal(
    auto("Ausgabe: 01.03.2027 Abgabe bis 17.03.2027, 16:00 Uhr"),
    new Date(2027, 2, 17, 16).toISOString(),
  );
  assert.equal(
    auto("Due date: Friday, March 19, 2027 at 11:59 pm"),
    new Date(2027, 2, 19, 23, 59).toISOString(),
  );
  assert.equal(
    auto("Deadline 2027-03-19 18:30 CET"),
    "2027-03-19T17:30:00.000Z",
  );
  assert.equal(auto("Abgabe: 1. März 2027"), "2027-03-01");
  assert.equal(
    auto("Abgabe bis 07.11.2027 um 16.30 Uhr"),
    new Date(2027, 10, 7, 16, 30).toISOString(),
  );
  assert.equal(
    auto("Deadline 2027-03-19\n  18:30 UTC"),
    "2027-03-19T18:30:00.000Z",
  );
  assert.equal(auto("Submit by 12 June 2027"), "2027-06-12");
});
test("no invented dates for conflicts, relative references or ambiguous times", () => {
  for (const s of [
    "Issue date 17.03.2027",
    "Submit by next Friday",
    "Due 29.02.2027",
    "Deadline 03/04/2027",
    "Due by 2027-06-17 11:50 PST",
    "Due 2027-06-17 or deadline 2027-06-18",
  ])
    assert.equal(auto(s), null, s);
});
test("tutor reads unrecognized formats and has to cite real text", async () => {
  const quote = "Return by 2028 June 14",
    pages = [{ text: quote, location: "PDF" }];
  const read = (due, extra = {}) =>
    Deadlines.classify(pages, async () =>
      JSON.stringify({ deadlines: [{ index: 0, quote, due, ...extra }] }),
    );
  assert.equal(scan(quote).length, 0);
  assert.equal(Deadlines.resolve(await read("2028-06-14")).due, "2028-06-14");
  for (const bad of ["2028-02-31", "2040-01-01", null])
    assert.equal(Deadlines.resolve(await read(bad)).due, null);
  await assert.rejects(read(null, { index: 3 }));
  await assert.rejects(read(null, { quote: "fabricated" }));
  pages[0].text = "Due 14.06.2028";
  assert.equal(
    Deadlines.resolve(await read("2028-06-13", { quote: pages[0].text })).due,
    null,
  );
});
test("Spanish, French and Turkish sheets say it in their own way", () => {
  const night = new Date(2027, 0, 12, 23, 59).toISOString();
  for (const s of [
    "Fecha de entrega: 12 de enero de 2027, 23:59",
    "Entregar antes del 12/01/2027 a las 23:59",
    "À rendre le 12 janvier 2027 à 23h59",
    "Date limite : mardi 12 janv. 2027, 23 h 59",
    "Son teslim tarihi: 12 Ocak 2027, saat 23.59",
    "Son teslim: 12.01.2027 23:59",
  ])
    assert.equal(auto(s), night, s);
  for (const [s, day] of [
    ["Plazo: 1 de septiembre del 2027", "2027-09-01"],
    ["À rendre pour le 1er août 2027", "2027-08-01"],
    ["Remise : 3 juillet 2027", "2027-07-03"],
    ["Remise : 3 juin 2027", "2027-06-03"],
    ["Teslim: 5 Ağustos 2027", "2027-08-05"],
    ["Teslim: 5 ŞUBAT 2027", "2027-02-05"],
    ["Teslim: 5 Kasım 2027", "2027-11-05"],
  ])
    assert.equal(auto(s), day, s);
  assert.equal(
    auto("À rendre avant le 12/01/2027 à 18h"),
    new Date(2027, 0, 12, 18).toISOString(),
  );
  // Words next to a year are no months.
  assert.deepEqual(scan("Table 3 Temperature 2021 and 12 Subjects 2020"), []);
});
