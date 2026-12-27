"""Awkward moments: slow tutors, full storage, stray keys and two devices."""
import english
import shelf
import shutil
import time
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
PLANNED = """Courses.add(Writer.adopt({id:'c1',name:'C',pages:[],done:[]},{about:'a',paths:[{id:'p1',name:'P',biome:'alpine',
  lessons:[{id:'l1',name:'L1',can:'x',needs:[]},{id:'l2',name:'L2',can:'x',needs:[]}]}]},{}))"""


def rewrite(p):
    """A rewritten lesson of a bundled course is the one that is shown."""
    assert p.evaluate("""async()=>{const t=Courses.lessons(Courses.get('learning'))[0],steps=structuredClone(Lesson.steps(t));
      steps[0]={type:'text',text:'REWRITTEN'};
      Tutor.json=async r=>r.title.startsWith('Solving')?{checks:[],errors:[]}:{steps,cards:[]};
      await Writer.rewrite('learning',t.id,'x',{report(){}});
      return Lesson.steps(Courses.find(Courses.get('learning'),t.id).lesson)[0].text}""") == "REWRITTEN"


def late_verdict(p):
    """What the learner chose wins against a verdict that arrives later."""
    p.evaluate("""()=>{Tutor.ready=()=>true;Tutor.judge=()=>new Promise(r=>window.release=()=>r({points:[true],grade:3,feedback:'late'}));
      const t=Courses.lessons(Courses.get('learning'))[0],id=t.id;Courses.update('learning',c=>({...c,done:[id]}));
      App.go('lesson',{recall:[{course:'learning',lesson:id}],fresh:{[id]:{step:Lesson.cards(t)[0],card:0}}})}""")
    p.fill("#lesson .check textarea", "my answer")
    p.keyboard.press("Enter")
    p.click(".grades button:has-text('Forgot')")
    p.wait_for_selector("#lesson .check:has-text('One more look')")
    before = p.evaluate("JSON.stringify(Courses.get('learning'))")
    p.evaluate("release()")
    p.wait_for_timeout(100)
    assert p.evaluate("JSON.stringify(Courses.get('learning'))") == before
    assert p.locator("#lesson .check:has-text('One more look')").count() == 1 and "late" not in p.inner_text("#lesson")


def stop_reading(p):
    """Stopping while files are read gives the form back."""
    p.evaluate("""()=>{Tutor.ready=()=>true;Material.files=()=>new Promise(r=>window.release=()=>r([{id:'1',name:'book',text:'some text',role:'reading'}]));
      App.go('create',{files:[new File(['abc'],'book.txt')]})}""")
    p.click("text=Plan my course")
    p.click("#outline >> text=Stop")
    p.evaluate("release()")
    p.wait_for_function("!document.querySelector('#outline')")
    assert p.locator("text=Plan my course").is_visible() and "book" in p.inner_text("#create .file")


def escape(p):
    """Escape leaves the plan, and the start page leads back to it."""
    p.evaluate("""()=>{Tutor.ready=()=>true;Writer.headStart=()=>()=>{};
      Writer.plan=async()=>({name:'N',about:'',gaps:'',paths:[{id:'p',name:'P',intro:'',lessons:[{id:'l',name:'L',can:'c',needs:[]}]}]});
      App.go('create',{goal:'g'})}""")
    p.click("text=Plan my course")
    p.wait_for_selector("text=Start learning")
    p.fill("input[aria-label='Lesson']", "Renamed")
    p.keyboard.press("Escape")
    p.keyboard.press("Escape")
    assert p.evaluate("App.view()") == "today" and "“N” is ready" in p.inner_text(".draft")
    p.click(".draft >> text=Look at it")
    assert p.input_value("input[aria-label='Lesson']") == "Renamed"


