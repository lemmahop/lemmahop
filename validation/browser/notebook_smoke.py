"""Offline Python, notebook round trip, tutor preview and the course page at three widths."""
import english
from saves import NEWS
import shelf
import json
import shutil
import time
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_port}/"
COURSE = "Thinking in chances"
LESSON = "Predict by comparing"


def page(pw, **options):
    p = pw.chromium.launch(executable_path=shutil.which("chromium")).new_page(reduced_motion="reduce", **options)
    p.set_default_timeout(30000)
    p.errors = []
    p.on("pageerror", lambda e: p.errors.append(str(e)))
    p.goto(url)
    shelf.examples(p)
    return p


def choose_lesson(p):
    """Today page, course, contents, lesson. Ends with the lesson selected on the map."""
    p.locator(".courseCard .open").filter(has_text=COURSE).click()
    p.wait_for_selector("#stopCard .primary")
    contents = p.get_by_role("button", name="Contents")
    if contents.get_attribute("aria-pressed") == "false":
        contents.click()
    row = p.locator("#sidePanel .lessonRow").filter(has_text=LESSON)
    if not row.is_visible():
        p.locator("#sidePanel details > summary").nth(1).click()
    row.click()
    p.wait_for_selector(f'#stopCard h2:text-is("{LESSON}")')


def open_notebook(p):
    choose_lesson(p)
    p.click("#stopCard .primary")
    p.wait_for_selector("#lesson h1")
    p.get_by_role("button", name="More for this lesson").click()
    p.get_by_role("menuitem", name="Try it in a Python notebook").click()
    p.wait_for_selector("#notebook[open]")


def source(cell):
    """What a code editor holds."""
    return cell.evaluate("(e) => [...e.querySelectorAll('.cm-line')].map((l) => l.textContent).join('\\n')")


def notebook():
    with sync_playwright() as pw:
        p = page(pw, viewport={"width": 1280, "height": 900})
        open_notebook(p)
        assert p.inner_text("#labName") == LESSON
        assert not p.locator("iframe").count()
        run = p.locator("#labCells .run")
        run.first.click()
        p.wait_for_selector('#labCells pre:text("4.8")', timeout=30000)
        run.nth(1).click()
        p.wait_for_selector('#labCells pre:text("Prediction: versicolor")')
        run.last.click()
        p.wait_for_selector('#labCells pre:text("AssertionError")')
        answer = p.locator("#labCells .cm-content").last
        # Python stopped at the first assert. That line is marked until the next edit.
        assert p.locator("#labCells .cm-trouble").inner_text().startswith("assert predict((1.3")
        assert "_pyodide" not in p.locator("#labCells pre").last.inner_text()
        assert 'File "<exec>", line 4' in p.locator("#labCells pre").last.inner_text()
        assert p.locator("#labCells .tok-keyword").first.inner_text() == "from"
        answer.fill(source(answer).replace("return None", "return min((dist(point, x), label) for x, label in flowers)[1]"))
        assert not p.locator("#labCells .cm-trouble").count()
        answer.press("Shift+Enter")
        p.wait_for_selector('#labCells pre:text("Both predictions match")')
        with p.expect_download() as downloaded:
            p.click("#exportLab")
        data = json.loads(downloaded.value.path().read_text())
        assert data["nbformat"] == 4 and data["cells"][-1]["outputs"] == []
        # Edits survive a reload, the Python process does not.
        p.reload()
        open_notebook(p)
        assert "return min" in source(answer)
        assert not p.locator("iframe").count()
        data["cells"] = [{"cell_type": "code", "source": ["x = 4\n", "print(x+1)"], "outputs": [{"data": {"text/html": "<img src=x>"}}]}]
        p.set_input_files("#labFile", {"name": "test.ipynb", "mimeType": "application/json", "buffer": json.dumps(data).encode()})
        p.wait_for_function("document.querySelector('#labList').value === '1'")
        assert not p.locator("#labCells img, iframe").count()
        assert source(answer) == "x = 4\nprint(x+1)"
        # Typing: a block indents by four spaces, brackets close, Escape closes only the suggestions.
        p.click("#addCode")
        p.keyboard.type("def double(x):\nreturn x * 2\n")
        p.keyboard.press("Shift+Tab")
        p.keyboard.type("pri")
        p.wait_for_selector(".cm-tooltip-autocomplete")
        p.keyboard.press("Escape")
        assert p.locator("#notebook[open]").count() and not p.locator(".cm-tooltip-autocomplete").count()
        p.keyboard.type("nt(double(21")
        assert source(answer) == "def double(x):\n    return x * 2\nprint(double(21))", source(answer)
        p.keyboard.press("Control+Enter")
        p.wait_for_selector('#labCells pre:text("42")', timeout=30000)
        # The tutor gets the lesson, never the notebook.
        p.evaluate("""() => { courseTutor.sender=()=>async prompt=>{
          if(!prompt.includes('Predict by comparing')||prompt.includes('print(x+1)')) throw Error("Unexpected tutor context")
          return JSON.stringify({nbformat:4,cells:[{cell_type:'code',source:'print(42)'}]})
        }}""")
        p.click("#labTutor summary")
        p.click("#generateLab")
        p.wait_for_function("document.querySelector('#labList').value === '2'")
        assert not p.locator("iframe").count()
        run.first.click()
        p.wait_for_selector('#labCells pre:text("42")', timeout=30000)
        answer.fill("while True: pass")
        run.first.click()
        p.click("#stopLab")
        assert not p.locator("iframe").count()
        p.set_viewport_size({"width": 390, "height": 844})
        assert p.evaluate("notebook.scrollWidth <= notebook.clientWidth")
        p.evaluate("""() => {window.__TAURI__={core:{invoke:async(op,args)=>{
           if(op!=="export_notebook"||args.data.nbformat!==4)throw Error("Invalid export")
           return "/Downloads/demo.ipynb"
        }}}}""")
        p.click("#exportLab")
        p.wait_for_selector('#labStatus:text("Saved to /Downloads/demo.ipynb")')
        p.evaluate("delete window.__TAURI__")
        p.click("#leaveLab")
        p.set_viewport_size({"width": 1280, "height": 900})
        print("Offline Python, export, import, tutor preview and reset passed", flush=True)
        # Another workspace starts with a clean notebook and saves its own copy.
        p.evaluate("""() => {
          window.saved=null;const NEWS=""" + NEWS + """;
          App.go("today");
          Progress.connect({network:"official",account:"test",space:"s",name:"Test"},
            async (op,data)=>{
              if(op==="resume")return NEWS(window.saved,data);
              if(op!=="checkpoint")throw Error(op);
              window.saved=structuredClone({...data,version:crypto.randomUUID()});
              return {version:data.note?window.saved.version:null};
            });
        }""")
        p.wait_for_function("Progress.scope()")
        shelf.examples(p)
        open_notebook(p)
        assert "return None" in source(answer)
        answer.fill("print('synced')")
        p.wait_for_function("""window.saved?.progress.courses.find(c=>c.id==='chance')
          ?.notebooks?.['chance-2-1'][0].cells.at(-1).source.includes('synced')""")
        assert not p.errors, p.errors
        p.context.browser.close()
    print("Notebook edits stay in their workspace and sync", flush=True)


