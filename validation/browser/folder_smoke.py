"""Whole folders go through the create page. A project becomes one source, a course folder becomes sources and assignments."""
import english
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from pathlib import Path
import json, shutil, tempfile, time
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
TUTOR = "http://127.0.0.1:9/v1/chat/completions"


def pdf(message):
    commands = f"BT /F1 10 Tf 12 200 Td ({message}) Tj ET\n"
    raw, offsets = b"%PDF-1.4\n", []
    objects = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>",
               "<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 300]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>",
               f"<</Length {len(commands)}>>\nstream\n{commands}endstream", "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"]
    for i, obj in enumerate(objects, 1):
        offsets.append(len(raw))
        raw += f"{i} 0 obj\n{obj}\nendobj\n".encode()
    pos = len(raw)
    raw += b"xref\n0 6\n0000000000 65535 f \n" + b"".join(f"{o:010} 00000 n \n".encode() for o in offsets)
    return raw + f"trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n{pos}\n%%EOF".encode()


def write(root, files):
    for name, content in files.items():
        file = root / name
        file.parent.mkdir(exist_ok=True, parents=True)
        file.write_bytes(content if isinstance(content, bytes) else content.encode())


def lesson(name):
    return {"concept": name, "aliases": [], "refresher": {"term": "Router", "meaning": "Selects the handler"}, "cue": "A signpost", "cards": [], "steps": [
        {"type": "text", "text": f"A save request arrives. This is about {name}."},
        {"type": "check", "kind": "choice", "prompt": "Which service gets the request?", "correct": 0, "why": "The router calls storage.",
         "options": [{"text": "Storage"}, {"text": "Logging", "why": "Nothing is logged here."}, {"text": "Search", "why": "Nothing is looked up."}]},
        {"type": "text", "text": "The router forwards it once to one service."},
        {"type": "check", "kind": "number", "prompt": "How many services get the request?", "answer": 1, "why": "Only storage does."},
        {"type": "check", "kind": "explain", "prompt": "What does the router do?", "answer": "It forwards the request to storage.", "points": ["It forwards the request"]}]}


class Tutor:
    """Answers like a model behind a local OpenAI compatible server. `hold` names a lesson that is never finished."""
    def __init__(self, plan):
        self.plan, self.calls, self.hold = plan, [], None

    def __call__(self, route):
        head = {"access-control-allow-origin": "*", "access-control-allow-headers": "*"}
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=head)
        messages = route.request.post_data_json["messages"]
        system, user = messages[0]["content"], messages[-1]["content"]
        start = user.find("\n{")
        data = json.JSONDecoder().raw_decode(user, start + 1)[0] if start >= 0 else None
        kind = next((k for k, begin in {"plan": "You plan courses", "write": "You write lessons", "solve": "You test a lesson", "draw": "You draw small", "sort": "Identify file roles"}.items() if system.startswith(begin)), "other")
        self.calls.append((kind, user, data))
        if kind == "plan":
            answer = self.plan(data)
        elif kind == "write":
            if data["lesson"]["name"] == self.hold:
                return
            answer = lesson(data["lesson"]["name"])
        elif kind == "solve":
            right = {"choice": "Storage", "number": "1", "explain": "It forwards requests."}
            answer = {"errors": [], "checks": [{"step": s["step"], "answer": right[s["kind"]], "doubt": ""} for s in data["steps"] if s["type"] == "check"]}
        elif kind == "draw":
            answer = {"pictures": [{"cue": "A signpost", "layers": [["box", "cream", 50, 55, 92, 76], ["star", "sun", 50, 60, 24], ["oval", "rose", 22, 34, 13, 13]]}]}
        elif kind == "sort":
            rows = json.loads(user.split("\n")[-1])
            answer = {"roles": ["exercise" if r["path"] == "unknown.ipynb" else r["likely"] for r in rows]}
        else:
            pages = json.loads(user.split("\n")[-1])
            answer = {"deadlines": [{"index": i, "quote": "Deadline 10.08.2023 at 12:15", "due": "2023-08-10T12:15"} for i, text in enumerate(pages) if "Deadline 10.08.2023 at 12:15" in text]}
        route.fulfill(json={"choices": [{"message": {"content": json.dumps(answer)}}], "usage": {"prompt_tokens": 10, "completion_tokens": 10}}, headers=head)

    def named(self, kind):
        return [c for c in self.calls if c[0] == kind]


