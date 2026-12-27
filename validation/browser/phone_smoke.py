"""Every place on a phone, in landscape and on a tablet, with touch. Nothing is cut off, zooms or hides behind the notch.

ENGINE=webkit runs it in the engine of Safari and the desktop app. The browsers come from
  nix build --inputs-from . nixpkgs#playwright-driver.browsers --out-link /tmp/browsers
  PLAYWRIGHT_BROWSERS_PATH=/tmp/browsers PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true ENGINE=webkit python3 phone_smoke.py
"""
import english
import shelf
import os
import shutil
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
ENGINE, SHOTS = os.environ.get("ENGINE", "chromium"), os.environ.get("SHOTS")
SIZES = {"small": (360, 640), "phone": (390, 844), "wide": (844, 390), "tablet": (820, 1180)}
LEARNED = """() => { const all = Courses.lessons(Courses.get('learning')).map(t => t.id), day = 86400000, start = Date.now() - 40 * day;
  Courses.update('learning', c => { all.forEach((id, i) => { const time = start + i * day;
    c = Memory.rate({ ...c, done: [...c.done, id] }, id, 3, time);
    c = { ...c, evidence: { ...c.evidence, [id]: [{ time, type: 'quiz', result: true }] } } });
  return { ...c, target: { goal: 'Learn better' } } }) }"""
ASK = """(kind) => { for (const c of Courses.all()) for (const a of Courses.areas(c)) for (const t of a.lessons) {
  const step = Lesson.steps(t).find((s) => s.type === "check" && s.kind === kind && !s.guess);
  if (step) return App.go("lesson", { recall: [{ course: c.id, lesson: t.id }], fresh: { [t.id]: { step } } }) } }"""
LOOK = """() => {
  const found = [], W = innerWidth, H = innerHeight,
    name = (e) => (e.id ? "#" + e.id + " " : "") + (e.getAttribute("aria-label") || e.innerText || e.tagName).trim().slice(0, 40);
  const top = [...document.querySelectorAll("dialog[open]")].at(-1) || document.body;
  if (document.documentElement.scrollWidth > W + 1) found.push("page wider than the screen");
  for (const e of top.querySelectorAll("button, a, input, select, textarea, summary, h1, h2, h3, p, canvas")) {
    const s = getComputedStyle(e), r = e.getBoundingClientRect();
    if (!r.width || !r.height || e.closest("#map") || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    let scrolls = false;
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX)) scrolls = true;
    if (!scrolls && (r.right > W + 1 || r.left < -1) && r.right > 0 && r.left < W) found.push("cut off: " + name(e));
    if (e.closest("#deck") && r.bottom > H + 1) found.push("below the screen: " + name(e));
    if (e.matches("input:not([type=checkbox], [type=radio], [type=range], [type=file]), select, textarea") && parseFloat(s.fontSize) < 16) found.push("would zoom: " + name(e));
    if (e.matches("button, summary") && (r.height < 32 || r.width < 28) && !e.matches(".link")) found.push("hard to tap: " + name(e));
  }
  const d = top.tagName === "DIALOG" && top.getBoundingClientRect();
  if (d && (d.top < -1 || d.bottom > H + 1 || d.right > W + 1)) found.push("dialog outside the screen");
  return [...new Set(found)] }"""


def places(p):
    js = lambda code: lambda: p.evaluate(code)
    menu = "#today button[aria-label='Options for How learning works']"
    yield "today", js("App.go('today')")
    yield "menu", lambda: (p.locator(menu).scroll_into_view_if_needed(), p.click(menu))
    yield "goal", lambda: p.click(".menu button:text-is('Goal and pace')")
    yield "course", lambda: (p.reload(), p.evaluate("App.go('course', { id: 'chance' })"))
    yield "contents", lambda: p.get_by_role("button", name="Contents").first.click()
    yield "lesson", js("App.go('lesson', { course: 'chance', lesson: Courses.next(Courses.get('chance')).id, fresh: true })")
    yield "pip", js("Pip.open()")
    yield "read", js("Pip.close(); App.go('lesson', { course: 'learning', lesson: Courses.lessons(Courses.get('learning'))[0].id, read: true })")
    for kind in ["choice", "number", "order", "sort", "gap", "explain"]:
        yield kind, lambda kind=kind: p.evaluate(ASK, kind)
    yield "calculator", lambda: p.click("#calc")
    yield "mind", js("App.go('mind')")
    yield "create", js("App.go('create', { ways: true })")
    yield "teach", js("Pip.teach('learning', Courses.areas(Courses.get('learning'))[0].source)")
    yield "notes", js("App.go('today'); App.notes(true)")
    yield "settings", lambda: (p.evaluate("App.notes(false)"), p.click("#gear"))
    yield "certificate", lambda: (p.reload(), p.evaluate("Certificate.open('learning')"))
    yield "notebook", lambda: (p.reload(), p.evaluate("Courses.select('chance'); openPythonNotebook(Courses.lessons(Courses.get('chance'))[5], 'chance')"))
    yield "tutor", lambda: (p.reload(), p.evaluate("courseTutor.configure(() => {})"))


