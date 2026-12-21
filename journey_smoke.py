"""Plan without sources, resume drafts and study a concept using a simulated tutor."""
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
import shutil
from playwright.sync_api import sync_playwright

server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_page(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
    p.set_default_timeout(5000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    def tutor(third=False):
        p.evaluate("""third => {
          window.calls=[];
          courseTutor.sender=()=>async prompt=>{
            calls.push(prompt)
            if(window.holdRevision)await new Promise(r=>window.finishRevision=r)
            if(prompt.startsWith('Act as a teaching reviewer'))return '{"findings":["Try a different example"]}'
            const data=JSON.parse(prompt.split('\\n').at(-1))
            if(data.quizzes){
              const original=sampleExample.files["bayes.json"].lessons[1]
              return JSON.stringify({quizzes:[{...original,name:data.quizzes[0].name}]})
            }
            if(data.paths)return '{"findings":[]}'
            if(!data.path){
              const paths=[{name:"Observe",concepts:["New topic"]},{name:"Test",concepts:["Another topic"]}]
              if(third)paths.push({name:"Third",concepts:["Last topic"]})
              return JSON.stringify({paths})
            }
            if(data.path.name==="Third")await new Promise(r=>window.finishThird=r)
            if(data.path.name==="Test"&&!sessionStorage.paused){sessionStorage.paused="yes";await new Promise(r=>window.finishPath=r);if(!window.allowFinish)throw Error("Paused by test")}
            const t=structuredClone(sampleExample.files["bayes.json"].lessons[1])
            if(third && data.path.name==="Test")t.choices[0]="x".repeat(101)
            return JSON.stringify({version:1,name:data.path.name,intro:"Making decisions",lessons:[{...t,name:data.path.concepts[0],example:"Recall the nearest-neighbour method. The nearest neighbor predicts a label. $x$ is the input.",experiment:{kind:"conditional",title:"Count cases"},chart:{title:"Votes",labels:["A","B"],values:[10,5]}}]})
          }
        }""",third)
    # Hold the second simulated request while studying and importing.
    def create_goal():
        p.click("#newCourse")
        p.fill("#courseGoal","Test background writing")
        p.click("#saveCourse")
    create_goal()
    tutor(third=True)
    p.evaluate("""()=>{
      const reply=courseTutor.sender()
      courseTutor.sender=meter=>async prompt=>{
        const result=await reply(prompt)
        tutorUsage.record("codex",{input:100,output:25},meter)
        return result
      }
    }""")
    p.get_by_text("Plan from goal",exact=False).first.click()
    p.click("#manualBuild summary")
    p.click("#generate")
    p.click("#writePaths")
    p.wait_for_function("!!window.finishPath && readyPaths.children.length===1")
    p.click("#flight .usageFold summary")
    assert "tokens" in p.inner_text("#flight .runUsage")
    p.click("#minimizePlan")
    assert p.is_visible("#forest")
    assert p.locator("#pathPicker option").all_text_contents()==["1 · Draft · Observe"]
    assert not p.evaluate("courseMap.current().areas?.length")
    p.click("#mapFocus .primary")
    assert "New topic" in p.inner_text("#draftLesson")
    p.keyboard.press("Enter")
    assert p.is_visible("#draftLesson")
    for width,height in [(1440,900),(390,844)]:
        p.set_viewport_size({"width":width,"height":height})
        assert p.eval_on_selector("#draftLesson","d=>d.offsetWidth===innerWidth && d.offsetHeight===innerHeight && d.scrollWidth===d.clientWidth")
        page=p.locator(".readerPage").bounding_box()
        assert page["x"]>=width*.045 and page["width"]<=width*.91
        p.mouse.click(5,height//2)
        assert p.is_visible("#draftLesson")
    link=p.locator("#draftLesson .conceptLink").filter(has_text="nearest-neighbour method")
    assert link.count()==1
    link.click()
    assert p.inner_text("#conceptName")=="Nearest neighbors"
    p.click("#conceptReader > details > summary")
    p.locator("#conceptReader > details").get_by_text("daisies",exact=False).wait_for()
    assert p.eval_on_selector("#conceptReader","e=>e.scrollWidth<=e.clientWidth")
    p.click("#conceptReader button")
    assert p.is_visible("#draftLesson")
    p.locator("#draftLesson .readerPage > p").first.dblclick(position={"x":12,"y":12})
    p.wait_for_selector("#askPassage")
    p.keyboard.press("Alt+Enter")
    p.wait_for_selector("#passage textarea")
    p.click("#passage > .row button")
    assert p.is_visible("#draftLesson")
    p.click("#draftLesson .readerBar button")
    p.click("#openLibrary")
    p.wait_for_selector("#materials")
    p.click("#leave")
    p.click("#importMore")
    p.fill("#title","Later source")
    p.fill("#preview","An article to study next")
    p.click("#store")
    p.wait_for_selector("#reader")
    assert not p.is_visible("#generate")
    p.click("#leave")
    p.click("#openLibrary")
    assert "Later source" in p.inner_text("#items")
    p.click("#leave")
    p.click("#activeJob")
    p.click("#readyPaths button")
    assert "New topic" in p.inner_text("#draftLesson")
    correct=p.evaluate("()=>{const t=sampleExample.files['bayes.json'].lessons[1];return t.correct}")
    p.click(f'#draftLesson button[data-choice="{correct}"]')
    assert "✓" in p.inner_text("#draftLesson [role=status]")
    assert p.is_visible("#draftLesson button.quizWin:disabled")
    assert p.eval_on_selector("#draftLesson .quizWin","b=>getComputedStyle(b).animationName")=="none"
    p.click("#draftLesson .readerBar button")
    p.click("#minimizePlan")
    p.wait_for_selector('#forest .stop[data-state="2"]')
    assert p.evaluate("courseMap.current().done.length")==0
    p.click("#forest .stop")
    p.evaluate("window.allowFinish=true;finishPath()")
    p.wait_for_function("!!window.finishThird && readyPaths.children.length===2")
    assert p.evaluate("calls.filter(s=>s.includes('Repair only these quizzes')).length")==1
    assert "New topic" in p.inner_text("#draftLesson")
    p.click("#draftLesson .readerBar button")
    p.click("#nextPath")
    assert "Another topic" in p.inner_text("#mapFocus")
    assert p.locator("#pathPicker option").count()==2
    p.click("#importMore")
    p.fill("#title","Work in progress")
    p.evaluate("finishThird()")
    p.wait_for_function("document.querySelector('#activeJob').textContent==='Review draft'")
    assert p.input_value("#title")=="Work in progress"
    p.click("#leave")
    p.wait_for_selector("#proposal")
    p.click("#acceptArea")
    assert p.evaluate("courseMap.current().done.length")==1
    assert p.locator("#pathPicker option").count()==3
    assert "Draft" not in p.inner_text("#pathPicker")
    assert p.evaluate("courseMap.current().pages[0].name")=="Later source"
    p.evaluate("localStorage.clear(); sessionStorage.clear()")
    p.reload()
    p.click("#newCourse")
    p.fill("#courseGoal","Make decisions under uncertainty")
    p.click("#planOptions summary")
    p.fill("#background","Basic algebra")
    p.fill("#minutes","30")
    p.fill("#deadline","2030-10-12T10:00")
    p.click("#saveCourse")
    for step in (1,2):
        tutor()
        p.get_by_text("Plan from goal",exact=False).first.click()
        p.click("#manualBuild summary")
        p.click("#generate")
        p.click("#writePaths")
        if step==1:
            p.wait_for_function("!!window.finishPath && readyPaths.children.length===1")
            assert p.inner_text("#flight small").lower()=="writing path 2 of 2"
            assert p.eval_on_selector("#flight progress","e=>e.value===1 && e.max===2")
            p.click("#minimizePlan")
            assert p.inner_text("#activeJob")=="Writing 2/2"
            p.click("#activeJob")
            assert p.is_visible("#flight")
            p.click("#minimizePlan")
            p.click("#forest .stop")
            p.evaluate("finishPath()")
            p.wait_for_timeout(150)
            assert p.is_visible("#draftLesson") and not p.is_visible("#library")
            p.click("#draftLesson .readerBar button")
            p.wait_for_function('document.querySelector("#library > output").textContent.includes("Paused by test")')
            assert p.is_visible("#forest")
            assert "Basic algebra" in p.evaluate("calls[0]")
            p.reload()
            p.locator('.enterCourse').last.click()
    p.wait_for_selector("#proposal")
    assert p.evaluate("calls.length")==1
    p.evaluate("""()=>{
      const reply=courseTutor.sender()
      courseTutor.sender=()=>async prompt=>{
        if(!window.finishReview) await new Promise(r=>window.finishReview=r)
        return reply(prompt)
      }
    }""")
    p.click("#reviewPaths")
    p.wait_for_function("!!window.finishReview")
    assert p.inner_text("#minimizePlan")=="Review in background"
    p.click("#minimizePlan")
    assert p.inner_text("#activeJob")=="Reviewing 1/2"
    p.click("#activeJob")
    assert p.is_visible("#flight")
    p.click("#minimizePlan")
    p.click("#forest .stop")
    p.wait_for_selector("#draftLesson")
    p.evaluate("finishReview()")
    p.wait_for_function("activeJob.textContent==='Review complete'")
    assert p.is_visible("#draftLesson") and not p.is_visible("#library")
    p.click("#draftLesson .readerBar button")
    p.click("#activeJob")
    p.wait_for_selector("#proposal")
    assert p.evaluate("calls.length")==3
    p.wait_for_function('document.getElementById("lessonReview").textContent.includes("different example")')
    before=p.evaluate("calls.length")
    p.evaluate("window.holdRevision=true")
    p.click("#lessonReview button:first-of-type")
    p.wait_for_function("!!window.finishRevision")
    p.click("#minimizePlan")
    p.evaluate("holdRevision=false;finishRevision()")
    p.wait_for_function("activeJob.textContent==='Rewrite complete'")
    assert not p.is_visible("#library")
    p.click("#activeJob")
    p.wait_for_function('document.querySelector("#library > output").textContent.includes("Revised")')
    assert p.evaluate("calls.length")==before+1
    p.click("#acceptArea")
    assert p.locator("#pathPicker option").count()==2
    p.click("#todayPlan summary")
    p.get_by_text("Check my level").click()
    assert p.is_hidden("#lesson") and p.is_visible("#responses")
    wrong=p.locator("#responses button").evaluate_all("bs=>bs.findIndex(b=>b.dataset.choice==='1')+1")
    p.keyboard.press(str(wrong))
    assert "without one" in p.inner_text("#testHint")
    assert p.is_visible("#lesson")
    p.locator("#lesson input[type=range]").fill("12")
    assert "12/60" in p.inner_text("#lesson")
    p.click("#studyMode summary")
    p.select_option("#studyMode select","notation")
    p.click('#responses [data-choice="2"]')
    assert p.evaluate("courseMap.profile().support.some(x=>x.style==='notation' && x.possibleConfusion)")
    assert "10 XP" in p.inner_text("#todayPlan")
    p.click("#mapFocus summary:text-is('Scenery')")
    p.get_by_text("Draw or choose a badge").click()
    box=p.locator(".badgeEditor canvas").bounding_box()
    p.mouse.move(box["x"]+10,box["y"]+10)
    p.mouse.down()
    p.mouse.move(box["x"]+100,box["y"]+100,steps=6)
    p.mouse.up()
    p.click(".badgeEditor .primary")
    assert p.evaluate("courseMap.badges().length")==1
    p.get_by_text("Edit goal").click()
    p.fill("#courseGoal","Apply decisions to product management")
    p.click("#saveCourse")
    assert p.evaluate("courseMap.current().done.length")==1
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
    p.evaluate("""async()=>{
      const inputs=[{id:"s1",name:"Foundations",text:"A first idea"},{id:"s2",name:"Applications",text:"Apply that idea"}];
      localStorage.setItem("library-v1",JSON.stringify(inputs));
      inputs.forEach(({id,name})=>courseMap.add({id,name}));
      const old=courseTutor.sender();
      calls.length=0;
      window.work=[]; window.published=[];
      courseTutor.sender=()=>async prompt=>{
        const bar=document.querySelector("#flight progress");
        if(bar.hasAttribute("value") && !document.querySelector("#flight small").textContent.startsWith("Planning")){
          work.push([bar.value,bar.max])
          published.push(document.querySelector("#readyPaths").childElementCount)
        }
        if(prompt.startsWith("Act as a curriculum planner"))return "Teach foundations before applications.";
        if(prompt.startsWith("Act as a teaching reviewer"))return old(prompt);
        const data=JSON.parse(prompt.split('\\n').at(-1))
        if(!data.profile?.semesterOverview)throw Error("Missing overview")
        if(!data.paths&&!data.path) {
          const n=data.profile.sourceNumber;
          if(n===2)await new Promise(r=>window.finishOutline=r);
          if(n===2&&!data.earlierTopics.includes("Idea 1"))throw Error("Lost prerequisites")
          return JSON.stringify({paths:[{name:"Part "+n,concepts:n===2?["IDEA 1","Idea 2","idea 2"]:["Idea 1"]}]})
        }
        return old(prompt);
      }
    }""")
    p.get_by_text("Plan all sources",exact=False).click()
    p.click("#manualBuild summary")
    p.click("#generate")
    p.wait_for_function("!!window.finishOutline")
    assert p.inner_text("#activeJob")=="Planning 2/2"
    p.click("#minimizePlan")
    p.click("#home")
    p.locator(".enterCourse").first.click()
    p.evaluate("finishOutline()")
    p.wait_for_function("activeJob.textContent==='Review outline'")
    assert p.is_hidden("#library")
    p.click("#activeJob")
    p.wait_for_selector("#agenda")
    p.check("#autoReview")
    p.click("#writePaths")
    p.wait_for_selector("#proposal")
    assert p.locator("#auditSummary details").count()==2
    assert p.evaluate("published")==[0,0,0,0,1,1,1,1]
    assert p.evaluate("work")==[[n,4] for n in (0,1,1,1,2,3,3,3)]
    assert p.evaluate("calls.filter(s=>s.includes('priorDraft')).length")==2
    assert "issue remains" in p.inner_text("#auditSummary")
    assert p.evaluate("calls.filter(s=>s.startsWith('Act as a teaching reviewer')&&s.includes('A first idea')).length")==2
    p.click("#trialPanel summary")
    p.evaluate("""() => {
      const responses=[{answer:"I chose nine."},{feedback:"Check the group",question:"Which nights?",correct:false},{answer:"Three of twelve."},{accurate:true,adapted:true,noLeak:true,understood:true,reason:"Corrected the complement."}]
      courseTutor.sender=()=>async()=>JSON.stringify(responses.shift())
    }""")
    before=p.evaluate("JSON.stringify(courseMap.current())")
    p.click("#trialStart")
    p.wait_for_selector("#trialResults summary")
    assert "Passed" in p.inner_text("#trialResults")
    assert p.evaluate("JSON.stringify(courseMap.current())")==before
    p.click("#acceptArea")
    assert p.evaluate("courseMap.current().areas.slice(-2).map(a=>a.source)")==["s1","s2"]
    assert not errors,errors
    # Simulate a shutdown between the rewrite and its independent recheck.
    from pathlib import Path
    run = Path("validation/review-resume.js").read_text()
    assert p.evaluate(run, True) == [["plan","outline check","write","review","rewrite","review"]]
    p.reload()
    assert p.evaluate(run, False) == [["review"], {"before":["Improve."],"revised":True,"after":[]}]
    assert not errors,errors
    browser.close()
    print("Goal, draft resume, review, diagnostic, chart, rewards and landmark passed")