def layout():
    with sync_playwright() as pw:
        p = page(pw)
        for w, h in [(390, 844), (1080, 820), (1920, 1200)]:
            p.set_viewport_size({"width": w, "height": h})
            p.evaluate("App.go('today')")
            assert p.evaluate("document.documentElement.scrollWidth <= innerWidth"), w
            choose_lesson(p)
            assert p.evaluate("document.documentElement.scrollWidth <= innerWidth"), w
            # The main action stays inside its card and the card inside the window.
            action, card = p.locator("#stopCard .primary").bounding_box(), p.locator("#stopCard").bounding_box()
            assert card["x"] >= 0 and card["x"] + card["width"] <= w and card["y"] + card["height"] <= h, (w, card)
            assert card["x"] < action["x"] and action["x"] + action["width"] < card["x"] + card["width"], (w, action, card)
            assert card["y"] < action["y"] and action["y"] + action["height"] < card["y"] + card["height"], (w, action, card)
            if w > 1500:
                assert p.locator("#map").bounding_box()["width"] > 1400
            p.click("#stopCard .primary")
            p.wait_for_selector("#deck .primary")
            assert p.evaluate("document.documentElement.scrollWidth <= innerWidth"), w
            deck = p.locator("#deck .primary").bounding_box()
            assert deck["x"] >= 0 and deck["x"] + deck["width"] <= w and deck["y"] + deck["height"] <= h, (w, deck)
            assert p.evaluate("where.hidden && hopline.clientWidth > 60"), w
        assert not p.errors, p.errors
        p.context.browser.close()
    print("Course and lesson actions stay in place at 390, 1080 and 1920 px", flush=True)


start = time.time()
with ThreadPoolExecutor(2) as pool:
    for part in [pool.submit(notebook), pool.submit(layout)]:
        part.result()
print(f"Notebook passed in {time.time() - start:.1f} s")
