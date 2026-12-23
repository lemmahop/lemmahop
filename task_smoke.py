"""Coding tasks: write it in the lesson, run it, see what fails, and prove generated tasks by running them."""
import shutil
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=Path(__file__).parent / "ui"))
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
      return typeof value==='string'?{answer:value,data:null,usage:{input:1,output:1}}:{answer:JSON.stringify(value),data:value,usage:{input:1,output:1}}}
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    return null}}};
})()"""
COURSE = """() => { const c = structuredClone(Courses.bundled('sample-v1')), t = c.areas[0].lessons[0];
  Courses.add({ id: 'x', name: 'X', pages: [], done: [], areas: [{ ...c.areas[0], lessons: [{ ...t, id: 'x1', name: 'Means', steps: STEPS, cards: [] }] }] }) }"""
OPEN = "App.go('lesson', { course: 'x', lesson: 'x1' })"


def write(p, code):
    """Replace the whole program."""
    p.click(".codeTask .cm-content")
    p.keyboard.press("Control+a")
    p.keyboard.insert_text(code)


def run(p):
    p.click("#deck .primary")
    p.wait_for_function("!document.querySelector('#lesson').innerText.includes('Python runs your code.')")


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))

    def page(**options):
        p = browser.new_context(**{"reduced_motion": "reduce", "viewport": {"width": 1000, "height": 900}, **options}).new_page()
        p.set_default_timeout(10000)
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

    # The cursor waits where the code is missing.
    p.keyboard.type("pass")
    assert "    pass" in p.inner_text(".codeTask .cm-content") and "..." not in p.inner_text(".codeTask .cm-content")
    # Nothing written yet: every example says what is missing.
    run(p)
    assert "Is there a return?" in p.inner_text(".tests") and p.locator('.tests [data-hit="no"]').count() == 3
    # A typo points to its line and is no attempt.
    write(p, "def mean(values)\n    return 1")
    run(p)
    text = p.inner_text("#lesson .feedback.wrong")
    assert "line 1" in text and "missing colon" in text and "SyntaxError: expected ':'" in text and "exec" not in text, text
    assert "def mean(values)" in p.inner_text(".cm-trouble")
    # One example fails, and the reason belongs to exactly that one.
    write(p, "def mean(values):\n    print('sum', sum(values))\n    return sum(values) / len(values)")
    p.keyboard.press("Shift+Enter")
    p.wait_for_selector('.tests [data-hit="yes"]')
    bad = p.inner_text('.tests [data-hit="no"]')
    assert p.locator('.tests [data-hit="no"]').count() == 1 and "divided by zero" in bad and "line 3" in bad and "no length" in bad, bad
    assert "sum 9" in p.inner_text(".printed") and "sum(values) / len" in p.inner_text(".cm-trouble")

    # Pip sees the code and what happened, and is told not to write it.
    p.evaluate("reply = () => 'Look at line 3. What is len of an empty list?'")
    p.evaluate("Pip.open()")
    p.click("text=What is wrong with my code?")
    p.wait_for_selector("text=Look at line 3")
    asked = p.evaluate("JSON.parse(calls.at(-1).prompt.split('\\n')[1])")
    assert "print('sum'" in asked["their_work"]["code"] and asked["their_work"]["result"]["results"][1]["error"]["kind"] == "ZeroDivisionError"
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
    assert "a loop that never stops" in p.inner_text("#lesson .feedback.wrong")
    write(p, "def mean(values):\n    if len(values) == 0:\n        return 0\n    return sum(values) / len(values)")
    run(p)
    assert "Now it works" in p.inner_text("#lesson .feedback.right") and p.locator('.tests [data-hit="yes"]').count() == 3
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
        try { const l = await Writer.compose({ name: 'Means', can: 'x' }, {}); out.push([l.steps.some(CodeTask.is), l.audit, calls.slice(start).find((r) => r.system.startsWith('You repair')).prompt]) }
        catch (e) { out.push([null, String(e)]) }
      }
      return { out, packages } }""")
    assert made["out"][0][0] is True and "The solution gives 3.0 for mean([1, 2, 6]), but the test wants 4" in made["out"][0][2] and "Step 3" not in made["out"][0][2], made
    assert made["out"][1][0] in (False, None) and made["packages"] == [False, False], made
    assert not errors, errors

    # --- on a phone: the keys a phone keyboard hides, and no zoom into the editor
    p, errors = page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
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
