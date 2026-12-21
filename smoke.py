from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from functools import partial
server = ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory="ui"))
Thread(target=server.serve_forever,daemon=True).start()
from playwright.sync_api import sync_playwright
import shutil

def lab(p):
    p.click(".enterCourse")
    p.click(".stop:first-child")
    assert p.is_visible("#lesson") and not p.is_visible("#prompt")
    p.click("#practice")


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=shutil.which("chromium"))
    for width in [390, 820, 1080]:
        p = browser.new_page(viewport={"width": width, "height": 844})
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
        brand=p.locator("header .brand").bounding_box()
        assert abs(brand["x"]+brand["width"]/2-width/2)<1
        assert p.eval_on_selector(".brand img","img=>img.naturalWidth>0")
        p.set_default_timeout(4000)
        p.on("pageerror",lambda e: print("ERROR",str(e)))
        assert p.is_visible("#courses") and not p.is_visible("#iris")
        p.click("#gear")
        p.click("#tutorSettings")
        assert p.is_visible("#settings") and p.is_visible("#usageTotals")
        assert not p.is_visible("#preferences")
        p.keyboard.press("Escape")
        p.wait_for_selector("#studio",state="hidden")
        p.click("#gear")
        p.click("#help")
        p.click("#shortcuts button")
        p.keyboard.press("?")
        assert p.is_visible("#shortcuts")
        p.keyboard.press("Escape")
        p.click("#gear")
        p.select_option("#theme", {390:"day",820:"warm",1080:"dark"}[width])
        p.keyboard.press("Escape")
        p.click(".enterCourse")
        assert p.is_disabled(".stop:nth-child(2)")
        p.keyboard.press("l")
        p.click("#add")
        p.select_option("#kind", "file")
        p.set_input_files("#file", {
            "name": "sample.json3", "mimeType": "application/json",
            "buffer": b'{"events":[{"segs":[{"utf8":"Bayes"}]}]}'
        })
        p.wait_for_function('document.querySelector("#preview").value === "Bayes"')
        p.fill("#preview", "Bayes and priors")
        p.click("#store")
        p.reload()
        p.click(".enterCourse")
        p.click("#openLibrary")
        p.click("#items button")
        assert p.input_value("#content") == "Bayes and priors"
        p.click("#leave")
        p.click(".stop:first-child")
        p.click("#practice")
        p.keyboard.press("n")
        assert p.evaluate("document.activeElement===document.querySelector('#notes textarea')")
        p.press("#notes textarea","?")
        assert not p.is_visible("#shortcuts")
        note=r"Majority matters $k^2$ and $$\frac{1}{3}$$ and \(x\)"
        p.fill("#notes textarea", note)
        assert p.locator("#noteMath .katex").count()==3
        assert p.locator("#noteMath .katex-display").count()==1
        p.click("button:text('Virginica')")
        assert "Try again" in p.inner_text("#msg")
        p.keyboard.press("1")
        assert p.get_attribute("#meter","aria-valuenow") == "1"
        p.reload()
        lab(p)
        assert p.input_value("#notes textarea") == note
        assert p.locator("#noteMath .katex").count()==3
        p.click("button:text('Virginica')")
        assert "slider" in p.inner_text("#msg")
        p.locator("#k").scroll_into_view_if_needed()
        rail=p.locator(".rail").bounding_box()
        x,y=rail["x"],rail["y"]+5
        p.mouse.move(x,y)
        p.mouse.down()
        p.mouse.move(x+rail["width"]*.85,y,steps=6)
        assert p.input_value("#k")=="5"
        p.mouse.up()
        assert p.inner_text(".rail strong")=="5"
        p.mouse.click(x,y)
        assert p.input_value("#k")=="1"
        p.keyboard.press("k")
        p.keyboard.press("ArrowRight")
        assert "2 orange" in p.inner_text("#votes")
        p.click("button:text('Virginica')")
        assert "1/2" in p.inner_text("#prompt")
        assert "Save score" not in p.inner_text("#answers")
        p.click("#toMap")
        assert p.is_enabled(".stop:nth-child(2)")
        p.click(".stop:nth-child(2)")
        p.click("#practice")
        p.click("#bothAxes")
        p.click("#explain button")
        assert p.locator(".stop").count()==2
        assert "sample.json3" in p.inner_text("#pending")
        p.click(".stop:first-child")
        p.click("#practice")
        p.click("text=Practice again")
        assert p.input_value("#k") == "1"
        p.set_default_timeout(5000)
        p.on("dialog", lambda d: (print(d.message), d.dismiss()))
        p.press("#notes textarea", "Shift+b")
        assert not p.is_visible("#feedback")
        p.add_init_script("""localStorage.setItem("demo","yes");window.__TAURI__ = {core:{invoke:async(cmd,data)=>{
            if(cmd==='feedback'){ window.reportData=data; return 73; }
        }}}""")
        p.reload()
        lab(p)
        p.keyboard.press("Shift+b")
        p.wait_for_selector("#feedback canvas")
        box = p.locator("#feedback canvas").bounding_box()
        pixels = "document.querySelector('#feedback canvas').toDataURL()"
        before = p.evaluate(pixels)
        assert len(before)>10000
        p.focus("#feedback canvas")
        for key in ["Enter","ArrowLeft","ArrowLeft","Enter","Tab"]:
            p.keyboard.press(key)
        assert p.evaluate(pixels) != before
        p.click("#undo")
        assert p.evaluate(pixels) == before
        def arrow():
            p.mouse.move(box["x"]+15, box["y"]+25)
            p.mouse.down()
            p.mouse.move(box["x"]+100, box["y"]+120)
            p.mouse.up()
        arrow()
        assert p.evaluate(pixels) != before
        p.click("#undo")
        assert p.evaluate(pixels) == before
        arrow()
        p.fill("#feedback input", "Test report")
        p.click("#feedback button[type=submit]")
        p.wait_for_selector("#feedback",state="hidden")
        assert p.evaluate("reportData.title") == "Test report"
        assert p.evaluate("reportData.image") == p.evaluate(pixels).split(",")[1]
        assert p.input_value("#notes textarea").startswith("Majority matters")
        p.evaluate("""async () => {
          const canvas=document.createElement('canvas')
          const blob=await new Promise(r=>canvas.toBlob(r))
          const data=new DataTransfer()
          data.items.add(new File([blob],"pasted.png",{type:"image/png"}))
          document.querySelector('#notes textarea').dispatchEvent(new ClipboardEvent("paste",{clipboardData:data}))
        }""")
        p.wait_for_function('document.querySelector("#pictures img")?.naturalWidth > 0')
        p.reload()
        p.wait_for_function('document.querySelector("#pictures img")?.naturalWidth > 0')
        assert p.get_attribute("html","data-theme")=={390:"day",820:"warm",1080:"dark"}[width]
        p.click(".enterCourse")
        p.click("#importMore")
        p.select_option("#kind","file")
        p.set_input_files("#file",[
            {"name":name,"mimeType":"text/plain","buffer":data}
            for name,data in [("first.txt",b"First lecture"),("bad.json3",b"oops"),("slides.md",b"More notes"),("extra.txt",b"Remove this")]
        ])
        p.wait_for_selector("#fileBatch")
        assert "bad.json3" in p.inner_text("#skipped")
        p.fill("#title","Edited lecture")
        p.select_option("#batchIndex","1")
        assert p.input_value("#preview")=="More notes"
        p.fill("#preview","A correction")
        p.select_option("#batchIndex","2")
        p.click("#omitFile")
        assert p.input_value("#title")=="Edited lecture"
        p.click("#store")
        p.wait_for_selector("#library",state="hidden")
        assert p.locator("#pending button").count()==3
        assert p.evaluate("JSON.parse(localStorage['library-v1'])[0].text")=="A correction"
        assert p.locator("#home").bounding_box()["x"]<p.locator("#gear").bounding_box()["x"]
        p.click("#openLibrary")
        p.locator('#items .sourceRow').filter(has_text="Edited lecture").get_by_text("Remove",exact=True).click()
        p.click("#items button:text-is('Cancel')")
        p.locator('#items .sourceRow').filter(has_text="Edited lecture").get_by_text("Remove",exact=True).click()
        p.click("#items button:text-is('Remove from course')")
        assert p.locator("#pending button").count()==2
        p.click("#leave")
        p.reload()
        p.click(".enterCourse")
        assert p.locator("#pending button").count()==2
        p.click("#openLibrary")
        p.click("#items button:has-text('Add existing · Edited lecture')")
        assert p.locator("#pending button").count()==3
        p.click("#leave")
        p.click("#home")
        assert p.is_visible("#courses")
        print(width, "passed")
        p.close()
    # Existing-account onboarding with a simulated Any network.
    p = browser.new_page(viewport={"width": 390, "height": 844})
    p.set_default_timeout(4000)
    p.add_init_script("""window.__TAURI__={core:{invoke:async(cmd,params)=>{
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
    }}}""")
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.click("#connectHome")
    p.click("#protectOwn")
    assert "delete" in p.inner_text("#loginHelp")
    p.click("#cancelLink")
    p.click("#signIn")
    assert not p.is_visible("#port")
    p.fill("#words", "synthetic test input")
    p.click("#restore h2")
    p.keyboard.press("Shift+b")
    assert not p.is_visible("#feedback")
    p.click("#linkAccount")
    p.click("#use")
    assert p.input_value("#words") == ""
    assert not p.evaluate("JSON.stringify(localStorage).includes('synthetic test input')")
    p.reload()
    p.wait_for_function("document.querySelector('#sync').textContent.startsWith('Ready')")
    p.wait_for_function("window.migrations===1")
    p.evaluate("window.dispatchEvent(new Event('focus'))")
    assert p.evaluate("window.migrations")==1
    p.evaluate("window.dropAny='once'; irisProgress.retry()")
    p.wait_for_function("window.lastPort===21324")
    p.evaluate("window.dropAny='always'; irisProgress.retry()")
    p.wait_for_function("document.querySelector('#sync').textContent.startsWith('Local copy')")
    p.click("#outbox")
    assert "Workspace · Built-in Any" in p.inner_text("#delivery")
    assert "21323" not in p.inner_text("#delivery")
    p.get_by_role("button",name="Any diagnostics").click()
    p.wait_for_function("document.querySelector('#anyDiagnostics pre').textContent.includes('HTTP 413')")
    p.click("#clearAnyLog")
    p.wait_for_function("document.querySelector('#anyDiagnostics pre').textContent.includes('No events')")
    p.click("#closeAnyLog")
    p.evaluate("window.dropAny=false")
    p.get_by_role("button",name="Retry sync").click()
    p.wait_for_function("document.querySelector('#delivery').textContent.includes('Ready to save')")
    p.click("#delivery button:first-child")
    print("Embedded port change and manual retry passed")
    p.click("#gear")
    assert p.inner_text("#openAccount") == "Calculus"
    p.click("#openAccount")
    p.click("#signIn")
    p.wait_for_selector("#use")
    assert not p.is_visible("#words")
    p.click("#leave")
    lab(p)
    p.click("#startStudio")
    p.click("#options")
    p.select_option("#tutor","router")
    p.fill("#tutorKey","ephemeral-test-value")
    p.click("#tutorSave")
    p.wait_for_function("document.querySelector('#tutorSaved').checked")
    assert p.input_value("#tutorKey") == ""
    assert not p.evaluate("JSON.stringify(localStorage).includes('ephemeral-test-value')")
    p.reload()
    lab(p)
    p.click("#startStudio")
    p.click("#options")
    assert p.is_checked("#tutorSaved")
    p.click("#tutorForget")
    p.wait_for_function("!document.querySelector('#tutorSaved').checked")
    print("Linked account, automatic reconnect and API key controls passed")
    p.close()
    browser.close()
