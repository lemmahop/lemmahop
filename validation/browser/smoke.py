"""Everyday use at three widths: settings, notes, material, a first answer, feedback. Then Any onboarding and older profiles."""
import english
import shelf
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
import json
import os
import shutil
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_port}/"


def fits(p):
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth"), p.evaluate("document.body.dataset.view") + " is wider than the page"


def session(work, **options):
    """Run one part in its own browser and fail on any script error."""
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        p = browser.new_page(reduced_motion="reduce", **options)
        p.set_default_timeout(30000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        work(p)
        assert not errors, errors
        browser.close()


def files(p, *rows):
    with p.expect_file_chooser() as chooser:
        p.click("#create .ways button:has-text('Files')")
    chooser.value.set_files([{"name": n, "mimeType": "text/plain", "buffer": b} for n, b in rows])


def add_material(p):
    if p.is_hidden("#sidePanel"):
        p.click("#courseTabs button:has-text('Material')")
    p.click("#sidePanel button:text-is('Add material')")
    fits(p)


def open_course(p, name="How learning works"):
    p.click(f"#today .courseCard button.open:has-text('{name}')")
    p.wait_for_selector("#course:not([hidden]) .stop")


def picture_ready(p):
    p.wait_for_function("document.querySelector('#pictures img')?.naturalWidth > 0")


def everyday(p, width):
    p.goto(URL)
    shelf.examples(p)
    fits(p)
    assert p.eval_on_selector("#brand img", "img=>img.naturalWidth>0")
    assert p.is_visible("#today") and p.is_hidden("#lesson") and p.is_hidden("#notesPanel")
    # Settings, shortcuts and colours.
    p.click("#gear")
    assert p.locator("#gear").bounding_box()["x"] > p.locator("#brand").bounding_box()["x"]
    p.click("#tutorSettings")
    assert p.is_visible("#settings") and p.is_visible("#usageTotals")
    assert p.is_hidden("#preferences")
    p.keyboard.press("Escape")
    p.wait_for_selector("#studio", state="hidden")
    p.click("#gear")
    p.click("#help")
    p.click("#shortcuts button")
    p.keyboard.press("?")
    assert p.is_visible("#shortcuts")
    p.keyboard.press("Escape")
    p.wait_for_selector("#shortcuts", state="hidden")
    theme = {390: "day", 820: "darcula", 1080: "jetbrains"}[width]
    p.click("#gear")
    p.select_option("#theme", theme)
    p.keyboard.press("Escape")
    assert p.is_hidden("#preferences")
    # Captions become readable material that survives a reload.
    open_course(p)
    fits(p)
    add_material(p)
    files(p, ("sample.json3", b'{"events":[{"segs":[{"utf8":"Bayes and priors"}]}]}'))
    p.wait_for_selector("#create .file:has-text('sample'):has-text('kB')")
    p.click("#create button:text-is('Only save the material')")
    p.wait_for_selector("#course:not([hidden])")
    p.reload()
    open_course(p)
    p.click("#courseTabs button:has-text('Material')")
    p.click("#sidePanel .sourceRow button.link")
    p.wait_for_selector("#sourceReader:has-text('Bayes and priors')")
    p.click("#sourceReader button[aria-label=Close]")
    p.keyboard.press("Escape")
    assert p.is_hidden("#sidePanel")
    p.click("#back")
    # The first lesson: a guess, a wrong answer, a second try from the keyboard.
    p.click("#today button:text-is('Start your first lesson')")
    fits(p)
    steps = p.evaluate("Lesson.steps(Courses.find(Courses.get('learning'),'learning-recall').lesson)")
    shown = p.locator("#lesson .steps > .step")
    p.click("#deck .primary")
    p.locator("#lesson .check .option").first.click()
    assert "The answer comes next" in p.locator("#lesson .feedback").inner_text()
    while p.locator("#lesson .check").count() < 2:
        p.click("#deck .primary")
    question = [s for s in steps if s["type"] == "check"][1]
    check = p.locator("#lesson .check").last
    check.locator(f".option[data-index='{(question['correct'] + 1) % len(question['options'])}']").click()
    assert "Not quite" in check.inner_text() and question["why"] not in check.inner_text()
    key = check.locator(".option").evaluate_all("(all,right)=>all.findIndex(b=>Number(b.dataset.index)===right)+1", question["correct"])
    p.keyboard.press(str(key))
    assert "Now it fits" in check.inner_text()
    # A person is slower than one frame. By then the answered button has lost the focus.
    p.wait_for_function("!document.activeElement?.disabled")
    p.keyboard.press("Enter")
    assert p.get_attribute("#hopline", "aria-label").startswith("Step 5 of")
    count, label = shown.count(), p.get_attribute("#hopline", "aria-label")
    # Notes with formulas. Typing never triggers a shortcut.
    p.keyboard.press("n")
    assert p.evaluate("document.activeElement===document.querySelector('#notes textarea')")
    p.press("#notes textarea", "?")
    assert p.is_hidden("#shortcuts")
    note = r"Majority matters $k^2$ and $$\frac{1}{3}$$ and \(x\)"
    p.fill("#notes textarea", note)
    assert p.locator("#noteMath .katex").count() == 3
    assert p.locator("#noteMath .katex-display").count() == 1
    p.press("#notes textarea", "Shift+b")
    assert p.is_hidden("#feedback")
    p.fill("#notes textarea", note)
    fits(p)
    # Closing the app in the middle of a lesson loses nothing.
    p.add_init_script("""window.__TAURI__={core:{invoke:async(cmd,data)=>{
      if(cmd==='feedback_direct')return !!window.maintainer;
      if(cmd==='feedback'){window.reportData=data;return 73}
      if(cmd==='feedback_draft'){window.draftData=data;return data.image?'/home/me/Downloads/Lemmahop report.png':null}
    }}}""")
    p.reload()
    assert p.get_attribute("html", "data-theme") == theme
    p.click("#today button:text-is('Continue')")
    assert p.get_attribute("#hopline", "aria-label") == label
    assert shown.count() == count - 1, "The unscored guess is left out, everything else is still there"
    assert p.input_value("#notes textarea") == note
    assert p.locator("#noteMath .katex").count() == 3
    # A report has no picture, and none is taken, until somebody asks for it.
    title, send = "#feedback [aria-label='Issue title']", "#feedback button[type=submit]"
    p.evaluate("() => { const real = html2canvas; window.shots = 0; html2canvas = (...a) => (shots++, real(...a)) }")
    p.keyboard.press("Shift+b")
    p.wait_for_selector("#feedback[open]")
    assert p.is_hidden("#feedback canvas") and not p.is_checked("#feedback [type=checkbox]")
    p.fill(title, "Only words")
    assert "Nothing is sent" in p.inner_text("#feedback")
    p.click(send + ":text-is('Open the draft')")
    p.wait_for_selector("#feedback output:has-text('open in your browser')")
    assert p.evaluate("[draftData.title, draftData.image, shots]") == ["Only words", None, 0]
    # With a picture: it shows the page and not this window. Draw with keys and mouse, undo.
    p.check("#feedback [type=checkbox]")
    p.wait_for_selector("#feedback canvas")
    assert "everybody can see the picture" in p.inner_text("#feedback")
    if os.environ.get("SHOTS"):
        p.screenshot(path=f"{os.environ['SHOTS']}/report-{p.viewport_size['width']}.png")
    pixels = "document.querySelector('#feedback canvas').toDataURL()"
    before = p.evaluate(pixels)
    assert len(before) > 10000
    p.focus("#feedback canvas")
    for key in ["Enter", "ArrowLeft", "ArrowLeft", "Enter", "Tab"]:
        p.keyboard.press(key)
    assert p.evaluate(pixels) != before
    p.click("#undo")
    assert p.evaluate(pixels) == before
    box = p.locator("#feedback canvas").bounding_box()

    def arrow():
        p.mouse.move(box["x"] + 15, box["y"] + 25)
        p.mouse.down()
        p.mouse.move(box["x"] + 100, box["y"] + 120)
        p.mouse.up()
    arrow()
    assert p.evaluate(pixels) != before
    p.click("#undo")
    assert p.evaluate(pixels) == before
    arrow()
    # Anybody gets a draft in the browser. Nothing is sent from the app.
    p.fill(title, "Test report")
    p.click(send + ":text-is('Open the draft')")
    p.wait_for_selector("#feedback output:has-text('Lemmahop report.png')")
    assert p.evaluate("draftData.title") == "Test report" and p.evaluate("window.reportData") is None
    assert p.evaluate("draftData.image") == p.evaluate(pixels).split(",")[1]
    # Taking the tick away again leaves the picture out.
    p.uncheck("#feedback [type=checkbox]")
    p.click(send)
    p.wait_for_selector("#feedback output:has-text('open in your browser')")
    assert p.evaluate("[draftData.image, shots]") == [None, 1]
    p.click("#feedback #cancel")
    # Whoever may write to the repository sends it directly.
    p.evaluate("window.maintainer = true")
    p.reload()
    p.evaluate("window.maintainer = true")
    p.click("#today button:text-is('Continue')")
    p.keyboard.press("Shift+b")
    p.wait_for_selector(send + ":text-is('Create GitHub issue')")
    p.check("#feedback [type=checkbox]")
    p.wait_for_selector(send + ":text-is('Create GitHub issue with picture')")
    box = p.locator("#feedback canvas").bounding_box()
    arrow()
    p.fill(title, "Test report")
    p.click(send)
    p.wait_for_selector("#feedback", state="hidden")
    assert p.evaluate("reportData.title") == "Test report"
    assert p.evaluate("reportData.image") == p.evaluate(pixels).split(",")[1]
    # The yes counts for one report only.
    p.evaluate("document.activeElement.blur()")
    p.keyboard.press("Shift+b")
    p.wait_for_selector(send + ":text-is('Create GitHub issue')")
    assert p.is_hidden("#feedback canvas") and not p.is_checked("#feedback [type=checkbox]")
    p.fill(title, "Only words")
    p.click(send)
    p.wait_for_selector("#feedback", state="hidden")
    assert p.evaluate("[reportData.title, reportData.image]") == ["Only words", None]
    # A pasted picture stays with the notes.
    p.click("#notesButton")
    assert p.input_value("#notes textarea").startswith("Majority matters")
    p.evaluate("""async () => {
      const canvas=document.createElement('canvas')
      const blob=await new Promise(r=>canvas.toBlob(r))
      const data=new DataTransfer()
      data.items.add(new File([blob],"pasted.png",{type:"image/png"}))
      document.querySelector('#notes textarea').dispatchEvent(new ClipboardEvent("paste",{clipboardData:data}))
    }""")
    picture_ready(p)
    p.reload()
    picture_ready(p)
    assert p.get_attribute("html", "data-theme") == theme
    # Several files at once. An unreadable one says so and is not saved.
    open_course(p)
    add_material(p)
    files(p, ("first.txt", b"First lecture"), ("bad.json3", b"oops"), ("slides.md", b"More notes"), ("extra.txt", b"Remove this"))
    p.wait_for_selector("#create .file.bad:has-text('bad')")
    p.wait_for_selector("#create .file:has-text('slides'):has-text('kB')")
    p.click("#create button[aria-label='Remove extra']")
    p.click("#create .ways button:has-text('Text')")
    p.fill("#create textarea[aria-label=Text]", "Pasted heading\nA pasted thought")
    p.click("#create button:text-is('Add')")
    assert p.locator("#create .file").count() == 4
    fits(p)
    p.click("#create button:text-is('Only save the material')")
    p.wait_for_selector("#course:not([hidden])")
    if p.is_hidden("#sidePanel"):
        p.click("#courseTabs button:has-text('Material')")
    rows = p.locator("#sidePanel .sourceRow")
    assert rows.locator(".link").all_inner_texts() == ["sample", "first", "slides", "Pasted heading"]
    # Removing asks first.
    p.click("#sidePanel button[aria-label='Remove first']")
    p.click("dialog[open] button:text-is('Cancel')")
    assert rows.count() == 4
    p.click("#sidePanel button[aria-label='Remove first']")
    p.click("dialog[open] button:text-is('Remove')")
    p.wait_for_function("document.querySelectorAll('#sidePanel .sourceRow').length===3")
    p.reload()
    open_course(p)
    p.click("#courseTabs button:has-text('Material')")
    assert rows.locator(".link").all_inner_texts() == ["sample", "slides", "Pasted heading"]
    p.click("#sidePanel button:text-is('slides')")
    p.wait_for_selector("#sourceReader:has-text('More notes')")
    p.click("#sourceReader button[aria-label=Close]")
    fits(p)
    p.click("#back")
    assert p.is_visible("#today")
    p.click("#places button[data-view=mind]")
    assert p.is_visible("#mind")
    fits(p)
    print(width, "passed")


ANY = """window.__TAURI__={core:{invoke:async(cmd,params)=>{
    if(cmd==="tutor_tools")return {claude:null,codex:null}
    if (cmd==="identity") {
      if(params.action==="diagnostics")return window.cleared?[]:[{time:100,message:"Any PATCH settings · HTTP 413"}]
      if(params.action==="clear-diagnostics"){window.cleared=true;return null}
      if(params.action==="bundled")return true
      if(params.action==="linked-custody")return localStorage.linked?"keyring":"none"
      if(params.action==="custody")return "legacy"
      if(params.action==="linked-exists")return !!localStorage.linked
      if(params.action==="linked-start")return window.childPort||21323
      if(params.action==="exists")return false
      throw Error("Unexpected identity request")
    }
    if(cmd==="studio" && params.request.op==="saveKey")return "Key saved"
    if(cmd==="studio" && params.request.op==="forgetKey")return "Key removed"
    if(cmd==="link_any"){
      if(params.words!=="synthetic test input")throw Error("Wrong input")
      localStorage.linked="1"
      return true
    }
    if(cmd==="workspace"){
      const r=params.request
      if(r.port!==(window.childPort||21323))throw Error("Wrong instance")
      if(r.op==="resume" && window.dropAny){
        window.childPort=21324
        if(window.dropAny==="once")window.dropAny=false
        throw Error("Cannot reach Any on port 21323. Check that the server is running.")
      }
      if(r.op==="resume")window.lastPort=r.port
      if(r.op==="connect")return {account:"acct",network:"official",spaces:[{id:"s",name:"Calculus",role:"owner"}]}
      if(r.op==="resume"&&r.space==="s"){window.resumed=true;return null}
      if(r.op==="migrateOutline"&&r.space==="s"&&window.resumed){window.migrations=(window.migrations||0)+1;return 3}
    }
    throw Error("Unexpected operation")
}}}"""


def onboarding(p):
    """An existing account with a simulated Any network."""
    p.add_init_script(ANY)
    p.goto(URL)
    p.click("#gear")
    p.click("#openAccount")
    p.click("#protectOwn")
    assert "delete" in p.inner_text("#loginHelp")
    p.click("#cancelLink")
    p.click("#signIn")
    assert p.is_hidden("#port")
    p.fill("#words", "synthetic test input")
    p.click("#restore p")
    p.keyboard.press("Shift+b")
    assert p.is_hidden("#feedback")
    p.click("#linkAccount")
    p.click("#spaces button")
    assert p.input_value("#words") == ""
    assert not p.evaluate("JSON.stringify(localStorage).includes('synthetic test input')")
    p.reload()
    p.wait_for_function("document.querySelector('#sync').textContent.startsWith('Ready')")
    p.wait_for_function("window.migrations===1")
    p.evaluate("window.dispatchEvent(new Event('focus'))")
    assert p.evaluate("window.migrations") == 1
    p.evaluate("window.dropAny='once'; Progress.retry()")
    p.wait_for_function("window.lastPort===21324")
    p.evaluate("window.dropAny='always'; Progress.retry()")
    p.wait_for_function("document.querySelector('#sync').textContent.startsWith('Local copy')")
    p.click("#outbox")
    assert "Workspace · Built-in Any" in p.inner_text("#delivery")
    assert "21323" not in p.inner_text("#delivery")
    p.get_by_role("button", name="Any diagnostics").click()
    p.wait_for_function("document.querySelector('#anyDiagnostics pre').textContent.includes('HTTP 413')")
    p.click("#clearAnyLog")
    p.wait_for_function("document.querySelector('#anyDiagnostics pre').textContent.includes('No events')")
    p.click("#closeAnyLog")
    p.evaluate("window.dropAny=false")
    p.get_by_role("button", name="Retry sync").click()
    p.wait_for_function("document.querySelector('#delivery').textContent.includes('Ready to save')")
    p.click("#delivery button:first-child")
    print("Embedded port change and manual retry passed")
    p.click("#gear")
    assert "Calculus" in p.inner_text("#openAccount")
    p.click("#openAccount")
    p.click("#signIn")
    p.wait_for_selector("#spaces button")
    assert p.is_hidden("#words")
    p.click("#leave")
    # A key goes to the system keyring and nowhere else.
    p.click("#gear")
    p.click("#tutorSettings")
    p.select_option("#tutor", "router")
    p.fill("#tutorKey", "ephemeral-test-value")
    p.click("#tutorSave")
    p.wait_for_function("document.querySelector('#tutorSaved').checked")
    assert p.input_value("#tutorKey") == ""
    assert not p.evaluate("JSON.stringify(localStorage).includes('ephemeral-test-value')")
    p.reload()
    p.click("#gear")
    p.click("#tutorSettings")
    assert p.is_checked("#tutorSaved")
    p.click("#tutorForget")
    p.wait_for_function("!document.querySelector('#tutorSaved').checked")
    print("Linked account, automatic reconnect and API key controls passed")


def older_profile(p):
    """Notes, sources and progress written by earlier versions, with a course that no longer comes with the app."""
    old = {"id": "iris", "name": "Machine learning", "done": ["neighbors"], "pages": [{"id": "old", "name": "Old source"}]}
    p.goto(URL)
    p.evaluate("""saved => { for (const [k,v] of Object.entries(saved)) localStorage.setItem(k,v) }""", {
        "iris-v1": json.dumps({"step": 1, "k": 3, "score": 1, "missed": False, "note": "From last year", "courses": [old]}),
        "library-v1": json.dumps([{"id": "old", "name": "Old source", "text": "Kept since the first version"}]),
        "iris-theme": "warm"})
    p.reload()
    assert p.get_attribute("html", "data-theme") == "darcula"
    assert p.input_value("#notes textarea") == "From last year"
    # The learner's list stays as it was. All three courses of the app wait below it.
    assert p.locator("#today .courseCard .open").count() == 1
    assert p.evaluate("Courses.examples().map((c) => c.id).join()") == "lemmahop,learning,chance"
    # Its lesson is gone, its source is not.
    p.click("#today .courseCard button.open:has-text('Machine learning')")
    p.wait_for_selector("#course:not([hidden])")
    p.click("#courseTabs button:has-text('Material')")
    p.click("#sidePanel button:text-is('Old source')")
    p.wait_for_selector("#sourceReader:has-text('Kept since the first version')")
    p.evaluate("Courses.update('iris', c => ({...c, pages: []})); App.go('today')")
    assert p.locator("#today .courseCard .open").count() == 0
    p.evaluate("App.go('mind')")
    fits(p)
    print("Older notes, sources and a course that is gone passed")


parts = [partial(session, partial(everyday, width=w), viewport={"width": w, "height": 844}) for w in (390, 820, 1080)]
parts += [partial(session, work, viewport={"width": 390, "height": 844}) for work in (onboarding, older_profile)]
with ThreadPoolExecutor(3) as pool:
    for job in [pool.submit(part) for part in parts]:
        job.result()
