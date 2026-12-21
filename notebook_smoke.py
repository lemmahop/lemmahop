"""Offline Python, notebook round trip, tutor preview and responsive lesson actions."""
import json
import shutil
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright

server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_page()
    p.set_default_timeout(8000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.click(".enterCourse")
    for w,h in [(390,844),(1080,820),(1920,1200)]:
        p.set_viewport_size({"width":w,"height":h})
        action = p.locator("#mapFocus .primary")
        before = action.bounding_box()
        box = p.locator("#mapFocus").bounding_box()
        assert 0 < box['x']+box['width']-before['x']-before['width'] < 34
        p.click("#mapFocus summary")
        assert abs(action.bounding_box()['x']-before['x']) < 1
        assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
        p.click("#mapFocus summary")
        if w>1500:
            assert p.locator("#mapView").bounding_box()["width"] > 1400
    p.click("#mapFocus .primary")
    p.click("#openNotebook")
    assert not p.locator("iframe").count()
    run = p.locator("#labCells .run")
    run.first.click()
    p.wait_for_selector('#labCells pre:text("4.8")')
    run.nth(1).click()
    p.wait_for_selector('#labCells pre:text("Prediction: versicolor")')
    run.last.click()
    p.wait_for_selector('#labCells pre:text("AssertionError")')
    answer = p.locator("#labCells textarea").last
    answer.fill(answer.input_value().replace("return None","return min((dist(point, x), label) for x, label in flowers)[1]"))
    answer.press("Shift+Enter")
    p.wait_for_selector('#labCells pre:text("Both predictions match")')
    with p.expect_download() as downloaded:
        p.click("#exportLab")
    data = json.loads(downloaded.value.path().read_text())
    assert data["nbformat"] == 4 and data["cells"][-1]["outputs"] == []
    p.reload()
    p.click(".enterCourse")
    p.click("#mapFocus .primary")
    p.click("#openNotebook")
    assert "return min" in answer.input_value()
    assert not p.locator("iframe").count()
    data["cells"]=[{"cell_type":"code","source":["x = 4\n","print(x+1)"],"outputs":[{"data":{"text/html":"<img src=x>"}}]}]
    p.set_input_files("#labFile",{"name":"test.ipynb","mimeType":"application/json","buffer":json.dumps(data).encode()})
    p.wait_for_function("document.querySelector('#labList').value === '1'")
    assert not p.locator("#labCells img, iframe").count()
    assert answer.input_value()=="x = 4\nprint(x+1)"
    p.evaluate("""() => { courseTutor.sender=()=>async prompt=>{
      if(!prompt.includes('Nearest neighbors')||prompt.includes('print(x+1)')) throw Error("Unexpected tutor context")
      return JSON.stringify({nbformat:4,cells:[{cell_type:'code',source:'print(42)'}]})
    }}""")
    p.click("#labTutor summary")
    p.click("#generateLab")
    p.wait_for_function("document.querySelector('#labList').value === '2'")
    assert not p.locator("iframe").count()
    run.first.click()
    p.wait_for_selector('#labCells pre:text("42")')
    answer.fill("while True: pass")
    run.first.click()
    p.click("#stopLab")
    assert not p.locator("iframe").count()
    p.set_viewport_size({"width":390,"height":844})
    assert p.evaluate("notebook.scrollWidth <= notebook.clientWidth")
    p.evaluate("""() => {window.__TAURI__={core:{invoke:async(op,args)=>{
       if(op!=="export_notebook"||args.data.nbformat!==4)throw Error("Invalid export")
       return "/Downloads/demo.ipynb"
    }}}}""")
    p.click("#exportLab")
    p.wait_for_selector('#labStatus:text("Saved to /Downloads/demo.ipynb")')
    p.click("#leaveLab")
    p.evaluate("""() => {
      window.saved=null;
      irisProgress.connect({network:"official",account:"test",space:"s",name:"Test"},
        async (op,data)=>{
          if(op==="resume")return window.saved;
          if(op!=="checkpoint")throw Error(op);
          return window.saved=structuredClone({...data,version:crypto.randomUUID()});
        });
    }""")
    p.click(".enterCourse")
    p.click("#mapFocus .primary")
    p.click("#openNotebook")
    assert "return None" in answer.input_value()
    answer.fill("print('synced')")
    p.wait_for_function("window.saved?.progress.courses[0].notebooks.neighbors[0].cells.at(-1).source.includes('synced')")
    assert not errors,errors
    browser.close()
    print("Notebook, offline Python, tutor preview, responsive layout and round trip passed")
