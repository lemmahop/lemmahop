"""The app starts in the language of the computer. It can be changed, and nothing is lost."""
import json
import re
import shelf
import shutil
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_port}/"
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    c = browser.new_context(locale="de-AT", reduced_motion="reduce", viewport={"width": 900, "height": 900})
    p = c.new_page()
    p.set_default_timeout(30000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(URL)

    # The whole first page, and the course that comes with the app.
    assert p.get_attribute("html", "lang") == "de"
    assert p.inner_text("#today h1") == "So läuft eine Lektion"
    assert p.inner_text("#today .heroText button.primary") == "Erste Lektion starten"
    assert p.locator("#today .courseCard").first.inner_text().startswith("Lemmahop kennenlernen")
    assert p.get_attribute("#gear", "aria-label").startswith("Einstellungen")

    # A lesson: the question is content, everything around it is the app.
    shelf.examples(p)
    p.click("#today .heroText button.primary")
    p.click("#lesson button.primary:has-text('Weiter')")
    p.click("#lesson button:has-text('Mia, sie hat alles zweimal gesehen')")
    p.keyboard.press("Enter")
    p.wait_for_selector("#lesson .feedback:has-text('Behalte deine Vermutung im Kopf.')")
    assert p.evaluate("Memory.distance(5)") == "in 5 Tagen"
    p.evaluate("Courses.update('learning', c => ({...c, done: ['learning-recall']}))")

    # The tutor hears about it, and a tap on a suggestion asks in German.
    asked = p.evaluate("""async () => { const seen = []; const old = Travel.limited; Travel.limited = async (run) => { throw Error('stop'); };
      const capture = tutorHistory.capture; tutorHistory.capture = (c, t, run) => { seen.push(c.prompt); return run(); };
      Travel.limited = async (run) => { try { await run(); } catch {} throw Error('stop'); };
      await Tutor.ask({ prompt: 'Hallo', kind: 'chat' }).catch(() => {}); Travel.limited = old; tutorHistory.capture = capture; return seen; }""")
    assert "uses the app in German" in asked[0], asked

    # Words in code are content, even if the app knows them.
    assert p.evaluate("h('code', 'and').textContent + h('p', 'and').textContent + math('p', 'and').textContent") == "andundand"

    # Other language, same progress.
    p.evaluate("App.go('today')")
    assert p.is_hidden(".speaks")
    p.click("#gear")
    p.select_option("#language", "en")
    p.wait_for_selector("html[lang=en] #today h1:has-text('a new lesson')")
    assert p.get_attribute("html", "lang") == "en"
    assert p.evaluate("[Courses.get('learning').name, Courses.get('learning').done, Words.wish]") == ["How learning works", ["learning-recall"], ""]
    p.reload()
    p.wait_for_selector("html[lang=en] #today h1:has-text('a new lesson')")

    # A name the learner gave stays in every language.
    p.evaluate("Courses.update('learning', c => ({...c, name: 'Mine'}))")
    assert p.evaluate("Courses.get('learning').name") == "Mine"
    c.close()

    # Whoever used the app before the choice existed keeps English.
    c = browser.new_context(locale="de-DE")
    c.add_init_script("if (!localStorage.length) localStorage.setItem('lemmahop-theme', 'day')")
    p = c.new_page()
    p.goto(URL)
    assert p.get_attribute("html", "lang") == "en"
    p.select_option(".speaks select", "de")
    p.wait_for_selector("#today h1:text-is('So läuft eine Lektion')")
    c.close()

    # A language without a list starts in English, on a phone as well.
    p = browser.new_page(locale="pl-PL", viewport={"width": 360, "height": 740})
    p.goto(URL)
    assert p.get_attribute("html", "lang") == "en" and p.is_visible(".speaks select")
    assert p.evaluate("document.documentElement.scrollWidth") <= 360

    # Every other language: the same app in other words, and it fits on a phone.
    TIGHT = """() => [document.documentElement.scrollWidth > innerWidth && 'the page', ...[...document.querySelectorAll('button, h1, h2, h3, label, a, summary, select')]
      .filter((x) => x.checkVisibility({ visibilityProperty: true }) && x.getBoundingClientRect().width > 2)
      .filter((x) => x.scrollWidth > x.clientWidth + 2 && getComputedStyle(x).display !== 'inline')
      .map((x) => x.outerHTML.slice(0, 160))].filter(Boolean)"""
    for language in ("de", "es", "fr", "tr"):
        course = json.loads(Path(f"examples/lemmahop/course.{language}.json").read_text())
        lesson = json.loads(Path(f"examples/lemmahop/steps.{language}.json").read_text())["lessons"][0]
        c = browser.new_context(locale=language, reduced_motion="reduce", viewport={"width": 360, "height": 740})
        p = c.new_page()
        p.set_default_timeout(30000)
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.goto(URL)
        assert p.get_attribute("html", "lang") == language
        assert p.inner_text("#today h1") == lesson["name"]
        assert p.locator("#today .courseCard").first.inner_text().startswith(course["name"])
        p.evaluate("Courses.open('chance')")
        for go in ("App.go('today')", "App.go('course', { id: 'lemmahop' })", "App.go('course', { id: 'chance' })", "App.go('mind')", "App.go('create')", "App.go('lesson', { course: 'lemmahop', lesson: 'lemmahop-lesson' })"):
            p.evaluate(go)
            p.wait_for_timeout(150)
            assert p.evaluate(TIGHT) == [], (language, go, p.evaluate(TIGHT))
            # An empty list must not leave its length on the page.
            assert not re.search(r"^(0|NaN|undefined|null)$", p.inner_text("body"), re.M), (language, go)
        p.evaluate("App.go('today')")
        p.click("#gear")
        p.wait_for_selector("#language")
        assert p.locator("#language option").all_inner_texts() == ["English", "Deutsch", "Español", "Français", "Türkçe"]
        assert p.evaluate(TIGHT) == [], (language, p.evaluate(TIGHT))
        c.close()
    assert not errors, errors
print("The app speaks every language passed")
