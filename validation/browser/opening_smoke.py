"""The learner begins with the first steps of a lesson while the tutor writes and checks the rest."""
import english
import base64
import json
import re
import shutil
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
PIXEL = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")
# The stand-in for the tutor. It writes only as many steps as "shown" says and
# finishes nothing before "solve" and "end" allow it.
TUTOR = """(()=>{
  if(window.origin==='null')return;
  Object.assign(window,{shown:0,solve:false,end:false,fix:null,attempts:0,broken:0,pictured:false,picked:0});
  localStorage.setItem('lemmahop-studio-1',JSON.stringify({tutor:{provider:'claude'}}));
  const until=ok=>new Promise(r=>{const t=setInterval(()=>ok()&&(clearInterval(t),r()),10)});
  const source=()=>structuredClone(Courses.bundled('learning').areas[0].lessons[0]);
  const answer=async(r,say)=>{
    const data=JSON.parse(r.prompt.split('\\n')[1]);
    if(r.system.startsWith('You plan courses'))
      return {name:'Remembering',about:'x',paths:[{name:'Start',intro:'Why?',biome:'alpine',lessons:['First','Second'].map(n=>({name:n,can:'explain '+n,needs:[]}))}]};
    if(r.system.startsWith('You write lessons')){
      if(data.lesson.name!=='First')await until(()=>false);
      const {steps,cards}=source(),n=++attempts;
      steps[0]={type:'text',text:'Beginning number '+n+'.'};
      if(pictured)steps.splice(1,0,{type:'figure',kind:'picture',name:'Zither',as:'photo',search:'zither',shows:'All of it.'},
        {type:'figure',kind:'picture',name:'Unicorn',as:'photo',search:'unicorn',shows:'A unicorn.'});
      say('{"steps":[');
      for(let i=0;i<steps.length;i++){
        await until(()=>shown>i);
        if(broken===n)return {steps:[],cards:[]};
        say((i?',':'')+JSON.stringify(steps[i]));
      }
      await until(()=>end);
      return {steps,cards,concept:'Recall'};
    }
    const {steps,cards}=source(),key=[...steps,...cards];
    if(r.system.startsWith('You test a lesson')){
      await until(()=>solve);
      return {errors:fix?[{step:fix.at,problem:'It is not true.'}]:[],checks:data.steps.filter(x=>x.type==='check').map(x=>{
        const k=key.find(y=>y.prompt===x.prompt);
        return {step:x.step,doubt:'',answer:k.kind==='sort'?x.items.map(t=>k.bins[k.items.find(i=>i.text===t).bin]).join(' | '):k.kind==='order'?k.items.join(' | '):Lesson.solution(k)}})};
    }
    if(r.system.startsWith('You choose pictures')){picked++;return {pictures:data.wanted.map(w=>({name:w.name,number:w.found.length&&1,shows:'A zither on a table.'}))}}
    if(r.system.startsWith('You repair'))return {changes:[fix]};
    throw {code:'failed',message:'Not today'};
  };
  const stops=new Map();
  window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
    if(cmd==='tutor_tools')return {claude:'1.0',codex:null};
    if(cmd==='tutor_cancel')return stops.get(data.id)?.({code:'cancelled',message:''});
    if(cmd==='tutor'){
      const value=await Promise.race([answer(data.request,json=>data.onEvent.onmessage({json})),new Promise((_,no)=>stops.set(data.request.id,no))]);
      return {answer:JSON.stringify(value),data:value,usage:{input:1,output:1}}}
    if(cmd==='identity')return data.action==='bundled'?false:'none';
    return null}}};
})()"""


