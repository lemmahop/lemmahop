import test from "node:test";
import assert from "node:assert/strict";
globalThis.window = globalThis;
await import("../ui/transcripts.js");
const file = (name, text) => ({
  name,
  size: text.length,
  text: async () => text,
});
const vtt = `WEBVTT

00:00:02.100 --> 00:00:06.000 align:start
Two<00:00:02.500><c> coins</c> land on the table

00:00:06.000 --> 00:00:07.000
Two coins land on the table
The first coin shows a head

00:01:07.000 --> 00:01:12.000
The first coin shows a head
The second coin shows a tail`;
const plain =
  "Two coins land on the table The first coin shows a head The second coin shows a tail";
const timed = Transcripts.captions(vtt);
test("semester batch, rolling cues, matching copies and numeric order", async () => {
  const batch = Array.from({ length: 28 }, (_, i) => 28 - i).flatMap((n) => [
    file(n + ".en.txt", plain),
    file(n + ".en.vtt", vtt),
  ]);
  const rows = await Transcripts.prepare(batch);
  assert.equal(rows.length, 28);
  assert.equal(rows[1].name, "2.en.vtt");
  assert.equal(rows.at(-1).paired, "28.en.txt");
  assert.equal(
    timed,
    "[00:00:02] Two coins land on the table The first coin shows a head\n[00:01:07] The second coin shows a tail",
  );
  const different = await Transcripts.prepare([
    file("1.txt", "My own notes"),
    file("1.vtt", vtt),
  ]);
  assert.equal(different.length, 2);
  assert.throws(() => Transcripts.captions("WEBVTT\n"), /No timed/);
  assert.equal(
    Transcripts.captions("1\r\n00:00:00,500 --> 00:00:01,100\r\nHello"),
    "[00:00:00] Hello",
  );
});
