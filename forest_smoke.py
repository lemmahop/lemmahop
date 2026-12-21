"""Walk the two tutor-authored paths offline, including search and review."""
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
import json
import shutil
from playwright.sync_api import sync_playwright

root = Path("examples/sample")
paths = [json.loads((root / entry["file"]).read_text())["lessons"]
         for entry in json.loads((root / "course.json").read_text())["paths"]]
server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_page(viewport={"width": 1180, "height": 1024}, reduced_motion="reduce")
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(4000)
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    # Connect through the production sync layer. Only the Any transport is simulated.
    connect = """saved => {
      window.remote = saved;
      irisProgress.connect({network:"official", account:"test", space:"s", name:"Study"},
        async (op, data) => {
          if (op === "resume") return window.remote;
          if (op !== "checkpoint") throw Error(op);
          window.remote = structuredClone({...data, version:crypto.randomUUID()});
          return window.remote;
        });
    }"""
    p.evaluate(connect, None)
    p.click("#sample")
    assert p.locator(".stop").count() == 6 and p.is_disabled(".stop:nth-child(2)")
    assert p.locator(".stop strong").all_text_contents() == [t["name"] for t in paths[0]]
    first = p.evaluate("[terrain.dataset.cell, ...Array.from(route.children,b=>b.style.cssText)]")
    p.click("#fullMap")
    assert p.is_hidden("#shelf")
    assert p.eval_on_selector("#forest", "f=>f.offsetWidth===innerWidth && f.offsetHeight===innerHeight")
    p.click("#overview")
    p.keyboard.press("Escape")
    assert p.is_hidden("#directory") and p.is_hidden("#shelf")
    p.keyboard.press("Escape")
    assert p.is_visible("#shelf")
    p.focus("#mapView")
    left = p.locator("#terrain").bounding_box()["x"]
    p.keyboard.down("d")
    p.wait_for_function("left => terrain.getBoundingClientRect().left < left - 12", arg=left)
    p.keyboard.up("d")
    p.keyboard.press("Space")
    assert abs(p.locator("#terrain").bounding_box()["x"] - left) < 1
    p.click("#minus")
    p.click("#minus")
    p.click('#nearby button[data-cell="1,0"]')
    assert p.input_value("#pathPicker") == "sample-02"
    p.click("#overview")
    p.fill("#findStop", paths[0][3]["name"])
    p.click("#forestMatches button")
    assert p.input_value("#pathPicker") == "sample-01"
    assert paths[0][3]["name"] in p.inner_text("#mapFocus")
    p.click("#locate")
    p.click("#plus")
    assert p.evaluate("terrain.clientWidth > mapView.clientWidth")
    p.click("#fit")
    bounds = p.locator("#mapView").bounding_box()
    x, y = bounds["x"] + 30, bounds["y"] + 30
    p.mouse.move(x, y)
    old = p.locator("#terrain").bounding_box()
    p.mouse.wheel(0, -120)
    p.wait_for_function("w => terrain.getBoundingClientRect().width > w", arg=old["width"])
    new = p.locator("#terrain").bounding_box()
    assert abs((x-old["x"])/old["width"] - (x-new["x"])/new["width"]) < .001
    p.mouse.down()
    p.mouse.move(x+55,y+25,steps=4)
    p.mouse.up()
    assert abs(p.locator("#terrain").bounding_box()["x"]-new["x"]-55) < 1
    p.click("#fit")
    p.click("#mapFocus summary")
    p.select_option("#mapFocus select","autumn")
    p.click('#mapFocus button:text-is("bridge")')
    p.click("text=Illustrate landmarks")
    p.evaluate("""() => {
      window.savedSender=courseTutor.sender;
      courseTutor.sender=()=>async prompt=>JSON.stringify(JSON.parse(prompt.split('\\n').at(-1)).lessons.map(
        (t,i)=>({cue:"Draw "+i,layers:[["owl","rose",50,50,80]]})));
    }""")
    p.click("text=Draw this landmark")
    p.click(".atelier button:text-is('Close')")
    assert p.evaluate("courseMap.current().scenery['sample-01-1']") == "bridge"
    p.click("text=Illustrate landmarks")
    p.click("text=Draw this path")
    assert p.locator(".atelier label").count()==6
    p.locator(".atelier input[type=checkbox]").first.uncheck()
    p.click("text=Use selected drawings")
    p.evaluate("courseTutor.sender=savedSender")
    p.focus("#mapView")
    p.keyboard.press("f")
    assert p.is_hidden("#shelf")
    p.keyboard.press("Enter")
    # Select a word with the mouse. No request until the learner asks.
    p.evaluate("""() => {
      window.asks=[];
      window.oldSender=courseTutor.sender;
      courseTutor.sender=()=>async prompt=>{
        asks.push(JSON.parse(prompt.split('\\n').at(-1)));
        return "Think of $P(Y)$ as a probability.";
      };
    }""")
    paragraph=p.locator("#lesson p").first
    paragraph.dblclick(position={"x":12,"y":12})
    p.wait_for_selector("#askPassage")
    quote=p.evaluate("getSelection().toString().trim()")
    assert quote and not p.evaluate("asks.length")
    before=p.evaluate("scrollY")
    p.click("#askPassage")
    assert p.inner_text("#passage blockquote")==quote
    p.fill("#passage textarea","What does that mean?")
    p.keyboard.press("Enter")
    p.wait_for_selector("#passage [role=log] .katex")
    assert p.evaluate("asks[0].quote")==quote
    assert p.evaluate("asks[0].paragraph")==paths[0][0]["intro"]
    p.fill("#passage textarea","An example?")
    p.click("#passage .primary")
    p.wait_for_function("asks.length===2")
    assert p.evaluate("asks[1].previous[0].question")=="What does that mean?"
    p.keyboard.press("Escape")
    assert p.evaluate("scrollY")==before
    # Select just a rendered symbol. Its accessible and visual layers must agree.
    p.locator("#lesson .katex-html .mathnormal").first.evaluate(
        "node=>getSelection().selectAllChildren(node)")
    p.click("#askPassage")
    p.fill("#passage textarea","What is x?")
    p.keyboard.press("Enter")
    p.wait_for_function("asks.length===3")
    assert p.evaluate("asks[2].quote")=="$x$"
    assert p.evaluate("asks[2].paragraph")==paths[0][0]["explanation"]
    assert p.evaluate("asks[2].previous")==[]
    p.keyboard.press("Escape")
    # Leave while the tutor is still thinking. Read the reply from this lesson.
    p.evaluate("courseTutor.sender=()=>()=>new Promise(resolve=>window.finishReply=resolve)")
    paragraph.dblclick(position={"x":12,"y":12})
    p.click("#askPassage")
    p.fill("#passage textarea","What about B2B software with a few high-paying customers?")
    p.keyboard.press("Enter")
    p.wait_for_function("!!window.finishReply")
    p.keyboard.press("Escape")
    p.evaluate(r"""finishReply("Measure **outcomes** for each customer.\n\n- Time saved\n- Errors avoided\n\nCompare $x$ with the baseline. <img src=x>")""")
    p.click("#reading .lessonAnswers button")
    assert p.inner_text("#answerReader blockquote")==quote
    assert p.locator("#answerReader li").count()==2
    assert p.locator("#answerReader .katex").count()==1
    assert not p.locator("#answerReader img").count()
    p.keyboard.press("Escape")
    p.evaluate("courseTutor.sender=oldSender")
    # Inline matrices need their own line, including on a phone.
    for width in (390,1180):
        p.set_viewport_size(dict(width=width,height=920))
        assert p.evaluate(r"""async()=>{
          const p=document.createElement("p")
          document.querySelector("#lesson").append(p)
          showMath(p,String.raw`Use 1 for ink. $X=\begin{pmatrix}1&1&1\\0&0&1\\0&1&0\end{pmatrix}$ The label is $y=7$.`)
          await document.fonts.ready
          const [matrix,label]=p.querySelectorAll(".katex")
          const bounds=matrix.getBoundingClientRect()
          const range=new Range()
          range.selectNodeContents(p.firstChild)
          const above=range.getBoundingClientRect().bottom
          range.selectNodeContents(matrix.parentElement.nextSibling)
          const below=range.getBoundingClientRect().top
          const bracket=matrix.querySelector(".delimsizing svg")
          const fits=above<=bounds.top && below>=bounds.bottom &&
            (!bracket || Math.abs(bracket.getBoundingClientRect().top-bracket.parentElement.getBoundingClientRect().top)<1) &&
            p.scrollWidth<=p.clientWidth && getComputedStyle(label).display==="inline"
          p.remove()
          return fits
        }""")
    for n, lessons in enumerate(paths):
        if n:
            p.click("#nextPath")
        for i, lesson in enumerate(lessons):
            if n or i:
                p.locator(".stop").nth(i).click()
            if not n and i==3:
                link=p.locator("#lesson .conceptLink").filter(has_text="nearest neighbor")
                assert link.count()==1
                link.focus()
                y=p.evaluate("scrollY")
                done=p.evaluate("courseMap.current().done")
                p.keyboard.press("Enter")
                assert p.inner_text("#conceptName")=="One nearest neighbor"
                p.click("#conceptReader > details > summary")
                p.locator("#conceptReader > details").get_by_text("The closest training flower",exact=False).wait_for()
                p.keyboard.press("Escape")
                assert p.evaluate("scrollY")==y
                assert p.evaluate("courseMap.current().done")==done
                assert link.evaluate("e=>e===document.activeElement")
            p.click("#practice")
            if "diagram" in lesson:
                assert p.locator("#lesson .lessonFlow li").all_text_contents() == lesson["diagram"]
                reminder = p.locator("#lesson details").filter(has_text="Remind me")
                reminder.locator("summary").click()
                assert reminder.locator("p").is_visible()
            choices = p.locator("#responses button")
            assert choices.count() == 3
            if not i:
                p.click(f'#responses [data-choice="{(lesson["correct"] + 1) % 3}"]')
                assert p.inner_text("#testHint")
            if not n and not i:
                p.emulate_media(reduced_motion="no-preference")
            p.click(f'#responses [data-choice="{lesson["correct"]}"]')
            if not n and not i:
                assert p.locator("#responses button:disabled").count()==3
                assert p.eval_on_selector("#responses .quizWin","b=>getComputedStyle(b).animationName")=="quizBounce"
                p.wait_for_selector("#reading",state="hidden")
                p.emulate_media(reduced_motion="reduce")
            assert p.locator(".stop").nth(i).get_attribute("data-state") == "2"
            if not n and not i:
                assert p.is_hidden("#shelf") and p.input_value("#pathPicker")=="sample-01"
                p.click("#fullMap")
                assert p.is_visible("#shelf")
            p.click('#mapFocus summary:text-is("Why?")')
    # Include a learner-created branch. The twelve bundled topics use stable IDs.
    p.evaluate("""() => {
      const area = ForestPlan.compile({...sampleExample.files['bayes.json'],
        name:"Extra path", lessons:[{...sampleExample.files['bayes.json'].lessons[0],
          name:"New question"}]}, courseMap.outline().map(t => t.name));
      courseMap.extend({...area, parent:"sample-01-4", source:"new-path", curiosity:"More?"});
    }""")
    p.wait_for_function("window.remote?.progress.courses.at(-1).areas?.length === 1")
    saved = p.evaluate("window.remote")
    assert not errors, errors
    p.close()
    p = browser.new_page(viewport={"width": 1180, "height": 1024})
    p.set_default_timeout(4000)
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    p.evaluate(connect, saved)
    p.click('.enterCourse:has-text("Sample")')
    assert p.input_value("#pathPicker") == "new-path"
    assert "New question" in p.inner_text("#mapFocus")
    assert paths[0][3]["name"] in p.inner_text("#areaInfo")
    p.select_option("#pathPicker","sample-01")
    assert first == p.evaluate("[terrain.dataset.cell, ...Array.from(route.children,b=>b.style.cssText)]")
    p.click("#nextPath")
    assert p.locator('.stop[data-state="2"]').count() == 6
    p.click('#morning button:text-is("Later")')
    p.click('#morning button:text-is("Review")')
    p.click('#morning button:text-is("Open letter")')
    p.click('#morning button:text-is("Got it")')
    p.click('#morning button:text-is("Later")')
    assert p.evaluate("courseMap.current().owls.cards['sample-01-1'].interval") == 2
    assert p.evaluate("courseMap.current().biomes['sample-01']") == "autumn"
    assert p.evaluate("courseMap.current().scenery['sample-01-1']") == "bridge"
    assert p.evaluate("courseMap.current().scenery['sample-01-2'].cue") == "Draw 1"
    p.set_viewport_size({"width": 390, "height": 844})
    p.click("#fullMap")
    p.click("#nextPath")
    assert p.eval_on_selector("#forest", "f=>f.scrollWidth===innerWidth && f.offsetHeight===innerHeight")
    p.click("#fullMap")
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
    p.click("#fit")
    assert p.evaluate("terrain.clientWidth <= mapView.clientWidth")
    p.locator(".stop").last.click()
    assert p.is_visible("#reading")
    p.wait_for_function("window.remote.progress.courses.at(-1).owls?.cards['sample-01-1'].interval === 2")
    assert not errors, errors
    browser.close()
    print("Sample navigation, all twelve quizzes, saved progress and recall passed")
