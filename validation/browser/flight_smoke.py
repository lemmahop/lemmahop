"""Pip flies to the exact place that the feedback is about, and home again."""
import english
import json
import os
import re
import shutil
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
WEB = re.search(r"export const WEB = String\.raw`(.*?)`;", Path("app/kit/examples.ts").read_text(), re.S)[1]
SETUP = """(()=>{
  if(window.origin==='null')return;
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.calls=[];window.say='';window.verdict=null;
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    if(cmd!=='tutor')return null;
    calls.push(data.request);
    if(data.request.schema)return {answer:JSON.stringify(verdict),data:verdict,usage:{input:1,output:1}};
    const half=say.indexOf('</show>')+9;
    data.onEvent.onmessage({text:say.slice(0,half)});await new Promise((r)=>setTimeout(r,250));
    return {answer:say,data:null,usage:{input:1,output:1}}}}};
})()"""
COURSE = """(web) => {
  const text = (text) => ({ type: 'text', text }),
    order = { type: 'check', kind: 'order', prompt: 'Put the program in order.', items: ['`total = 0`', '`for n in nums:`', '`    total += n`', '`print(total)`'], why: 'First the total exists.' },
    code = { type: 'check', kind: 'code', lang: 'python', prompt: 'Write `fact`.', starter: 'def fact(n):\\n    if n <= 1:\\n        return 1\\n    return n * fact(n)', solution: 'def fact(n):\\n    return 1 if n <= 1 else n * fact(n - 1)', tests: [{ call: 'fact(1)', want: '1' }, { call: 'fact(3)', want: '6' }], why: 'It counts down.' },
    said = { type: 'check', kind: 'explain', prompt: 'Why does it end?', answer: 'Because n gets smaller until it is 1.', points: ['n gets smaller', 'There is a case without a call'] };
  const sum = { type: 'check', kind: 'number', prompt: 'What is 2 times 3?', answer: 6, why: 'Three and three.' };
  const tool = Toolsmith.read(web), first = { ...structuredClone(Courses.bundled('chance')).areas[0].lessons[0], name: 'Recursion', can: 'write one', concept: 'Recursion', requires: [], cards: [] };
  window.sample = tool.samples[0];
  Courses.add({ id: 'x', name: 'Code', pages: [], done: [], tools: [{ id: 'web', name: 'Food web', about: '', guide: '', code: tool.code, time: 1 }],
    areas: [{ source: 'p', name: 'P', biome: 'alpine', lessons: [
      { ...first, id: 'a', steps: [text('The area grows with $x^2$, so a side **twice as wide** gives four times the area. An answer that is long enough to need a second line on the page shows what happens there.'), order, code, said, sum] },
      { ...first, id: 'b', steps: [{ type: 'check', kind: 'tool', tool: 'web', prompt: 'Connect them.', ...tool.samples[0], wrong: undefined, why: 'So.' }, said] }] }] });
  App.go('lesson', { course: 'x', lesson: 'a' });
}"""
shots = os.environ.get("SHOTS")
LIT = "document.querySelector('#flight.lit i') && !document.querySelector('#flight.moving')"
# What the ring encloses, what is under Pip, and whether both are in the free part of the window.
STATE = """() => {
  const box = (e) => e.getBoundingClientRect(), rings = [...document.querySelectorAll('#flight i')].map(box), owl = box(document.querySelector('#flight canvas'));
  const pip = { left: owl.left + 24, right: owl.right - 24, top: owl.top + 24, bottom: owl.bottom - 24 }, all = [], walker = document.createTreeWalker(document.querySelector('#content'), 4), hidden = [];
  while (walker.nextNode()) { const n = walker.currentNode; if (!n.parentElement.checkVisibility()) continue; for (let i = 0; i < n.length; i++) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); const c = r.getBoundingClientRect(), x = c.x + c.width / 2, y = c.y + c.height / 2;
    if (!c.width) continue;
    if (rings.some((q) => x > q.left && x < q.right && y > q.top && y < q.bottom)) all.push(n.data[i]);
    if (x > pip.left && x < pip.right && y > pip.top && y < pip.bottom) hidden.push(n.data[i]); } }
  const dock = document.querySelector('#dock'), sheet = !dock.hidden && box(dock).left < 10 ? box(dock).top : innerHeight, floor = Math.min(sheet, document.querySelector('#deck').checkVisibility() ? box(document.querySelector('#deck')).top : innerHeight);
  return { inside: all.join(''), hidden: hidden.join(''), rings: rings.map((r) => [r.left, r.top, r.right, r.bottom].map(Math.round)), seen: [...rings, pip].every((r) => r.top > 50 && r.bottom < floor && r.left >= 0 && r.right <= innerWidth), width: innerWidth };
}"""


