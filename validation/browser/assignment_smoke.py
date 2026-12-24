"""Assignment imports use local fixtures and never send a tutor request."""
import english
import shelf
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from tempfile import TemporaryDirectory
from pathlib import Path
import json
import shutil
from playwright.sync_api import sync_playwright


def pdf(message):
    commands=f"BT /F1 10 Tf 12 330 Td ({message}) Tj ET\n"
    raw = b"%PDF-1.4\n"
    offsets = []
    objects = ["<</Type/Catalog/Pages 2 0 R>>",
               "<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>",
               "<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]/Resources<</Font<</F1 6 0 R>>>>/Contents 5 0 R>>",
               "<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]/Resources<</Font<</F1 6 0 R>>>>/Contents 5 0 R>>",
               f"<</Length {len(commands)}>>\nstream\n{commands}endstream",
               "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"]
    for i, obj in enumerate(objects,1):
        offsets.append(len(raw))
        raw += f"{i} 0 obj\n{obj}\nendobj\n".encode()
    pos = len(raw)
    raw += b"xref\n0 7\n0000000000 65535 f \n"
    for off in offsets:
        raw += f"{off:010} 00000 n \n".encode()
    return raw + f"trailer\n<</Size 7/Root 1 0 R>>\nstartxref\n{pos}\n%%EOF".encode()


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def open_tasks(p):
    p.locator(".courseCard .open").filter(has_text="How learning works").click()
    p.click("#openTasks")


server = ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory="ui"))
Thread(target=server.serve_forever,daemon=True).start()
with TemporaryDirectory() as folder, sync_playwright() as pw:
    root = Path(folder)
    data = {"nbformat":4,"nbformat_minor":5,"metadata":{"course":"Test"},
            "cells":[{"cell_type":"markdown","id":"task","metadata":{"locked":True},
                      "source":["# Original task\n","Calculate $x^2$. <script>alert(1)</script>"]},
                     {"cell_type":"code","id":"work","metadata":{},"execution_count":1,
                      "outputs":[{"output_type":"stream","name":"stdout","text":["saved"]}],
                      "source":["print(open('penguin-data-clean.csv').read())"]}]}
    raw = json.dumps(data).encode()
    for name in ["ml-exercise01","ml-exercise02-A4","ml-exercise02-A5"]:
        copy=raw
        if name=="ml-exercise01":
            first=json.loads(raw)
            first["cells"][0]["source"].append("\nAbgabe bis 10.08.2023 um 12:15 Uhr")
            copy=json.dumps(first).encode()
        (root/(name+".ipynb")).write_bytes(copy)
    for name in ["ml-exercises01","ml-exercise02"]:
        (root/(name+".pdf")).write_bytes(pdf("Deadline 10.08.2023 at 12:15" if name.endswith("01") else "Please return on 2023 Aug 17 by 12:15"))
    (root/"penguin-data-clean.csv").write_text("size\n42\n")
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_page(reduced_motion="reduce",viewport={"width":1200,"height":820})
    p.set_default_timeout(30000)
    errors=[]
    p.on("pageerror",lambda e: errors.append(str(e)))
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    shelf.examples(p)
    open_tasks(p)
    p.evaluate("""() => {
      window.deadlineRequests=[];
      courseTutor.sender=()=>async prompt=>{
        deadlineRequests.push(prompt)
        const pages=JSON.parse(prompt.split('\\n').at(-1))
        return JSON.stringify({deadlines:pages.flatMap((text,index)=>{
          const quote=text.match(/Abgabe bis 10.08.2023 um 12:15 Uhr|Deadline 10.08.2023 at 12:15|Please return on 2023 Aug 17 by 12:15/)?.[0]
          return quote?[{index,quote,due:quote.includes('Aug')?'2023-08-17T12:15':'2023-08-10T12:15'}]:[]
        })})
      }
    }""")
    p.check("#autoDeadline")
    p.set_input_files("#taskFolder",folder)
    p.wait_for_selector("#taskBody input[type=date]")
    assert p.locator("#taskBody .taskCard").count()==2
    assert p.locator("#taskBody input[type=date]").first.input_value()=="2023-08-10"
    assert p.locator("#taskBody input[type=time]").first.input_value()=="12:15"
    assert "Abgabe bis" in p.inner_text("#taskBody")
    assert "Deadline 10.08.2023" in p.inner_text("#taskBody")
    assert p.evaluate("deadlineRequests.length")==2
    assert not p.evaluate("deadlineRequests.some(t=>t.includes('penguin-data'))")
    assert p.locator("#taskBody input[type=date]").last.input_value()=="2023-08-17"
    p.locator("#taskBody input[type=date]").last.fill("2023-08-24")
    p.get_by_text("Fill empty dates weekly").click()
    assert p.locator("#taskBody input[type=date]").last.input_value()=="2023-08-24"
    assert p.locator("#taskBody input[type=time]").last.input_value()=="12:15"
    p.get_by_text("Save assignments",exact=True).click()
    p.wait_for_selector("#taskBody .taskList")
    assert "Overdue" in p.inner_text("#taskBody")
    p.locator("#taskBody .taskGrid button").first.click()
    assert p.locator("#taskBody .taskItem").count()==1
    p.get_by_text("Show all",exact=True).click()
    for w in [390,1200]:
        p.set_viewport_size({"width":w,"height":820})
        assert p.evaluate("document.querySelector('#assignments').scrollWidth<=document.querySelector('#assignments').clientWidth")
    p.locator("#taskBody .taskItem").filter(has_text="Exercise 2").click()
    p.fill("#taskBody textarea","My own calculation")
    p.get_by_label("Submission status").select_option("Ready")
    p.get_by_text("ml-exercise02.pdf",exact=True).click()
    p.wait_for_selector(".paperPage canvas")
    p.get_by_text("Next",exact=True).click()
    p.wait_for_selector('#taskBody span:text("2 / 2")')
    p.get_by_text("← Back",exact=True).click()
    p.get_by_text("ml-exercise02-A4.ipynb",exact=True).click()
    p.wait_for_selector("#taskBody h1")
    assert p.locator("#taskBody .katex").count()==1
    assert not p.locator("#taskBody script").count()
    with p.expect_download() as downloaded:
        p.get_by_text("Download original",exact=True).click()
    assert downloaded.value.path().read_bytes()==raw
    p.check("#taskBody input[type=checkbox]")
    p.get_by_text("Open working copy",exact=True).click()
    p.click("#labCells .run")
    p.wait_for_selector('#labCells pre:text("42")',timeout=30000)
    p.locator("#labCells .cm-content").last.fill("print(100)")
    with p.expect_download() as exported:
        p.click("#exportLab")
    work=json.loads(exported.value.path().read_text())
    assert work["metadata"]==data["metadata"] and work["cells"][0]==data["cells"][0]
    assert work["cells"][1]["source"]=="print(100)" and work["cells"][1]["outputs"]==[]
    p.click("#leaveLab")
    p.click("#leaveTasks")
    # The course page names the next deadline.
    p.wait_for_selector('#openTasks:has-text("Overdue")')
    p.reload()
    open_tasks(p)
    p.set_input_files("#taskFolder",folder)
    p.get_by_text("Save assignments",exact=True).click()
    p.wait_for_selector("#taskBody .taskList")
    assert p.locator("#taskBody .taskItem").count()==2
    p.locator("#taskBody .taskItem").filter(has_text="Exercise 2").click()
    assert p.input_value("#taskBody textarea")=="My own calculation"
    assert p.get_by_label("Submission status").input_value()=="Ready"
    p.get_by_text("ml-exercise02-A4.ipynb",exact=True).click()
    p.get_by_text("Open working copy",exact=True).click()
    assert p.locator("#labCells .cm-content").last.inner_text()=="print(100)"
    assert not errors,errors
    browser.close()
    print("Assignment calendar, grouping, original files, PDF pages, CSV execution and export passed")