def full(p):
    """Full storage costs no requests, and a finished reply is kept until there is room."""
    result = p.evaluate("""async()=>{let calls=0;const steps=Lesson.steps(Courses.lessons(Courses.get('learning'))[0]);
      Tutor.json=async r=>{calls++;return r.title.startsWith('Solving')?{checks:[],errors:[]}:{steps,cards:[]}};
      %s;
      const room=Courses.room;Courses.room=()=>false;
      let blocked='';try{await Writer.write('c1','l1')}catch(e){blocked=e.code}
      const before=calls;Courses.room=room;
      const update=Courses.update;Courses.update=()=>{throw Error('quota')};
      let kept='';try{await Writer.write('c1','l1')}catch(e){kept=e.code}
      const paid=calls;Courses.update=update;await Writer.write('c1','l1');
      return {blocked,before,kept,again:calls-paid,there:!!Courses.find(Courses.get('c1'),'l1')}}""" % PLANNED)
    assert result == {"blocked": "full", "before": 0, "kept": "full", "again": result["again"], "there": True}, result
    # A drawing may still be requested, but not the lesson again.
    assert result["again"] <= 1, result


def retry(p):
    """After a short failure the lesson is tried again by itself."""
    p.clock.install()
    p.evaluate("()=>{window.n=0;Tutor.ready=()=>true;Tutor.json=async()=>{n++;throw Object.assign(Error('busy'),{code:'failed'})};%s}" % PLANNED)
    def tries(more, step):
        """Lets time pass in small steps, because what happens in between takes real time."""
        for _ in range(60):
            if p.evaluate("n") > more:
                break
            p.clock.run_for(step)
            time.sleep(0.05)
        return p.evaluate("n")

    first = tries(0, 500)
    assert first and tries(first, 1000) > first, (first, p.evaluate("n"))


def cancel(p):
    """The browser's own abort error is a cancellation, not a failure."""
    assert p.evaluate("""async()=>{courseTutor.config=()=>({provider:'api',url:'http://127.0.0.1:1/x',model:'m',key:''});
      window.fetch=(u,o)=>new Promise((_,no)=>o.signal.addEventListener('abort',()=>no(o.signal.reason)));
      const c=new AbortController();setTimeout(()=>c.abort(),30);
      try{await Tutor.ask({prompt:'x',signal:c.signal})}catch(e){return e.code}}""") == "cancelled"


def typing(p):
    """Typing goes on while a lesson is written in the background."""
    field = p.locator(".askBox input[type=text], .askBox input:not([type])").first
    field.click()
    p.keyboard.type("how vac")
    p.evaluate("dispatchEvent(new Event('writing'))")
    p.wait_for_timeout(800)
    p.keyboard.type("cines train")
    assert field.input_value() == "how vaccines train" and p.locator("#notesPanel").is_hidden()


def drag(p):
    """A step can be dragged over several others."""
    p.evaluate("""()=>{const t=Courses.lessons(Courses.get('learning'))[0];
      App.go('lesson',{recall:[{course:'learning',lesson:t.id}],fresh:{[t.id]:{step:{type:'check',kind:'order',prompt:'p',items:['one','two','three','four'],why:'w'},card:0}}})}""")
    p.wait_for_timeout(300)
    rows = p.locator(".orderList li")
    name, first, last = rows.first.inner_text(), rows.first.bounding_box(), rows.last.bounding_box()
    p.mouse.move(first["x"] + 20, first["y"] + 20)
    p.mouse.down()
    p.mouse.move(first["x"] + 20, last["y"] + last["height"] - 4, steps=3)
    assert p.evaluate("getSelection().toString()") == "", "Dragging selects no text"
    p.mouse.up()
    assert rows.last.inner_text() == name and not p.locator(".held").count()