def run(size):
    w, h = SIZES[size]
    with sync_playwright() as pw:
        browser = getattr(pw, ENGINE).launch(**({"executable_path": shutil.which("chromium")} if ENGINE == "chromium" else {}))
        p = browser.new_context(viewport={"width": w, "height": h}, has_touch=True, is_mobile=True, reduced_motion="reduce", color_scheme="dark").new_page()
        p.set_default_timeout(10000 if ENGINE == "chromium" else 30000)
        problems = []
        p.on("pageerror", lambda e: problems.append(f"{size}: {e}"))
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        shelf.examples(p)
        p.evaluate(LEARNED)
        p.reload()
        for name, act in places(p):
            act()
            p.wait_for_timeout(150)
            problems += [f"{size}, {name}: {x}" for x in p.evaluate(LOOK)]
            if SHOTS:
                p.screenshot(path=f"{SHOTS}/{ENGINE}-{size}-{name}.png")
        if ENGINE == "chromium" and size == "phone":
            # A notch above, the home bar below, and an open keyboard.
            p.reload()
            p.context.new_cdp_session(p).send("Emulation.setSafeAreaInsetsOverride", {"insets": {"top": 59, "bottom": 34}})
            p.evaluate(ASK, "explain")
            p.wait_for_selector("#deck .primary")
            assert p.locator("#back").bounding_box()["y"] >= 59, "The header is under the notch"
            main = p.locator("#deck .primary").bounding_box()
            assert main["y"] + main["height"] <= h - 34, "The button is under the home bar"
            assert p.locator("#deck kbd").first.is_hidden(), "No keyboard hints on a touch screen"
            p.evaluate("document.documentElement.style.setProperty('--keyboard', '336px')")
            p.wait_for_function("document.querySelector('#deck .primary').getBoundingClientRect().bottom <= innerHeight - 336")
        browser.close()
    return problems


# A tap with the Apple Pencil slips a little, and WebKit makes no click of it.
PENCIL = """([selector, slip, own]) => {
  const el = document.querySelector(selector), box = el.getBoundingClientRect(), x = box.x + box.width / 2, y = box.y + box.height / 2;
  window.clicks = 0;
  el.addEventListener("click", () => window.clicks++);
  const send = (type, dx) => { const touch = new Touch({ identifier: 1, target: el, clientX: x + dx, clientY: y });
    Object.defineProperty(touch, "touchType", { value: window.finger ? "direct" : "stylus" });
    return el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === "touchend" ? [] : [touch], changedTouches: [touch] })) };
  send("touchstart", 0);
  const kept = send("touchend", slip);
  return [window.clicks, kept] }"""


def touch():
    with sync_playwright() as pw:
        browser = getattr(pw, ENGINE).launch(**({"executable_path": shutil.which("chromium")} if ENGINE == "chromium" else {}))
        p = browser.new_context(viewport={"width": 820, "height": 1180}, has_touch=True, is_mobile=True, reduced_motion="reduce").new_page()
        p.set_default_timeout(10000)
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        shelf.examples(p)
        # Before the styles are there, the button is tiny and somewhere else.
        p.wait_for_function("document.querySelector('#gear').offsetWidth > 40")
        assert p.evaluate(PENCIL, ["#gear", 9]) == [1, False], "A tap that slips is one click, and WebKit adds none"
        assert p.is_visible("#preferences")
        assert p.evaluate(PENCIL, ["#gear", 60])[0] == 0, "Whoever moves away does not press"
        p.evaluate("window.finger = true")
        assert p.evaluate(PENCIL, ["#gear", 0]) == [0, True], "A finger is left to WebKit"
        p.evaluate("App.go('lesson', { course: 'learning', lesson: Courses.lessons(Courses.get('learning'))[0].id, read: true })")
        # The menu of the system opens on either side of what is marked, so the button keeps away.
        place = """(top) => { const text = document.querySelector("#lesson .step.text p");
          text.style.cssText = `position:fixed;left:40px;top:${top}px;margin:0`;
          getSelection().selectAllChildren(text) }"""
        for top in (70, 300, 560, 800, 1000, 1100):
            p.evaluate(place, top)
            p.wait_for_function("""(top) => { document.dispatchEvent(new Event("scroll")); const b = document.querySelector("#askPassage")?.getBoundingClientRect(),
              s = getSelection().getRangeAt(0).getBoundingClientRect(), deck = document.querySelector("#deck").getBoundingClientRect();
              return b && Math.abs(s.top - top) < 9 && b.top >= 64 && b.bottom <= (deck.height ? deck.top : innerHeight) &&
                (b.top - s.bottom >= 100 || s.top - b.bottom >= 100) }""", arg=top)
        # iOS drops the selection when the button is touched. It works nevertheless.
        quote = p.evaluate("getSelection().toString().trim()")
        p.evaluate("""() => { const b = document.querySelector("#askPassage");
          b.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); getSelection().removeAllRanges() }""")
        p.wait_for_timeout(100)
        p.evaluate("document.querySelector('#askPassage').click()")
        assert p.inner_text("#talk .quoted").strip() == quote
        browser.close()
    return []


with ThreadPoolExecutor(5) as pool:
    other = pool.submit(touch)
    problems = [x for part in pool.map(run, SIZES) for x in part] + other.result()
assert not problems, "\n".join(problems)
print("Phone, landscape and tablet passed")
