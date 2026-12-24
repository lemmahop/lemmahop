"""The course about the app, played to the certificate. Everything it tells the learner to do really works."""
import english
import json
import re
import shutil
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parents[2]
GOAL = {"en": "I want to understand tides, for a sailing trip in May. I know school physics.",
        "de": "Ich möchte Gezeiten verstehen, für einen Segeltörn im Mai. Schulphysik kann ich."}


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT / "ui"))
Thread(target=server.serve_forever, daemon=True).start()


def tour(language, options):
    end = "" if language == "en" else "." + language
    lessons = [t for name in ("steps", "own") for t in json.loads((ROOT / f"examples/lemmahop/{name}{end}.json").read_text())["lessons"]]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        p = browser.new_context(locale=language, reduced_motion="reduce", **options).new_page()
        p.set_default_timeout(30000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        now = p.locator("#lesson .step").last

        def on():
            assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
            p.click("#deck .primary")

        def choose(s, wrong=False):
            texts = [x["text"].replace("**", "") for x in s["options"]]
            now.locator(".option", has_text=texts[0 if wrong else s["correct"]]).click()

        def answer(s, text="In my own words"):
            """One step as a learner does it who knows the answer."""
            if s["type"] == "example":
                for _ in s["steps"][1:]:
                    on()
            if s["type"] != "check":
                # An experiment comes together with the text before it.
                return None if s["type"] == "try" else on()
            if s["kind"] == "choice":
                choose(s)
            if s["kind"] == "order":
                for i, item in enumerate(s["items"]):
                    while now.locator("li").nth(i).locator(".text").inner_text() != item:
                        now.locator("li", has_text=item).locator("button").first.click()
                on()
            if s["kind"] == "sort":
                for x in s["items"]:
                    now.locator(".sortItem", has_text=x["text"]).locator(".segments button").nth(x["bin"]).click()
                on()
            if s["kind"] == "explain":
                p.locator("#lesson .steps textarea").last.fill(text)
                on()
                return p.locator(".grades button").nth(2).click()
            on()

        def first_try():
            """The end says how many questions were right. A mistake on purpose is not one."""
            said = p.locator("#lesson .finish")
            said.wait_for()
            text = said.inner_text()
            assert re.search(r"(All \d questions r|\nR)ight at the first try|(Alle \d Fragen b|\nB)eim ersten Versuch richtig", text), text
            return text

        # 1. Get one wrong on purpose, take a hint, use the calculator, press Too easy.
        steps = lessons[0]["steps"]
        assert lessons[0]["name"] in p.inner_text("#today .hero")
        p.click("#today .actions .primary")
        for s in steps[:3]:
            answer(s)
        choose(steps[3], wrong=True)
        assert steps[3]["options"][0]["why"] in now.inner_text()
        answer(steps[3])
        p.click("#hint")
        assert steps[4]["hint"] in now.inner_text()
        answer(steps[4])
        p.click("#calc")
        p.fill("#calculator textarea", "37*43")
        p.click("#calculator .results button")
        p.click("#calc")
        on()
        on()
        p.click("#tooEasy")
        answer(steps[8])
        # The one that went wrong comes back at the end, and then in the learner's own words.
        assert steps[3]["options"][1]["text"] in now.inner_text()
        answer(steps[3])
        answer(steps[9])
        first_try()
        on()

        # 2. Leave in the middle and come back to the same place.
        steps = lessons[1]["steps"]
        for s in steps[:7]:
            answer(s)
        assert p.locator("#skipDeed").is_visible() and steps[7]["done"] not in now.inner_text()
        p.click("#back")
        p.click("#stopCard .primary")
        assert steps[7]["done"] in now.inner_text()
        for s in steps[7:]:
            answer(s)
        first_try()
        on()

        # 3. Open Pip, select a dotted word.
        steps = lessons[2]["steps"]
        answer(steps[0])
        p.click("#askPip")
        assert steps[1]["done"] in now.inner_text()
        p.locator("#dock header button").last.click()
        on()
        p.click("#lesson .conceptLink")
        assert "**" not in p.inner_text("#conceptReader") and p.locator("#conceptReader .meaning strong").count()
        p.keyboard.press("Escape")
        assert steps[2]["done"] in now.inner_text()
        for s in steps[2:]:
            answer(s)
        first_try()
        on()

        # 4. A real goal.
        for s in lessons[3]["steps"]:
            answer(s, GOAL[language])
        assert GOAL[language] in first_try()
        on()

        # 5. Look at What you know and come back over the start page. The last lesson ends with the certificate.
        steps = lessons[4]["steps"]
        for s in steps[:5]:
            answer(s)
        p.click("#back")
        p.click("#places button[data-view=mind]")
        p.click("#places button[data-view=today]")
        p.click("#today .actions .primary")
        assert steps[5]["done"] in now.inner_text()
        for s in steps[5:]:
            answer(s)
        first_try()
        on()
        p.wait_for_selector("#certificate canvas")
        assert p.evaluate("Certificate.complete(Courses.get('lemmahop'))")
        p.keyboard.press("Escape")

        # The goal from lesson 4 goes to the planner. Without an AI it waits there with the goal in the field.
        p.evaluate("([lesson]) => App.go('lesson', { course: 'lemmahop', lesson, fresh: true })", ["lemmahop-goal"])
        for s in lessons[3]["steps"]:
            answer(s, GOAL[language])
        p.locator("#lesson .finish button", has_text="Plan this course" if language == "en" else "Diesen Kurs planen").click()
        p.wait_for_selector("#create:not([hidden])")
        assert p.input_value("#goalText") == GOAL[language]
        assert not errors, errors
        browser.close()


with ThreadPoolExecutor(2) as pool:
    for part in [pool.submit(tour, "en", {"viewport": {"width": 1180, "height": 860}}),
                 pool.submit(tour, "de", {"viewport": {"width": 360, "height": 740}, "has_touch": True, "is_mobile": True})]:
        part.result()
print("The course about the app passed")
