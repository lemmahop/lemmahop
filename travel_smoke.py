"""Simulate train outages against the built UI. No external tutor or Any account."""
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
import json
import shutil
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    ctx = browser.new_context(reduced_motion="reduce")
    p = ctx.new_page()
    p.set_default_timeout(8000)
    errors, requests = [], []
    p.on("pageerror", lambda e: errors.append(str(e)))
    statuses = ["drop", 503, 200, 401]

    def respond(route):
        requests.append(route.request)
        code = statuses.pop(0) if statuses else 200
        if code == "drop":
            route.abort("connectionreset")
        else:
            route.fulfill(status=code, json={"choices":[{"message":{"content":"Train answer"}}]})

    ctx.route("https://openrouter.ai/**", respond)
    ctx.route("http://127.0.0.1:11434/**", respond)
    p.goto(f"http://127.0.0.1:{server.server_port}/")
    assert p.evaluate("courseTutor.sender()('recover')") == "Train answer"
    assert len(requests) == 3
    assert "401" in p.evaluate("courseTutor.sender()('auth').catch(String)")
    assert len(requests) == 4
    print("Dropped socket and HTTP 503 retried, HTTP 401 stopped", flush=True)

    assert p.evaluate("""async () => {
      const sources = ["Recap", "Lecture"].map(name => ({name, text:name}));
      const replies = ["Overview", '{"paths":[]}', '{"paths":[]}',
        '{"paths":[{"name":"Coins","concepts":["Heads"]}]}','{"findings":[]}'];
      const calls = [];
      const prepare = () => Curriculum.prepare({
        sources, course:{id:"batch"}, outline:[], valid:()=>true, report:()=>{},
        send:async prompt=>{calls.push(prompt); return replies.shift()}
      });
      const first = await prepare();
      const resumed = await prepare();
      const result = [first.paths[0].name, resumed.findings[0].includes("Recap · Skipped"),
        calls.length, calls[2].includes("Recap")];
      await resumed.discard();
      return result;
    }""") == ["Coins", True, 5, True]
    print("Empty source retried, flagged and skipped on resume", flush=True)

    assert p.evaluate("""async () => {
      const replies = ['{"paths":[]}', '{"paths":[]}',
        '{"paths":[{"name":"Recovered","concepts":["Heads"]}]}','{"findings":[]}'];
      const prepare = () => Curriculum.prepare({
        sources:[{name:"Notes.txt", text:"Coins"}], course:{id:"single"},
        outline:[], valid:()=>true, report:()=>{}, send:async ()=>replies.shift()
      });
      const error = await prepare().catch(String);
      const retry = await prepare();
      await retry.discard();
      return [error.includes("Notes.txt"), retry.paths[0].name];
    }""") == [True, "Recovered"]

    p.click("#gear")
    p.click("#tutorSettings")
    p.click("#promptHistory")
    assert not p.is_checked("#recordLog")
    assert not p.locator("#requestsList button").count()
    p.check("#recordLog")
    p.click("#closeLog")
    assert p.evaluate("""async () => {
      const real=voiceIO.send;
      const sources=Array.from({length:95},(_,i)=>({name:"Lecture"+(i+1)+".pdf",text:"Topic "+(i+1)}));
      let calls=0;
      try {
        voiceIO.send=async ({prompt})=>{
          calls++;
          const data=JSON.parse(prompt.split("\\n").at(-1));
          if(data.samples)return "Semester";
          if(data.paths)return '{"findings":[]}';
          const name=data.material;
          if(name==="Topic 44") return 'broken JSON';
          const concept=name==="Topic 43" && !prompt.includes("under 70") ? "a".repeat(98) : name;
          return JSON.stringify({paths:[{name,concepts:[concept]}]});
        };
        const prepare=()=>Curriculum.prepare({sources,course:{id:"semester"},outline:[],
          valid:()=>true,report:()=>{},send:courseTutor.sender()});
        await prepare();
        const plan=await prepare();
        await plan.discard();
        return [plan.paths.length,plan.paths[42].name,plan.paths.at(-1).name,
          plan.findings.some(f=>f.includes("Lecture44.pdf · Skipped")),calls];
      } finally {voiceIO.send=real}
    }""")==[94,"Topic 43","Topic 95",True,192]
    p.click("#promptHistory")
    p.fill("#tutorLog input[type=search]","Lecture43.pdf")
    assert p.locator("#requestsList button").count()==4  # Includes the semester overview.
    p.check("#issuesOnly")
    assert p.locator("#requestsList button").count()==1
    assert "98 characters" in p.inner_text("#tutorLog article")
    assert "a"*98 in p.inner_text("#tutorLog pre:last-child")
    p.click("#clearLog")
    assert not p.locator("#requestsList button").count()
    p.uncheck("#recordLog")
    p.click("#closeLog")
    p.click("#done")
    print("95 sources, failed outline, retry, history and resume passed", flush=True)

    for cap in (1, 3):
        peak=p.evaluate("""async cap=>{
          const real=voiceIO.send;
          let busy=0,peak=0;
          tutorLimit.value=String(cap);
          tutorLimit.dispatchEvent(new Event('change'));
          try{
            voiceIO.send=async()=>{
              peak=Math.max(peak,++busy);
              await new Promise(r=>setTimeout(r,40)); busy--;return "ok";
            };
            await Promise.all(Array.from({length:6},()=>courseTutor.sender()("example")));
            return peak;
          }finally{voiceIO.send=real}
        }""",cap)
        assert peak==cap
    p.evaluate("Travel.configure(2)")
    ctx.set_offline(True)
    p.wait_for_function("!navigator.onLine")
    for n in range(3):
        assert p.evaluate("n=>Travel.question('Question '+n,'read '+n)", n) is None
    assert len(requests) == 4
    p.wait_for_function("outbox.textContent.includes('3 pending')")
    p.evaluate("""()=>{
        tutorKey.value="secret-test";
        useFallback.checked=true;localModel.value="local-test";
    }""")
    # Simulate the OS reporting offline. Allow loopback through the mock transport.
    assert p.evaluate("courseTutor.sender()('local answer')") == "Train answer"
    assert requests[-1].url.startswith("http://127.0.0.1:11434/")
    assert "authorization" not in requests[-1].headers
    p.evaluate("useFallback.checked=false;tutorKey.value=''")
    ctx.set_offline(False)
    p.wait_for_function("outbox.textContent.includes('3 ready')")
    p.click("#outbox")
    assert "Train answer" not in p.inner_text("#delivery")
    for _ in range(3):
        p.locator("#delivery section button:text-is(\"Read answer\")").first.click()
        assert "Train answer" in p.inner_text("#answerReader")
        p.keyboard.press("Escape")
        p.locator("#delivery section button:text-is(\"Dismiss\")").first.click()
        p.wait_for_function("n=>delivery.querySelectorAll('section').length===n",arg=2-_)
    p.click("#delivery > button")
    print("Three offline questions delivered and credential-free loopback fallback verified", flush=True)

    # Pending text must never transfer to a different account. Cancel before reconnect.
    ctx.set_offline(True)
    p.wait_for_function("!navigator.onLine")
    assert p.evaluate("Travel.question('Private question','private')") is None
    count=len(requests)
    p.evaluate("irisProgress.connect({account:'other',network:'test',space:'demo'},async()=>null)")
    p.wait_for_function("!outbox.textContent.includes('pending')")
    ctx.set_offline(False)
    p.wait_for_function("navigator.onLine")
    assert len(requests)==count
    ctx.set_offline(True)
    p.wait_for_function("!navigator.onLine")
    p.evaluate("irisProgress.connect(null)")
    p.wait_for_function("outbox.textContent.includes('1 pending')")
    p.click("#outbox")
    p.click("#delivery button:text-is('Cancel')")
    p.wait_for_function("!delivery.querySelector('section')")
    p.click("#delivery > button")
    ctx.set_offline(False)
    p.wait_for_function("navigator.onLine")
    assert len(requests)==count
    print("Workspace isolation and cancellation verified",flush=True)

    # Two independent outlines, both in flight at once. Hold the first request
    # for each until we see both, then simulate an interruption during writing.
    p.add_init_script("""{
      addEventListener("DOMContentLoaded",()=>{
        window.release=[];
        courseTutor.sender=()=>async prompt=>{
          const data=JSON.parse(prompt.split('\\n').at(-1));
          const label=data.material.includes('Alpha')?'Alpha':'Beta';
          if(data.paths)return '{"findings":[]}';
          if(!data.path){
            if(!sessionStorage.release)await new Promise(r=>release.push(r));
            return JSON.stringify({paths:[1,2].map(n=>({name:label+n,concepts:[label+n]}))});
          }
          const name=data.path.name;
          sessionStorage[name]=String(Number(sessionStorage[name]||0)+1);
          if(name==='Alpha2'&&!sessionStorage.restart)await new Promise(()=>{});
          const t=sampleExample.files["bayes.json"].lessons[1];
          return JSON.stringify({version:1,name,intro:"Making decisions",lessons:[{...t,name}]});
        };
      });
    }""")
    p.reload()
    for title in ["Alpha","Beta"]:
        p.click("#newCourse")
        p.fill("#courseGoal",title)
        p.click("#saveCourse")
        p.get_by_text("Plan from goal",exact=False).first.click()
        p.click("#manualBuild summary")
        p.click("#queuePlan")
        p.click("#home")
    p.wait_for_function("release.length===2")
    p.evaluate("sessionStorage.release='yes';release.forEach(f=>f())")
    p.wait_for_function("outbox.textContent.includes('2 ready')")
    p.click("#outbox")
    p.locator("#delivery section").filter(has_text="Alpha").get_by_text("Review",exact=True).click()
    p.wait_for_selector("#pathOutline")
    p.click("#queueWrite")
    p.wait_for_function("sessionStorage.Alpha2==='1'")
    # The second path starts concurrently. Wait until path one is durable.
    p.wait_for_function("""async()=>await new Promise(resolve=>{
      const req=indexedDB.open('lemmahop-drafts');
      req.onsuccess=()=>{
        const db=req.result;
        const read=db.transaction('plans').objectStore('plans').getAll();
        read.onsuccess=()=>{db.close();resolve(read.result.some(x=>x[0]?.answers[0]?.name==='Alpha1'))};
      };
    })""")
    p.wait_for_selector("#forest .stop")
    assert "Alpha1" in p.inner_text("#pathPicker")
    p.click("#mapFocus .primary")
    correct=p.evaluate("sampleExample.files['bayes.json'].lessons[1].correct")
    p.click(f'#draftLesson button[data-choice="{correct}"]')
    p.click("#draftLesson .readerBar button")
    p.click("#openLibrary")
    p.click("#leave")
    p.wait_for_selector('#forest .stop[data-state="2"]')
    # Keep localhost available to load the UI while the tutor is offline.
    p.add_init_script("""if(sessionStorage.simulateOffline) {
      Object.defineProperty(navigator, "onLine", {value:false});
    }""")
    p.evaluate("sessionStorage.simulateOffline='yes'")
    p.reload()
    p.locator(".enterCourse").filter(has_text="Beta").first.click()
    p.wait_for_function("outbox.textContent.includes('Offline')")
    assert p.is_hidden("#forest")
    p.click("#home")
    p.locator(".enterCourse").filter(has_text="Alpha").first.click()
    p.wait_for_selector('#forest .stop[data-state="2"]')
    assert p.evaluate("[sessionStorage.Alpha1,sessionStorage.Alpha2]")==["1","1"]
    p.evaluate("delete sessionStorage.simulateOffline; sessionStorage.restart='yes'")
    p.reload()
    p.wait_for_function("outbox.textContent.includes('2 ready')")
    assert p.evaluate("[sessionStorage.Alpha1,sessionStorage.Alpha2]")==["1","2"]
    p.reload()
    p.locator(".enterCourse").filter(has_text="Alpha").first.click()
    p.wait_for_function("document.querySelectorAll('#pathPicker option').length===2")
    p.select_option("#pathPicker",index=0)
    p.wait_for_selector('#forest .stop[data-state="2"]')
    assert p.locator("#pathPicker option").count()==2
    p.click("#outbox")
    p.locator("#delivery section").filter(has_text="Alpha").get_by_text("Review",exact=True).click()
    p.wait_for_selector("#proposal")
    assert p.evaluate("[sessionStorage.Alpha1,sessionStorage.Alpha2]")==["1","2"]
    assert "Alpha1" in p.inner_text("#proposal")
    p.click("#acceptArea")
    p.wait_for_function("courseMap.current().done.length===1")
    assert p.locator("#pathPicker option").count()==2
    assert "Draft" not in p.inner_text("#pathPicker")
    print("Concurrent jobs isolated, restart resumed only interrupted path, approval preserved", flush=True)

    p.evaluate("""async()=>{
      window.fail=true;window.uploads=0;
      irisProgress.connect({network:'mock',account:'me',space:'s',name:'Train'},async(op,data)=>{
        if(op==='resume')return window.remote||null;
        if(op==='checkpoint'){
          if(window.fail)throw Error('Cannot reach Any');
          return window.remote={...data,version:crypto.randomUUID()};
        }
        if(op==='attach'){
          if(window.fail)throw Error('Cannot reach Any');
          uploads++;return 'any://f/s/img';
        }
        if(op==='image')return '';
        throw Error(op);
      });
      const field=document.querySelector('#notes textarea');
      field.value='Remember this';
      field.dispatchEvent(new Event('input'));
      const blob=await new Promise(r=>document.createElement('canvas').toBlob(r));
      await irisProgress.addPicture(blob);
    }""")
    p.wait_for_function("outbox.textContent.includes('Local copy')")
    p.evaluate("window.fail=false;dispatchEvent(new Event('online'))")
    p.wait_for_function("window.remote?.note.includes('any://f/s/img')")
    assert p.evaluate("remote.note.startsWith('Remember this') && uploads===1")
    assert not errors,errors
    print("Failed Any save and queued image recovered without losing text")
    browser.close()
