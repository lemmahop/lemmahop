"""Coding tasks: write it in the lesson, run it, see what fails, and prove generated tasks by running them."""
import english
import json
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
SETUP = """(()=>{
  if(window.origin==='null')return;
  window.TASK={type:'check',kind:'code',prompt:'Write `mean(values)`. For `[1, 2, 6]` it gives 3, and for an empty list 0.',
    starter:'def mean(values):\\n    ...',solution:'def mean(values):\\n    if not values:\\n        return 0\\n    return sum(values) / len(values)',
    tests:[{call:'mean([1, 2, 6])',want:'3'},{call:'mean([])',want:'0',why:'An empty list has no length to divide by.'},{call:'mean((0.1, 0.2))',want:'0.15'}],
    why:'The sum shared equally.',hint:'Use sum and len.'};
  window.STEPS=[{type:'text',text:'The mean shares a sum equally.'},{type:'check',kind:'number',prompt:'What is the mean of 2 and 4?',answer:3,why:'6 shared by 2.'},
    TASK,{type:'text',text:'A mean hides how far the values are apart.'},{type:'check',kind:'explain',prompt:'What is a mean?',answer:'The sum shared equally.',points:['sum divided by the number of values']}];
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  window.calls=[];window.reply=null;
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='tutor'){calls.push(data.request);const value=reply(data.request);
      if(value.pages)return value;
      return typeof value==='string'?{answer:value,data:null,usage:{input:1,output:1}}:{answer:JSON.stringify(value),data:value,usage:{input:1,output:1}}}
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    return null}}};
})()"""
COURSE = """() => { const c = structuredClone(Courses.bundled('chance')), t = c.areas[0].lessons[0];
  Courses.add({ id: 'x', name: 'X', pages: [], done: [], areas: [{ ...c.areas[0], lessons: [{ ...t, id: 'x1', name: 'Means', steps: STEPS, cards: [] }] }] }) }"""
OPEN = "App.go('lesson', { course: 'x', lesson: 'x1' })"


def write(p, code):
    """Replace the whole program."""
    p.click(".codeTask .cm-content")
    p.keyboard.press("ControlOrMeta+a")
    p.keyboard.insert_text(code)


