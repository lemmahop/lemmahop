"""How easy it was can be corrected, on the next question and at the end, as if it had been the first choice."""
import english
import os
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
    explain = (prompt) => ({ type: 'check', kind: 'explain', prompt, answer: 'Because it is seven.', points: ['seven'], why: 'Seven.' }),
    lesson = (id) => ({ ...structuredClone(Courses.bundled('chance')).areas[0].lessons[0], id, name: 'Idea ' + id, can: 'use idea ' + id, concept: 'Idea ' + id, requires: [], cards: [explain(id + ' later?')],
      steps: [{ type: 'text', text: 'Three and four is seven.' }, explain(id + ' at the end?')] }),
    memory = (last) => ({ s: 8, d: 5, last, due: now - 1000, reps: 2, lapses: 0, top: 2 });
  Courses.add({ id: 'x', name: 'X', pages: [], done: ['a', 'b', 'c'],
    skipped: { c: now - 9 * day },
    memory: { a: memory(now - 9 * day), b: memory(now - 8 * day), c: memory(now - 7 * day) },
    areas: [{ source: 'p', name: 'P', biome: 'alpine', lessons: ['a', 'b', 'c', 'd'].map(lesson) }] });
  window.start = structuredClone(Courses.get('x'));
}"""
STATE = """(id) => { const c = Courses.get('x'), m = c.memory?.[id]; return {
  gap: m && Math.round((m.due - Memory.morning(Date.now(), 0)) / 86400000), reps: m?.reps, lapses: m?.lapses,
  grades: (c.evidence?.[id] || []).filter((e) => e.type === 'recall').map((e) => e.g), done: c.done.includes(id), skipped: !!c.skipped?.[id] } }"""
# What the first choice would have led to.
WANTED = "([id, g]) => Memory.preview(start, id)[g - 1]"
shots = os.environ.get("SHOTS")

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_context(reduced_motion="reduce", viewport={"width": 390, "height": 800}).new_page()
    p.set_default_timeout(30000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.wait_for_function("!!window.Recall")
    p.evaluate(COURSE)
    state = lambda id: p.evaluate(STATE, id)
    wanted = lambda id, g: p.evaluate(WANTED, [id, g])
    question = lambda: p.inner_text("#lesson .check .prompt").strip()

    def rate(name):
        p.click("#deck button.primary")
        p.click(f"#lesson .check .grades button:has-text('{name}')")

    def change(name, idea="", where=".rated"):
        p.click(f"#lesson {where}:has-text('{idea}') button:has-text('Change')")
        p.click(f"#lesson {where} .grades button:has-text('{name}')")
        p.wait_for_selector(f"#lesson {where}:has-text('{name}') button:has-text('Change')")

    p.evaluate("App.go('lesson', { recall: ['a', 'b', 'c'].map((lesson) => ({ course: 'x', lesson })), back: 'x' })")
    p.wait_for_selector("#lesson .check")
    order = []
    # A slip of the finger: forgotten, and the lesson would have come again.
    order.append(question()[0])
    a = order[0]
    rate("Forgot")
    p.wait_for_function("(old) => document.querySelector('#lesson .check .prompt').textContent.trim()[0] !== old", arg=a)
    assert state(a)["gap"] == 1 and p.locator("#lesson .rated").inner_text().startswith(f"“Idea {a}”: Forgot")
    change("Easy")
    s = state(a)
    assert s == {"gap": wanted(a, 4), "reps": 3, "lapses": 0, "grades": [4], "done": True, "skipped": False}, s
    if shots:
        p.screenshot(path=f"{shots}/rated.png")
    # The question that is open now is still the same, and nothing is asked twice.
    b = question()[0]
    assert b != a
    rate("Got it")
    p.wait_for_function("(old) => document.querySelector('#lesson .check .prompt').textContent.trim()[0] !== old", arg=b)
    c = question()[0]
    assert sorted([a, b, c]) == ["a", "b", "c"], (a, b, c)
    rate("Shaky")
    p.wait_for_selector("#lesson .finish h2:has-text('All of it is still there')")
    # At the end every rating can still be changed. The skipped idea gets its lesson back, and loses it again.
    p.click("#lesson .ratings summary")
    one = lambda idea: f".ratings .rated:has-text('Idea {idea}')"
    change("Forgot", where=one("c"))
    assert state("c")["skipped"] is False and state("c")["done"] is False
    p.wait_for_selector("#lesson .finish:has-text('lesson is back')")
    p.wait_for_selector("#lesson .finish h2:has-text('2 of 3 still there')")
    change("Got it", where=one("c"))
    s = state("c")
    assert (s["gap"], s["done"], s["skipped"], s["grades"]) == (wanted("c", 3), True, False, [3]), s
    p.wait_for_selector("#lesson .finish h2:has-text('All of it is still there')")
    change("Forgot", where=one("b"))
    change("Shaky", where=one("b"))
    s = state("b")
    assert (s["gap"], s["reps"], s["lapses"], s["grades"]) == (wanted("b", 2), 3, 0, [2]), s
    if shots:
        p.screenshot(path=f"{shots}/ratings.png", full_page=True)

    # The same at the end of a lesson, where the date in the text follows.
    p.evaluate("App.go('lesson', { course: 'x', lesson: 'd', fresh: true })")
    p.click("#deck button.primary")
    p.wait_for_selector("#lesson .check textarea")
    rate("Shaky")
    p.wait_for_selector("#lesson .finish .rated:has-text('Shaky')")
    text = p.inner_text("#lesson .finish p[role=status]")
    change("Easy", where=".finish .rated")
    s = state("d")
    assert s["reps"] == 1 and s["gap"] == p.evaluate("Memory.preview({ ...start, memory: {} }, 'd')[3]"), s
    assert p.inner_text("#lesson .finish p[role=status]") != text
    if shots:
        p.screenshot(path=f"{shots}/lesson.png")
    assert not errors, errors
    browser.close()
print("A rating can be corrected")
