"""Finishing a course gives a certificate. A month later recalls earn its seal. Files, long courses and a phone."""
import english
import shelf
import os
import re
import shutil
from datetime import datetime, timedelta
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from zoneinfo import ZoneInfo
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
SHOTS = os.environ.get("SHOTS")
START = datetime(2030, 3, 4, 18, 0, tzinfo=ZoneInfo("Europe/Berlin"))
OPEN = "#lesson div.check:not(:has(.feedback))"
C = "Courses.get('learning')"
# Everything but the last lesson was learned, one lesson a day.
ALMOST = """() => { const ids = Courses.lessons(Courses.get('learning')).map(t => t.id), start = Date.now() - ids.length * 86400000;
  Courses.update('learning', c => { ids.slice(0, -1).forEach((id, i) => { const time = start + i * 86400000;
    c = Memory.rate({ ...c, done: [...c.done, id] }, id, 3, time);
    c = { ...c, evidence: { ...c.evidence, [id]: [{ time, type: 'quiz', result: true, n: 5, k: 4 }] },
      activity: { ...c.activity, [Journey.day(new Date(time))]: { xp: 10, items: ['learn:' + id] } } } }); return c });
  return ids }"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_page(viewport={"width": 1280, "height": 900}, reduced_motion="reduce", timezone_id="Europe/Berlin")
    p.set_default_timeout(30000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.clock.install(time=START)
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    shelf.examples(p)

    def shot(name, target="#certificate canvas"):
        if SHOTS:
            p.wait_for_timeout(300)
            p.locator(target).screenshot(path=f"{SHOTS}/{name}.png")

    def solve():
        """Answers the open question correctly, whatever its kind."""
        box = p.locator(OPEN).last
        kind = p.evaluate("Player.context().open?.kind")
        s = p.evaluate("Player.context().open")
        if s is None:
            # A guess before the explanation. Any answer will do.
            if box.locator(".option").count():
                return box.locator(".option").first.click()
            if box.locator("input[type=text]").count():
                box.locator("input[type=text]").fill("1")
            return p.click("#deck .primary")
        if kind == "choice":
            return box.locator(f".option[data-index='{s['correct']}']").click()
        if kind == "explain":
            box.locator("textarea").fill("In my own words")
            p.keyboard.press("Enter")
            return p.locator("#lesson .grades button:has-text('Got it')").last.click()
        if kind in ("number", "gap"):
            box.locator("input").fill(str(s["answer"] if kind == "number" else s["accept"][0]))
            return p.keyboard.press("Enter")
        if kind == "sort":
            for i, item in enumerate(s["items"]):
                box.locator(f"[data-item='{i}'] button").nth(item["bin"]).click()
        elif kind == "order":
            while True:
                at = box.evaluate("""(box, items) => { const plain = items.map((t) => { const e = document.createElement('span'); showMath(e, t); return e.textContent }),
                  now = [...box.querySelectorAll('li .text')].map((x) => plain.indexOf(x.textContent)); return now.findIndex((v, j) => j && now[j - 1] > v) }""", s["items"])
                if at < 0:
                    break
                box.locator("li").nth(at).locator("[aria-label='Move up']").click()
        p.click("#deck .primary")

    def finish():
        for _ in range(80):
            if p.locator("#lesson .finish").count():
                return
            if p.locator(OPEN).count():
                solve()
            else:
                p.wait_for_function("!document.activeElement?.disabled")
                p.keyboard.press("Enter")
        raise AssertionError("The lesson does not end: " + p.inner_text("#lesson")[-600:] + p.inner_text("#deck"))

    ids = p.evaluate(ALMOST)
    p.reload()
    p.click("#today button[aria-label='Options for How learning works']")
    assert not p.locator(".menu button:text-is('Certificate')").count(), "Nothing to certify yet"
    p.keyboard.press("Escape")
    p.evaluate("(id) => App.go('lesson', { course: 'learning', lesson: id })", ids[-1])
    finish()
    assert "You completed the whole course." in p.inner_text("#lesson .finish")
    p.click("#deck button:has-text('See your certificate')")
    p.wait_for_selector("#certificate[open]")
    # The name, the numbers and what a screen reader hears.
    p.get_by_label("Name on the certificate").fill("Zoë Łukasz-Őry")
    p.clock.run_for(500)
    said = p.get_attribute("#certificate canvas", "aria-label")
    assert "How learning works, awarded to Zoë Łukasz-Őry, 4 March 2030." in said and f"{len(ids)} skills" in said, said
    facts = p.evaluate(f"Certificate.facts({C})")
    stats = {s["id"]: s["value"] for s in facts["stats"]}
    assert stats["days"] == str(len(ids)) and re.fullmatch(r"\d+%", stats["first"]), stats
    assert f"counts from {(START + timedelta(days=28 - len(ids))).day} March 2030" in p.inner_text("#certificate .sealBox")
    pixels = "() => { const c = document.querySelector('#certificate canvas'); return c.toDataURL().length }"
    before = p.evaluate(pixels)
    p.get_by_label("Days you studied").uncheck()
    assert p.evaluate(pixels) != before
    shot("small")
    # Both files are real and carry the name of the course.
    files = {}
    for kind, start in (("PDF", b"%PDF-1.4"), ("image", b"\x89PNG")):
        with p.expect_download() as got:
            p.click(f"#certificate button:text-is('Save as {kind}')")
        files[kind] = got.value.path().read_bytes()
        assert got.value.suggested_filename.startswith("Certificate How learning works.") and files[kind].startswith(start)
        if SHOTS:
            got.value.save_as(f"{SHOTS}/{got.value.suggested_filename}")
    # The table of the PDF points at its objects.
    pdf = files["PDF"]
    table = pdf[int(re.search(rb"startxref\n(\d+)", pdf)[1]):]
    for n, at in enumerate(re.findall(rb"(\d{10}) 00000 n", table), 1):
        assert pdf[int(at):].startswith(b"%d 0 obj" % n)
    p.evaluate("""() => { window.__TAURI__ = { core: { invoke: async (op, args) => {
      if (op !== 'export_certificate' || args.kind !== 'pdf' || !atob(args.data).startsWith('%PDF-')) throw Error('Invalid export');
      return '/Downloads/' + args.name + '.pdf' } } } }""")
    p.click("#certificate button:text-is('Save as PDF')")
    p.wait_for_selector("#certificate [role=status]:has-text('/Downloads/Certificate How learning works.pdf')")
    p.evaluate("delete window.__TAURI__")
    p.click("#certificate [aria-label=Close]")
    # Choices stay, also after a restart.
    p.clock.set_system_time(START + timedelta(days=30))
    p.reload()
    assert "Completed" in p.inner_text("#today .courseCard:has-text('How learning works')")
    p.click("#today button[aria-label='Options for How learning works']")
    p.click(".menu button:text-is('Certificate')")
    assert p.get_by_label("Name on the certificate").input_value() == "Zoë Łukasz-Őry"
    assert not p.get_by_label("Days you studied").is_checked()
    # A month later. Recalling them from memory earns the seal.
    p.click("#certificate .sealBox button:has-text('now')")
    finish()
    assert "earned its seal" in p.inner_text("#lesson .finish")
    p.click("#lesson .sealBox button")
    assert "you still knew it" in p.inner_text("#certificate .sealBox")
    shot("sealed")
    p.click("#certificate [aria-label=Close]")
    p.set_viewport_size({"width": 390, "height": 844})
    p.evaluate("Certificate.open('learning')")
    assert p.evaluate("document.querySelector('#certificate').scrollWidth <= document.querySelector('#certificate').clientWidth")
    if SHOTS:
        p.screenshot(path=f"{SHOTS}/phone.png")
    p.click("#certificate [aria-label=Close]")
    # A new skill waits, the certificate for the others stays. Later it lists all.
    p.set_viewport_size({"width": 1280, "height": 900})
    counts = p.evaluate("""() => {
      const long = 'Compare $k$ nearest neighbours with a much longer explanation of the idea';
      const make = (paths, each, id) => Courses.add({ id, name: 'Build a tiny ChatGPT yourself', done: [], pages: [], areas: [...Array(paths)].map((_, i) => ({
        source: 'p' + i, name: ['How text becomes numbers', 'Predicting the next word', 'Attention', 'Training', 'Your own model'][i % 5],
        lessons: [...Array(each + (i % 3))].map((_, j) => ({ id: id + i + '-' + j, name: j % 4 ? 'Skill number ' + (j + 1) : long, body: ['x'] })) })) });
      const sizes = [];
      for (const [paths, each, id] of [[5, 4, 'mid'], [9, 12, 'big'], [1, 1, 'one'], [40, 9, 'huge']]) {
        const c = make(paths, each, id), all = Courses.lessons(c).map(t => t.id);
        Courses.update(id, x => ({ ...x, done: all, skipped: Object.fromEntries(all.filter((_, i) => i % 6 === 1).map(t => [t, { time: Date.now(), sure: true }])) }));
        Certificate.settle(id); sizes.push(all.length) }
      Courses.update('mid', c => ({ ...c, areas: [...c.areas, { source: 'new', name: 'More', lessons: [{ id: 'extra', name: 'Extra', body: ['x'] }] }] }));
      const c = Courses.get('mid');
      return { sizes, open: Certificate.complete(c), kept: Certificate.has(c), ideas: Certificate.facts(c).skills.length,
        after: Certificate.facts(Certificate.issue({ ...c, done: [...c.done, 'extra'] })).skills.length } }""")
    assert not counts["open"] and counts["kept"] and counts["ideas"] == counts["sizes"][0] and counts["after"] == counts["sizes"][0] + 1, counts
    for name in ("mid", "big", "one", "huge"):
        p.evaluate("(id) => Certificate.open(id)", name)
        shot(name)
        assert "$" not in p.get_attribute("#certificate canvas", "aria-label")
        p.click("#certificate [aria-label=Close]")
    assert not errors, errors
    browser.close()
print("Certificate, files, seal and long courses passed")
