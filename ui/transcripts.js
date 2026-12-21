// Shared by the import dialog and the private corpus check. Never execute cue markup.
window.Transcripts = (() => {
  const clean = (s) => s.replace(/\s+/gu, " ").trim();
  const clock = (t) =>
    [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60]
      .map((n) => String(n).padStart(2, "0"))
      .join(":");
  function captions(raw) {
    let last = -1,
      previous = [],
      rows = [],
      start = -1;
    const rolling = /<\d\d:\d\d:\d\d\.\d+><c[.>]/.test(raw);
    for (const block of raw.replace(/\r\n?/g, "\n").split(/\n[ \t]*\n/)) {
      const lines = block.split("\n");
      if (/^(NOTE|STYLE|REGION|WEBVTT)\b/.test(lines[0])) continue;
      const i = lines.findIndex((l) => l.includes("-->"));
      if (i < 0) continue;
      const m = lines[i].match(
        /^\s*(?:(\d+):)?([0-5]\d):([0-5]\d)[.,]\d+\s+-->/,
      );
      if (!m) throw Error("Invalid caption time");
      const time = Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
      if (time < last) throw Error("Captions out of order");
      last = time;
      const cue = lines
        .slice(i + 1)
        .map((l) =>
          clean(
            l
              .replace(/<[^>]*>/g, "")
              .replace(/&lt;/g, "<")
              .replace(/&gt;/g, ">")
              .replace(/&amp;/g, "&"),
          ),
        )
        .filter(Boolean);
      if (!cue.length) continue;
      // YouTube repeats the previous line while adding the next one.
      let skip = 0;
      if (rolling) {
        for (let n = Math.min(previous.length, cue.length); n > 0; n--) {
          if (previous.slice(-n).every((s, j) => s === cue[j])) {
            skip = n;
            break;
          }
        }
      }
      previous = cue;
      if (skip === cue.length) continue;
      if (start < 0 || time - start >= 60) {
        start = time;
        rows.push("[" + clock(time) + "]");
      }
      rows[rows.length - 1] += " " + cue.slice(skip).join(" ");
    }
    if (!rows.length) throw Error("No timed captions found");
    return rows.join("\n");
  }
  function same(a, b) {
    const words = (s) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    const x = words(a),
      y = words(b.replace(/^\[\d+:\d\d:\d\d\] /gm, ""));
    if (clean(a) === clean(b.replace(/^\[\d+:\d\d:\d\d\] /gm, ""))) return true;
    if (
      x.length < 100 ||
      Math.min(x.length, y.length) / Math.max(x.length, y.length) < 0.98
    )
      return false;
    // Compare ordered phrases, not just filenames or common vocabulary.
    const phrases = new Map();
    for (let i = 4; i < x.length; i++) {
      const key = x.slice(i - 4, i + 1).join(" ");
      phrases.set(key, (phrases.get(key) || 0) + 1);
    }
    let count = 0;
    for (let i = 4; i < y.length; i++) {
      const key = y.slice(i - 4, i + 1).join(" ");
      if (phrases.get(key) > 0) {
        count++;
        phrases.set(key, phrases.get(key) - 1);
      }
    }
    return count / (Math.max(x.length, y.length) - 4) > 0.98;
  }
  // Retain every word in the text copy, including corrections. Attach the
  // closest caption window using ordered anchors, skipping uncertain matches.
  function align(text, captions) {
    const words = clean(text).split(" ");
    const keys = words.map((w) => w.toLowerCase());
    const rows = captions.split("\n");
    const result = [];
    let cursor = 0,
      expected = 0,
      stamp = rows[0].split(" ")[0];
    for (const [i, row] of rows.entries()) {
      const [time, ...part] = row.split(" ");
      if (i) {
        const anchor = part.slice(0, 6).join(" ").toLowerCase();
        let best = -1;
        for (
          let j = Math.max(cursor + 1, expected - 70);
          j < Math.min(words.length, expected + 71);
          j++
        ) {
          if (
            keys.slice(j, j + 6).join(" ") === anchor &&
            (best === -1 || Math.abs(j - expected) < Math.abs(best - expected))
          )
            best = j;
        }
        if (best !== -1) {
          result.push(stamp + " " + words.slice(cursor, best).join(" "));
          cursor = expected = best;
          stamp = time;
        }
      }
      expected += part.length;
    }
    result.push(stamp + " " + words.slice(cursor).join(" "));
    return result.join("\n");
  }
  async function prepare(files) {
    if (files.length > 100)
      throw Error("Select up to 100 text or caption files at a time.");
    const results = [];
    for (const file of files) {
      try {
        if (file.size > 20_000_000) throw Error("File exceeds 20 MB");
        let text = await file.text();
        if (/\.json3$/i.test(file.name))
          text = JSON.parse(text)
            .events.map((e) => (e.segs || []).map((s) => s.utf8).join(""))
            .join(" ")
            .replace(/ +/g, " ");
        if (/\.(vtt|srt)$/i.test(file.name)) text = captions(text);
        if (!text.trim()) throw Error("No readable text");
        if (new Blob([text]).size > 1_000_000)
          throw Error("Split the source into sections below 1 MB");
        results.push({ name: file.name, text });
      } catch (e) {
        results.push({ name: file.name, error: String(e) });
      }
    }
    const stem = (name) => name.replace(/\.[^.]+$/, "");
    const timed = new Map(
      results
        .filter((r) => !r.error && /\.(vtt|srt)$/i.test(r.name))
        .map((r) => [stem(r.name), r]),
    );
    for (const r of results) {
      const other = timed.get(stem(r.name));
      if (
        !r.error &&
        /\.txt$/i.test(r.name) &&
        other &&
        same(r.text, other.text)
      ) {
        const aligned = align(r.text, other.text);
        if (new Blob([aligned]).size <= 1_000_000) {
          other.text = aligned;
          other.paired = r.name;
        }
      }
    }
    const paired = new Set(
      [...timed.values()].map((r) => r.paired).filter(Boolean),
    );
    const kept = results.filter((r) => !paired.has(r.name));
    if (kept.every((r) => /^\d+\D/.test(r.name)))
      kept.sort((a, b) => parseInt(a.name, 10) - parseInt(b.name, 10));
    return kept;
  }
  return { prepare, captions };
})();
