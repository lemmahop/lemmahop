"""The calculator in a lesson, on a wide window and a phone, and the issue form: it opens everywhere and is readable."""
import english
import os
import shutil
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
SHOTS = os.environ.get("SHOTS")
# Opens one question of the wanted kind as a recall.
ASK = """(kind) => { for (const c of Courses.all()) for (const a of Courses.areas(c)) for (const t of a.lessons) {
  const step = Lesson.steps(t).find((s) => s.type === "check" && s.kind === kind && !s.guess);
  if (step) { App.go("lesson", { recall: [{ course: c.id, lesson: t.id }], fresh: { [t.id]: { step } } }); return step }
} }"""
CONTRAST = """(e) => {
  const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const light = (color) => { c.clearRect(0, 0, 1, 1); c.fillStyle = color; c.fillRect(0, 0, 1, 1);
    const [r, g, b] = [...c.getImageData(0, 0, 1, 1).data].map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b };
  let back = e;
  while (getComputedStyle(back).backgroundColor === "rgba(0, 0, 0, 0)") back = back.parentElement;
  const [a, b] = [light(getComputedStyle(e).color), light(getComputedStyle(back).backgroundColor)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05) }"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_page(viewport={"width": 1280, "height": 860}, reduced_motion="reduce", color_scheme="dark")
    p.set_default_timeout(30000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("dialog", lambda d: (errors.append(d.message), d.dismiss()))
    p.goto(f"http://127.0.0.1:{server.server_port}/")

    def shot(name):
        if SHOTS:
            p.screenshot(path=f"{SHOTS}/{name}.png")

    assert p.evaluate(ASK, "choice")
    p.wait_for_selector("#lesson .option")
    p.keyboard.press("c")
    pad = p.locator("#calculator textarea")
    # Digits and letters are typed here and do not answer the question or open Pip.
    p.keyboard.type("monthly = 8 customers * €25\nyearly = €120 / 12\nmonthly + yearly")
    assert p.locator("#calculator .results").inner_text().split() == ["€200", "€10", "€210"]
    assert not p.locator("#lesson .feedback").count() and p.locator("#dock").is_hidden()
    # The question can still be scrolled clear of the pad.
    p.evaluate("scrollTo(0, document.documentElement.scrollHeight)")
    last, top = p.locator("#lesson .option").last.bounding_box(), p.locator("#calculator").bounding_box()["y"]
    assert last["y"] + last["height"] < top, (last, top)
    # Results sit on the line they belong to.
    rows = [p.locator("#calculator .results > *").nth(i).bounding_box()["y"] for i in range(3)]
    assert [round(b - a) for a, b in zip(rows, rows[1:])] == [28, 28], rows
    shot("wide")
    p.keyboard.press("Escape")
    assert p.locator("#calculator").is_hidden() and p.locator("#lesson").is_visible()
    assert p.evaluate("document.activeElement.id") == "calc"
    # A number question takes the result.
    p.set_viewport_size({"width": 390, "height": 844})
    step = p.evaluate(ASK, "number")
    assert step
    p.wait_for_selector("#lesson .entry input")
    p.click("#calc")
    assert pad.input_value().startswith("monthly"), "The sheet stays for the next question"
    p.get_by_role("button", name="Clear").click()
    pad.fill(f"{step['answer']} * 2\nprev / 2")
    p.evaluate("scrollTo(0, document.documentElement.scrollHeight)")
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
    for button in p.locator("#deck button:visible").all():
        box = button.bounding_box()
        assert box["x"] >= 0 and box["x"] + box["width"] <= 390, (button.inner_text(), box)
    entry = p.locator("#lesson .entry input").bounding_box()
    assert entry["y"] + entry["height"] < p.locator("#calculator").bounding_box()["y"]
    shot("phone")
    p.locator("#calculator .results button").last.click()
    assert abs(float(p.input_value("#lesson .entry input")) - step["answer"]) < 1e-9
    p.keyboard.press("Enter")
    p.wait_for_selector("#lesson .feedback.right")
    p.set_viewport_size({"width": 1280, "height": 860})
    for theme in ["dusk", "day", "jetbrains", "darcula", "intellij"]:
        p.evaluate("(t) => Theme.set(t)", theme)
        p.evaluate("document.activeElement.blur()")
        p.keyboard.press("Shift+B")
        p.wait_for_selector("#feedback[open]")
        p.fill("#feedback textarea", "Readable")
        for field in ["#feedback textarea", "#feedback input[required]", "#feedback #notice", "#feedback"]:
            ratio = p.locator(field).evaluate(CONTRAST)
            assert ratio >= 4.5, (theme, field, ratio)
        if theme == "dusk":
            shot("feedback")
        p.click("#feedback #cancel")
        p.wait_for_selector("#feedback", state="hidden")
    # Every place can be reported, whatever colours it uses.
    p.evaluate("Theme.set('dusk')")
    for place in ["today", "course", "mind"]:
        p.evaluate("(v) => v === 'course' ? App.go(v, { id: Courses.all()[0].id }) : App.go(v)", place)
        p.wait_for_timeout(300)
        p.keyboard.press("Shift+B")
        p.wait_for_selector("#feedback[open]")
        p.check("#feedback [type=checkbox]")
        p.wait_for_selector("#feedback canvas")
        p.click("#feedback #cancel")
        p.wait_for_selector("#feedback", state="hidden")
    assert not errors, errors
    browser.close()
print("Calculator and issue form passed")
