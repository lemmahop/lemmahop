"""The landing page: one lesson to play, the right download first, and the app itself in a folder below it."""
import english
import os
import re
import shutil
import subprocess
import tempfile
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


ROOT = Path(__file__).parents[2]
WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36"
IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148"
with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
    # GitHub Pages serves it from a folder with the name of the repository.
    env = {**os.environ, "LEMMAHOP_REPO": "someone/fork", "LEMMAHOP_SITE": "https://someone.github.io/fork"}
    subprocess.run(["node", ROOT / "site/build.mjs", f"{folder}/fork"], check=True, env=env, stdout=subprocess.DEVNULL)
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=folder))
    Thread(target=server.serve_forever, daemon=True).start()
    URL = f"http://127.0.0.1:{server.server_port}/fork/"
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))

    def open_page(path="", **options):
        p = browser.new_context(**{"reduced_motion": "reduce", "viewport": {"width": 1280, "height": 860}, **options}).new_page()
        p.set_default_timeout(30000)
        p.problems = []
        p.on("pageerror", lambda e: p.problems.append(str(e)))
        p.on("response", lambda r: r.status >= 400 and p.problems.append(f"{r.status} {r.url}"))
        p.on("request", lambda r: r.url.startswith((URL, "data:", "blob:")) or p.problems.append("Somebody else is asked: " + r.url))
        p.goto(URL + path)
        return p

    def choose(p, language):
        p.click("nav summary")
        p.click(f"nav details a:text-is('{language}')")

    # The lesson: a wrong guess is explained, then use it, then from memory.
    p = open_page(user_agent=WINDOWS)
    assert p.inner_text("#get") == "Download for Windows"
    assert p.get_attribute("#get", "href") == "https://github.com/someone/fork/releases/latest/download/Lemmahop-Windows.exe"
    assert p.evaluate("getComputedStyle(document.querySelector('[data-system=windows]')).order") == "-1"
    p.click("#play button:has-text('Tom')")
    assert "56%" in p.inner_text("#play") and p.locator("#play .right").inner_text().startswith("Nora")
    p.keyboard.press("Enter")
    p.click("#play button:has-text('In a few days')")
    p.keyboard.press("Enter")
    p.click("#play button:text-is('Show the answer')")
    p.click("#play button:text-is('I knew it')")
    assert "That’s how a lesson works." in p.inner_text("#play")
    # The curve comes from the memory model of the app.
    assert "54%" in p.inner_text("#outcome")
    p.fill("#recalls", "3")
    assert "3 short reviews" in p.inner_text("#outcome") and p.locator("#curve circle").count() == 3
    # Every picture and every place on the page is there.
    p.evaluate("for (const x of document.images) x.loading = 'eager'")
    p.wait_for_function("[...document.images].every((x) => x.complete && x.naturalWidth)")
    assert p.evaluate("[...document.querySelectorAll('a[href^=\"#\"]')].filter((a) => !document.querySelector(a.hash)).length") == 0
    assert p.locator("h1").count() == 1 and p.evaluate("[...document.images].every((x) => x.hasAttribute('alt'))")
    card = p.get_attribute("meta[property='og:image']", "content")
    assert card.startswith("https://someone.github.io/fork/") and Path(folder, card.split("github.io/")[1]).exists(), card
    assert not p.problems, p.problems

    # German has the same page. A phone gets the browser version first, because there is no app for it yet.
    choose(p, "Deutsch")
    assert p.get_attribute("html", "lang") == "de" and p.inner_text("#play .kind") == "Hier ist eine Frage zum Ausprobieren. Rate einfach mal."
    parts = "[...document.querySelectorAll('main > section, main h2, main li, main a, dt')].map((x) => x.tagName).join()"
    german = p.evaluate(parts)
    choose(p, "English")
    assert p.evaluate(parts) == german
    p = open_page("de/", user_agent=IPHONE, viewport={"width": 360, "height": 740})
    assert p.locator(".actions a").first.inner_text() == "Im Browser ausprobieren"
    assert p.evaluate("document.documentElement.scrollWidth") <= 360 and not p.problems, p.problems

    # Every other language has the same page, and nothing sticks out on a phone or a tablet.
    for language in ("es", "fr", "tr"):
        p = open_page(language + "/", viewport={"width": 360, "height": 740})
        assert p.get_attribute("html", "lang") == language and p.evaluate(parts) == german
        p.click("nav summary")
        box = p.locator("nav details div").bounding_box()
        assert p.evaluate("[...document.querySelectorAll('nav details a')].every((x) => x.scrollWidth <= x.clientWidth)")
        assert box["x"] >= 0 and box["x"] + box["width"] <= 360, (language, box)
        for width in (360, 620, 900, 1280):
            p.set_viewport_size({"width": width, "height": 800})
            assert p.evaluate("document.documentElement.scrollWidth") <= width, (language, width)
        p.keyboard.press("Escape")
        assert not p.locator("nav details div").is_visible()
        # The lesson and the curve speak it, too.
        p.locator("#play .choices button").nth(1).click()
        p.fill("#recalls", "3")
        said = p.inner_text("#play") + p.inner_text("#outcome")
        assert not re.search(r"\b(the|you|and|{\d})\b", said), (language, said)
        assert not p.problems, p.problems

    # The moon stands clear of the words, which would be unreadable in front of it.
    for width in (360, 390, 560, 700, 860):
        p = open_page(viewport={"width": width, "height": 844}, color_scheme="dark")
        p.evaluate("document.fonts.ready.then(() => new Promise((r) => setTimeout(r, 200)))")
        moon = p.evaluate("""() => {
          const lake = document.querySelector('#lake'), scale = lake.width / lake.clientWidth, g = lake.getContext('2d');
          const bright = (x, y, w, h) => {
            const d = g.getImageData(x * scale, y * scale, w * scale, h * scale).data;
            let n = 0;
            for (let i = 0; i < d.length; i += 4) n += d[i] > 240 && d[i + 1] > 225 && d[i + 2] > 195;
            return n / scale ** 2;
          };
          const box = document.querySelector('.promise').getBoundingClientRect(), nav = [...document.querySelectorAll('header a, header summary')].filter((a) => a.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true })).map((a) => a.getBoundingClientRect());
          return [bright(0, 0, lake.clientWidth, box.bottom), bright(box.left, box.top, box.width, box.height), Math.max(...nav.map((a) => bright(a.left, a.top, a.width, a.height)))];
        }""")
        assert moon[0] > 900 and moon[1] < 60 and moon[2] < 60, (width, moon)

    # The first address opens in the language of the browser and keeps the rest of the address.
    p = open_page("?a=1#download", locale="de-DE")
    p.wait_for_selector("html[lang=de]")
    assert p.url == URL + "de/?a=1#download", p.url
    # Nothing is saved by that. The app in the next folder looks for itself.
    assert p.evaluate("localStorage.length") == 0
    # Whoever chooses English gets it, now and next time, and the app follows.
    choose(p, "English")
    p.wait_for_selector("html[lang=en]")
    p.goto("about:blank")
    p.goto(URL)
    p.click(".brand")
    assert p.url == URL and p.get_attribute("html", "lang") == "en"
    p.goto(URL + "app/")
    p.wait_for_selector("#today button:text-is('Start your first lesson')")
    assert not p.problems, p.problems
    # A link to the German page stays German for everybody, also for search engines.
    p = open_page("de/", locale="en-US")
    assert p.url == URL + "de/" and p.get_attribute("html", "lang") == "de"
    # It works without a place to save the choice and without scripts, too.
    p = open_page("de/", locale="de-DE")
    p.add_init_script("Object.defineProperty(window, 'localStorage', { get() { throw Error('blocked') } })")
    p.goto("about:blank")
    p.goto(URL)
    p.wait_for_selector("html[lang=de]")
    choose(p, "English")
    p.wait_for_selector("html[lang=en]")
    p.click(".brand")
    assert p.url == URL and p.get_attribute("html", "lang") == "en" and not p.problems, p.problems
    p = open_page(locale="de-DE", java_script_enabled=False)
    assert p.url == URL and p.locator("nav details a").count() == 5

    # Somebody else's copy does not carry our imprint. Ours does, on the page and in the app, in both languages.
    assert "mprint" not in p.content() and not Path(folder, "fork/imprint").exists()
    env = {**os.environ, "LEMMAHOP_REPO": "lemmahop/lemmahop"}
    subprocess.run(["node", ROOT / "site/build.mjs", f"{folder}/fork/own"], check=True, env=env, stdout=subprocess.DEVNULL)
    p = open_page("own/", viewport={"width": 360, "height": 740})
    p.click("footer >> text=Privacy")
    assert p.url.endswith("own/imprint/#privacy") and "§ 5" in p.inner_text("main")
    count = "document.querySelectorAll('main h2, main h3, main p, main li, main tr, main a').length"
    english = p.evaluate(count)
    p.click("nav a:text-is('Deutsch')")
    assert p.url.endswith("own/de/imprint/") and p.inner_text("h1") == "Impressum und Datenschutz"
    assert p.evaluate(count) == english and p.evaluate("document.documentElement.scrollWidth") <= 360
    p.click(".brand")
    p.click("footer >> text=Impressum")
    p.goto(URL + "own/app/")
    p.click("#gear")
    p.click("#legal")
    assert p.url.endswith("own/imprint/") and not p.problems, p.problems

    # The app runs in its folder, with its own fonts and with Python.
    p = open_page(user_agent=WINDOWS)
    p.click(".actions [data-app]")
    p.wait_for_selector("#today button:text-is('Start your first lesson')")
    p.evaluate("document.fonts.ready.then(() => 0)")
    fonts = p.evaluate("""() => {
      const own = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replaceAll('"', '')),
        first = (el) => getComputedStyle(el).fontFamily.split(',')[0].replaceAll('"', '');
      return [document.body, document.querySelector('#today h1, #today h2')].map((el) => [first(el), own.includes(first(el))]);
    }""")
    assert len({name for name, _ in fonts}) == 2 and all(there for _, there in fonts), fonts
    assert p.evaluate("""CodeTask.run({ kind: 'code', prompt: '', tests: [{ call: 'twice(4)', want: '8' }] }, 'def twice(x):\\n    return 2 * x').then((r) => r.passed)""")
    assert not p.problems, p.problems
    browser.close()
print("The landing page passed")
