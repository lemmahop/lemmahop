"""“I’m sure” in a recall: what it wins and costs, and the longest time an idea was still there."""
import english
import shutil
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
COURSE = """() => {
  const day = 86400000, now = Date.now(),
    lesson = (id) => ({ ...structuredClone(Courses.bundled('chance')).areas[0].lessons[0], id, name: 'Idea ' + id, can: 'use ' + id, concept: 'Idea ' + id, requires: [],
      cards: [{ type: 'check', kind: 'number', prompt: id + ': what is 3 plus 4?', answer: 7, why: 'Count on.', hint: 'Use your fingers.' }], steps: [{ type: 'text', text: 'Seven.' }] }),
    ids = ['a', 'b', 'c'];
  Courses.add({ id: 'x', name: 'X', pages: [], done: ids,
    evidence: Object.fromEntries(ids.map((id, i) => [id, [{ time: now - (20 + i * 5) * day, type: 'recall', result: true, g: 3 }]])),
    memory: Object.fromEntries(ids.map((id, i) => [id, { s: 20, d: 5, last: now - (20 + i * 5) * day, due: now - day, reps: 2, lapses: 0, top: 2 }])),
    areas: [{ source: 'p', name: 'First', biome: 'alpine', lessons: ids.map(lesson) }] });
}"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_context(reduced_motion="reduce", viewport={"width": 390, "height": 844}).new_page()
    p.set_default_timeout(30000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.wait_for_function("!!window.Courses")
    p.evaluate(COURSE)
    ask = lambda *ids: p.evaluate("(ids) => App.go('lesson', { recall: ids.map((lesson) => ({ course: 'x', lesson })), back: 'x' })", list(ids))
    last = lambda id: p.evaluate("(id) => Courses.get('x').evidence[id].at(-1)", id)

    def answer(value):
        p.locator("#lesson .check input").last.fill(value)
        p.keyboard.press("Enter")

    ask("a", "b", "c")
    # --- right and sure: easy. The letter works outside of a field.
    plan = p.evaluate("Memory.preview(Courses.get('x'), 'a')")
    p.evaluate("document.activeElement.blur()")
    p.keyboard.press("s")
    p.wait_for_selector("#sure[aria-pressed=true]")
    assert "Right: it comes back in" in p.inner_text(".wager") and "one extra recall" in p.inner_text(".wager")
    answer("7")
    p.wait_for_selector("#deck >> text=Continue")
    assert last("a")["g"] == 4 and last("a")["u"] == 1 and not p.locator(".wager").count()
    p.click("#deck .primary")
    # --- a hint ends the bet
    p.click("#sure")
    p.click("#hint")
    assert not p.locator("#sure").count()
    answer("7")
    p.wait_for_selector("#deck >> text=Continue")
    assert last("b")["g"] == 2 and "u" not in last("b")
    p.click("#deck .primary")
    # --- wrong and sure. The second try at the end has no bet.
    p.click("#sure")
    answer("9")
    p.wait_for_selector("text=Not this time")
    assert last("c")["g"] == 1 and last("c")["u"] == 1
    p.click("#deck .primary")
    p.wait_for_selector("text=One more look")
    assert not p.locator("#sure").count()
    answer("7")
    p.click("#deck .primary")
    # --- the end says how good the feeling was and what lasted
    p.wait_for_selector("text=You were right 1 of the 2 times you were sure.")
    assert p.is_visible("text=“Idea a” was still there after 20 days. That is your longest so far.")

    # --- the next day the missed one owes a recall more
    p.evaluate("Courses.update('x', (c) => ({ ...c, evidence: { ...c.evidence, c: c.evidence.c.map((e) => ({ ...e, time: e.time - 86400000 })) }, memory: { ...c.memory, c: { ...c.memory.c, last: c.memory.c.last - 86400000 } } }))")
    ask("c")
    assert not p.locator("#sure").count()
    answer("7")
    p.wait_for_selector("text=Finish")
    assert last("c")["g"] == 2

    # --- after enough bets the page about what you know says how far to trust it
    assert not p.evaluate("App.go('mind'), document.querySelector('#mind').innerText.includes('I’m sure')")
    p.evaluate("Courses.update('x', (c) => ({ ...c, evidence: { ...c.evidence, a: Array.from({ length: 8 }, (_, i) => ({ time: Date.now() - (i + 1) * 1000, type: 'recall', result: i > 1, g: i > 1 ? 4 : 1, u: 1 })) } }))")
    p.evaluate("App.go('today'); App.go('mind')")
    p.wait_for_selector("text=you are right 67% of the time. A second look before you bet would pay off.")
    assert not errors, errors
    browser.close()
server.shutdown()
print("sure smoke passed")