def run(p):
    p.click("#deck .primary")
    p.wait_for_function("![...document.querySelectorAll('#lesson .feedback.plain')].some((x) => x.innerText.includes(' runs your code.'))")


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))

    def page(**options):
        p = browser.new_context(**{"reduced_motion": "reduce", "viewport": {"width": 1000, "height": 900}, **options}).new_page()
        p.set_default_timeout(30000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.add_init_script(SETUP)
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        p.wait_for_function("!!window.codeEditor")
        p.evaluate("CodeTask.looked")
        p.evaluate(COURSE)
        return p, errors

    def task(p):
        p.evaluate("App.go('lesson', { course: 'x', lesson: 'x1', fresh: true })")
        p.click("#deck .primary")
        p.fill("#lesson input", "3")
        p.click("#deck .primary")
        p.click("#deck .primary")
        p.wait_for_selector(".codeTask .cm-content")

    p, errors = page()
    task(p)
    assert "Write it yourself" in p.text_content("#lesson .kind >> nth=-1")
    assert p.inner_text("#deck .primary").startswith("Run") and p.locator(".codeTask .cm-editor").count() == 1

    # One test is the example. Nobody sees the others before they fail.
    text = p.inner_text(".examples")
    assert "mean([1, 2, 6]) gives 3" in text and "2 more tests are hidden." in text, text
    # The cursor waits where the code is missing.
    assert p.locator("text=Ask Pip about this").count() == 0
    p.keyboard.type("pass")
    assert "    pass" in p.inner_text(".codeTask .cm-content") and "..." not in p.inner_text(".codeTask .cm-content")
    # Nothing written yet: the example says what is missing.
    run(p)
    text = p.inner_text(".tests")
    assert "Is there a return?" in text and "0 of 2 hidden tests pass" in text and "mean([])" not in text, text
    # A typo points to its line and is no attempt.
    write(p, "def mean(values)\n    return 1")
    run(p)
    text = p.inner_text("#lesson .feedback.wrong")
    assert "line 1" in text and "missing colon" in text and "SyntaxError: expected ':'" in text and "exec" not in text, text
    assert "def mean(values)" in p.inner_text(".cm-trouble")
    # One hidden test fails. It shows itself with its reason, and no other one.
    write(p, "def mean(values):\n    print('sum', sum(values))\n    return sum(values) / len(values)")
    p.keyboard.press("Shift+Enter")
    p.wait_for_selector('.tests [data-hit="yes"]')
    bad = p.inner_text(".tests")
    assert "1 of 2 hidden tests pass" in bad and "mean([])" in bad and "0.1" not in bad, bad
    assert "divided by zero" in bad and "line 3" in bad and "no length" in bad, bad
    assert "sum 9" in p.inner_text(".printed") and "sum(values) / len" in p.inner_text(".cm-trouble")

    # Pip sees the code and what happened, and is told not to write it.
    p.evaluate("reply = () => 'Look at line 3. What is len of an empty list?'")
    p.evaluate("Pip.open()")
    p.click("text=What is wrong with my code?")
    p.wait_for_selector("text=Look at line 3")
    asked = p.evaluate("JSON.parse(calls.at(-1).prompt.split('\\n')[1])")
    assert "print('sum'" in asked["their_work"]["code"] and asked["their_work"]["result"]["first_that_fails"]["error"]["kind"] == "ZeroDivisionError"
    assert [t.get("hidden", False) for t in asked["open_question"]["tests"]] == [False, True, True]
    assert "Never write the finished function" in p.evaluate("calls.at(-1).system")
    p.keyboard.press("Escape")

    # The draft survives a restart.
    p.reload()
    p.wait_for_function("!!window.codeEditor")
    p.evaluate("Courses.get('x') || (" + COURSE + ")()")
    p.evaluate(OPEN)
    p.wait_for_selector(".codeTask .cm-content")
    assert "print('sum'" in p.inner_text(".codeTask .cm-content")
    # A loop without an end is stopped, and Python works again afterwards.
    p.evaluate("""(() => { const run = CodeTask.run; CodeTask.run = (s, code) => run(s, code, 1500) })()""")
    write(p, "def mean(values):\n    while True:\n        pass")
    run(p)
    assert "a loop that never ends" in p.inner_text("#lesson .feedback.wrong")
    write(p, "def mean(values):\n    if len(values) == 0:\n        return 0\n    return sum(values) / len(values)")
    run(p)
    assert "Now it works" in p.inner_text("#lesson .feedback.right") and "All 2 hidden tests pass" in p.inner_text(".tests")
    assert p.get_attribute(".codeTask .cm-content", "contenteditable") == "false"
    assert not p.locator("details.solution[open]").count() and "if not values" in p.text_content("details.solution")
    assert p.evaluate("!Object.keys(localStorage).some(k => k.startsWith('lemmahop-code:'))")
    # Worked out is not missed: the task does not come again.
    p.click("#deck .primary")
    p.click("#deck .primary")
    assert "The lesson is hidden" in p.inner_text("#lesson")
    p.evaluate("App.go('today')")
    p.wait_for_function("!document.querySelector('iframe[sandbox=\"allow-scripts\"]')")
    assert not errors, errors

    # "I don't know" shows the solution, and the task comes again.
    task(p)
    p.click("#unsure")
    assert "if not values" in p.inner_text("details.solution")
    p.click("#deck .primary")
    p.click("#deck .primary")
    p.wait_for_selector("text=One more look")
    # A task that needs missing packages can still be read.
    assert p.evaluate("CodeTask.possible({ type: 'check', kind: 'code', uses: ['torch'] })") is False
    p.evaluate("Courses.lessons(Courses.get('x'))[0].steps[2].uses = ['torch']")
    p.evaluate("App.go('today')")
    task(p)
    assert "This task needs torch" in p.inner_text("#lesson")
    p.click("#deck .primary")
    assert not errors, errors

    # The notebook shows the example and keeps the hidden tests to itself.
    p.evaluate("Courses.select('x'); openPythonNotebook({ ...Courses.lessons(Courses.get('x'))[0], steps: STEPS }, 'x')")
    text = p.inner_text("#labCells")
    assert "print(mean([1, 2, 6]))" in text and "mean([])" not in text, text
    p.click("#leaveLab")

    # --- generated tasks are proved by running them
    verify = lambda change: p.evaluate("(c) => CodeTask.verify({ ...TASK, ...c })", change)
    assert verify({}) == []
    assert "gives 3.0" in verify({"tests": [{"call": "mean([1, 2, 6])", "want": "4"}]})[0]
    assert "already passes" in verify({"starter": "def mean(values):\n    return sum(values) / max(1, len(values))"})[0]
    assert "NameError" in verify({"solution": "def mean(values):\n    return total"})[0]
    assert "cannot be read" in verify({"starter": "def mean(values):"})[0]
    problem = lambda change: p.evaluate("(c) => Lesson.problem({ ...TASK, ...c })", change)
    assert problem({}) == "" and "calls mean" in problem({"tests": [{"call": "mean([1])", "want": "mean([1])"}]})
    # A wrong task is repaired. One that stays wrong is left out.
    made = p.evaluate("""async () => {
      const wrong = { ...TASK, tests: [{ call: 'mean([1, 2, 6])', want: '4' }] }, out = [], packages = [];
      for (const repaired of [TASK, wrong]) {
        reply = (r) => {
          if (r.system.startsWith('You write lessons')) { packages.push(r.prompt.includes('"packages"')); return { concept: 'Mean', steps: [...STEPS.slice(0, 2), { type: 'figure', kind: 'code', code: 'print(1)' }, wrong, ...STEPS.slice(3)], cards: [] } }
          if (r.system.startsWith('You repair')) return { changes: [{ at: 4, step: repaired }] };
          return { errors: [], checks: [{ step: 2, answer: '3', doubt: '' }, { step: 4, answer: 'skip', doubt: '' }] };
        };
        const start = calls.length;
        try { const l = await Writer.compose({ name: 'Means', can: 'x', before: [] }, {}); out.push([l.steps.some(CodeTask.is), l.audit, calls.slice(start).find((r) => r.system.startsWith('You repair')).prompt]) }
        catch (e) { out.push([null, String(e)]) }
      }
      return { out, packages } }""")
    assert made["out"][0][0] is True and "The solution gives 3.0 for mean([1, 2, 6]), but the test wants 4" in made["out"][0][2] and "Step 3" not in made["out"][0][2], made
    assert made["out"][1][0] in (False, None) and made["packages"] == [False, False], made
    # What a lesson will claim is looked up first. Only what a found page says gets in.
    looked = p.evaluate("""async () => {
      const page = { url: 'https://example.org/a', title: 'A study' };
      reply = (r) => {
        if (r.system.includes('look up what it will have to claim')) return { answer: '- Recall won with 61% to 40%. [A study](https://example.org/a)\\n- Everybody forgets 90%. [B](https://example.org/invented)', pages: [page] };
        if (r.system.startsWith('You write lessons')) return { concept: 'Mean', steps: STEPS, cards: [] };
        return { errors: [], checks: [] } };
      const start = calls.length, run = (more) => Writer.compose({ name: 'Means', can: 'x', before: [], material: [], ...more }, {}),
        l = await run({}), sent = calls.slice(start), before = calls.length;
      await run({ material: [{ where: 'a.pdf', text: 'x' }] });
      const find = (s) => sent.find((r) => r.system.includes(s));
      return { sources: l.sources, research: !!find('look up what').research, prompt: find('You write lessons').prompt, own: calls.slice(before).some((r) => r.research) } }""")
    assert looked["sources"] == [{"url": "https://example.org/a", "title": "A study"}] and looked["research"] and not looked["own"], looked
    assert '"checked_facts":["Recall won with 61% to 40%."]' in looked["prompt"], looked["prompt"]
    assert not errors, errors

    # --- JavaScript runs in the page, in a corner of its own
    change = lambda more: p.evaluate("(m) => { App.go('today'); Object.assign(Courses.lessons(Courses.get('x'))[0].steps[2], { uses: undefined }, m) }", more)
    JS = {"lang": "javascript", "starter": "function mean(values) {\n  // ...\n}", "solution": "function mean(values) {\n  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;\n}",
          "tests": [{"call": "mean([1, 2, 6])", "want": "3"}, {"call": "mean([])", "want": "0"}, {"call": "mean([0.1, 0.2])", "want": "0.15"}]}
    change(JS)
    task(p)
    write(p, "function mean(values) {\n  return (values;\n}")
    run(p)
    text = p.inner_text("#lesson .feedback.wrong")
    assert "JavaScript stopped in line 2" in text and "missing bracket" in text, text
    write(p, "const mean = (values) => {\n  console.log(values);\n  return values.reduce((a, b) => a + b, 0) / values.length;\n};")
    run(p)
    text = p.inner_text(".tests")
    assert "1 of 2 hidden tests pass" in text and "gives NaN, but should give 0" in text and "[0.1, 0.2]" in p.inner_text(".printed"), text
    write(p, JS["solution"])
    run(p)
    assert "Now it works" in p.locator("#lesson .feedback.right").last.inner_text()
    # Nothing in the page can be reached, and an endless loop ends.
    probe = lambda code, call: p.evaluate("([code, call]) => Languages.all.javascript.run(code, [{ call, want: '1' }], { limit: 1500 })", [code, call])
    assert probe("", "fetch('/index.html').then(() => 1)")["results"][0]["error"]["kind"] == "TypeError"
    assert probe("", "typeof localStorage === 'undefined' && typeof document === 'undefined' ? 1 : 2")["results"][0]["right"]
    assert probe("function f() { for (;;) {} }", "f()")["results"][0]["error"]["kind"] == "Timeout"
    assert p.locator("iframe").count() == 0
    # Values are equal by what is in them.
    same = lambda call, want: p.evaluate("([call, want]) => Languages.all.javascript.run('', [{ call, want }], { limit: 1500 }).then((r) => r.results[0].right)", [call, want])
    for call, want, right in (("0.1 + 0.2", "0.3", True), ("({ b: 2, a: [1] })", "({ a: [1], b: 2 })", True), ("[1, 2]", "[2, 1]", False), ("new Set([1])", "new Set([1])", True),
                              ("undefined", "null", False), ("'1'", "1", False), ("NaN", "NaN", True), ("Promise.resolve(4)", "4", True),
                              ("/a/g", "/a/g", True), ("/a/", "/b/", False), ("new Uint8Array([1])", "new Uint8Array([2])", False),
                              ("new Uint8Array([1]).buffer", "new Uint8Array([1]).buffer", True), ("new Uint8Array([1]).buffer", "new Uint8Array([2]).buffer", False),
                              ("new DataView(new ArrayBuffer(2))", "new DataView(new ArrayBuffer(2))", True), ("new DataView(new ArrayBuffer(2))", "new DataView(new ArrayBuffer(3))", False)):
        assert same(call, want) is right, (call, want)
    shown = probe("", "new DataView(new Uint8Array([7, 8]).buffer, 1)")["results"][0]
    assert shown["got"] == "[8]" and not shown.get("error"), shown

    # --- Rust needs a compiler elsewhere, and the learner decides about that
    sent, down = [], []

    def compiler(route):
        if down:
            return route.abort() if down[-1] == "offline" else route.fulfill(status=429)
        body = json.loads(route.request.post_data)
        sent.append((route.request.url, body, route.request.headers))
        source, mark = body["source"], re.search(r"mod lemmahop_(\w+)", body["source"])[1]
        plain = lambda text: [{"text": x} for x in text.split("\n")]
        if "/ 2;" in source:
            text = "\x1b[0m\x1b[1m\x1b[38;5;9merror[E0308]\x1b[0m\x1b[1m: mismatched types\x1b[0m\n \x1b[0m--> \x1b[0m<source>:2:5\n  |\n2 |     v / 2;\n  |     ^^^^^\n"
            return route.fulfill(json={"code": -1, "didExecute": False, "timedOut": False, "stdout": [], "stderr": plain("Build failed"), "buildResult": {"code": 1, "stderr": plain(text)}})
        good, hx = "is_empty" in source or "len() == 0" in source, lambda s: s.encode().hex()
        rows = [("3.0", "3.0"), ("0.0" if good else "NaN", "0.0"), ("0.15000000000000002", "0.15")] if "todo!()" not in source.split("#[cfg(test)]")[0] else []
        out = "running 1 test\ntest lemmahop::check ... \n" + "".join(f"\n@{mark} begin\n\n@{mark} {'true' if g == w else 'false'} {hx(g)} {hx(w)}\n" for g, w in rows)
        out += "" if rows else f"\n@{mark} begin\n\n@{mark} panic 2 {hx('not yet implemented')}\n" * 3
        return route.fulfill(json={"code": 0, "didExecute": True, "timedOut": False, "stdout": plain(out + "ok\n"), "stderr": [], "buildResult": {"code": 0, "stderr": []}})

    p.route("https://godbolt.org/**", compiler)
    RUST = {"lang": "rust", "starter": "fn mean(v: &[f64]) -> f64 {\n    todo!()\n}", "solution": "fn mean(v: &[f64]) -> f64 {\n    if v.is_empty() {\n        return 0.0;\n    }\n    v.iter().sum::<f64>() / v.len() as f64\n}",
            "tests": [{"call": "mean(&[1.0, 2.0, 6.0])", "want": "3.0"}, {"call": "mean(&[])", "want": "0.0", "why": "An empty list has no length to divide by."}, {"call": "mean(&[0.1, 0.2])", "want": "0.15"}]}
    change(RUST)
    task(p)
    p.click("#lesson button[aria-label='More for this lesson']")
    assert "whiteboard" in p.inner_text(".menu") and "Python notebook" not in p.inner_text(".menu")
    p.keyboard.press("Escape")
    text = p.inner_text(".cloudAsk")
    assert "Run Rust in the cloud?" in text and "Compiler Explorer" in text and "does not get your name" in text
    # Both answers are in sight, on every screen.
    for width, height in ((1280, 900), (900, 830), (390, 844), (390, 660)):
        p.set_viewport_size({"width": width, "height": height})
        task(p)
        p.wait_for_selector(".cloudAsk")
        p.wait_for_function("""() => { const deck = document.querySelector('#deck').getBoundingClientRect().top;
          return [...document.querySelectorAll('.cloudAsk button')].every((b) => { const r = b.getBoundingClientRect(); return r.top > 60 && r.bottom <= deck; }) }""")
    p.set_viewport_size({"width": 1000, "height": 900})
    p.click("text=Only compare with the solution")
    assert "Rust cannot run this here" in p.inner_text("#lesson") and "is_empty" in p.inner_text("details.solution") and not sent
    # Asked once is enough. The settings can change it later.
    task(p)
    assert p.locator(".cloudAsk").count() == 0 and not sent
    p.click("#gear")
    p.click("#addonSettings")
    assert "Rust" in p.inner_text("#addons")
    p.click("#addons [aria-label='Set up Rust']")
    assert "It is off." in p.inner_text("#cloud") and "Rust in the cloud" in p.inner_text("#cloud")
    p.click("#cloud >> text=Allow it")
    assert "Runs on Compiler Explorer." in p.inner_text("#addons")
    p.click("#addons [aria-label=Close]")
    task(p)
    write(p, "fn mean(v: &[f64]) -> f64 {\n    v / 2;\n}")
    run(p)
    text = p.inner_text("#lesson .feedback.wrong")
    assert "The compiler stopped in line 2" in text and "not the one Rust expects" in text and "error[E0308]: mismatched types\n --> line 2:5" in text and "\x1b" not in text, text
    write(p, "fn mean(v: &[f64]) -> f64 {\n    v.iter().sum::<f64>() / v.len() as f64\n}")
    # The service may be away for a moment. The code stays, and the task as well.
    for state, said in (("offline", "Are you online?"), ("busy", "has a lot to do")):
        down.append(state)
        p.click("#deck .primary")
        p.wait_for_selector(f"text={said}")
    down.clear()
    run(p)
    p.wait_for_selector("text=1 of 2 hidden tests pass")
    assert "gives NaN, but should give 0.0" in p.inner_text(".tests") and "0.15" not in p.inner_text(".tests")
    write(p, RUST["solution"])
    run(p)
    p.wait_for_selector("text=All 2 hidden tests pass")
    # Only the code and its tests leave the computer.
    url, body, headers = sent[-1]
    assert url.startswith("https://godbolt.org/api/compiler/") and body["allowStoreCodeDebug"] is False and "referer" not in headers and "cookie" not in headers, headers
    assert body["source"].startswith(RUST["solution"]) and set(body) == {"source", "lang", "options", "allowStoreCodeDebug"}
    assert "Means" not in json.dumps(body) and "sum shared equally" not in json.dumps(body)
    verify = lambda change: p.evaluate("([a, b]) => CodeTask.verify({ ...TASK, ...a, ...b })", [RUST, change])
    assert verify({}) == [] and "but the test wants 0.0" in verify({"solution": "fn mean(v: &[f64]) -> f64 {\n    1.0\n}"})[0]
    # A plan for Rust asks before the first lesson is written. No other plan does.
    for addon, asked, offer in (("rust", "", 1), ("rust", "no", 0), ("", "", 0)):
        p.evaluate("(asked) => localStorage.setItem('lemmahop-cloud', asked)", asked)
        p.reload()
        p.wait_for_function("!!window.codeEditor")
        p.evaluate("""(addon) => { window.reply = () => ({ name: 'Tools', about: 'You write a tool.', addons: [addon], paths: [{ name: 'Start', intro: 'Why?', biome: 'alpine',
            lessons: [1, 2].map((n) => ({ name: 'Step ' + n, can: 'write step ' + n, needs: [] })) }] }) }""", addon)
        p.evaluate("App.go('create')")
        p.fill("#goalText", "I want to write tools")
        p.click("text=Plan my course")
        p.wait_for_selector("#outline >> text=Start learning")
        assert p.locator(".addonOffer").count() == offer, (addon, asked)
        assert ("they learn to program in Rust" in p.evaluate("calls.find((c) => c.system.startsWith('You plan courses')).prompt")) == (asked == "")
        if offer:
            assert not p.evaluate("calls.some((c) => c.system.startsWith('You write lessons'))")
            p.click(".addonOffer >> text=Allow it")
            assert "You write and run Rust" in p.inner_text(".addonOffer") and p.evaluate("CodeTask.languages()") == ["python", "javascript", "rust"]
    # The example for authors of add-ons works as it is written there.
    example = re.search(r"```ts\n(?:import [^\n]*\n)*(.*?)```", Path("docs/addons.md").read_text(), re.S)[1]
    p.evaluate("(code) => { (0, eval)(code) }", example)
    found = p.evaluate("""(async () => { const task = { type: 'check', kind: 'code', lang: 'regex', prompt: 'Find all numbers.', starter: '/.../', solution: '/\\\\d+/g',
        tests: [{ call: "'a1b22'.match(pattern)", want: "['1', '22']" }, { call: "'none'.match(pattern)", want: 'null', why: 'No number, no match.' }], why: 'd is a digit.' };
      return [Lesson.problem(task), await CodeTask.verify(task), await CodeTask.verify({ ...task, solution: '/\\\\d/g' }), Plugins.rules().join(), CodeTask.languages().at(-1)] })()""")
    assert found[:2] == ["", []] and "but the test wants" in found[2][0] and "regex:" in found[3] and found[4] == "regex", found
    p.click("#gear")
    p.click("#addonSettings")
    assert "Regular expressions" in p.inner_text("#addons") and p.locator("#addons li button").count() == 1
    p.click("#addons [aria-label=Close]")
    assert not errors, errors

    # --- on a phone: the keys a phone keyboard hides, and no zoom into the editor
    p, errors = page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    # Pieces come first there, and the choice to type holds from then on.
    p.evaluate("Ways.tap(false)")
    task(p)
    assert p.evaluate("parseFloat(getComputedStyle(document.querySelector('.codeTask .cm-content')).fontSize)") >= 16
    write(p, "def mean")
    for key in ("(", ")", ":"):
        p.click(f'.codeKeys button[aria-label="{key}"]')
    assert "def mean():" in p.inner_text(".codeTask .cm-content"), p.inner_text(".codeTask .cm-content")
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not errors, errors
    browser.close()
print("Coding tasks passed")