def lit(p, inside, name=None):
    p.wait_for_function(LIT)
    p.wait_for_timeout(500)
    now = p.evaluate(STATE)
    if shots and name:
        p.screenshot(path=f"{shots}/flight-{name}.png")
    assert now["inside"].replace(" ", "") == inside.replace(" ", "") and now["seen"] and now["width"] == p.viewport_size["width"], (inside, now)
    assert not now["hidden"], ("Pip hides text", now)


def ask(p, question, answer):
    p.evaluate("(t) => (say = t)", answer)
    if p.is_hidden("#dock"):
        p.click("#askPip")
    p.fill("#askForm textarea", question)
    p.press("#askForm textarea", "Enter")


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    for name, options in {"wide": {"viewport": {"width": 1280, "height": 860}, "color_scheme": "dark"}, "phone": {"viewport": {"width": 390, "height": 844}, "has_touch": True, "is_mobile": True}}.items():
        errors = []
        p = browser.new_context(reduced_motion="no-preference", **options).new_page()
        p.set_default_timeout(30000)
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.add_init_script(SETUP)
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        p.wait_for_function("!!window.Flight")
        p.evaluate(COURSE, WEB)

        # --- Pip names words of the text while still talking. Bold print in between does not matter.
        p.wait_for_selector("text=four times the area")
        ask(p, "Why four?", "Look at <show>side twice as wide</show>: both sides grow. That is <show>$x^2$</show>.")
        lit(p, "sidetwiceaswide", name + "-text")
        system = p.evaluate("calls.at(-1).system")
        assert "<show>" in system
        p.wait_for_selector("#talk >> text=Keep in my notes")
        assert p.locator("#talk .place").count() == 2 and "show>" not in p.inner_text("#talk")
        p.click("#talk .place >> nth=1")
        p.wait_for_function("document.querySelectorAll('#flight i').length === 1 && " + LIT)
        p.wait_for_timeout(400)
        assert p.evaluate("""() => { const a = document.querySelector('#flight i').getBoundingClientRect(), b = document.querySelector('#content .katex').getBoundingClientRect(); return a.left <= b.left && a.right >= b.right && a.right - b.right < 12 }""")
        # What goes back to the tutor and into the notes has no marks in it.
        p.click("#talk >> text=Keep in my notes")
        assert "Look at side twice as wide: both" in p.input_value("#notes textarea")
        # Words that are nowhere are only words.
        ask(p, "And?", "It is <show>not on this page</show>.")
        p.wait_for_selector("#talk >> text=Keep in my notes")
        assert p.locator("#talk .place").count() == 3
        p.click("#talk .place >> nth=2")
        p.wait_for_function("document.querySelectorAll('#talk .place').length === 2")
        assert "show>" not in p.evaluate("calls.at(-1).prompt")
        p.click("#closePip")
        p.wait_for_function("document.querySelector('#flight').hidden")

        # --- the first row that is wrong
        p.click("#deck button.primary")
        p.wait_for_selector(".orderList")
        p.evaluate("""() => { const want = ['total = 0', 'print(total)', 'for n in nums:', 'total += n'];
          for (let to = 0; to < 4; to++) for (;;) { const rows = [...document.querySelectorAll('.orderList li')], at = rows.findIndex((r) => r.textContent.trim() === want[to]); if (at === to) break; rows[at].querySelector('button').click(); } }""")
        p.click("#deck button.primary")
        lit(p, "print(total)", name + "-order")
        # It is over as soon as they go on.
        down = ".orderList li:nth-child(2) button >> nth=1"
        p.click(down) if name == "phone" else p.press(down, "Enter")
        p.wait_for_function("document.querySelector('#flight').hidden")
        p.evaluate("() => { const row = [...document.querySelectorAll('.orderList li')].find((r) => r.textContent.includes('print')); for (let i = 0; i < 4; i++) row.querySelectorAll('button')[1].click() }")
        p.click("#deck button.primary")
        p.wait_for_selector(".check.won")
        assert p.is_hidden("#flight")

        # --- a line of code: where the program stopped, and the part that Pip means
        p.evaluate("Ways.tap(false)")
        p.click("#deck button.primary")
        p.wait_for_selector(".codeTask .cm-content")
        p.click("#deck button.primary")
        p.wait_for_selector(".check .feedback.wrong, .check .tests", timeout=60000)
        if p.locator(".cm-trouble").count():
            lit(p, "return n * fact(n)", name + "-stopped")
        ask(p, "What is wrong with my code?", "In `<show>n * fact(n)</show>` the call gets the same number again, so it never comes to an end.")
        lit(p, "n * fact(n)", name + "-code")
        assert p.locator("#talk .place code").last.inner_text() == "n * fact(n)"
        p.click("#closePip")
        p.click("text=I don’t know")
        p.wait_for_selector(".check details.solution")
        p.click("#deck button.primary")

        # --- words of their own answer
        p.wait_for_selector("#lesson .answerBox textarea >> visible=true")
        p.evaluate("verdict = { points: [false, true], grade: 2, feedback: 'The case is there. The number has to get smaller, not larger.', words: 'n gets larger', misconception: '' }")
        p.locator("#lesson .answerBox textarea").last.fill("There is a case without a call, and in the other one n gets larger every time, so it ends.")
        p.click("#deck button.primary")
        p.wait_for_function(LIT)
        p.wait_for_timeout(500)
        if shots:
            p.screenshot(path=f"{shots}/flight-{name}-answer.png")
        [rings, area] = p.evaluate("(() => { const b = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom] }; return [[...document.querySelectorAll('#flight i')].map(b), b([...document.querySelectorAll('#lesson .answerBox textarea')].at(-1))] })()")
        assert 1 <= len(rings) <= 2 and all(a[0] >= area[0] - 6 and a[1] >= area[1] - 6 and a[2] <= area[2] + 6 and a[3] <= area[3] + 6 for a in rings), (rings, area)
        assert sum(a[2] - a[0] for a in rings) < 200, rings
        assert p.evaluate(STATE)["seen"], p.evaluate(STATE)
        # Pip may sit on the spaces between the words, but not on a word.
        covered = p.evaluate("""() => { const owl = document.querySelector('#flight canvas').getBoundingClientRect(), pip = { left: owl.left + 24, right: owl.right - 24, top: owl.top + 24, bottom: owl.bottom - 24 },
          area = [...document.querySelectorAll('#lesson .answerBox textarea')].at(-1);
          return ['There is', 'without', 'in the other', 'every time', 'it ends'].filter((w) => { const { rects } = Flight.words(() => [area], w)(); return !rects.length || rects.some((r) => r.left < pip.right && r.right > pip.left && r.top + 6 < pip.bottom && r.bottom - 6 > pip.top) }) }""")
        assert not covered, covered

        # --- a part of a practice tool, by the name that is read out
        p.evaluate("App.go('lesson', { course: 'x', lesson: 'b' })")
        p.wait_for_selector(".tool:not(.starting) iframe")
        p.wait_for_function("Player.context().work?.things?.length > 2")
        things = p.evaluate("Player.context().work.things")
        assert "Fox" in str(things) and "Board" not in things, things
        ask(p, "What is wrong here?", "Look at <show>fox</show> first.")
        p.wait_for_function(LIT)
        p.wait_for_timeout(500)
        if shots:
            p.screenshot(path=f"{shots}/flight-{name}-tool.png")
        assert p.evaluate(STATE)["seen"], p.evaluate(STATE)
        assert p.evaluate("(() => { const a = document.querySelector('#flight i').getBoundingClientRect(), b = document.querySelector('.tool iframe').getBoundingClientRect(); return a.width > 10 && a.width < b.width / 2 && a.left >= b.left - 6 && a.right <= b.right + 6 && a.top >= b.top - 6 && a.bottom <= b.bottom + 6 })()"), things
        assert not errors, errors
        p.context.close()

    # --- without motion Pip is simply there
    p = browser.new_context(reduced_motion="reduce", viewport={"width": 1000, "height": 800}).new_page()
    p.add_init_script(SETUP)
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.wait_for_function("!!window.Flight")
    p.evaluate(COURSE, WEB)
    p.wait_for_selector("text=four times the area")
    p.evaluate("() => { window.requested = 0; const raf = requestAnimationFrame; window.requestAnimationFrame = (f) => (requested++, raf(f)) }")
    assert p.evaluate("Flight.to(Player.spot('four times the area')).then((x) => [x, requested < 5, document.querySelector('#flight').className])") == [True, True, "lit"]
    browser.close()
print("Flight passed")
