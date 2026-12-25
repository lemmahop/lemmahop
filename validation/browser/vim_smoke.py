"""Vim keys in the code editors: a switch in the settings, for coding tasks and notebooks."""
import english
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
COURSE = """() => { const c = structuredClone(Courses.bundled('chance')), t = c.areas[0].lessons[0],
  task = { type: 'check', kind: 'code', prompt: 'Write `twice(x)`.', starter: 'def twice(x):\\n    ...', solution: 'def twice(x):\\n    return 2 * x',
    tests: [{ call: 'twice(2)', want: '4' }, { call: 'twice(0)', want: '0' }], why: 'Two of them.' },
  end = { type: 'check', kind: 'explain', prompt: 'What is twice?', answer: 'Two of it.', points: ['two'] };
  Courses.add({ id: 'x', name: 'X', pages: [], done: [], areas: [{ ...c.areas[0], lessons: [{ ...t, id: 'x1', name: 'Twice', steps: [{ type: 'text', text: 'Twice is two of it.' }, task, end], cards: [] }] }] }) }"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_context(reduced_motion="reduce", viewport={"width": 1000, "height": 900}).new_page()
    p.set_default_timeout(8000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    url = f"http://127.0.0.1:{server.server_port}/"
    p.goto(url)
    p.wait_for_function("!!window.codeEditor")
    p.evaluate("CodeTask.looked")
    p.evaluate(COURSE)
    p.evaluate("App.go('lesson', { course: 'x', lesson: 'x1', fresh: true })")
    p.click("#deck .primary")
    p.wait_for_selector(".codeTask .cm-content")
    code = lambda: "\n".join(p.locator(".codeTask .cm-line").all_inner_texts())
    status = ".codeTask .cm-vim-panel"

    # Nobody meets it who did not ask for it.
    assert p.locator(status).count() == 0 and "Shift + Enter runs your code." in p.inner_text(".codeTask")
    # The switch also reaches the editor that is open.
    p.click("#gear")
    p.click("text=Vim keys in code")
    p.click(".codeTask .cm-content")
    assert "--NORMAL--" in p.inner_text(status)
    # It stays, and the cursor waits where the code is missing, ready for a command.
    p.reload()
    p.wait_for_function("!!window.codeEditor")
    p.evaluate("Courses.get('x') || (" + COURSE + ")()")
    p.evaluate("App.go('lesson', { course: 'x', lesson: 'x1', fresh: true })")
    p.click("#deck .primary")
    p.wait_for_selector(status)
    assert "--NORMAL--" in p.inner_text(status) and ":w runs your code" in p.inner_text(".codeTask")
    p.keyboard.type("Creturn x + x")
    assert "--INSERT--" in p.inner_text(status) and code() .strip() == "def twice(x):\n    return x + x", code()
    # Escape changes the mode and never leaves the lesson, however often.
    for _ in range(3):
        p.keyboard.press("Escape")
    assert p.evaluate("App.view()") == "lesson" and "--NORMAL--" in p.inner_text(status)
    assert p.evaluate("!!document.activeElement.closest('.cm-editor')")
    p.keyboard.type("yypdd")
    p.keyboard.type("u")
    # The keys of the lesson, such as A for Pip and H for a hint, are vim's here.
    p.keyboard.type("0h")
    assert p.locator("#dock").is_hidden()
    p.keyboard.type("ggdGi")
    p.keyboard.insert_text("def twice(x):\n    return x")
    p.keyboard.press("Escape")
    # ":w" runs it, ":q" leaves the editor.
    p.keyboard.type(":w")
    p.keyboard.press("Enter")
    # The first run starts Python, and a busy machine needs time for that.
    p.wait_for_selector(".tests", timeout=60000)
    assert "gives 2, but should give 4" in p.inner_text(".tests")
    p.keyboard.type("A * 2")
    p.keyboard.press("Escape")
    p.keyboard.type(":wq")
    p.keyboard.press("Enter")
    p.wait_for_selector("#lesson .feedback.right")
    assert not p.evaluate("!!document.activeElement.closest('.cm-editor')")
    # Solved: nothing is typed any more, so there is no mode either.
    assert p.locator(status).count() == 0
    p.click("#gear")
    p.click("text=Vim keys in code")
    p.click("text=Vim keys in code")
    assert p.locator(status).count() == 0
    p.keyboard.press("Escape")

    # Notebooks have it in the code and in the text between.
    p.evaluate("openPythonNotebook(Courses.find(Courses.get('x'), 'x1').lesson, 'x')")
    p.wait_for_selector("#notebook .cm-vim-panel:visible")
    p.click("#addText")
    p.keyboard.type("ihello")
    p.keyboard.press("Escape")
    p.keyboard.press("Escape")
    assert p.evaluate("document.querySelector('#notebook').open"), "Escape does not close the notebook"
    p.locator("#labCells > *").last.locator("text=Done").click()
    assert "hello" in p.locator("#labCells > *").last.locator(".prose").inner_text()
    p.locator("#labCells .cm-content:visible").first.click()
    p.keyboard.type("ggdGiprint(6 * 7)")
    p.keyboard.press("Shift+Enter")
    p.wait_for_function("document.querySelector('#labCells').innerText.includes('42')", timeout=60000)
    p.click("#leaveLab")

    # And back to ordinary keys.
    p.click("#gear")
    p.click("text=Vim keys in code")
    assert p.evaluate("localStorage.getItem('lemmahop-vim')") is None
    assert not errors, errors
    browser.close()
print("Vim keys passed")