def commons(route):
    """Wikimedia Commons with one photo."""
    head, host = {"access-control-allow-origin": "*"}, "https://upload.wikimedia.org/"
    if "/w/api.php" not in route.request.url:
        return route.fulfill(body=PIXEL, content_type="image/png", headers=head)
    page = {"index": 1, "title": "File:Zither.png", "imageinfo": [{"size": 500, "width": 800, "height": 400, "mime": "image/png", "url": host + "Zither.png", "thumburl": host + "small.png",
        "descriptionurl": "https://commons.wikimedia.org/wiki/File:Zither.png", "extmetadata": {"LicenseShortName": {"value": "CC0"}}}]}
    route.fulfill(json={"query": {"pages": [page]}} if "ither" in route.request.url else {"batchcomplete": True}, headers=head)


def begin(work, width=390):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        p = browser.new_page(viewport={"width": width, "height": 844}, reduced_motion="reduce")
        p.set_default_timeout(15000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        p.add_init_script(TUTOR)
        p.route(re.compile(r"^https://\w+\.wikimedia\.org/"), commons)
        if work is pictured:
            p.add_init_script("window.pictured = true")
        p.goto(f"http://127.0.0.1:{server.server_port}/")
        p.evaluate("App.go('create', { goal: 'How do I remember things?' })")
        p.click("text=Plan my course")
        p.click("text=Start learning")
        p.wait_for_selector("#lesson:not([hidden]) h1:text-is('First')")
        p.wait_for_selector(".soon:has-text('Writing')")
        assert "The first steps appear here" in p.inner_text(".soon") and p.is_disabled("#deck .primary")
        work(p)
        assert not errors, errors
        browser.close()


def lesson(p):
    return p.evaluate("Courses.lessons(Courses.all().find((c) => c.name === 'Remembering')).length")


def on(p):
    p.click("#deck button:has-text('Continue')")


def straight(p):
    """Everything is right. The lesson goes on without a seam."""
    p.evaluate("shown = 2")
    p.wait_for_selector("#lesson:has-text('Beginning number 1.')")
    assert p.locator(".soon").count() == 0
    on(p)
    p.wait_for_selector(".soon")  # the guess is not complete yet
    p.evaluate("shown = 3")
    p.locator("#lesson .option").first.click()
    assert p.locator("#steps .soon, .soon").count() == 0
    on(p)
    p.wait_for_selector(".soon")
    # The question that counts is not shown before it was checked.
    p.evaluate("shown = 99")
    p.wait_for_selector("#lesson figure")
    on(p)
    p.evaluate("end = true")
    p.wait_for_selector(".soon:has-text('Checking every question')")
    assert "no wrong question reaches you" in p.inner_text(".soon") and p.locator("#lesson .option").count() == 3 and lesson(p) == 0
    # The map shows that it can be begun, and the way back leads to it.
    p.click("#back")
    p.wait_for_selector("#stopCard button:text-is('Begin while Pip writes')")
    p.click("#stopCard .primary")
    p.wait_for_selector("#lesson:has-text('Beginning number 1.')")
    on(p)
    p.locator("#lesson .option").first.click()
    on(p)
    on(p)
    p.wait_for_selector(".soon")
    top = p.evaluate("scrollY")
    p.evaluate("solve = true")
    p.wait_for_function("document.querySelectorAll('#lesson .option').length > 3")
    assert lesson(p) == 1 and p.locator(".soon, .corrected").count() == 0 and p.evaluate("scrollY") >= top
    assert p.locator("#lesson h1").count() == 1 and "About" in p.inner_text(".lessonHead")
    texts = p.evaluate("[...document.querySelectorAll('#lesson .step')].map((s) => s.innerText)")
    assert len(set(texts)) == len(texts), texts
    # A second visit remembers the place.
    p.reload()
    p.evaluate("App.go('lesson', { course: Courses.all().find((c) => c.name === 'Remembering').id, lesson: Courses.lessons(Courses.all().find((c) => c.name === 'Remembering'))[0].id })")
    p.wait_for_selector("#lesson:has-text('Beginning number 1.')")
    assert p.locator("#lesson .step").count() >= 4


def pictured(p):
    """The first lesson of a new course has a picture, and nobody waits for the end to see it."""
    p.evaluate("shown = 4")
    p.wait_for_selector("#lesson:has-text('Beginning number 1.')")
    p.wait_for_function("document.querySelector('#lesson .original.photo img')?.naturalWidth === 1")
    # One that nobody found is missing without a trace, and what follows can be read.
    p.evaluate("shown = 5")
    on(p)
    p.wait_for_selector("#lesson .option")
    assert "nicorn" not in p.inner_text("#lesson") and lesson(p) == 0
    p.evaluate("shown = 99; end = solve = true")
    p.wait_for_function("Courses.lessons(Courses.all().find((c) => c.name === 'Remembering')).length === 1")
    c = p.evaluate("Courses.all().find((c) => c.name === 'Remembering')")
    [one] = c["library"]
    steps = c["areas"][0]["lessons"][0]["steps"]
    assert one["name"] == "Zither" and [s["picture"] for s in steps if s.get("kind") == "picture"] == [one["id"]], [one, steps[:3]]
    assert p.locator("#lesson .original.photo").count() == 1 and p.locator(".corrected").count() == 0
    p.reload()
    assert p.evaluate("(id) => Library.get(id)?.name", one["id"]) == "Zither"


def corrected(p):
    """The check changes a step that was read already."""
    p.evaluate("fix = { at: 1, step: { type: 'text', text: 'A better beginning.' } }; shown = 99")
    p.wait_for_selector("#lesson:has-text('Beginning number 1.')")
    p.evaluate("end = solve = true")
    p.wait_for_selector(".corrected:has-text('corrected it')")
    assert "A better beginning." in p.inner_text("#lesson") and "Beginning number" not in p.inner_text("#lesson")
    on(p)
    p.wait_for_selector("#lesson .option")
    p.locator("#lesson .option").first.click()
    on(p)
    p.wait_for_selector("#lesson figure")


def removed(p):
    """The check takes out a step that was read already, and the lesson goes on after it."""
    p.evaluate("fix = { at: 3, remove: true }; shown = 99")
    p.wait_for_selector("#lesson:has-text('Beginning number 1.')")
    on(p)
    p.locator("#lesson .option").first.click()
    on(p)
    p.wait_for_selector("#lesson:has-text('Probably Jo.')")
    p.evaluate("end = solve = true")
    p.wait_for_selector(".corrected:has-text('took it out')")
    assert "Probably Jo." not in p.inner_text("#lesson") and p.locator("#lesson figure").count() == 1
    on(p)
    p.wait_for_function("document.querySelectorAll('#lesson .option').length > 3")
    assert p.locator("#lesson figure").count() == 1


def anew(p):
    """An unusable lesson is written again. Whoever had begun starts over and is told."""
    p.evaluate("shown = 3")
    p.wait_for_selector("#lesson:has-text('Beginning number 1.')")
    p.evaluate("broken = 1; shown = 4")
    p.wait_for_function("attempts === 2")
    p.evaluate("shown = 99; end = solve = true")
    p.wait_for_selector("#lesson:has-text('Beginning number 2.')")
    assert "It starts from the beginning" in p.inner_text("#toasts") and "number 1" not in p.inner_text("#lesson")
    on(p)
    p.wait_for_selector("#lesson .option")


def failed(p):
    """Nothing usable came. The page says so and offers another try."""
    p.evaluate("Object.defineProperty(window, 'broken', { get: () => attempts }); shown = 99")
    p.wait_for_selector("#deck button:text-is('Try again')")
    assert p.locator(".soon .thinking").count() == 0 and p.inner_text(".soon").strip()
    p.evaluate("Object.defineProperty(window, 'broken', { get: () => 0 }); end = solve = true")
    p.click("#deck button:text-is('Try again')")
    p.wait_for_selector("#lesson:has-text('Beginning number')")


with ThreadPoolExecutor(6) as pool:
    for part in [pool.submit(begin, work) for work in (straight, pictured, corrected, removed, anew, failed)]:
        part.result()
print("A lesson begins while it is written, corrected steps are marked, and a new attempt starts over")