def page(pw, tutor):
    context = pw.chromium.launch(executable_path=shutil.which("chromium")).new_context(viewport={"width": 900, "height": 844}, reduced_motion="reduce")
    context.add_init_script("localStorage['lemmahop-studio-1']??=JSON.stringify({tutor:{provider:'api',url:'%s',model:'mock'}})" % TUTOR)
    context.route(TUTOR, tutor)
    p = context.new_page()
    p.set_default_timeout(30000)
    p.errors = []
    p.on("pageerror", lambda e: p.errors.append(str(e)))
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.get_by_role("button", name="Import a whole course folder or a video").click()
    p.wait_for_selector("#create h1")
    return p


def fits(p):
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth"), p.evaluate("App.view()")


def open_sources(p):
    p.get_by_role("button", name="Material", exact=True).click()
    p.wait_for_selector("#sidePanel .sourceRow")


def project(tmp):
    root = tmp / "example"
    write(root, {
        "README.md": "The router forwards each request to the storage service.",
        "src/main.rs": "use storage::save;\nfn main() { save(); }",
        "src/storage.rs": "pub fn save() { /* persist to disk */ }",
        "src/.env": "OMIT", ".git/config": "OMIT", "config.yaml": "password: OMIT_this_value", "dist/app.js": "OMIT", "image.bin": "\x00OMIT",
    })

    def plan(data):
        passages = [x["n"] for x in data["passages"]]
        names = ["Trace a save"] if data.get("change_this_about_the_plan") else ["Follow a request", "Write to disk"]
        return {"name": "Architecture", "about": "Trace requests through the router.", "gaps": "",
                "paths": [{"name": "First trace", "intro": "Where does a request go?", "biome": "marsh", "lessons": [{"name": n, "can": "trace a request", "needs": [], "from": passages[:2]} for n in names]}]}

    tutor = Tutor(plan)
    with sync_playwright() as pw:
        p = page(pw, tutor)
        # Chromium cannot take a folder at 390 px in this setup. Pick it first, then shrink the window.
        p.set_input_files("#folderPicker", root)
        p.wait_for_selector("#create .file")
        p.set_viewport_size({"width": 390, "height": 844})
        fits(p)
        assert p.locator("#create .file").count() == 1 and "example" in p.inner_text("#create .file")
        assert "passwords or keys are left out" in p.inner_text("#create")
        assert "sent there" in p.inner_text("#create .who")
        assert not tutor.calls, "Nothing may be sent before the learner asks for a plan"
        # A wrong pick can be taken back before anything is sent.
        p.get_by_role("button", name="Remove example").click()
        assert not p.locator("#create .file").count()
        p.set_viewport_size({"width": 900, "height": 844})
        # A notebook beside the code must not push the code out.
        lab = root / "data.ipynb"
        lab.write_text(json.dumps({"cells": [{"cell_type": "markdown", "source": ["Storage lab"], "outputs": ["OMIT"]}]}))
        p.set_input_files("#folderPicker", root)
        p.wait_for_selector("#create .file:has-text('example · code')")
        assert "2 code files" in p.inner_text("#create")
        while p.locator("#create .file").count():
            p.locator("#create .file button[aria-label^='Remove']").first.click()
        lab.unlink()
        p.set_input_files("#folderPicker", root)
        p.wait_for_selector("#create .file")
        p.set_viewport_size({"width": 390, "height": 844})
        p.fill("#goalText", "Explain a write to disk")
        p.get_by_role("button", name="Plan my course").click()
        p.wait_for_selector("#outline .stick .primary")
        fits(p)
        sent = tutor.named("plan")[0]
        assert sent[2]["goal"] == "Explain a write to disk"
        assert "README.md" in sent[1] and "src/main.rs" in sent[1] and "src/storage.rs" in sent[1]
        assert p.locator("#outline .planLesson").count() == 2
        # Another round adapts the plan and still knows the previous one.
        p.fill("#outline .askLine input", "Focus on storage")
        p.get_by_role("button", name="Change the plan").click()
        p.wait_for_function("document.querySelectorAll('#outline .planLesson input').length===1 && document.querySelector('#outline .stick .primary')")
        again = tutor.named("plan")[1][2]
        assert again["change_this_about_the_plan"] == "Focus on storage"
        assert again["previous_plan"]["paths"][0]["lessons"][0]["name"] == "Follow a request"
        p.get_by_label("Course name").fill("Storage")
        p.get_by_role("button", name="Start learning").click()
        p.wait_for_selector("#lesson:not([hidden])")
        p.click("#back")
        p.wait_for_selector("#course:not([hidden])")
        p.wait_for_function("Courses.lessons(Courses.current()).length===1 && !Writer.busy(Courses.current().id)")
        fits(p)
        # The lesson got the passages of the folder.
        written = [c for c in tutor.named("write") if c[2]["lesson"]["name"] == "Trace a save"]
        assert len(written) == 1 and "router forwards" in written[0][1]
        assert not [c for c in tutor.calls if "OMIT" in c[1]]
        p.reload()
        p.locator(".courseCard .open").filter(has_text="Storage").click()
        p.wait_for_selector("#stopCard h2:text-is('Trace a save')")
        open_sources(p)
        fits(p)
        p.locator("#sidePanel .sourceRow button.link").click()
        p.wait_for_selector("#sourceReader .sourceText p")
        text = p.inner_text("#sourceReader .sourceText")
        assert "router forwards" in text and "OMIT" not in text
        fits(p)
        assert not p.errors, p.errors
        p.context.browser.close()
    print("Project folder filtered, planned, refined, written and reloaded at 390 px", flush=True)


