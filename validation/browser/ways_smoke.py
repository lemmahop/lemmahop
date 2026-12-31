"""The same lesson with a finger and with a keyboard: programs from pieces, words to pick, statements to judge, and code in an answer."""
import english
import json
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
SETUP = """(()=>{
  if(window.origin==='null')return;
  localStorage.setItem('lemmahop-device','d');
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:null,codex:null};
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    return null}}};
})()"""
STEPS = """[
  { type: 'text', text: 'A list has values.' },
  { type: 'check', kind: 'code', lang: 'javascript', prompt: 'Write `mean(values)`.', starter: 'function mean(values) {\\n  // ...\\n}',
    solution: 'function mean(values) {\\n  const all = values.reduce((a, b) => a + b, 0);\\n  return all / values.length;\\n}',
    tests: [{ call: 'mean([1, 3])', want: '2' }, { call: 'mean([4])', want: '4' }], why: 'Sum by number.', hint: 'Sum first.' },
  { type: 'check', kind: 'gap', lang: 'javascript', prompt: 'How long is it?', code: 'const n = values.___;', accept: ['length'], decoys: ['size', 'count', 'len'], why: 'Arrays have a length.', hint: 'Not size.' },
  { type: 'check', kind: 'number', prompt: 'What is 1 - 3?', answer: -2, why: 'Two below zero.', hint: 'Below zero.' },
  { type: 'check', kind: 'explain', prompt: 'What is a mean?', answer: 'The sum divided by the number of values.', points: ['sum', 'number'], hint: 'Two parts.',
    claims: [{ text: 'All values are added first.', true: true }, { text: 'It is always one of the values.', true: false, why: 'The mean of 1 and 4 is 2.5.' },
      { text: 'The sum is divided by how many there are.', true: true }, { text: 'Large values count less.', true: false, why: 'All count the same.' }] }]"""