def pictures(p):
    """Lessons without a picture get one later, a few at a time, and failures are no trouble."""
    p.evaluate("""()=>{window.asked=[];window.broken=2;Tutor.ready=()=>true;
      Tutor.json=async r=>{if(r.title!=='Drawing for the map')throw Error('no');
        const {lessons}=JSON.parse(r.prompt.split('\\n')[1]);asked.push(lessons.map(t=>t.name));
        if(broken-->0)throw Error('busy');
        return {pictures:lessons.map((t,i)=>i===1?{cue:'x',layers:[['cat']]}:{cue:t.name,layers:[['star','sun',50,50,40+i]]})}};
      const now=Date.now;let skip=0;Date.now=()=>now()+(skip+=30000);
      const t=n=>({id:'t'+n,name:'Topic '+n,body:['a','b','c'],question:'q',answer:'a'});
      Courses.add({id:'old',name:'Old',done:['t1'],areas:[{source:'p',name:'P',biome:'alpine',parent:'',lessons:[1,2,3,4,5,6,7,8,9,10].map(t)}]})}""")
    p.wait_for_function("Object.keys(Courses.get('old').scenery||{}).length===10")
    asked = p.evaluate("asked")
    assert asked[0] == asked[1] == asked[2] == [f"Topic {n}" for n in range(2, 10)], asked
    assert asked[3] == ["Topic 3", "Topic 10", "Topic 1"], asked
    p.evaluate("App.go('course',{id:'old'})")
    assert p.evaluate("CourseMap.model(Courses.get('old')).paths[0].stops.every(s=>s.scene.cue===s.name&&s.scene.layers[0][0]==='star')")
    # Nobody without a tutor is asked, and a paused course stays quiet.
    p.evaluate("Courses.add({id:'quiet',name:'Q',done:[],plan:{write:'paused',paths:[]},areas:[{source:'q',name:'Q',parent:'',lessons:[{id:'q1',name:'Quiet',body:['a','b','c'],question:'q',answer:'a'}]}]})")
    n = p.evaluate("asked.length")
    p.wait_for_timeout(900)
    assert p.evaluate("asked.length") == n


def slider(p):
    """Arrow keys move a slider and Tab leaves it."""
    p.evaluate("""()=>{const x=Blocks.slider({name:'n',label:'N',min:0,max:10,step:1,start:3,value:3},()=>{});document.body.prepend(x.el||x)}""")
    s = p.locator("input[type=range]").first
    s.focus()
    before = s.input_value()
    p.keyboard.press("ArrowRight")
    assert float(s.input_value()) == float(before) + 1
    p.keyboard.press("Tab")
    assert not s.evaluate("x=>x===document.activeElement")


def first_tutor(p):
    """The first request waits until the app knows whether the program in use is still there."""
    p.wait_for_function("calls.length")
    assert p.evaluate("calls") == ["claude"] and not p.evaluate("Writer.paused()")


TAURI = """window.calls=[];window.__TAURI__={core:{Channel:class{},invoke:async(c,a)=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));
 if(c==='tutor_tools'){await wait(DELAY);return {claude:true,codex:false}}
 if(c==='tutor'){calls.push(a.request.provider);if(a.request.provider==='codex')throw {code:'missing',message:''};await wait(1e6)} return null}}};
 localStorage.setItem('lemmahop-usage-1',JSON.stringify({claude:{calls:1,tokens:0,priced:0,cost:0,measured:0}}));localStorage.setItem('lemmahop-device','dev');localStorage.setItem('iris-v1',JSON.stringify({step:0,k:1,score:0,note:'',missed:false,courses:[{id:'c1',name:'C',pages:[],done:[],
 plan:{device:'dev',write:'ahead',paths:[{id:'p1',name:'P',biome:'alpine',lessons:[{id:'l1',name:'L1',can:'x',needs:[]}]}]}}]}))"""


def run(job):
    test, init = job
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        p = browser.new_context(viewport={"width": 1280, "height": 860}, reduced_motion="reduce").new_page()
        p.set_default_timeout(30000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        if init:
            p.add_init_script(init)
        p.goto(f"http://127.0.0.1:{server.server_port}/index.html")
        p.wait_for_function("window.App && App.view()==='today'")
        shelf.examples(p)
        test(p)
        assert not errors, errors
        browser.close()
    return test.__doc__


jobs = [(t, None) for t in (rewrite, late_verdict, stop_reading, escape, full, retry, cancel, typing, drag, pictures, slider)]
jobs += [(first_tutor, TAURI.replace("DELAY", d)) for d in ("0", "150")]
with ThreadPoolExecutor(4) as pool:
    for line in pool.map(run, jobs):
        print(line, flush=True)