def course(tmp):
    root = tmp / "PRIML"
    notebook = json.dumps({"nbformat": 4, "nbformat_minor": 5, "metadata": {}, "cells": [
        {"cell_type": "markdown", "metadata": {}, "source": ["# Original task\n", "Calculate $x^2$."]},
        {"cell_type": "code", "metadata": {}, "execution_count": 1, "outputs": [{"output_type": "stream", "name": "stdout", "text": ["OMIT"]}], "source": ["print(1)"]}]})
    write(root, {
        "exercises/ml-exercises01.pdf": pdf("Deadline 10.08.2023 at 12:15"), "exercises/ml-exercise01.ipynb": notebook,
        "exercises/ml-exercise02.pdf": pdf("Please return on 2023 Aug 17 by 12:15"), "exercises/ml-exercise02-A4.ipynb": notebook, "exercises/ml-exercise02-A5.ipynb": notebook,
        "exercises/penguin-data-clean.csv": "size\n42\n",
        "transcripts/01.txt": "The router forwards requests to storage.",
        "transcripts/01.vtt": "WEBVTT\n\n00:00:00.000 --> 00:00:10.000\nThe router forwards requests to storage.",
        "slides/intro-deck.pdf": pdf("First lecture. Storage writes every record to the disk"),
        "html/intro-deck.html": "<p>Duplicate deck</p>",
        "html/intro-page.html": "<main>Book chapter about routers</main><script>window.injected=true</script>",
        "unknown.ipynb": notebook, "other.txt": "UNSELECTED",
    })

    def plan(data):
        first = [x["n"] for x in data["passages"]][:1]
        return {"name": "Systems", "about": "Explain how records are stored.", "gaps": "", "paths": [
            {"name": "Requests", "intro": "Where do they go?", "biome": "marsh", "lessons": [{"name": n, "can": "trace a request", "needs": [], "from": first} for n in ("Routing", "Storage", "Recovery")]}]}

    tutor = Tutor(plan)
    tutor.hold = "Storage"
    with sync_playwright() as pw:
        p = page(pw, tutor)
        p.set_input_files("#folderPicker", root)
        p.wait_for_selector("#create .file")
        assert "files found" in p.inner_text("#create")
        roles = p.evaluate("[...document.querySelectorAll('#create .file select')].map(s=>[s.getAttribute('aria-label'),s.value])")
        assert ["What is ml-exercise02?", "exercise"] in roles and ["What is intro-deck?", "slides"] in roles, roles
        p.get_by_label("What is other?").select_option("skip")
        p.set_viewport_size({"width": 390, "height": 844})
        fits(p)
        p.set_viewport_size({"width": 1100, "height": 844})
        fits(p)
        assert not tutor.calls, "Nothing may be sent before the learner asks for a plan"
        p.get_by_label("Let Pip sort the files and look for deadlines").check()
        p.get_by_role("button", name="Plan my course").click()
        p.wait_for_selector("#outline .stick .primary")
        assert len(tutor.named("sort")) == 1
        p.get_by_role("button", name="Start learning").click()
        p.wait_for_selector("#lesson:not([hidden])")
        p.click("#back")
        p.wait_for_selector("#course:not([hidden])")
        p.wait_for_function("Courses.lessons(Courses.current()).length===1")
        saved = p.evaluate("""()=>{const c=Courses.current();return {tasks:c.assignments.map(a=>[a.name,a.files.map(f=>f.name).sort(),a.due]),data:c.datasets.map(d=>d.name),pages:c.pages.map(x=>x.name).sort()}}""")
        # The starter notebook was sorted by the tutor, everything else by its name.
        assert [t[0] for t in saved["tasks"]] == ["ML · Exercise 1", "ML · Exercise 2", "unknown"], saved
        assert saved["tasks"][1][1] == ["ml-exercise02-A4.ipynb", "ml-exercise02-A5.ipynb", "ml-exercise02.pdf"], saved
        assert saved["tasks"][0][2] and not saved["tasks"][1][2], saved
        assert saved["data"] == ["penguin-data-clean.csv"], saved
        # Captions and their text copy are one source.
        assert saved["pages"] == ["01", "intro-deck", "intro-page"], saved
        assert not p.evaluate("window.injected")
        everything = " ".join(c[1] for c in tutor.calls)
        assert not [word for word in ("OMIT", "UNSELECTED", "window.injected") if word in everything]
        assert not [c for c in tutor.calls if "penguin" in c[1] or "size\\n42" in c[1]]
        assert "Overdue" in p.inner_text("#openTasks")
        p.click("#openTasks")
        p.locator("#taskBody .taskItem").filter(has_text="Exercise 2").click()
        p.get_by_text("ml-exercise02-A4.ipynb", exact=True).click()
        p.wait_for_selector("text=Open working copy")
        p.click("#leaveTasks")
        # The second lesson is interrupted. After a restart only that one is written again.
        count = lambda name: len([c for c in tutor.named("write") if c[2]["lesson"]["name"] == name])
        for _ in range(100):
            if count("Storage"):
                break
            p.wait_for_timeout(50)
        tutor.hold = None
        p.reload()
        p.wait_for_function("Courses.lessons(Courses.all().at(-1)).length===2")
        assert [count(n) for n in ("Routing", "Storage", "Recovery")] == [1, 2, 0]
        p.locator(".courseCard .open").filter(has_text="Systems").click()
        p.get_by_role("button", name="Contents").click()
        assert "1 lesson is still a plan" in p.inner_text("#sidePanel")
        p.get_by_role("button", name="Write everything now").click()
        p.wait_for_function("Courses.lessons(Courses.current()).length===3")
        assert [count(n) for n in ("Routing", "Storage", "Recovery")] == [1, 2, 1]
        assert not p.errors, p.errors
        p.context.browser.close()
    print("Course folder sorted into sources, assignments and data, writing resumed after a restart", flush=True)


start = time.time()
with tempfile.TemporaryDirectory() as folder, ThreadPoolExecutor(2) as pool:
    for part in [pool.submit(project, Path(folder)), pool.submit(course, Path(folder))]:
        part.result()
print(f"Folders passed in {time.time() - start:.1f} s")