COURSE = """(voice) => {
  courseTutor.speech = () => ({ possible: voice, config: { provider: 'local' }, pulse: false });
  const row = { id: 't1', name: 'Mean', can: 'work out a mean', needs: [] };
  if (!Courses.get('x')) Courses.add({ id: 'x', name: 'X', pages: [], done: [], evidence: {},
    areas: [{ source: 'p', name: 'P', biome: 'alpine', lessons: [{ ...structuredClone(Courses.bundled('chance')).areas[0].lessons[0], ...row, concept: 'Mean', requires: [], cards: [], steps: %s }] }],
    plan: { device: 'd', write: 'paused', about: 'A', paths: [{ id: 'p', name: 'P', biome: 'alpine', lessons: [row] }] } });
  App.go('lesson', { course: 'x', lesson: 't1', fresh: true }) }""" % STEPS

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))

    def page(phone, voice=True):
        size = {"width": 390, "height": 800} if phone else {"width": 1100, "height": 900}
        p = browser.new_context(reduced_motion="reduce", viewport=size, has_touch=phone, is_mobile=phone).new_page()
        p.set_default_timeout(20000)
        p.errors = []
        p.on("pageerror", lambda e: p.errors.append(str(e)))
        p.add_init_script(SETUP)
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        p.wait_for_function("!!window.codeEditor && !!window.courseTutor")
        p.evaluate("CodeTask.looked")
        p.evaluate(COURSE, voice)
        p.locator("#deck .primary").click()
        p.wait_for_selector(".codeTask")
        return p

    def shot(p, name):
        if os.environ.get("SHOTS"):
            p.wait_for_timeout(300)
            p.screenshot(path=f"{os.environ['SHOTS']}/ways-{name}.png")

    def go(p):
        p.wait_for_selector("#deck .primary:not([disabled])")
        p.locator("#deck .primary").click()

    # --- on a phone
    p = page(True)
    assert p.locator(".cm-editor").count() == 0
    fixed = p.locator(".program .codeLine:not(.open)").all_text_contents()
    assert fixed == ["function mean(values) {", "}"], fixed
    assert p.locator("#deck .primary").is_disabled()
    shot(p, "pieces")

    def piece(text):
        """A piece that still lies below the program."""
        return p.locator(".bank .piece").nth(p.locator(".bank .piece").all_text_contents().index(text))

    plan = p.evaluate("""() => { const s = Courses.find(Courses.get('x'), 't1').lesson.steps[1]; return s.solution.split('\\n').slice(1, 3).map((l) => l.trim()) }""")

    def build(line):
        rest = line.replace(" ", "")
        while rest:
            texts = p.locator(".bank .piece").all_text_contents()
            fit = [t for t in texts if rest.startswith(t.replace(" ", ""))]
            assert fit, (rest, texts)
            best = max(fit, key=len)
            piece(best).tap()
            rest = rest[len(best.replace(" ", "")):]

    # The wrong way round it runs, and the tests say so.
    build(plan[0])
    build(plan[1])
    minus = p.locator(".program .piece", has_text="a + b")
    assert p.locator(".bank .piece").all_text_contents(), "no piece is too many"
    minus.tap()
    p.locator(".bank .piece", has_text="a - b").tap()
    shot(p, "built")
    # A tap puts it at the end of its line. A finger drags it to its place.
    line = p.locator(".program .codeLine.open").first
    wrong = line.locator(".piece", has_text="a - b")
    order = line.locator(".piece").all_text_contents()
    assert order[-1].startswith("a - b"), order

    def drag(what, x, y):
        b = what.bounding_box()
        p.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
        p.mouse.down()
        p.mouse.move(b["x"] + b["width"] / 2 + 12, b["y"] + b["height"] / 2, steps=2)
        p.mouse.move(x, y, steps=4)
        if os.environ.get("SHOTS"):
            shot(p, "drag")
        p.mouse.up()

    zero = line.locator(".piece", has_text="0").first
    b = zero.bounding_box()
    drag(wrong, b["x"] + 2, b["y"] + b["height"] / 2)
    order = line.locator(".piece").all_text_contents()
    assert order[-1] != "a - b," and p.locator(".held, .caret").count() == 0, order
    go(p)
    p.wait_for_selector(".tests [data-hit=no]")
    # Out of the program again, and the right one in its place.
    where = order.index(next(t for t in order if t.startswith("a - b")))
    drag(line.locator(".piece", has_text="a - b"), 200, p.locator(".bank").bounding_box()["y"] + 20)
    assert line.locator(".piece", has_text="a - b").count() == 0
    b = line.locator(".piece").nth(where).bounding_box()
    drag(p.locator(".bank .piece", has_text="a + b"), b["x"] + 2, b["y"] + b["height"] / 2)
    # Typed or built, it is one program.
    p.get_by_text("Type it myself").tap()
    p.wait_for_selector(".cm-editor")
    typed = "\n".join(p.locator(".cm-line").all_text_contents())
    assert "a + b" in typed and "return all / values.length" in typed, typed
    p.get_by_text("Put it together from pieces").tap()
    assert p.locator(".program .piece", has_text="a + b").count() == 1
    go(p)
    p.wait_for_selector(".check.won .solution")
    assert p.locator(".bank").is_hidden() and p.locator(".piece:not([disabled])").count() == 0
    go(p)

    # A word is picked. No keyboard comes up.
    p.wait_for_selector(".codeGap")
    assert p.locator(".codeGap input").get_attribute("readonly") is not None
    shot(p, "gap")
    p.locator(".ways .chips button", has_text="size").tap()
    assert p.locator(".codeGap input").input_value() == "size"
    go(p)
    p.wait_for_selector(".feedback.wrong")
    p.locator(".ways .chips button", has_text="length").tap()
    go(p)
    p.wait_for_selector(".codeGap >> xpath=ancestor::div[contains(@class,'won')]")
    go(p)

    # The number keys of a phone have no minus.
    p.locator(".entry input").fill("2")
    p.get_by_role("button", name="−").tap()
    assert p.locator(".entry input").input_value() == "-2"
    go(p)
    p.wait_for_selector(".entry >> xpath=ancestor::div[contains(@class,'won')]")
    go(p)

    # The word that was missed comes once more, to be picked again.
    p.locator(".ways .chips button", has_text="length").tap()
    go(p)
    p.wait_for_function("document.querySelectorAll('#lesson .check.won').length === 4")
    go(p)

    # Speaking comes first, and nobody has to.
    p.wait_for_selector("#lesson .answerBox.aloud")
    top = lambda s: p.locator(s).bounding_box()["y"]
    assert top("#lesson .answerBox > button") < top("#lesson .answerBox textarea")
    assert p.evaluate("document.activeElement.tagName") != "TEXTAREA"
    shot(p, "speak")
    p.get_by_text("I can’t speak right now").tap()
    p.wait_for_selector(".sortItem")
    assert p.locator(".judge").is_visible() and p.locator("#lesson .answerBox").count() == 0
    shot(p, "judge")

    def say(text, true):
        p.locator(".sortItem", has_text=text).get_by_role("button", name="True" if true else "Not true", exact=True).tap()

    # There and back, and what was written is still there.
    p.get_by_text("Say it in my own words").tap()
    p.wait_for_selector("#lesson .answerBox.aloud textarea")
    p.locator("#lesson .answerBox textarea").fill("The sum")
    p.get_by_text("I can’t speak right now").tap()
    assert p.locator("#lesson .answerBox textarea").input_value() == "The sum" and not p.locator("#lesson .answerBox > button").is_visible()
    p.get_by_text("Answer by tapping").tap()
    say("All values", True)
    say("always one", True)
    say("divided by how", True)
    say("Large values", False)
    go(p)
    p.wait_for_selector(".sortItem.wrong:has-text('always one')")
    assert "2.5" in p.locator(".feedback.wrong").inner_text()
    say("always one", False)
    go(p)
    p.wait_for_selector(".check.won .sortItem")
    assert "The sum divided by" in p.locator(".feedback.right").last.inner_text()
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
    # For an hour the next one comes in this form right away, on this device.
    assert p.evaluate("Ways.quiet() && Ways.tapping()")
    assert not p.errors, p.errors

    # --- with a keyboard
    p = page(False)
    assert p.locator(".cm-editor").count() == 1 and p.locator(".piece").count() == 0
    assert p.get_by_text("Put it together from pieces").count() == 0
    p.locator("#unsure").click()
    go(p)
    p.wait_for_selector(".codeGap")
    assert p.locator(".codeGap input").get_attribute("readonly") is None and not p.locator(".ways .chips").count()
    # On to the last question of a shorter one, which programs in the same language.
    p.evaluate("""() => { Courses.update('x', (c) => { const next = structuredClone(c), [text, , , , last] = next.areas[0].lessons[0].steps;
      next.areas[0].lessons[0].steps = [text, { type: 'figure', kind: 'code', lang: 'javascript', code: 'const n = 1;' }, last]; return next });
      App.go('lesson', { course: 'x', lesson: 't1', fresh: true }) }""")
    p.wait_for_selector("#lesson .codeFigure")
    go(p)
    area = p.locator("#lesson .answerBox textarea")
    area.wait_for()
    assert p.get_by_text("I can’t speak right now").count() == 0
    # Several lines: Enter makes one more, and the button says how it is sent.
    area.click()
    p.keyboard.type("Like this:")
    assert p.locator("#deck .primary kbd").inner_text() == "↵"
    p.keyboard.press("Shift+Enter")
    p.keyboard.type("one")
    p.keyboard.press("Enter")
    p.keyboard.type("two")
    assert area.input_value() == "Like this:\none\ntwo" and "Ctrl" in p.locator("#deck .primary kbd").inner_text()
    # A program has its own field, and quotes stay quotes there.
    p.get_by_role("button", name="Add code").click()
    p.wait_for_selector("#lesson .inCode .cm-editor.cm-focused")
    p.keyboard.insert_text("const p = {")
    p.keyboard.press("Enter")
    p.keyboard.insert_text("„style“: 1…")
    text = lambda: "\n".join(p.locator("#lesson .inCode .cm-line").all_text_contents())
    assert '"style": 1...' in text(), text()
    shot(p, "code")
    # It is kept like every other answer.
    p.wait_for_timeout(1300)
    p.evaluate("App.go('today')")
    p.evaluate("App.go('lesson', { course: 'x', lesson: 't1' })")
    p.wait_for_selector("#lesson .inCode .cm-editor")
    assert '"style": 1...' in text() and p.locator("#lesson .answerBox textarea").input_value() == "Like this:\none\ntwo"
    p.locator("#lesson .inCode .cm-content").click()
    p.keyboard.press("Control+Enter")
    p.wait_for_selector("#lesson .answerBox.said")
    assert p.locator("#lesson .inCode .cm-editor").is_visible() and p.get_by_text("Remove the code").count() == 0
    shot(p, "said")
    assert not p.errors, p.errors
    browser.close()
print("ways ok")
